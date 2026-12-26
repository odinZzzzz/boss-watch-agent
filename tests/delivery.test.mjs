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
test('JSON 错误回执不等于明确拒绝，通道超时不允许手动补发', async (t) => {
  const x = await sandbox(t);
  await configure(x.dir, x.mock, account);
  const cli = hermesClient('C:\\fixture\\hermes.exe', (_path, args) => {
    if (args.includes('--list'))
      return { status: 0, payload: { platforms: { weixin: [{ type: 'dm', id: recipient }] } } };
    x.calls.push(1);
    return { status: 1, payload: { error: 'transport timed out while waiting for delivery receipt' } };
  });
  assert.equal(await deliver(x.dir, () => cli), 'unknown');
  await x.set('delivery.local', { ...(await x.log()), at: '2023-01-01T00:00:00Z' });
  assert.equal(await deliver(x.dir, () => cli), 'uncertain');
  assert.equal(await deliver(x.dir, () => cli, { retry: true }), 'retry_blocked');
  assert.equal(x.calls.length, 1);
});
test('不确定回执优先于限流或会话失效的错误提示', () => {
  const exe = 'C:\\fixture\\hermes.exe';
  const cases = [
    { status: 1, payload: { error: 'context token lookup timed out' } },
    { status: 1, payload: { error: 'transport timeout; possibly rate limited' } },
    { status: 0, payload: { success: true, error: 'rate limited' } },
    { status: 1, payload: { error: 'unrecognized failure' } },
    { status: 1, payload: { error: 'request deadline expired' } },
    { status: 1, payload: { error: 'context token lookup failed' } },
    { status: 1, payload: { error: 'ECONNRESET while checking rate limit' } },
    { status: 1, payload: { error: 'not rate limited' } },
    { status: 1, payload: { error: 'generic -14 failure' } },
    { status: 1, payload: { error: 'context token expired? not sure' } },
    { status: 0, payload: { error: 'context token expired' } },
  ];
  for (const response of cases)
    assert.equal(hermesClient(exe, () => response).send(recipient, '本地模拟'), 'unknown');
  assert.equal(
    hermesClient(exe, () => ({ status: 1, payload: { error: 'context token expired' } }))
      .send(recipient, '本地模拟'),
    'fresh_chat_needed',
  );
});
test('旧版 rejected、限流和会话失效分类未核实，均不可补发', async (t) => {
  const x = await sandbox(t);
  await configure(x.dir, x.mock, account);
  for (const result of ['rejected', 'rate_limited', 'fresh_chat_needed']) {
    await x.set('delivery.local', {
      version: 1,
      key: makeAlert(attention, null).key,
      type: 'attention',
      at: '2023-01-01T00:00:00Z',
      result,
    });
    assert.equal(await deliver(x.dir, x.client, { retry: true }), 'retry_blocked', result);
  }
  assert.equal(x.calls.length, 0);
});
for (const [error, outcome] of [
  ['Weixin send failed: rate limited; cooldown active for 30.0s', 'rate_limited'],
  ['context token expired', 'fresh_chat_needed'],
]) {
  test('本版本确认失败、冷却后仅允许一次显式补发：' + outcome, async (t) => {
    const x = await sandbox(t);
    await configure(x.dir, x.mock, account);
    const cli = hermesClient('C:\\fixture\\hermes.exe', (_path, args) => {
      if (args.includes('--list'))
        return { status: 0, payload: { platforms: { weixin: [{ type: 'dm', id: recipient }] } } };
      x.calls.push(1);
      return { status: 1, payload: { error } };
    });
    const client = () => cli;
    assert.equal(await deliver(x.dir, client), outcome);
    assert.equal((await x.log()).retryClassVersion, 2);
    assert.equal(await deliver(x.dir, client, { retry: true }), 'cooldown');
    await x.set('delivery.local', { ...(await x.log()), at: '2023-01-01T00:00:00Z' });
    assert.equal(await deliver(x.dir, client), 'uncertain');
    assert.equal(await deliver(x.dir, client, { retry: true }), outcome);
    await x.set('delivery.local', { ...(await x.log()), at: '2023-01-01T00:00:00Z' });
    assert.equal(await deliver(x.dir, client, { retry: true }), 'retry_blocked');
    assert.equal(x.calls.length, 2);
  });
}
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
