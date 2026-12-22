import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// The demo and tests never load anyone's local preferences.
export const defaults = JSON.parse(
  readFileSync(new URL('./rules.example.json', import.meta.url), 'utf8'),
);
export function validate(c) {
  if (
    !c ||
    typeof c !== 'object' ||
    Array.isArray(c) ||
    Object.keys(c).some((k) => !Object.hasOwn(defaults, k))
  )
    throw Error('请按示例核对配置字段');
  if (
    typeof c.city !== 'string' ||
    !/^[\u4e00-\u9fff]{2,10}$/.test(c.city) ||
    !Number.isInteger(c.floorK) ||
    !Number.isInteger(c.targetK) ||
    c.floorK < 1 ||
    c.targetK < c.floorK ||
    c.targetK > 500
  )
    throw Error('期望城市或月薪设置错误');
  for (const [key, limit] of [
    ['maxHistoryPages', 20],
    ['maxChecks', 40],
    ['maxCarryDays', 90],
  ])
    if (!Number.isInteger(c[key]) || c[key] < 1 || c[key] > limit)
      throw Error('巡检上限设置错误：' + key);
  for (const key of ['titleKeywords', 'excludeCompanies', 'holdCompanies'])
    if (
      !Array.isArray(c[key]) ||
      c[key].length > 500 ||
      c[key].some((n) => typeof n !== 'string' || !n.trim() || n.length > 96)
    )
      throw Error('关键词或公司名单格式错误');
  return c;
}
export const digest = (s) => createHash('sha256').update(String(s)).digest('hex');
export const clean = (s = '', n = 96) =>
  String(s ?? '')
    .normalize('NFKC')
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(
      /https?:\/\/\S+|[\w.+-]+@[\w.]+|1[3-9]\d{9}|(?:微信|WeChat|VX|加微)[:：\s]*[a-z0-9_.-]{5,}/gi,
      '[略]',
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);
const keyName = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/[\s·.()（）-]/g, '')
    .replace(/(?:股份有限|有限责任|有限)公司$/, '');
export function jobURL(raw) {
  if (
    typeof raw !== 'string' ||
    !/^(?:https:\/\/www\.zhipin\.com)?\/job_detail\/[\w~-]+\.html(?:[?#][^\s]*)?$/i.test(raw)
  )
    return '';
  const url = new URL(raw, 'https://www.zhipin.com/');
  return url.origin === 'https://www.zhipin.com' && /^\/job_detail\/[\w~-]+\.html$/.test(url.pathname)
    ? url.origin + url.pathname
    : '';
}
export function salary(raw) {
  const s = clean(raw, 80)
    .replace(/\s+/g, '')
    .replace(/[–—~～至]/g, '-');
  if (/年薪|\/(?:年|天|日|时|小时)|每天|每日|日薪|时薪|面议|起步/.test(s)) return null;
  const m = s.match(
    /^(\d+(?:\.\d+)?)([kK万千]?)(?:-(\d+(?:\.\d+)?)([kK万千]?))?(?:元)?(?:\/月|每月|月薪)?(?:[·×*xX•](\d{1,2})薪?)?$/,
  );
  if (!m || (!m[2] && !m[4]) || (m[3] && m[2] && m[4] && m[2].toLowerCase() !== m[4].toLowerCase()))
    return null;
  const multiplier = (m[4] || m[2]) === '万' ? 10 : 1;
  const payMin = Number(m[1]) * multiplier,
    payMax = Number(m[3] || m[1]) * multiplier,
    months = m[5] ? Number(m[5]) : null;
  if (
    payMin <= 0 ||
    payMax < payMin ||
    payMax > 1000 ||
    (months !== null && (months < 1 || months > 36))
  )
    return null;
  return { payMin, payMax, months };
}
export function outsourcing(s) {
  const t = clean(s, 25000)
    .replace(/\s/g, '')
    .replace(
      /(?:无须|无需|不需要|不是|并非|非|不涉及|没有|不属于|无|不做)(?:第三方|任何)?(?:外包|外派|劳务派遣|派遣|驻场)(?:[、/或](?:外包|派遣|外派|驻场))*/g,
      '',
    );
  return /外包|外派|驻场|驻点开发|驻客户|驻甲方|劳务派遣|派遣制|第三方(?:驻|用工|公司签|签约|合同)|客户现场|人力资源服务|人力资源外派|外协开发|outsourc(?:ed|ing)/i.test(
    t,
  );
}
export function excluded(name, cfg = defaults) {
  const key = keyName(name);
  return !!key && cfg.excludeCompanies.some((x) => key === keyName(x));
}
function skills(title, text) {
  const all = title + ' ' + text;
  const groups = [
    ['Go', /golang|(?<![a-z])go(?![a-z])/i],
    ['游戏后端', /(?:游戏|SLG|卡牌|MMO|手游).{0,16}(?:服务端|服务器|后端|主程|架构|后台)|游戏主程/i],
    ['架构', /架构师|分布式|技术负责人|服务治理|微服务架构/],
    [
      '云平台',
      /Kubernetes|K8s|DevOps|SRE\b|云原生|AWS|火山引擎|运维开发|稳定性平台|容器平台|基础设施|云平台/i,
    ],
    [
      'AI 工程',
      /AI\s*(?:Agent|Infra|应用|工程|平台)|智能体|AIOps|Agent\s*(?:平台|Infra|研发|工程)|大模型应用|研发效能/i,
    ],
    ['C++', /C\+\+/i],
    ['Python', /Python/i],
    ['Rust', /Rust/i],
  ];
  groups.push(['平台研发', /基础平台|平台研发|平台开发|服务平台|研发平台/]);
  return groups.filter(([, r]) => r.test(all)).map(([name]) => name);
}
const sources = ['主动招呼', '历史沟通', '招聘方感兴趣', '简历访客', '上轮跟踪'];
const sourceOf = (j) => (sources.includes(j.source) ? j.source : '历史沟通');
const sameCity = (x, city) =>
  new RegExp('^' + city + '(?:市|[ ·,，/\\-]|$|[一-龥]{1,6}区)').test(clean(x));
const rankStatus = { open: 1, unknown: 2, closed: 3 };
function classify(j, cfg) {
  const title = clean(j.title),
    company = clean(j.company),
    publisher = clean(j.publisher) || company;
  const text = clean([title, j.desc, j.skills, (j.tags || []).join(' ')].join(' '), 25000);
  const labels = clean(`${j.role || ''} ${(j.tags || []).join(' ')}`);
  const hunter = /猎头|人才经纪人|客户公司|受托招聘/.test(labels) || j.headhunter === true;
  const orgs = [company, publisher, clean(j.legal)].filter(Boolean);
  if (
    orgs.some((v) => excluded(v, cfg) || outsourcing(v)) ||
    outsourcing(text) ||
    outsourcing(labels) ||
    (!hunter && outsourcing(j.sector))
  )
    return { drop: '排除用工' };
  if (j.status === 'closed') return { drop: '已关闭' };
  if (j.status !== 'open' || !title || !clean(j.desc, 55) || !publisher)
    return { hold: '详情或状态待核' };
  if (!j.city) return { hold: '城市待核' };
  if (!sameCity(j.city, cfg.city)) return { drop: '城市不符' };
  const pay = salary(j.salary);
  if (!pay) return { hold: '薪资待核' };
  if (pay.payMax < cfg.floorK) return { drop: '低于薪资下限' };
  if (
    orgs.some((v) => cfg.holdCompanies.some((x) => keyName(x) === keyName(v))) ||
    (!hunter &&
      (!company ||
        !clean(j.publisher) ||
        keyName(publisher) !== keyName(company) ||
        /^某|未披露|匿名/.test(company)))
  )
    return { hold: '用工归属待核' };
  const tags = skills(title, text);
  const keywords = cfg.titleKeywords.map((k) => k.trim().normalize('NFKC').toLowerCase());
  if (keywords.length && !keywords.some((k) => title.toLowerCase().includes(k)))
    return { drop: '职位方向不符' };
  const channel = hunter ? '猎头' : '企业发布';
  const edge = pay.payMax === cfg.floorK;
  const fit =
    pay.payMin <= cfg.floorK && pay.payMax >= cfg.targetK
      ? '覆盖目标'
      : edge
        ? '仅达下限'
        : pay.payMin > cfg.targetK
          ? '高于目标'
          : '部分相交';
  const score =
    (pay.payMin >= cfg.floorK ? 3 : 0) +
    (pay.payMax >= cfg.targetK ? 3 : edge ? 0 : 1) +
    (hunter ? 0 : 1);
  const priority = score >= 4 ? '优先了解' : '按需了解';
  const ask = hunter
    ? '你好，方便说下是哪家公司的团队吗？合同是直接跟那家公司签吗？'
    : '你好，这个岗是你们自家团队在招吗？合同也是跟你们签吗？';
  const follow = edge
    ? `这个岗的月薪能到 ${cfg.floorK}K 吗？`
    : pay.months
      ? `看到写的是 ${pay.months} 薪，固定发几个月呀？`
      : tags.includes('云平台')
        ? '团队平时怎么安排线上值班？'
        : '这个岗位主要负责哪块业务呀？';
  return {
    item: {
      url: j.url,
      title,
      company,
      publisher,
      channel,
      source: sourceOf(j),
      city: clean(j.city),
      address: clean(j.address, 80),
      salary: clean(j.salary, 42),
      ...pay,
      fit,
      priority,
      tags,
      score,
      signed: false,
      contract: '直签待确认',
      ask,
      follow,
      requirements: clean(j.requirements, 72),
    },
  };
}
export function screen(input, cfg = defaults) {
  validate(cfg);
  const candidates = [],
    pending = [],
    ignored = [],
    messages = [],
    issues = [...new Set((input.issues || []).map((x) => clean(x, 100)))];
  const records = new Map(),
    closed = [];
  const blocked = new Set(
    (input.messages || [])
      .filter((m) => m.outsource)
      .map((m) => keyName(m.company))
      .filter(Boolean),
  );
  for (const x of input.jobs || []) {
    const url = jobURL(x.url);
    if (!url) {
      ignored.push({ reason: '非职位链接' });
      continue;
    }
    const r = {
      ...x,
      url,
      source: sourceOf(x),
      status: Object.hasOwn(rankStatus, x.status) ? x.status : 'unknown',
    };
    const old = records.get(url);
    if (!old) {
      records.set(url, r);
      continue;
    }
    const winner = rankStatus[r.status] > rankStatus[old.status] ? r : old;
    const source = sources[Math.min(sources.indexOf(old.source), sources.indexOf(r.source))];
    const hasRisk = [old, r].some((j) => classify(j, cfg).drop === '排除用工');
    records.set(url, { ...winner, source, forcedIgnore: old.forcedIgnore || hasRisk });
  }
  for (const r of records.values()) {
    if (r.status === 'closed') closed.push(r.url);
    const v =
      r.forcedIgnore || [r.company, r.publisher].some((o) => blocked.has(keyName(o)))
        ? { drop: '排除用工' }
        : classify(r, cfg);
    if (v.item) candidates.push(v.item);
    else if (v.hold) pending.push({ url: r.url, reason: v.hold });
    else ignored.push({ url: r.url, reason: v.drop });
  }
  const statusFor = new Map(candidates.map((c) => [c.url, c]));
  const inboxKeys = new Set();
  for (const m of input.messages || []) {
    const label = clean(m.company),
      id = String(m.id || '');
    if (!label || !/^([a-f0-9]{64})$/.test(id) || inboxKeys.has(id)) continue;
    inboxKeys.add(id);
    if (
      excluded(label, cfg) ||
      outsourcing(label) ||
      blocked.has(keyName(label)) ||
      cfg.holdCompanies.some((x) => keyName(x) === keyName(label))
    )
      continue;
    const direct = statusFor.get(jobURL(m.url));
    const linked = direct && keyName(direct.publisher) === keyName(label) ? direct : null;
    const possibilities = candidates.filter(
      (c) => c.source === '历史沟通' && keyName(c.publisher) === keyName(label),
    );
    const knownRejected = [...records.values()].some(
      (r) =>
        r.source === '历史沟通' &&
        [r.company, r.publisher].some((x) => keyName(x) === keyName(label)) &&
        ignored.some((z) => z.url === r.url),
    );
    if (
      !linked &&
      !possibilities.length &&
      (knownRejected || ignored.some((z) => z.url && z.url === jobURL(m.url)))
    )
      continue;
    if (linked && m.greeting) linked.source = '主动招呼';
    messages.push({
      id,
      company: label,
      unread: !!m.unread,
      greeting: !!m.greeting,
      when: clean(m.when, 20),
      link: linked?.url || '',
      possible: !linked && possibilities.length === 1 ? possibilities[0].url : '',
    });
  }
  candidates.sort((a, b) => b.score - a.score || b.payMax - a.payMax || a.url.localeCompare(b.url));
  return {
    candidates,
    pending,
    ignored,
    messages,
    closed,
    issues,
    at: input.at || new Date().toISOString(),
    counts: {
      inbox: (input.messages || []).length,
      unread: (input.messages || []).filter((m) => m.unread).length,
      greetings: (input.messages || []).filter((m) => m.greeting).length,
      unique: records.size,
    },
  };
}
export function compare(prev, now) {
  const before = new Map((prev?.candidates || []).map((x) => [x.url, x]));
  const current = new Set(now.candidates.map((x) => x.url)),
    unknown = new Set(now.pending.map((x) => x.url));
  const added = [],
    changed = [],
    removed = [],
    unverified = [];
  for (const j of now.candidates) {
    const old = before.get(j.url);
    if (!old) {
      added.push(j);
      continue;
    }
    const fields = [
      'salary',
      'channel',
      'title',
      'publisher',
      'company',
      'city',
      'address',
      'requirements',
      'tags',
    ].filter((k) => JSON.stringify(old[k]) !== JSON.stringify(j[k]));
    if (fields.length) changed.push({ ...j, fields, previousPay: old.salary });
  }
  for (const [url, prior] of before) {
    if (current.has(url)) continue;
    const reason = now.ignored.find((x) => x.url === url)?.reason;
    if (reason && !unknown.has(url)) removed.push({ url, reason });
    else unverified.push({ url, reason: '未核实' });
  }
  const seen = new Set([...(prev?.seen || []), ...(prev?.messages || []).map((m) => m.id)]);
  const wasRead = new Set((prev?.messages || []).filter((m) => !m.unread).map((m) => m.id));
  const newMessages = now.messages.filter(
    (m) => (!seen.has(m.id) && (m.greeting || m.unread)) || (m.unread && wasRead.has(m.id)),
  );
  return { added, changed, removed, unverified, newMessages };
}
