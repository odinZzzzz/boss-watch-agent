import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { advance } from './watchlist.mjs';
import { render } from './view.mjs';

export async function json(file, optional = false) {
  try {
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (e) {
    if (optional && e.code === 'ENOENT') return null;
    throw e;
  }
}
export async function atomic(file, value) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  await writeFile(tmp, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', {
    mode: 0o600,
    flag: 'wx',
  });
  await rename(tmp, file);
}
export async function prior(dir, account) {
  const old = await json(join(dir, 'state.json'), true);
  if (
    old &&
    (old.version !== 1 ||
      old.account !== account ||
      !Array.isArray(old.baseline?.candidates) ||
      !Array.isArray(old.tracked))
  )
    throw Error('历史档案与当前配置不一致，请核对绑定。');
  return old;
}
export async function commit(dir, account, old, observations, cfg) {
  if (!/^[a-f0-9]{64}$/.test(account) || (old && old.account !== account))
    throw Error('账号不一致，已保留上轮数据。');
  if (
    !Array.isArray(observations?.jobs) ||
    !Array.isArray(observations?.messages) ||
    !Number.isFinite(Date.parse(observations.at))
  )
    throw Error('巡检数据无效');
  const state = advance(old, observations, cfg);
  state.account = account;
  const r = state.report;
  // Each point stores counts only, not conversation history or previous position details.
  state.trend = [
    ...(old?.trend || []),
    {
      at: r.at,
      candidates: r.candidates.length,
      added: r.changes.added.length,
      changed: r.changes.changed.length,
      removed: r.changes.removed,
      notices: r.changes.messages.length,
      partial: !!r.issues.length,
    },
  ].slice(-30);
  await mkdir(dir, { recursive: true });
  const html = render(r, state.trend);
  await atomic(join(dir, 'latest.html'), html);
  await atomic(join(dir, 'state.json'), state);
  return state;
}
