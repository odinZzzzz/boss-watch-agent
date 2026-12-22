import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectGate, accountKey, Interrupted } from '../browser.mjs';
import { digest, defaults } from '../core.mjs';
import { advance, selectLinks, messageLines } from '../watchlist.mjs';
import { render } from '../view.mjs';

test('首轮存量已读招呼不冒充刚收到的消息，新未读单列', () => {
  const old = { company: '虚构公司甲', id: digest('a'), greeting: true, unread: false };
  const fresh = { company: '虚构公司甲', id: digest('b'), greeting: true, unread: true };
  const current = advance(null, { jobs: [], messages: [old, fresh] });
  assert.deepEqual(
    current.report.changes.messages.map((m) => m.id),
    [fresh.id],
  );
  assert.deepEqual(messageLines(advance(current, { jobs: [], messages: [fresh] }).report, true), []);
  assert.match(render(current.report, [], true), /离线回放/);
});
test('同链接任一来源命中排除规则即跳过', () => {
  const url = 'https://www.zhipin.com/job_detail/sample.html';
  const links = selectLinks(
    [{ url, company: '示例' }],
    { 简历访客: [{ url, company: '虚构公司乙' }] },
    [],
    new Date().toISOString(),
    { ...defaults, excludeCompanies: ['虚构公司乙'] },
  );
  assert.equal(links.active.length, 0);
  assert.equal(links.excluded, 1);
});
test('显示名延迟呈现后才验收，同名聊天文本不能替代账号区', async () => {
  const expected = 'https://www.zhipin.com/web/geek/chat';
  const saved = globalThis.document,
    loc = globalThis.location,
    css = globalThis.getComputedStyle;
  const nav = {
    getClientRects: () => [{}],
    innerText: '消息\n简历\n示例账号',
    querySelector: () => null,
  };
  const link = {
    origin: 'https://www.zhipin.com',
    pathname: '/web/geek/recommend',
    innerText: '示例账号\n个人中心',
    getClientRects: () => [{}],
    closest: () => null,
  };
  globalThis.location = new URL(expected);
  globalThis.getComputedStyle = () => ({ visibility: 'visible' });
  globalThis.document = {
    body: { innerText: '消息列表里也有示例账号' },
    links: [],
    querySelector: () => nav,
    querySelectorAll: (q) => (q.includes('user-nav') ? [nav] : []),
  };
  try {
    const mock = {
      async waitForFunction(fn) {
        assert.ok(!fn());
        document.links = [link];
        assert.ok(fn());
        return true;
      },
      async evaluate(fn) {
        return fn();
      },
    };
    await inspectGate(mock, expected, accountKey('示例账号'));
    link.innerText = nav.innerText = '另一用户';
    mock.waitForFunction = async (fn) => fn();
    await assert.rejects(() => inspectGate(mock, expected, accountKey('示例账号')), Interrupted);
    nav.innerText = '消息\n简历';
    document.links = [];
    await assert.rejects(() => inspectGate(mock, expected, accountKey('示例账号')), Interrupted);
  } finally {
    globalThis.document = saved;
    globalThis.location = loc;
    globalThis.getComputedStyle = css;
  }
});
