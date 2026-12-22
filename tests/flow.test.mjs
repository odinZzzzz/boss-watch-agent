import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, accountKey, Interrupted } from '../browser.mjs';
import { defaults } from '../core.mjs';
import { advance, selectLinks, messageLines } from '../watchlist.mjs';

const at = '2024-03-10T10:00:00.000Z';
const link = (n) => `https://www.zhipin.com/job_detail/demo${n}.html`;
const linkRow = (n) => ({ company: `引擎${n}`, url: link(n), closed: false });
const run = { account: accountKey('示例'), cfg: defaults, tracked: [] };

// Exercise the orchestration against fixture observations, never a real browser.
function fixture(blockDetails = false) {
  let state = '全部',
    url = '',
    page = 1;
  const actions = [];
  return {
    actions,
    async goto(u) {
      url = u;
      actions.push(['goto', u]);
    },
    async snapshot() {
      return '全部 未读 新招呼 谁看过我 对我感兴趣的 "2"';
    },
    async waitForFunction() {
      return true;
    },
    async click(selector) {
      actions.push(['click', selector]);
      if (selector.startsWith('.label-list')) state = selector.endsWith('=1') ? '未读' : '新招呼';
      else if (selector.startsWith('.sider-recommend-tab')) state = '对我感兴趣的';
      else if (selector.startsWith('.options-pages')) page++;
      else assert.fail('unexpected input ' + selector);
    },
    async evaluate(fn, arg) {
      const src = fn.toString();
      if (src.includes('challenge'))
        return {
          url,
          account: ['示例'],
          challenge: blockDetails && url.includes('job_detail'),
          begin: '',
        };
      if (src.includes('findIndex')) return arg === '未读' ? 1 : 2;
      if (src.includes('last-msg-text'))
        return {
          active: state,
          list: [
            {
              company: '引擎1',
              person: '测试招聘者',
              role: 'HR',
              preview: '方便聊一下吗',
              when: '19:00',
              unread: true,
            },
          ],
          end: true,
        };
      if (src.includes('sider-recommend-tab'))
        return state === '对我感兴趣的'
          ? { key: state, empty: true, links: [] }
          : { key: '谁看过我', links: [linkRow(1), linkRow(2)] };
      if (src.includes('累计沟通职位数量'))
        return {
          selected: true,
          active: page,
          jobs: page === 1 ? [linkRow(1)] : [{ ...linkRow(3), closed: true }],
          more: page === 1,
        };
      if (src.includes('.job-sec-text'))
        return {
          cta: true,
          banner: `招聘中\n项目开发\n${defaults.city} 1-3年 本科`,
          title: 'Go 服务端开发',
          salary: '16-24K',
          company: url === link(1) ? '引擎1' : '引擎2',
          publisher: url === link(1) ? '引擎1' : '引擎2',
          desc: 'Go 服务端和云平台',
          role: 'HR',
          skills: 'Go',
          tags: [],
        };
      assert.fail('Unexpected observation');
    },
  };
}
test('端到端模拟：只读三类列表、两页沟通、访客去重、重复巡检保持静默', async () => {
  const browser = fixture(),
    data = await collect(browser, run);
  const first = advance(null, data);
  assert.equal(first.report.candidates.length, 2);
  assert.equal(first.report.changes.messages.length, 1);
  assert.equal(first.report.coverage.pages, 2);
  assert.deepEqual(
    browser.actions.filter((a) => a[0] === 'goto').map((a) => a[1]),
    [
      'https://www.zhipin.com/web/geek/chat',
      'https://www.zhipin.com/web/geek/recommend',
      link(1),
      link(2),
    ],
  );
  assert.ok(
    browser.actions.every(
      ([op, sel]) => op !== 'click' || /^(\.label-list|\.sider-recommend-tab|\.options-pages)/.test(sel),
    ),
  );
  assert.doesNotMatch(JSON.stringify(first), /测试招聘者|方便聊一下吗/);
  assert.deepEqual(messageLines(advance(first, await collect(fixture(), run)).report, true), []);
});
test('单个详情触发验证则停止，不继续下一项，不生成空结果', async () => {
  const f = fixture(true);
  await assert.rejects(() => collect(f, run), Interrupted);
  assert.equal(f.actions.at(-1)[1], link(1));
});
test('待核队列轮转并重新检查关闭和排除条件', () => {
  const cfg = { ...defaults, maxChecks: 1 };
  const jobs = [linkRow(1), linkRow(2), linkRow(3)];
  const a = selectLinks(jobs, {}, [], at, cfg);
  assert.equal(a.active[0].url, link(1));
  const b = selectLinks(
    jobs,
    {},
    [],
    at,
    cfg,
    a.deferred.map((j) => j.url),
  );
  assert.equal(b.active[0].url, link(2));
  jobs[2].closed = true;
  assert.equal(
    selectLinks(
      jobs,
      {},
      [],
      at,
      cfg,
      b.deferred.map((j) => j.url),
    ).active[0].url,
    link(1),
  );
});
