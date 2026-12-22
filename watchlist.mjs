import { jobURL, excluded, clean, screen, compare, defaults } from './core.mjs';

export function selectLinks(history, panels, tracked, previousAt, cfg = defaults, queue = []) {
  const merged = new Map();
  const append = (raw, source, closed, seenAt, company = '') => {
    const url = jobURL(raw);
    if (!url) return;
    const known = merged.get(url);
    if (known) {
      known.closed ||= !!closed;
      known.blocked ||= excluded(company, cfg);
      return;
    }
    merged.set(url, { url, source, seenAt, closed: !!closed, blocked: excluded(company, cfg) });
  };
  for (const r of history) append(r.url, '历史沟通', r.closed, previousAt, r.company);
  for (const key of ['招聘方感兴趣', '简历访客'])
    for (const r of panels[key] || []) append(r.url, key, false, previousAt, r.company);
  for (const item of tracked || []) {
    const age = Date.parse(previousAt) - Date.parse(item.seenAt);
    if (age >= 0 && age <= cfg.maxCarryDays * 86400000) append(item.url, '上轮跟踪', false, item.seenAt);
  }
  const all = [...merged.values()];
  const order = new Map(queue.map((url, i) => [url, i]));
  const active = all
    .filter((x) => !x.closed && !x.blocked)
    .sort((a, b) => (order.get(a.url) ?? Infinity) - (order.get(b.url) ?? Infinity));
  return {
    active: active.slice(0, cfg.maxChecks),
    deferred: active.slice(cfg.maxChecks),
    closed: all.filter((x) => x.closed),
    excluded: all.filter((x) => x.blocked && !x.closed).length,
  };
}

// A missing page is not evidence of a closed job. Preserve comparison baselines
// separately from the currently verified positions rendered in the report.
export function advance(previous, input, cfg = defaults) {
  const now = screen(input, cfg);
  const delta = compare(previous?.baseline, now);
  const first = !previous;
  const seen = new Set([...(previous?.baseline?.seen || []), ...now.messages.map((x) => x.id)]);
  const keep = new Map();
  for (const j of input.jobs) {
    const url = jobURL(j.url);
    if (!url || !['open', 'unknown'].includes(j.status)) continue;
    if (now.candidates.some((x) => x.url === url) || now.pending.some((x) => x.url === url)) {
      keep.set(url, { url, seenAt: j.seenAt || now.at });
    }
  }
  if (now.issues.length) {
    for (const x of previous?.tracked || []) {
      if (keep.has(x.url) || now.ignored.some((r) => r.url === x.url)) continue;
      if (Date.parse(now.at) - Date.parse(x.seenAt) <= cfg.maxCarryDays * 86400000) keep.set(x.url, x);
    }
  }
  const uncertain = (previous?.baseline?.candidates || []).filter(
    (c) => keep.has(c.url) && delta.unverified.some((r) => r.url === c.url),
  );
  const baseline = {
    seen: [...seen].slice(-500),
    messages: now.messages,
    candidates: [...now.candidates, ...uncertain],
  };
  const tracked = [...keep.values()].slice(0, 100);
  const counts = {};
  for (const item of now.ignored) counts[item.reason] = (counts[item.reason] || 0) + 1;
  if (input.skipped) counts['排除用工'] = (counts['排除用工'] || 0) + input.skipped;
  const changes = {
    added: first ? [] : delta.added.map((x) => x.url),
    changed: delta.changed.map(({ url, fields, previousPay }) => ({ url, fields, previousPay })),
    removed: delta.removed.length,
    messages: first ? delta.newMessages.filter((m) => m.unread) : delta.newMessages,
  };
  const report = {
    at: now.at,
    first,
    changes,
    issues: now.issues,
    counts: now.counts,
    candidates: now.candidates,
    skipped: counts,
    pending: now.pending.length,
    coverage: input.coverage || {},
    city: cfg.city,
    floor: cfg.floorK,
    target: cfg.targetK,
  };
  return {
    version: 1,
    baseline,
    tracked,
    queue: (input.queue || []).map(jobURL).filter(Boolean).slice(0, 400),
    report,
  };
}

export function messageLines(report, changesOnly = false, includeDetails = false) {
  const { changes: d, issues, candidates, counts: c, first } = report;
  const any = d.added.length + d.changed.length + d.removed + d.messages.length;
  if (changesOnly && !first && !any && !issues.length) return [];
  const head = first
    ? '已建基线'
    : `新增 ${d.added.length} · 变化 ${d.changed.length} · 移出 ${d.removed}`;
  const lines = [
    `BOSS｜${stamp(report.at)}｜${issues.length ? '部分核验' : '核验完成'}｜${head}`,
    `符合条件 ${candidates.length} 个（均待确认直签）｜新来信提醒 ${d.messages.length}｜可见会话 ${c.inbox}，未读 ${c.unread}，新招呼栏 ${c.greetings}`,
  ];
  if (!includeDetails) return lines;
  for (const m of d.messages.slice(0, 6))
    lines.push(
      `消息｜${clean(m.company)} · ${m.when} · ${m.link ? '卡片已关联' : '仅列表信号，需核实岗位'}`,
    );
  const highlight = candidates.filter(
    (j) => d.added.includes(j.url) || d.changed.some((c) => c.url === j.url),
  );
  const show = first
    ? candidates
    : changesOnly
      ? highlight
      : [...highlight, ...candidates.filter((j) => !highlight.includes(j))];
  for (const j of show.slice(0, 6))
    lines.push(
      `${j.priority}｜${j.channel} · ${j.publisher} · ${j.title} · ${j.salary} · ${j.source}\n${j.url}`,
    );
  for (const issue of issues.slice(0, 6)) lines.push('注意｜' + issue);
  return lines;
}

export const stamp = (iso) =>
  new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
