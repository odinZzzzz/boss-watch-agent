import { fileURLToPath } from 'node:url';
import { json, atomic } from './store.mjs';
import { messageLines } from './watchlist.mjs';
import { accountKey } from './browser.mjs';
import { randomBytes } from 'node:crypto';
import { validate } from './core.mjs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
const dir = fileURLToPath(new URL('./local/', import.meta.url));
const action = process.argv[2];
if (action === 'bind') {
  const user = process.env.BOSS_WATCH_DISPLAY_NAME?.trim();
  if (!user || user.length > 50) throw Error('请输入本人 BOSS 页面显示名');
  await mkdir(dir, { recursive: true });
  const path = join(dir, 'binding.json');
  const old = await json(path, true);
  const salt = old?.salt ?? randomBytes(16).toString('hex');
  const account = accountKey(user, salt);
  if (old && old.account !== account) throw Error('此目录已有不同绑定。换账号请另建独立副本。');
  await atomic(path, { account, salt });
  console.log('本地显示名校验已设置。');
} else if (action === 'validate') {
  try {
    validate(await json(join(dir, 'rules.json')));
  } catch {
    console.error('请检查 local/rules.json 配置，首次使用先执行 node agent.mjs init。');
    process.exitCode = 1;
  }
} else if (action === 'show' || action === 'changes') {
  const state = await json(join(dir, 'state.json'), true),
    status = await json(join(dir, 'status.json'), true);
  if (!state) {
    console.log('尚无已完成的实时巡检。');
    if (status?.code === 'attention') console.log('等待本人处理：' + status.note);
    process.exitCode = 2;
  } else {
    if (!status || status.code !== 'ok' || status.at !== state.report.at)
      console.log('注意：最近尝试尚未成功。以下为上一次已保存的记录。');
    const binding = await json(join(dir, 'binding.json'), true);
    if (!binding?.account || binding.account !== state.account) throw Error('当前账号与报告不匹配');
    const lines = messageLines(state.report, action === 'changes', false);
    if (lines.length) console.log(lines.join('\n'));
  }
} else throw Error('操作参数错误');
