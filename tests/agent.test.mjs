import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { answer, demoReport, initRules, localSession } from '../agent.mjs';
import { accountKey, inspectGate, Interrupted } from '../browser.mjs';
import { defaults, digest, screen, validate } from '../core.mjs';
import { messageLines } from '../watchlist.mjs';
import { render } from '../view.mjs';
import { atomic, json } from '../store.mjs';

const session = { report: demoReport(), demo: true, prefix: '虚构演示' };
async function scratch(t) {
  const prefix = join(resolve(tmpdir()), 'boss-watch-demo-');
  const dir = await mkdtemp(prefix);
  t.after(async () => {
    if (resolve(dir) === dir && dir.startsWith(prefix)) await rm(dir, { recursive: true });
  });
  return dir;
}

test('演示只用合成数据，HTML 中无外链、脚本或远程资源', () => {
  const { report } = session;
  assert.equal(report.candidates.length, 2);
  assert.equal(report.changes.added.length, 1);
  assert.equal(report.changes.removed, 1);
  assert.equal(report.changes.changed.length, 1);
  assert.equal(report.changes.messages.length, 1);
  const html = render(report, [], true);
  assert.match(html, /虚构示例/);
  assert.doesNotMatch(html, /(?:href|src)\s*=|<script|https?:|job_detail/iu);
});

test('交互筛选保留编号，拒绝未知指令，问法只作预览', () => {
  assert.match(answer(session, '企业'), /1\. 更新 · 企业发布/);
  assert.match(answer(session, '猎头'), /2\. 新增 · 猎头/);
  assert.match(answer(session, '问 ２'), /未发送：.*合同/);
  assert.match(answer(session, '追问 2'), /固定发几个月/);
  assert.match(answer(session, '详情 1'), /直签待确认/);
  assert.match(answer(session, '详情 999'), /没有这个编号/);
  assert.match(answer(session, '发送给所有人'), /未识别/);
  assert.doesNotMatch(answer(session, '详情 1'), /zhipin|https?:/i);
});

test('常规摘要不显示公司、岗位原文、网址或个人规则', () => {
  const out = messageLines(session.report).join('\n');
  assert.doesNotMatch(out, /示例团队|示例顾问|平台研发|产品设计|zhipin|杭州/);
  assert.match(out, /来信提醒 1/);
});

test('新建、再次初始化不会覆盖个人规则，示例公司名单为空', async (t) => {
  const dir = await scratch(t);
  assert.equal(await initRules(dir), true);
  const path = join(dir, 'rules.json');
  const rules = await json(path);
  assert.deepEqual(rules.excludeCompanies, []);
  assert.deepEqual(rules.holdCompanies, []);
  await atomic(path, { ...rules, city: '南京' });
  const before = await readFile(path);
  assert.equal(await initRules(dir), false);
  assert.deepEqual(await readFile(path), before);
  assert.deepEqual(await localSession(dir), null);
});

test('关键词匹配为字面量，支持非开发岗位及取消标题筛选', () => {
  const item = { ...session.report.candidates[0], title: '翻译', status: 'open', desc: '虚构项目' };
  const count = (titleKeywords) =>
    screen({ jobs: [item] }, { ...defaults, titleKeywords }).candidates.length;
  assert.equal(count(['.*']), 0);
  assert.equal(count(['翻译']), 1);
  assert.equal(count([]), 1);
  assert.throws(() => validate({ ...defaults, titleKeywords: [''] }));
  assert.throws(() => validate({ ...defaults, unknown: 'typo' }));
});

test('相同显示名跨副本摘要不同，核验页只接受正确的本地绑定', async () => {
  const expected = 'https://www.zhipin.com/web/geek/chat';
  const page = {
    async waitForFunction() {},
    async evaluate() {
      return { url: expected, account: ['演示账号'], begin: '' };
    },
  };
  const key = accountKey('演示账号', 'first');
  assert.notEqual(key, accountKey('演示账号', 'second'));
  await inspectGate(page, expected, key, 'first');
  await assert.rejects(() => inspectGate(page, expected, key, 'second'), Interrupted);
});

test('状态不一致时标历史，绑定不同则不返回报告', async (t) => {
  const dir = await scratch(t);
  const account = digest('synthetic');
  await atomic(join(dir, 'binding.json'), { account });
  await atomic(join(dir, 'state.json'), {
    version: 1,
    account,
    baseline: { candidates: [] },
    tracked: [],
    report: session.report,
  });
  assert.match((await localSession(dir)).prefix, /上次记录/);
  await atomic(join(dir, 'status.json'), { code: 'ok', at: session.report.at });
  assert.match((await localSession(dir)).prefix, /本地快照/);
  await atomic(join(dir, 'binding.json'), { account: digest('other') });
  await assert.rejects(() => localSession(dir));
});
