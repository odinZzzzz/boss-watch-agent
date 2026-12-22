import { agentName } from './browser.mjs';
import { json, atomic } from './store.mjs';
import { fileURLToPath } from 'node:url';
const status = fileURLToPath(new URL('./local/status.json', import.meta.url));
const last = await json(status);
const binding = await json(fileURLToPath(new URL('./local/binding.json', import.meta.url)));
const name = agentName + ' · ' + binding.salt.slice(0, 8);
const entry = (await listTaskSpaces()).find((e) => e.name === name);
if (last.code !== 'observed' || entry?.ownership !== 'agent' || String(last.space) !== String(entry.id))
  throw Error('任务已变更，保留现场');
const task = await useTaskSpace(name);
await task.finish({ keep: [] });
await atomic(status, { at: last.at, code: 'ok' });
