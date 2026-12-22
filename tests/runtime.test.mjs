import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { digest, screen, defaults, salary, validate, jobURL } from '../core.mjs';
import { render } from '../view.mjs';
import { prior, commit } from '../store.mjs';
import { advance, messageLines, selectLinks } from '../watchlist.mjs';
import { collect, Interrupted } from '../browser.mjs';
const link = 'https://www.zhipin.com/job_detail/example.html';
const base = {
  title: 'Go 游戏服务端',
  url: link,
  company: '示例引擎甲',
  publisher: '示例引擎甲',
  city: defaults.city,
  salary: '16-23K·14薪',
  status: 'open',
  desc: 'Golang 游戏服务端开发',
  source: '历史沟通',
};
const msg = { id: digest('intro'), company: base.company, greeting: true, unread: true, when: '18:40' };
const at = '2024-03-10T10:00:00.000Z';
const scan = (extra = {}) => ({ jobs: [base], messages: [], at, issues: [], ...extra });

test('薪资归一化不采用年薪、日薪、面议或倒序区间', () => {
  for (const v of [
    '年薪20-30万',
    '20-30万/年',
    '300-500元/天',
    '21-19k',
    '面议',
    '20-30',
    '20-30K·100薪',
    '2万-30K',
  ])
    assert.equal(salary(v), null);
  assert.deepEqual(salary('2–3万/月'), { payMin: 20, payMax: 30, months: null });
  assert.deepEqual(salary('20k-30k·15薪'), { payMin: 20, payMax: 30, months: 15 });
});
test('新招呼与历史职位仅同公司不等于确认关联；不会重复提醒', () => {
  const a = advance(null, scan({ messages: [msg] }));
  assert.equal(a.report.changes.messages[0].link, '');
  assert.equal(a.report.changes.messages[0].possible, link);
  assert.equal(a.report.candidates[0].source, '历史沟通');
  const b = advance(a, scan({ messages: [{ ...msg, when: '昨天' }] }));
  assert.deepEqual(messageLines(b.report, true), []);
  const c = advance(b, scan({ messages: [{ ...msg, id: digest('second'), url: link }] }));
  assert.equal(c.report.changes.messages.length, 1);
  assert.equal(c.report.candidates[0].source, '主动招呼');
});
test('明确外包线索整组静默，无话术，无消息提醒', () => {
  const r = advance(
    null,
    scan({
      messages: [
        { ...msg, outsource: true },
        { ...msg, id: digest('another') },
        { ...msg, company: '虚构乙', id: digest('x') },
      ],
    }),
    { ...defaults, excludeCompanies: ['虚构乙'] },
  );
  assert.equal(r.report.candidates.length, 0);
  assert.equal(r.report.changes.messages.length, 0);
  assert.ok(!render(r.report).includes(base.company));
});
test('页面失败不伪造关闭或再次推新；明确下线后再上架可提醒', () => {
  const first = advance(null, scan());
  const partial = advance(
    first,
    scan({ jobs: [{ ...base, status: 'unknown' }], issues: ['部分职位待核'] }),
  );
  assert.equal(partial.report.candidates.length, 0);
  assert.equal(partial.report.changes.removed, 0);
  assert.ok(messageLines(partial.report, true).length);
  const back = advance(partial, scan());
  assert.equal(back.report.changes.added.length, 0);
  const closed = advance(back, scan({ jobs: [{ url: link, status: 'closed' }] }));
  assert.equal(closed.report.changes.removed, 1);
  assert.equal(advance(closed, scan()).report.changes.added.length, 1);
});
test('公开页数据按文本转义，消息正文、个人姓名不持久化', () => {
  const s = advance(
    null,
    scan({
      jobs: [{ ...base, title: 'Go 游戏服务端 <evil id="1">' }],
      messages: [{ ...msg, person: '合成测试姓名', preview: '不应留存的聊天原文' }],
    }),
  );
  const html = render(s.report);
  assert.ok(!html.includes('<evil'));
  assert.ok(html.includes('&lt;evil'));
  assert.doesNotMatch(JSON.stringify(s), /合成测试姓名|不应留存的聊天原文/);
  assert.equal(jobURL('/job_detail/../../wrong.html'), '');
  assert.equal(jobURL('https://a.invalid/job_detail/a.html'), '');
});
test('已跟踪访客只在有效期内补查，重复来源优先沟通，显式关闭盖过访客', () => {
  const stored = [{ url: link, seenAt: '2024-03-08T00:00:00.000Z' }];
  assert.equal(selectLinks([], {}, stored, at).active[0].source, '上轮跟踪');
  assert.equal(selectLinks([], {}, stored, '2024-04-10T00:00:00Z').active.length, 0);
  assert.equal(
    selectLinks([{ url: link, closed: true }], { 简历访客: [{ url: link }] }, stored, at).active.length,
    0,
  );
  assert.equal(
    selectLinks([{ url: link }], { 简历访客: [{ url: link }] }, stored, at).active[0].source,
    '历史沟通',
  );
});
test('只读采集器在未登录、账号不符、消息页失效时中止', async () => {
  for (const problem of [{ challenge: true }, { account: ['其他用户'] }, { error: true }]) {
    const trace = [];
    const mock = {
      async goto(u) {
        trace.push(u);
      },
      async waitForFunction() {
        return true;
      },
      async evaluate() {
        return { url: 'https://www.zhipin.com/web/geek/chat', account: [], begin: '', ...problem };
      },
    };
    await assert.rejects(
      () => collect(mock, { account: digest('sample'), cfg: defaults, tracked: [] }),
      Interrupted,
    );
    assert.deepEqual(trace, ['https://www.zhipin.com/web/geek/chat']);
  }
});
test('错误账号和损坏的输入不会覆写原有状态', async () => {
  const root = resolve(tmpdir());
  const dir = await mkdtemp(join(root, 'boss-watch-test-'));
  try {
    const account = digest('demo');
    const first = await commit(dir, account, null, scan(), defaults);
    const bytes = await readFile(join(dir, 'state.json'));
    await assert.rejects(() => prior(dir, digest('other')));
    await assert.rejects(() => commit(dir, account, first, { jobs: [] }, defaults));
    assert.deepEqual(await readFile(join(dir, 'state.json')), bytes);
    assert.deepEqual(await prior(dir, account), first);
    assert.throws(() => validate({ ...defaults, floorK: 80, targetK: 40 }));
  } finally {
    if (resolve(dir) === dir && dir.startsWith(join(root, 'boss-watch-test-')))
      await rm(dir, { recursive: true });
  }
});
test('关闭、薪资不符与用工不明不推入在招榜', () => {
  const r = screen(
    scan({
      jobs: [
        { ...base, role: '猎头顾问', desc: '招聘 Go，甲方驻场外包' },
        { ...base, url: link.replace('example', 'b'), publisher: '其他公司' },
        { ...base, url: link.replace('example', 'c'), salary: '面议' },
      ],
    }),
  );
  assert.equal(r.candidates.length, 0);
  assert.equal(r.pending.length, 2);
});
