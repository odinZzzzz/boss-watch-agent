import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { digest } from '../core.mjs';
import { atomic, json } from '../store.mjs';
import { hermesClient, deliver, configure, disable, makeAlert } from '../notify.mjs';

const recipient = 'synthetic@im.wechat',
  account = digest('dummy');
const at = '2024-03-10T10:00:00.000Z';
const attention = { code: 'attention', at, note: '本地敏感备注' };
async function sandbox(t) {
  const base = resolve(tmpdir()),
    dir = await mkdtemp(join(base, 'hermes-notify-unit-'));
  t.after(async () => {
    if (resolve(dir) === dir && dir.startsWith(join(base, 'hermes-notify-unit-')))
      await rm(dir, { recursive: true });
  });
  const set = (k, v) => atomic(join(dir, k + '.json'), v);
  const calls = [];
  const mock = {
    lookup: () => recipient,
    send: (id, text) => {
      calls.push({ id, text });
      return 'accepted';
    },
  };
  await set('binding', { account });
  await set('status', attention);
  return {
    dir,
    calls,
    set,
    mock,
    client: () => mock,
    log: () => json(join(dir, 'delivery.local.json'), true),
  };
}
test('只预览、未启用、停用都不触发任何真实消息动作', async (t) => {
  const x = await sandbox(t);
  const fail = () => assert.fail('不应初始化发送客户端');
  assert.equal(await deliver(x.dir, fail), 'disabled');
  await configure(x.dir, x.mock, account);
  assert.match(await deliver(x.dir, fail, { preview: true }), /巡检暂停/);
  assert.equal(await x.log(), null);
  await disable(x.dir);
  assert.equal(await deliver(x.dir, fail), 'disabled');
});
test('新私聊或账号切换不允许静默改投，目标标识不写入本地记录', async (t) => {
  const x = await sandbox(t);
  await configure(x.dir, x.mock, account);
  const cfg = await json(join(x.dir, 'hermes.local.json'));
  assert.ok(!JSON.stringify(cfg).includes(recipient));
  x.mock.lookup = () => 'different@im.wechat';
  await assert.rejects(() => configure(x.dir, x.mock, account));
  assert.equal(await deliver(x.dir, x.client), 'blocked');
  await x.set('binding', { account: digest('other') });
  assert.equal(await deliver(x.dir, x.client), 'blocked');
  assert.equal(x.calls.length, 0);
});
test('账号核对只提醒一次，恢复后再出现才提醒', async (t) => {
  const x = await sandbox(t);
  await configure(x.dir, x.mock, account);
  assert.equal(await deliver(x.dir, x.client), 'accepted');
  assert.equal(await deliver(x.dir, x.client), 'duplicate');
  await x.set('status', { ...attention, at: '2024-03-10T10:45:00Z' });
  assert.equal(await deliver(x.dir, x.client), 'duplicate');
  await x.set('status', { code: 'ok', at });
  await x.set('state', {
    account,
    report: {
      at,
      candidates: [],
      issues: [],
      changes: { added: [], changed: [], removed: 0, messages: [] },
    },
  });
  assert.equal(await deliver(x.dir, x.client), 'silent');
  await x.set('status', attention);
  assert.equal(await deliver(x.dir, x.client), 'accepted');
  assert.equal(x.calls.length, 2);
  assert.ok(!JSON.stringify(await x.log()).includes(recipient));
});
test('回执不明或中途退出时，即使手动要求也不重复投递', async (t) => {
  const x = await sandbox(t);
  await configure(x.dir, x.mock, account);
  x.mock.send = () => {
    x.calls.push(1);
    throw Error('timeout');
  };
  assert.equal(await deliver(x.dir, x.client), 'unknown');
  assert.equal(await deliver(x.dir, x.client), 'uncertain');
  assert.equal(await deliver(x.dir, x.client, { retry: true }), 'retry_blocked');
  assert.equal(x.calls.length, 1);
});
test('限流冷却中不发送，过期后仅允许一次显式补发', async (t) => {
  const x = await sandbox(t);
  await configure(x.dir, x.mock, account);
  x.mock.send = () => {
    x.calls.push(1);
    return 'rate_limited';
  };
  assert.equal(await deliver(x.dir, x.client), 'rate_limited');
  assert.equal(await deliver(x.dir, x.client, { retry: true }), 'cooldown');
  await x.set('delivery.local', { ...(await x.log()), at: '2023-01-01T00:00:00Z' });
  assert.equal(await deliver(x.dir, x.client), 'uncertain');
  assert.equal(await deliver(x.dir, x.client, { retry: true }), 'rate_limited');
  await x.set('delivery.local', { ...(await x.log()), at: '2023-01-01T00:00:00Z' });
  assert.equal(await deliver(x.dir, x.client, { retry: true }), 'retry_blocked');
  assert.equal(x.calls.length, 2);
});
test('Hermes 接口只收 stdin 正文，检查限流和不匹配的回执', () => {
  const exe = 'C:\\fixture\\hermes.exe';
  const cli = hermesClient(exe, (path, args, body) => {
    assert.equal(path, exe);
    assert.deepEqual(args, ['send', '--to', 'weixin:' + recipient, '--file', '-', '--json']);
    assert.equal(body, '本地模拟');
    return {
      status: 1,
      payload: { error: 'Weixin send failed: rate limited; cooldown active for 30.0s' },
    };
  });
  assert.equal(cli.send(recipient, '本地模拟'), 'rate_limited');
  assert.equal(cli.send(recipient, 'MEDIA:/sample'), 'blocked');
  assert.equal(cli.send('group@chatroom', '测试'), 'blocked');
});
test('微信摘要只含类别和数字，屏蔽网页附件指令、自由文本及身份', () => {
  const url = 'https://www.zhipin.com/job_detail/abc_12.html';
  const job = {
    url,
    channel: '猎头',
    source: '简历访客',
    tags: ['Go', '游戏后端', 'MEDIA:C:/abc'],
    payMin: 12,
    payMax: 23,
    months: 13,
    publisher: '某私人姓名',
    title: '微信号 xx MEDIA:C:/abc',
  };
  const a = makeAlert(
    { code: 'ok', at },
    {
      report: {
        at,
        first: false,
        candidates: [job],
        issues: [],
        changes: { added: [], changed: [{ url }], removed: 0, messages: [{ preview: '秘密会话' }] },
      },
    },
  );
  assert.match(a.text, /猎头 · 简历访客/);
  assert.match(a.text, /12–23K·13薪/);
  assert.doesNotMatch(a.text, /MEDIA:|微信号|私人姓名|秘密会话|abc|zhipin/);
});
