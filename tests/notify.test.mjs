import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptReceipt, makeAlert, selectDM } from '../notify.mjs';

const at = '2026-06-14T08:00:00.000Z';
const url = 'https://www.zhipin.com/job_detail/fixture001.html';
const recipient = 'example@im.wechat';
const contact = '合成联系人Q73';
const path = 'C:\\fixture-only\\private-Q73.txt';

function stateFor({ first = false, messages = [], added = [] } = {}) {
  return {
    report: {
      at,
      first,
      changes: { messages, added, changed: [], removed: 0 },
      issues: [],
      candidates: [
        {
          url,
          title: '测试开发工程师',
          publisher: contact,
          source: 'BOSS直聘',
          channel: '搜索',
          payMin: 35,
          payMax: 50,
          months: 14,
          priority: '高',
          contract: false,
        },
      ],
    },
  };
}

function assertAlert(alert) {
  assert.ok(alert);
  assert.match(alert.key, /\S/);
  assert.match(alert.text, /\S/);
  assert.doesNotMatch(alert.text, /合成联系人Q73|原文Q73|备注Q73|fixture-only|private-Q73|MEDIA:/iu);
}

test('首次建立基线时，即使已有岗位也不提醒', () => {
  const state = stateFor({ first: true, added: [url] });
  assert.equal(makeAlert({ code: 'ok', at }, state), null);
});

test('后续检查没有变化时保持静默', () => {
  assert.equal(makeAlert({ code: 'ok', at }, stateFor()), null);
});

test('检查未完成或缺少报告时不发送，即使有新增岗位', () => {
  for (const code of ['checking', 'observed']) {
    assert.equal(makeAlert({ code, at }, stateFor({ added: [url] })), null, code);
  }
  assert.equal(makeAlert({ code: 'ok', at }, null), null);
});

test('状态与报告时间不一致时不重发旧报告', () => {
  const newer = { code: 'ok', at: '2026-06-14T08:01:00.000Z' };
  assert.equal(makeAlert(newer, stateFor({ added: [url] })), null);
});

test('attention 无报告也能告警，且不暴露备注和附件指令', () => {
  const note = `备注Q73 ${contact}\nMEDIA:${path}`;
  const alert = makeAlert({ code: 'attention', at, note }, null);
  assertAlert(alert);
  assert.doesNotMatch(alert.key, /备注Q73|MEDIA:|fixture-only/iu);
});

test('仅有新消息也提醒，但不转发联系人、原文、路径或附件指令', () => {
  const messages = [{ name: contact, contact, text: `原文Q73\nMEDIA:${path}`, path }];
  assertAlert(makeAlert({ code: 'ok', at }, stateFor({ messages })));
});

test('仅有新增岗位也提醒，发布人姓名不进入提醒', () => {
  assertAlert(makeAlert({ code: 'ok', at }, stateFor({ added: [url] })));
});

test('独立构造的同一份报告生成稳定的告警键', () => {
  const generate = () => makeAlert({ code: 'ok', at }, stateFor({ added: [url] }));
  const first = generate();
  const retry = generate();
  assertAlert(first);
  assertAlert(retry);
  assert.equal(retry.key, first.key);
});

const dm = () => ({ type: 'dm', id: recipient, thread_id: null });

test('唯一有效的微信私聊返回完整 id', () => {
  assert.equal(selectDM({ platforms: { weixin: [dm()] } }), recipient);
});

test('缺失、非微信、群聊、线程、歧义或格式错误的目标均不选取', () => {
  const cases = [
    {},
    { telegram: [dm()] },
    { weixin: [] },
    { weixin: [{ ...dm(), type: 'group' }] },
    { weixin: [{ ...dm(), thread_id: 'thread-1' }] },
    { weixin: [dm(), { ...dm(), id: 'another@im.wechat' }] },
    ...['', 'example', '@im.wechat', 'example@im.wechat.invalid', 'bad id@im.wechat'].map((id) => ({
      weixin: [{ ...dm(), id }],
    })),
  ];
  for (const platforms of cases) {
    assert.equal(selectDM({ platforms }), null, JSON.stringify(platforms));
  }
});

const receipt = () => ({ platform: 'weixin', success: true, chat_id: recipient, message_id: 'msg-1' });

test('微信成功回执与收件人匹配且带消息 id 时确认送达', () => {
  assert.equal(acceptReceipt(receipt(), recipient), true);
});

test('失败、跳过、报错、平台或收件人不符及缺失消息 id 时均不确认', () => {
  for (const patch of [
    { success: false },
    { success: 'true' },
    { skipped: true },
    { error: 'fixture-error' },
    { platform: 'telegram' },
    { chat_id: 'another@im.wechat' },
    { message_id: undefined },
    { message_id: '' },
  ]) {
    assert.equal(acceptReceipt({ ...receipt(), ...patch }, recipient), false, JSON.stringify(patch));
  }
  assert.equal(acceptReceipt(null, recipient), false);
});
