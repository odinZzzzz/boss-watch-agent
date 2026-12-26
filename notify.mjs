import { digest, jobURL } from './core.mjs';
import { stamp } from './watchlist.mjs';
import { atomic, json } from './store.mjs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const wxid = /^[A-Za-z0-9_.+-]{1,128}@im\.wechat$/;
const hash = /^[a-f0-9]{64}$/;
const validID = (id) => typeof id === 'string' && wxid.test(id);
export function selectDM(directory) {
  const entries = directory?.platforms?.weixin;
  if (!Array.isArray(entries)) return null;
  const dms = entries.filter((x) => x?.type === 'dm');
  if (dms.length !== 1) return null;
  const [target] = dms;
  return validID(target.id) && !target.thread_id ? target.id : null;
}
export function acceptReceipt(payload, recipient) {
  return !!(
    validID(recipient) &&
    payload?.success === true &&
    !payload.error &&
    !payload.skipped &&
    payload.platform === 'weixin' &&
    payload.chat_id === recipient &&
    typeof payload.message_id === 'string' &&
    payload.message_id.trim()
  );
}
// No free-form website text goes to Hermes. It interprets certain strings as attachments.
const directions = ['Go', '游戏后端', '架构', '云平台', 'AI 工程', '平台研发', 'C++', 'Python', 'Rust'];
function label(j) {
  const tags = directions.filter((t) => Array.isArray(j.tags) && j.tags.includes(t)).slice(0, 3);
  return tags.length ? tags.join(' / ') : '职位详情见本地看板';
}
function pay(j) {
  if (
    !Number.isFinite(j.payMin) ||
    !Number.isFinite(j.payMax) ||
    j.payMin <= 0 ||
    j.payMax < j.payMin ||
    j.payMax > 1000
  )
    return '';
  return (
    `${j.payMin}–${j.payMax}K` +
    (Number.isInteger(j.months) && j.months > 0 && j.months <= 36 ? `·${j.months}薪` : '')
  );
}
export function makeAlert(status, state) {
  if (!Number.isFinite(Date.parse(status?.at))) return null;
  const time = stamp(status.at);
  if (status.code === 'attention') {
    return {
      key: digest('attention|' + status.at),
      type: 'attention',
      text: `BOSS Watch｜${time} 巡检暂停。请在电脑上核对求职账号及页面提示，确认后选 2 继续，或在原对话回复“继续”。`,
    };
  }
  const r = state?.report,
    d = r?.changes;
  if (
    status.code !== 'ok' ||
    !r ||
    r.at !== status.at ||
    !d ||
    ![r.candidates, r.issues, d.added, d.changed, d.messages].every(Array.isArray)
  )
    return null;
  const seen = new Set();
  const rows = r.candidates.filter((j) => {
    const u = jobURL(j.url);
    if (!u || seen.has(u)) return false;
    seen.add(u);
    return true;
  });
  const additions = new Set((r.first ? [] : d.added).map(jobURL).filter(Boolean));
  const updates = new Set((r.first ? [] : d.changed).map((x) => jobURL(x.url)).filter(Boolean));
  const affected = rows.filter((j) => additions.has(jobURL(j.url)) || updates.has(jobURL(j.url)));
  const n = affected.filter((j) => additions.has(jobURL(j.url))).length;
  const changes = affected.length - n;
  const out = Number.isSafeInteger(d.removed) && d.removed > 0 && !r.first ? d.removed : 0;
  const messages = d.messages.length;
  if (!n && !changes && !messages && !out && !r.issues.length) return null;
  const lines = [
    `BOSS Watch｜${time}`,
    `新来信 ${messages} 条 · 新增 ${n} 个 · 变化 ${changes} 个 · 移出 ${out} 个`,
  ];
  if (messages) lines.push('有新的招聘消息，请到 BOSS 消息页查看。');
  if (r.issues.length) lines.push('部分页面待核对，本次不是完整结果。');
  if (affected.length) lines.push('以下是岗位线索，尚待核实直签：');
  for (const j of affected.slice(0, 3)) {
    const channel = j.channel === '猎头' ? '猎头' : j.channel === '企业发布' ? '企业发布' : '待核';
    const source = ['简历访客', '上轮跟踪', '招聘方感兴趣', '主动招呼', '历史沟通'].includes(j.source)
      ? j.source
      : '待核';
    lines.push(
      `${additions.has(jobURL(j.url)) ? '新增' : '更新'}｜${channel} · ${source}`,
      `${label(j)} ${pay(j)}`.trim(),
    );
  }
  if (affected.length > 3) lines.push(`另有 ${affected.length - 3} 个，请看本地看板。`);
  const text = lines.join('。').replaceAll('。。', '。');
  if (/MEDIA\s*[:：]|\[\[|https?:\/\//i.test(text)) throw Error('不支持的动态消息格式');
  return {
    key: digest('events|' + r.at + '|' + text),
    type: affected.length || messages || out ? 'events' : 'partial',
    text,
  };
}

// The only external sender is the locally installed Hermes CLI. No shell interpolation.
function invoke(exe, args, body) {
  const r = spawnSync(exe, args, {
    shell: false,
    windowsHide: true,
    encoding: 'utf8',
    input: body ?? '',
    timeout: 28000,
    maxBuffer: 256 * 1024,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  if (r.error || r.signal) return { status: null, payload: null };
  try {
    return { status: r.status, payload: JSON.parse(r.stdout.trim().replace(/^\uFEFF/, '')) };
  } catch {
    return { status: r.status, payload: null };
  }
}
export function hermesClient(exe, exec = invoke) {
  if (!exe || !/[\\/]hermes\.exe$/i.test(exe)) throw Error('未找到本机 Hermes CLI');
  return {
    lookup() {
      const r = exec(exe, ['send', '--list', 'weixin', '--json']);
      return r.status === 0 ? selectDM(r.payload) : null;
    },
    send(recipient, text) {
      if (!validID(recipient) || !text || text.length > 800 || /MEDIA\s*[:：]|\[\[|\x00/i.test(text))
        return 'blocked';
      const r = exec(exe, ['send', '--to', 'weixin:' + recipient, '--file', '-', '--json'], text);
      if (r.status === 0 && acceptReceipt(r.payload, recipient)) return 'accepted';
      if (r.payload?.skipped) return 'skipped';
      // A lost reply can produce an error after delivery. Only complete, known
      // failure messages from a failed command are safe to classify as retryable.
      if (Number.isInteger(r.status) && r.status !== 0 &&
          typeof r.payload?.error === 'string' && r.payload.success !== true) {
        const reason = r.payload.error.trim();
        if (/^(?:Weixin send failed: )?rate limited(?:; cooldown active for \d+(?:\.\d+)?s)?$/i.test(reason))
          return 'rate_limited';
        if (/^(?:Weixin send failed: )?context token expired$/i.test(reason))
          return 'fresh_chat_needed';
      }
      return 'unknown';
    },
  };
}
const pinOf = (id) => digest('boss-watch|weixin|' + id);
const targetFile = (dir) => join(dir, 'hermes.local.json');
const logFile = (dir) => join(dir, 'delivery.local.json');
// Old logs used broader matching. Do not infer safe retries from those records.
const retryClassVersion = 2;
const retryable = (result) => ['rate_limited', 'fresh_chat_needed'].includes(result);
export async function configure(dir, client, account) {
  if (!hash.test(account || '')) throw Error('请先绑定求职账号');
  const dest = client.lookup();
  if (!validID(dest)) throw Error('微信私聊不唯一或目标格式不符，未启用通知');
  const to = pinOf(dest),
    previous = await json(targetFile(dir), true);
  if (previous && (previous.to !== to || previous.account !== account))
    throw Error('收件人或求职账号已变更，未切换');
  await atomic(targetFile(dir), { version: 1, enabled: true, to, account });
}
export async function disable(dir) {
  const config = await json(targetFile(dir), true);
  if (config) await atomic(targetFile(dir), { ...config, enabled: false });
}
export async function deliver(dir, clientFactory, options = {}) {
  const cfg = await json(targetFile(dir), true);
  if (!cfg?.enabled) return 'disabled';
  const binding = await json(join(dir, 'binding.json'));
  if (
    cfg.version !== 1 ||
    !hash.test(cfg.to) ||
    !hash.test(cfg.account) ||
    binding.account !== cfg.account
  )
    return 'blocked';
  const status = await json(join(dir, 'status.json'), true);
  const state = status?.code === 'ok' ? await json(join(dir, 'state.json'), true) : null;
  if (
    status?.code === 'ok' &&
    (!state || state.account !== cfg.account || status.at !== state.report?.at)
  )
    return 'blocked';
  const alert = makeAlert(status, state);
  const path = logFile(dir),
    last = await json(path, true);
  if (!alert) {
    if (!options.preview && status?.code === 'ok' && ['attention', 'partial'].includes(last?.type))
      await atomic(path, { version: 1, type: 'clear', result: 'silent', at: status.at });
    return 'silent';
  }
  if (options.preview) return alert.text;
  const sameKey = last?.key === alert.key;
  const limited = last?.result === 'rate_limited';
  const retry = options.retry === true;
  if (retry) {
    if (
      !sameKey ||
      last.retryClassVersion !== retryClassVersion ||
      !retryable(last.result) ||
      last.manualRetry
    )
      return 'retry_blocked';
    if (!(Date.now() - Date.parse(last.at) >= 300000)) return 'cooldown';
  } else {
    if (limited && !(Date.now() - Date.parse(last.at) >= 300000)) return 'cooldown';
    if (sameKey || (last?.type === alert.type && alert.type !== 'events'))
      return last.result === 'accepted' ? 'duplicate' : 'uncertain';
  }
  const client = clientFactory();
  const dest = client.lookup();
  if (!validID(dest) || pinOf(dest) !== cfg.to) return 'blocked';
  const mark = {
    version: 1,
    key: alert.key,
    type: alert.type,
    at: new Date().toISOString(),
    result: 'sending',
    manualRetry: retry,
  };
  await atomic(path, mark);
  let result = 'unknown';
  try {
    const outcome = client.send(dest, alert.text);
    if (
      ['accepted', 'skipped', 'blocked', 'rate_limited', 'fresh_chat_needed'].includes(
        outcome,
      )
    )
      result = outcome;
  } catch {
    /* Never expose platform diagnostics or retry ambiguous sends. */
  }
  await atomic(path, {
    ...mark,
    result,
    ...(retryable(result) ? { retryClassVersion } : {}),
  });
  return result;
}
