import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { agentName, collect, Interrupted } from './browser.mjs';
import { validate } from './core.mjs';
import { json, prior, atomic, commit } from './store.mjs';

// One invocation, one task space and a single agent-owned page. No chat window is opened.
const local = fileURLToPath(new URL('./local/', import.meta.url));
export async function run({ resume = false } = {}) {
  const binding = await json(join(local, 'binding.json'));
  if (!/^[a-f0-9]{64}$/.test(binding?.account) || !/^[a-f0-9]{32}$/.test(binding?.salt))
    throw Error('请先配置本地显示名校验');
  const cfg = validate(await json(join(local, 'rules.json'))),
    old = await prior(local, binding.account);
  const tracked = old?.tracked || [];
  const name = agentName + ' · ' + binding.salt.slice(0, 8);
  const entry = (await listTaskSpaces()).find((e) => e.name === name);
  if (entry && (entry.ownership === 'user' || (entry.ownership === 'agentDelegatedToUser' && !resume))) {
    await atomic(join(local, 'status.json'), {
      at: new Date().toISOString(),
      code: 'attention',
      note: '浏览器在用户手中，等待手动接回。',
    });
    return;
  }
  const task = !entry
    ? await createTaskSpace(name)
    : entry.ownership === 'agentDelegatedToUser'
      ? await takeOverTaskSpace(name)
      : await useTaskSpace(name);
  const tabs = await task.tabs();
  const tab = tabs.find((e) => e.label === 'p1' && e.openedBy !== 'unknown');
  if (!tab || tabs.length !== 1) {
    await atomic(join(local, 'status.json'), {
      at: new Date().toISOString(),
      code: 'attention',
      note: '独立空间内有额外页面，已停止；请保留用户页。',
    });
    return;
  }
  if (entry && tab.url !== 'about:blank' && !tab.url.startsWith('https://www.zhipin.com/')) {
    await atomic(join(local, 'status.json'), {
      at: new Date().toISOString(),
      code: 'attention',
      note: '独立标签页用途已改变，未执行。',
    });
    return;
  }
  const page = task.page('p1');
  let observations;
  try {
    observations = await collect(page, {
      account: binding.account,
      salt: binding.salt,
      cfg,
      tracked,
      queue: old?.queue || [],
    });
  } catch (error) {
    if (!(error instanceof Interrupted)) throw error;
    await atomic(join(local, 'status.json'), {
      at: new Date().toISOString(),
      code: 'attention',
      note: error.message,
    });
    await task.handOff();
    console.log('BOSS_WATCH_NEEDS_USER');
    return;
  }
  const state = await commit(local, binding.account, old, observations, cfg);
  await atomic(join(local, 'status.json'), {
    at: state.report.at,
    code: 'observed',
    space: task.spaceId,
  });
  console.log('BOSS_WATCH_OBSERVED');
}
