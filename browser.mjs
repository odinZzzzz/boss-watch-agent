import { digest, clean, jobURL, outsourcing } from './core.mjs';
import { selectLinks } from './watchlist.mjs';

export const agentName = 'BOSS Watch · 只读';
const origin = 'https://www.zhipin.com';
const inboxPath = '/web/geek/chat',
  homePath = '/web/geek/recommend';
const filters = ['全部', '未读', '新招呼'];
const manual = /请完成验证|安全验证|访问过于频繁|人机验证|登录已失效|请重新登录|验证码登录|扫码登录/;
const stopped =
  /职位已关闭|已停止招聘|职位已下线|职位不存在|职位已失效|职位已过期|暂停招聘|已结束招聘|停止招聘/;
export class Interrupted extends Error {}
export const accountKey = (name, salt = '') =>
  digest(
    'boss-profile:' +
      salt +
      ':' +
      String(name ?? '')
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff]/g, '')
        .trim(),
  );

// These are the only destinations and UI operations allowed by the collector.
const navigation = async (p, link) => {
  if (
    link !== origin + inboxPath &&
    link !== origin + homePath &&
    (!jobURL(link) || jobURL(link) !== link)
  )
    throw new Interrupted('来源不明，已中止');
  await p.goto(link);
};
const snapshot = (page) => page.snapshot({ scope: 'full_page' });
export async function inspectGate(page, expected, identity, salt = '') {
  // Account navigation can mount after the inbox. Check only the account area,
  // never a matching name inside a chat, posting, or recommendation card.
  if (identity)
    await page
      .waitForFunction(
        () => {
          const nav = document.querySelector('#header .user-nav, .user-nav, header .nav-figure');
          const anchors = [...document.links].filter(
            (a) =>
              a.origin === location.origin &&
              a.pathname === '/web/geek/recommend' &&
              a.getClientRects().length,
          );
          return (
            /请完成验证|验证码登录|扫码登录|人机验证|安全验证/.test(
              document.body.innerText.slice(0, 360),
            ) ||
            anchors.some((a) => a.innerText.trim() && !a.innerText.trim().startsWith('个人中心')) ||
            !!nav
              ?.querySelector('.nav-figure .label, .nav-figure .name, .nav-figure .user-name')
              ?.innerText.trim()
          );
        },
        undefined,
        { timeout: 4200 },
      )
      .catch(() => false);
  const gate = await page.evaluate(() => {
    const b = document.body.innerText;
    const isVisible = (e) => !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
    const area = [...document.querySelectorAll('#header .user-nav,.user-nav,header .nav-figure')].filter(
      isVisible,
    );
    const profile = [...document.links].filter(
      (a) =>
        a.origin === location.origin &&
        a.pathname === '/web/geek/recommend' &&
        isVisible(a) &&
        !a.closest('.user-list,.chat-record,.chat-history-wrap,.job-detail'),
    );
    const account = [
      ...new Set(
        [...profile, ...area]
          .flatMap((el) => el.innerText.split('\n'))
          .map((s) => s.trim())
          .filter(
            (s) =>
              s && s.length <= 50 && !/^(个人中心|简历|消息|首页|职位|公司|设置|退出|[0-9]+\+?)/.test(s),
          ),
      ),
    ];
    const challenge = [...document.querySelectorAll('iframe, .dialog-wrap,[role=dialog]')]
      .filter((e) => isVisible(e) && e.getBoundingClientRect().height > 110)
      .some((e) => /验证码|扫码登录|安全验证|请完成验证|人机验证/.test(e.title + ' ' + e.innerText));
    return {
      url: location.origin + location.pathname,
      account,
      challenge,
      begin: b.slice(0, 400),
      error: /连接已断开|登录已失效|连接失败|网络异常|加载失败|请重新登录/.test(b.slice(0, 320)),
    };
  });
  if (
    gate.challenge ||
    manual.test(gate.begin) ||
    /\/(?:user\/login|verify|security-check)/i.test(gate.url)
  )
    throw new Interrupted('请在浏览器完成登录或验证后手动继续');
  if (gate.error || gate.url !== expected) throw new Interrupted('页面跳转或加载异常；未更新基线');
  if (identity && !gate.account.some((v) => accountKey(v, salt) === identity))
    throw new Interrupted(
      `${expected.endsWith(inboxPath) ? '消息页' : '个人中心'}：${gate.account.length ? '账号显示名与绑定不符' : '未找到可见的账号显示名'}；请核对页面`,
    );
}

async function inbox(p, identity, issues, salt) {
  await navigation(p, origin + inboxPath);
  const data = {};
  for (const label of filters) {
    if (label !== '全部') {
      const v = await snapshot(p);
      const idx = await p.evaluate(
        (k) =>
          [...document.querySelectorAll('.label-list .label-name')].findIndex(
            (e) => e.getClientRects().length && e.innerText.trim().replace(/\(\d+\+?\)$/, '') === k,
          ),
        label,
      );
      if (idx < 0 || !v.includes(label)) throw new Interrupted('消息筛选菜单变化');
      await p.click('.label-list .label-name >> nth=' + idx, { label: '只读查看' + label + '列表' });
    }
    const ready = await p
      .waitForFunction(
        (k) => {
          const list = document.querySelector('.user-list');
          const active = document.querySelector('.label-list .selected .label-name')?.innerText.trim();
          return (
            /安全验证|请完成验证|验证码登录|扫码登录|人机验证/.test(
              document.body.innerText.slice(0, 360),
            ) ||
            (active?.startsWith(k) &&
              !!list?.getClientRects().length &&
              !!(
                list.querySelector('.no-data')?.innerText.trim() ||
                list.querySelector('li .friend-content')?.innerText.trim()
              ))
          );
        },
        label,
        { timeout: 8500 },
      )
      .catch(() => false);
    await inspectGate(p, origin + inboxPath, identity, salt);
    if (!ready) throw new Interrupted('会话未加载完成，未记为零');
    const live = await p.evaluate(() => {
      const box = document.querySelector('.user-list');
      const visible = (e) => !!e?.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
      const list = [...box.querySelectorAll('li .friend-content')].filter(visible).map((el) => {
        const parts = [...el.querySelectorAll('.title-box span')]
          .filter((n) => !n.children.length && !n.classList.contains('name-text'))
          .map((n) => n.innerText.trim());
        return {
          company: parts[0] || '',
          person: el.querySelector('.name-text')?.innerText.trim() || '',
          role: parts[1] || '',
          when: el.querySelector('.time')?.innerText.trim() || '',
          unread: !!el.querySelector('.notice-badge')?.innerText.trim(),
          preview: el.querySelector('.last-msg-text')?.innerText.trim().slice(0, 512) || '',
          url: el.querySelector('a[href*="/job_detail/"]')?.href,
        };
      });
      return {
        list,
        active: document.querySelector('.label-list .selected .label-name')?.innerText.trim(),
        search: !!document.querySelector('input[placeholder*="搜索30天内"]')?.value,
        empty: visible(box.querySelector('.no-data'))
          ? box.querySelector('.no-data').innerText.trim()
          : '',
        end: box.innerText.includes('没有更多了'),
      };
    });
    if (
      !live.active?.startsWith(label) ||
      live.search ||
      (!live.list.length && !/暂无联系人|暂无消息|暂无新招呼|暂无未读/.test(live.empty))
    )
      throw new Interrupted('消息筛选结果不完整，保留上次记录');
    if (live.list.length && !live.end) issues.push(label + '列表仅统计已加载会话');
    if (live.list.some((r) => !r.company)) issues.push('部分联系人缺少公司标签');
    // Only the one-way digest and coarse flags leave this loop; never write chat text or names.
    data[label] = live.list
      .filter((row) => row.company)
      .map((r) => {
        const contact = digest([identity, r.company, r.role, r.person].join('|'));
        const id = digest([contact, r.preview].join('|'));
        return {
          contact,
          id,
          company: clean(r.company),
          when: clean(r.when, 18),
          unread: r.unread,
          url: jobURL(r.url),
          outsource: outsourcing(r.preview),
        };
      });
  }
  const all = new Map();
  for (const k of filters)
    for (const m of data[k]) {
      const earlier = all.get(m.contact);
      if (earlier && earlier.id !== m.id) issues.push('扫描期间会话预览发生变化');
      if (!earlier && k !== '全部') issues.push('部分会话只在筛选页出现');
      all.set(m.contact, {
        ...m,
        greeting: k === '新招呼' || !!earlier?.greeting,
        unread: k === '未读' || m.unread || !!earlier?.unread,
        outsource: m.outsource || !!earlier?.outsource,
      });
    }
  return [...all.values()].map(({ contact, ...r }) => r);
}

async function history(p, identity, cfg, issues, salt) {
  await navigation(p, origin + homePath);
  const ready = await p
    .waitForFunction(
      () =>
        !!document.querySelector('.user-jobs-ul .item-boss .job-info')?.innerText.trim() ||
        /暂无沟通记录|安全验证|验证码登录|扫码登录/.test(document.body.innerText),
      undefined,
      { timeout: 8000 },
    )
    .catch(() => false);
  await inspectGate(p, origin + homePath, identity, salt);
  if (!ready) throw new Interrupted('个人中心未加载，保留上次记录');
  const side = () =>
    p.evaluate(() => {
      const box = document.querySelector('.sider-recommend-tab')?.parentElement;
      const key = box?.querySelector('.cur')?.innerText.trim();
      const links = [...(box?.querySelectorAll('a[href*="/job_detail/"]') || [])]
        .filter((e) => e.getClientRects().length)
        .map((a) => ({ url: a.href, company: a.innerText.trim().split('\n')[1] || '' }));
      return {
        key,
        links,
        empty: box?.innerText.includes('暂无数据'),
        more: box?.innerText.includes('查看更多'),
      };
    });
  const panels = {};
  for (const label of ['谁看过我', '对我感兴趣的']) {
    const view = await snapshot(p);
    const prev = await side();
    if (!view.includes(label) || !prev.key) {
      issues.push('访客筛选入口暂不可见');
      break;
    }
    if (prev.key !== label)
      await p.click('.sider-recommend-tab span:text-is("' + label + '")', {
        label: '查看' + label + '记录',
      });
    const done = await p
      .waitForFunction(
        ({ label, old, key }) => {
          const b = document.querySelector('.sider-recommend-tab')?.parentElement;
          const refs = [...(b?.querySelectorAll('a[href*="/job_detail/"]') || [])]
            .filter((e) => e.getClientRects().length)
            .map((a) => a.href);
          return (
            b?.querySelector('.cur')?.innerText.trim() === label &&
            (b.innerText.includes('暂无数据') ||
              (refs.length && (key === label || refs.join('|') !== old)))
          );
        },
        { label, old: prev.links.map((r) => r.url).join('|'), key: prev.key },
        { timeout: 3600 },
      )
      .catch(() => false);
    const v = await side();
    if (!done || v.key !== label || (!v.empty && !v.links.length)) {
      issues.push(label + '面板待核');
      continue;
    }
    if (v.more) issues.push(label + '只统计侧栏当前条目');
    panels[label === '谁看过我' ? '简历访客' : '招聘方感兴趣'] = v.links;
  }
  const rows = [];
  let count = 0;
  for (let n = 1; n <= cfg.maxHistoryPages; n++) {
    const v = await snapshot(p);
    await inspectGate(p, origin + homePath, identity, salt);
    const page = await p.evaluate(() => {
      const list = document.querySelector('.chat-history-wrap'),
        pager = document.querySelector('.options-pages');
      const active = Number(pager?.querySelector('.selected')?.innerText || 1);
      const jobs = [...(list?.querySelectorAll('ul.user-jobs-ul>li.item-boss') || [])]
        .filter((e) => e.getClientRects().length)
        .map((e) => ({
          url: e.querySelector('.job-name a.name')?.href || '',
          company: e.querySelector('.company-info .text b')?.innerText.trim() || '',
          closed: e.classList.contains('job-closed'),
        }));
      return {
        selected: document.body.innerText.includes('累计沟通职位数量'),
        jobs,
        active,
        more: !!pager?.querySelector('a:last-child:not(.disabled)'),
      };
    });
    if (!page.selected || n !== page.active || (!page.jobs.length && !v.includes('暂无沟通记录')))
      throw new Interrupted('历史沟通结构变化，未更新基线');
    count = n;
    rows.push(...page.jobs);
    if (!page.more) break;
    if (n === cfg.maxHistoryPages || !v.includes('"' + (n + 1) + '"')) {
      issues.push('历史沟通只核对了 ' + n + ' 页');
      break;
    }
    await p.click('.options-pages>a:text-is("' + (n + 1) + '")', { label: '检查下一页历史岗位' });
    const done = await p
      .waitForFunction(
        ({ next, old }) => {
          const refs = [...document.querySelectorAll('.user-jobs-ul>li.item-boss .job-name a.name')].map(
            (a) => a.href,
          );
          return (
            Number(document.querySelector('.options-pages .selected')?.innerText) === next &&
            refs.length > 0 &&
            refs.join('|') !== old
          );
        },
        { next: n + 1, old: page.jobs.map((e) => e.url).join('|') },
        { timeout: 5200 },
      )
      .catch(() => false);
    if (!done) throw new Interrupted('历史沟通翻页未完成，未更新基线');
  }
  if (rows.some((j) => !j.closed && !jobURL(j.url))) issues.push('有沟通记录缺少可核验职位链接');
  if (
    Object.values(panels)
      .flat()
      .some((r) => !jobURL(r.url))
  )
    issues.push('有访客职位链接未识别');
  return { rows, panels, count };
}

async function details(p, entry, expectedCity) {
  const { url, source, seenAt } = entry;
  await navigation(p, url);
  const loaded = await p
    .waitForFunction(
      () =>
        !!document.querySelector('.job-sec-text')?.innerText.trim() ||
        /职位已关闭|该职位已下线|职位已过期|人机验证|安全验证|验证码登录|扫码登录|访问过于频繁/.test(
          document.body.innerText.slice(0, 360),
        ),
      undefined,
      { timeout: 6500 },
    )
    .catch(() => false);
  await inspectGate(p, url);
  if (!loaded) return { url, source, seenAt, status: 'unknown' };
  const r = await p.evaluate(() => {
    const t = (s) => document.querySelector(s)?.innerText.trim() || '';
    const banner = t('.job-banner .info-primary') || t('.job-banner');
    const broker = t('.job-boss-info')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && l !== '·');
    const tags = [
      ...document.querySelectorAll(
        '.job-banner [title],.job-banner [alt],.job-boss-info [title],.job-boss-info [alt]',
      ),
    ]
      .filter((e) => e.getClientRects().length)
      .flatMap((e) => [e.getAttribute('title'), e.getAttribute('alt')])
      .filter((v) => v && v.length < 40 && /猎头|人力资源|外包|代招|驻场|经纪人/.test(v));
    const cta = [
      ...document.querySelectorAll('.job-banner a,.job-banner button,.job-banner [role=button]'),
    ].some(
      (e) =>
        e.getClientRects().length &&
        /^(继续沟通|立即沟通)$/.test(e.innerText.trim()) &&
        !e.disabled &&
        !e.classList.contains('disabled') &&
        e.getAttribute('aria-disabled') !== 'true',
    );
    const profile = t('.sider-company').split('\n').filter(Boolean);
    return {
      banner,
      cta,
      title: t('h1'),
      salary: t('.salary'),
      desc: t('.job-sec-text'),
      skills: t('.job-keyword-list'),
      tags,
      publisher: broker.length >= 3 ? broker.at(-2) : '',
      role: broker.at(-1),
      company: t('.sider-company .company-info'),
      sector: profile.includes('人力资源服务') ? '人力资源服务' : '',
      address: t('.location-address'),
    };
  });
  if (stopped.test(r.banner)) return { url, source, seenAt, status: 'closed' };
  const status =
    r.cta && r.title && r.desc && /^(招聘中|最新|急招|急聘|热招)/.test(r.banner) ? 'open' : 'unknown';
  const info =
    r.banner
      .split('\n')
      .find((l) => /\s(?:\d+[-–]\d+年|\d+年(?:以内|以上)|经验不限|应届生|在校生)/.test(l)) || '';
  const place = info.split(/\s+/)[0];
  let city = place;
  if (/^客户公司/.test(place)) city = place.endsWith(expectedCity) ? expectedCity : '';
  if (!city && r.address) city = r.address;
  const requirements = info.split(/\s+/).slice(1).join(' ');
  return {
    ...r,
    url,
    source,
    seenAt,
    status,
    city,
    requirements,
    headhunter: /客户公司：|客户公司:/.test(r.banner),
  };
}

export async function collect(p, plan) {
  const issues = [];
  if (!plan.account) throw new Interrupted('请先完成本地账号绑定');
  const messages = await inbox(p, plan.account, issues, plan.salt);
  const { rows, panels, count } = await history(p, plan.account, plan.cfg, issues, plan.salt);
  const at = new Date().toISOString();
  const selection = selectLinks(rows, panels, plan.tracked, at, plan.cfg, plan.queue);
  const jobs = selection.closed.map((x) => ({ url: x.url, status: 'closed' }));
  if (selection.deferred.length)
    issues.push('达到本轮职位核验上限，另有 ' + selection.deferred.length + ' 条暂未核实');
  for (const row of selection.active) {
    const job = await details(p, row, plan.cfg.city);
    jobs.push(job);
    if (job.status === 'unknown' && !issues.includes('部分职位状态未核实'))
      issues.push('部分职位状态未核实');
  }
  if (
    selection.active.length &&
    jobs.filter((j) => j.status === 'unknown').length === selection.active.length
  )
    throw new Interrupted('职位详情均不可用，未更新基线');
  return {
    jobs,
    messages,
    at: new Date().toISOString(),
    issues,
    queue: selection.deferred.map((j) => j.url),
    skipped: selection.excluded,
    coverage: {
      pages: count,
      checked: selection.active.length,
      visits: panels['简历访客']?.length ?? null,
      interest: panels['招聘方感兴趣']?.length ?? null,
    },
  };
}
