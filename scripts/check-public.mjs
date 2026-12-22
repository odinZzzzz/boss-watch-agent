import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(import.meta.url);
const root = resolve(dirname(here), '..');

// Keep public paths explicit. A new module requires review before it can be published.
const files = new Set([
  '.gitattributes',
  '.gitignore',
  '.github/workflows/ci.yml',
  'LICENSE',
  'README.md',
  'PRIVACY.md',
  'SKILL.md',
  'package.json',
  'rules.example.json',
  'Start.cmd',
  'Start.ps1',
  'watch.ps1',
  'agent.mjs',
  'browser.mjs',
  'core.mjs',
  'finish.mjs',
  'notify.mjs',
  'notify-cli.mjs',
  'output.mjs',
  'scan.mjs',
  'store.mjs',
  'view.mjs',
  'watchlist.mjs',
  'scripts/check-public.mjs',
  'tests/agent.test.mjs',
  'tests/delivery.test.mjs',
  'tests/flow.test.mjs',
  'tests/notify.test.mjs',
  'tests/privacy.test.mjs',
  'tests/replay.test.mjs',
  'tests/runtime.test.mjs',
  'tests/screen.test.mjs',
]);
const checks = [
  ['private key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i],
  ['credential', /\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|xox[baprs]-)[\w-]{16,}\b/],
  [
    'credential assignment',
    /\b(?:api[_-]?key|client_secret|password|passwd|access_token|session_id|authorization|cookie|set-cookie)["']?\s*[:=]\s*["']?(?:bearer\s+)?[\w.$+=\/-]{7,}/i,
  ],
  ['URL with credentials', /https?:\/\/[^\s/]+:[^\s/]+@/i],
  [
    'home directory',
    /(?:[A-Z]:[\\/]+(?:users|documents and settings)[\\/]+|\/(?:home|Users)\/)[^\s/\\]+/i,
  ],
  ['phone', /(?:^|[^\d])1[3-9]\d{9}(?!\d)/],
  ['private digest', /\b[a-f0-9]{64}\b/i],
  ['job link', /\/job_detail\/[\w~-]{14,}\.html/i],
  [
    'identity record',
    /["'](?:account|chat_id|user_id|message_id|contact|preview|binding|auth_token|recipient)["']\s*:\s*["'][^"']{5,}/i,
  ],
];
const fakeDMs = new Set(['example', 'another', 'synthetic', 'different', 'id', 'group']);
function contactIn(line, testFile) {
  for (const [, name, host] of line.matchAll(/([\w.+-]+)@([\w.-]+\.[A-Za-z]{2,})/g)) {
    if (testFile && (host.endsWith('.invalid') || (host === 'im.wechat' && fakeDMs.has(name)))) continue;
    return true;
  }
  return false;
}

export function inspectBlob(path, bytes) {
  if (!files.has(path)) return ['path outside public manifest'];
  if (bytes.length > 256 * 1024 || bytes.includes(0)) return ['binary or large file'];
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return ['invalid UTF-8'];
  }
  const errors = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    for (const [kind, pattern] of checks) if (pattern.test(line)) errors.push(`${i + 1}: ${kind}`);
    if (contactIn(line, path.startsWith('tests/'))) errors.push(`${i + 1}: contact address`);
  }
  if (path === 'rules.example.json') {
    try {
      const cfg = JSON.parse(text);
      if (['holdCompanies', 'excludeCompanies'].some((k) => !Array.isArray(cfg[k]) || cfg[k].length)) {
        errors.push('company lists must be empty');
      }
    } catch {
      errors.push('invalid example configuration');
    }
  }
  return errors;
}

// Check the actual index blobs, not the working tree. A locally edited file may differ.
export function inspectIndex(dir = root) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: dir,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const entries = git('ls-files', '--stage', '-z').toString('utf8').split('\0').filter(Boolean);
  if (!entries.length) throw new Error('empty index');
  const warnings = [];
  for (const [i, record] of entries.entries()) {
    const match = /^(100644|100755) ([a-f0-9]{40,64}) 0\t([^\0]+)$/u.exec(record);
    if (!match || !files.has(match[3])) {
      warnings.push(`index entry ${i + 1}: unapproved path, mode or unresolved merge`);
      continue;
    }
    const [, , oid, path] = match;
    const bytes = git('cat-file', 'blob', oid);
    for (const kind of inspectBlob(path, bytes)) warnings.push(`${path}: ${kind}`);
  }
  return { count: entries.length, warnings };
}

if (process.argv[1] && resolve(process.argv[1]) === here) {
  try {
    const { count, warnings } = inspectIndex();
    if (warnings.length) {
      console.error('Publication stopped. Review staged entries locally:');
      for (const item of warnings) console.error(item);
      process.exitCode = 1;
    } else console.log(`Public index check passed: ${count} files.`);
  } catch {
    console.error('Could not verify a nonempty Git index. Check Git and stage source files first.');
    process.exitCode = 1;
  }
}
