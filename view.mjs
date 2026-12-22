import { jobURL } from './core.mjs';
import { stamp } from './watchlist.mjs';

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const roleLink = (url, text) =>
  jobURL(url)
    ? `<a target="_blank" rel="noopener noreferrer" href="${esc(jobURL(url))}">${esc(text)} ↗</a>`
    : esc(text);
const money = (n, m) => `${n}–${m}K`;
function card(j, d, link) {
  const change = d.changed.find((r) => r.url === j.url);
  const notice = d.added.includes(j.url)
    ? '新增'
    : change?.fields.includes('salary')
      ? '原 ' + change.previousPay
      : change
        ? '信息变化'
        : '';
  return `<article><div class="group"><span>${esc(j.source)}</span><span>${esc(j.priority)}</span>${notice ? `<em>${esc(notice)}</em>` : ''}</div>
  <div class="job"><h3>${link(j.url, j.title)}</h3><strong>${esc(j.salary)}</strong></div>
  <p class="pub">${esc(j.publisher)}　·　${esc(j.channel)}　·　${esc(j.fit)}</p>
  <p>${esc(j.address || j.city + ' · 地址待问')}　${esc(j.requirements)}</p>
  <p>${j.tags.map((t) => `<code>${esc(t)}</code>`).join(' ')}</p>
  <details><summary>直签待确认 · 查看口语问法</summary><p>${esc(j.ask)}</p><small>确认直签后再问</small><p>${esc(j.follow)}</p></details></article>`;
}
export function render(r, trend = [], replay = false) {
  const d = r.changes,
    cs = r.candidates;
  const link = replay ? (_url, label) => esc(label) : roleLink;
  const nav = replay
    ? ''
    : '<nav><a href="https://www.zhipin.com/web/geek/chat" rel="noopener noreferrer" target="_blank">打开 BOSS 消息 ↗</a></nav>';
  const col = (key, label) => {
    const rows = cs.filter((j) => j.channel === key);
    return `<section><h2>${label} <b>${rows.length}</b></h2>${rows.map((j) => card(j, d, link)).join('') || '<div class="empty">本轮没有符合条件的岗位</div>'}</section>`;
  };
  const stats = [
    [replay ? '虚构样本 · 直签待问' : '已核在招 · 直签待问', cs.length],
    ['新增职位', d.added.length],
    ['职位变化', d.changed.length],
    ['来信提醒', d.messages.length],
  ];
  const warnings =
    (replay ? '<aside>离线回放 · 本页为虚构示例，未访问招聘网站或发送任何消息。</aside>' : '') +
    (r.issues.length
      ? `<aside>本轮仅部分核实：${r.issues.map(esc).join('；')}。不可见的记录不按关闭处理。</aside>`
      : '');
  const messages = d.messages.length
    ? `<section class="sheet"><h2>来信提醒</h2>${d.messages.map((m) => `<p><strong>${esc(m.company)}</strong> · ${esc(m.when)} · ${m.greeting ? '新招呼栏' : '未读'} · ${m.link ? link(m.link, '关联岗位') : m.possible ? link(m.possible, '同公司职位，关联待核') : '仅会话提示，未计入岗位'}</p>`).join('')}</section>`
    : '';
  const track =
    trend.length > 1
      ? `<details class="sheet"><summary>近 ${trend.length} 次核查</summary><table><thead><tr><th>北京时间</th><th>候选</th><th>新增</th><th>变化</th><th>移出</th><th>来信</th></tr></thead><tbody>${[
          ...trend,
        ]
          .reverse()
          .map(
            (t) =>
              `<tr>${[stamp(t.at) + (t.partial ? ' · 部分' : ''), t.candidates, t.added, t.changed, t.removed, t.notices].map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`,
          )
          .join('')}</tbody></table></details>`
      : '';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><title>BOSS 求职助手 · ${esc(stamp(r.at))}</title><style>
  *{box-sizing:border-box}body{margin:0;background:#f2f6f6;color:#153444;font:15px/1.55 'Microsoft YaHei',system-ui,sans-serif}main{width:min(1120px,94%);margin:32px auto}header{background:#11364a;padding:27px 32px;color:white;border-radius:20px}header small{color:#a6ece0;letter-spacing:1px}h1{margin:8px 0 0;font-size:clamp(22px,4vw,34px)}header p{margin:6px 0 0;color:#d4e8ef}nav{float:right}nav a{color:#afe9df}a{color:#07596e;text-decoration:none}a:hover{text-decoration:underline}.stats,.cols{display:grid;gap:16px;margin:16px 0}.stats{grid-template-columns:repeat(4,1fr)}.cols{grid-template-columns:repeat(2,minmax(0,1fr));gap:22px}.stats div,article,.sheet,.empty{background:#fff;border:1px solid #d7e5e7;border-radius:14px;padding:17px 21px}.stats strong{display:block;font-size:29px;color:#007563}.stats div,small,footer{color:#526b79}h2{font-size:18px;margin:12px 0}b,span,em,code{font:inherit;font-size:13px;padding:3px 9px;border-radius:6px;display:inline-block;background:#e9f0f4;color:#3b5969}b,.group span:nth-child(2),code{background:#ddf5ee;color:#076554}em,aside{background:#fff0d9;color:#895018}aside{padding:12px 18px;border-radius:9px}article{margin-bottom:13px;break-inside:avoid}.group,.job{display:flex;gap:7px;flex-wrap:wrap;align-items:center}.job{justify-content:space-between;margin:11px 0 4px}.job strong{color:#046856;font-size:18px}.job h3{font-size:17px;margin:0;overflow-wrap:anywhere}.pub{font-weight:600}p{margin:6px 0}details{border-top:1px solid #e2ebec;padding-top:10px;margin-top:12px}summary{cursor:pointer;color:#146078;font-weight:600}.sheet{margin-top:14px;overflow:auto}.sheet h2{margin-top:0}table{width:100%;text-align:left;border-collapse:collapse;margin-top:10px}th,td{padding:6px;border-bottom:1px solid #e1e9ed;white-space:nowrap}footer{font-size:13px;margin:16px 2px}.empty{color:#536f79}@media(max-width:730px){.cols{grid-template-columns:1fr;gap:0}.stats{grid-template-columns:1fr 1fr;gap:8px}.stats div{padding:11px 12px;font-size:13px}nav{float:none}header{padding:20px}main{margin-top:10px}}
  </style></head><body><main><header>${nav}<small>求职助手　/　${esc(stamp(r.at))} 北京时间</small><h1>${esc(r.city)} · ${esc(money(r.floor, r.target))} · 直签优先</h1><p>${replay ? '虚构演示，不写入在线基线。' : r.first ? '首次巡检已建立对比基线，存量岗位不计为新增。' : '只展示本次核实的开放岗位。'} 企业发布和猎头都需核对合同主体。</p></header>
  <div class="stats">${stats.map(([a, b]) => `<div>${a}<strong>${b}</strong></div>`).join('')}</div>${warnings}${messages}
  <div class="cols">${col('企业发布', '企业发布')}${col('猎头', '猎头 · 客户直签待问')}</div>
  <section class="sheet"><h2>本轮覆盖</h2><p>可见会话 ${r.counts.inbox} · 未读 ${r.counts.unread} · 新招呼栏 ${r.counts.greetings}（分类可重叠，非本轮新增数）</p>
  <p>历史沟通 ${r.coverage.pages ?? '—'} 页 · 访客 ${r.coverage.visits ?? '—'} 条 · 感兴趣 ${r.coverage.interest ?? '—'} 条 · 核验职位页 ${r.coverage.checked ?? '—'} 个 · 信息待核 ${r.pending} 个 · 移出 ${d.removed} 个</p>
  <small>外包、派遣、驻场、疑似外包及不匹配的岗位不推送。访客不等于邀约。此页是本地快照，不会自动刷新。</small></section>${track}
  <footer>仅供本人查看 · 只读列表，不主动点开对话。问法只在本地展示，不会写入或发送到 BOSS。</footer></main></body></html>`;
}
