import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { inspectBlob, inspectIndex } from '../scripts/check-public.mjs';

test('公开文件名单在 .gitignore 之外再次校验，二进制和错误编码均中止', () => {
  for (const name of ['local/state.json', 'rules.json', 'data.csv', '.env', 'chat.zip', 'latest.html']) {
    assert.ok(inspectBlob(name, Buffer.from('demo')).length > 0);
  }
  for (const bytes of [Buffer.from([0]), Buffer.from([0xfe]), Buffer.alloc(262145, 'a')]) {
    assert.ok(inspectBlob('README.md', bytes).length > 0);
  }
});

test('敏感字段、设备路径、非合成联系方式和职位 ID 被阻止，诊断不回显命中值', () => {
  const cases = [
    'gh' + 'p_' + 'x'.repeat(25),
    'api' + '_key=' + 'z'.repeat(12),
    'reader' + '@' + 'example.org',
    'not-a-fixture' + '@' + 'im.wechat',
    ['C:', 'Users', 'test-account', 'Documents'].join('/'),
    '/job_detail/' + 'x'.repeat(20) + '.html',
    'a'.repeat(64),
    '13' + '0'.repeat(9),
  ];
  for (const text of cases) {
    const errors = inspectBlob('README.md', Buffer.from(text));
    assert.ok(errors.length > 0);
    assert.ok(!errors.join(' ').includes(text));
  }
});

test('公开的公司排除与待核名单必须是空数组', () => {
  const text = (obj) => Buffer.from(JSON.stringify(obj));
  assert.deepEqual(
    inspectBlob('rules.example.json', text({ excludeCompanies: [], holdCompanies: [] })),
    [],
  );
  assert.ok(
    inspectBlob('rules.example.json', text({ excludeCompanies: ['示例甲'], holdCompanies: [] })).length >
      0,
  );
});

test('提交检查以索引为准，不能用工作区干净版本掩盖已暂存的内容', async (t) => {
  const prefix = join(resolve(tmpdir()), 'public-index-test-');
  const dir = await mkdtemp(prefix);
  t.after(async () => {
    if (resolve(dir) === dir && dir.startsWith(prefix)) await rm(dir, { recursive: true });
  });
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore', windowsHide: true });
  git('init', '-q');
  assert.throws(() => inspectIndex(dir));
  const path = join(dir, 'README.md');
  await writeFile(path, 'a'.repeat(64));
  git('add', '--', 'README.md');
  await writeFile(path, 'clean\n');
  assert.ok(inspectIndex(dir).warnings.length > 0);
  git('add', '--', 'README.md');
  assert.deepEqual(inspectIndex(dir), { count: 1, warnings: [] });
});
