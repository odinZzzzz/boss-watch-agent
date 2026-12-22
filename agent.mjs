import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { clean, defaults, digest, jobURL } from './core.mjs';
import { advance, messageLines } from './watchlist.mjs';
import { atomic, json, prior } from './store.mjs';
import { render } from './view.mjs';

const here = fileURLToPath(import.meta.url);
const root = dirname(here);
const local = join(root, 'local');
const help = `BOSS Watch · 本地问答（不联网）
  概览      查看核验结果和未读数
  变化      查看新增、变化、移出和来信数
  岗位      列出候选；也可输入“企业”或“猎头”
  详情 2    查看第 2 个岗位的薪资、来源与直签状态
  问 2      生成一句核实合同主体的问法
  追问 2    合同主体核实后可参考的下一问
  退出      结束对话
离线试用：node agent.mjs --demo   |   创建私有配置：node agent.mjs init`;

export async function initRules(dir) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await writeFile(join(dir, 'rules.json'), JSON.stringify(defaults, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

// Only these synthetic observations are used by the demo, even in a configured checkout.
export function demoReport() {
  const job = (id, title, company, salary, source, headhunter = false) => ({
    url: `/job_detail/demo${id}.html`,
    title,
    company,
    publisher: company,
    salary,
    city: defaults.city,
    source,
    headhunter,
    status: 'open',
    desc: '示例项目，自研产品，跨团队协作。',
    requirements: '经验不限',
  });
  const a = job(1, '平台研发工程师', '示例团队甲', '16-24K', '历史沟通');
  const b = job(2, '产品设计师', '示例顾问乙', '18-26K·13薪', '简历访客', true);
  const c = job(3, '产品经理', '示例团队丙', '12-18K', '历史沟通');
  const first = advance(null, { at: '2024-03-10T01:00:00Z', jobs: [a, c], messages: [] });
  return advance(first, {
    at: '2024-03-10T07:00:00Z',
    jobs: [{ ...a, salary: '18-27K' }, b, { ...c, status: 'closed' }],
    messages: [
      {
        id: digest('demo'),
        company: a.company,
        unread: true,
        greeting: true,
        url: a.url,
        when: '14:30',
      },
    ],
    coverage: { pages: 1, checked: 3, visits: 1, interest: 0 },
  }).report;
}

export async function localSession(dir) {
  const binding = await json(join(dir, 'binding.json'), true);
  if (!binding || !/^[a-f0-9]{64}$/.test(binding.account)) return null;
  const state = await prior(dir, binding.account);
  if (!state?.report) return null;
  const status = await json(join(dir, 'status.json'), true);
  const current = status?.code === 'ok' && status.at === state.report.at;
  return { report: state.report, prefix: current ? '本地快照' : '上次记录 · 最近巡检未确认成功' };
}

export function answer(session, query) {
  const q = String(query).trim().normalize('NFKC');
  if (['帮助', 'help', '?', '--help', '-h'].includes(q)) return help;
  if (!session) return '暂无本地巡检结果。先检查一次，或运行 node agent.mjs --demo。';
  const { report: r, prefix, demo } = session;
  const lines = messageLines(r);
  const header = `[${prefix}] ${lines[0]}`;
  if (['概览', '状态', 'status', ''].includes(q)) return `${header}\n${lines[1]}`;
  const d = r.changes;
  const updated = new Set([...d.added, ...d.changed.map((x) => x.url)]);
  const filter = new Map([
    ['岗位', ''],
    ['列表', ''],
    ['企业', '企业发布'],
    ['猎头', '猎头'],
    ['变化', '变化'],
  ]);
  if (filter.has(q)) {
    const channel = filter.get(q);
    const rows = [header];
    if (channel === '变化')
      rows.push(`来信提醒 ${d.messages.length} · 移出 ${d.removed}（移出不一定是关闭）`);
    r.candidates.forEach((j, index) => {
      if (channel === '变化' ? !updated.has(j.url) : channel && j.channel !== channel) return;
      const flag = d.added.includes(j.url) ? '新增 · ' : updated.has(j.url) ? '更新 · ' : '';
      rows.push(
        `${index + 1}. ${flag}${clean(j.channel)} · ${clean(j.publisher)} · ${clean(j.title)} · ${clean(j.salary)}`,
      );
    });
    if (rows.length === 1) rows.push('本次已核实的岗位中没有匹配项。');
    return rows.join('\n');
  }
  const match = /^(详情|问|追问)\s*([1-9]\d{0,3})$/.exec(q);
  if (!match) return '未识别的指令。输入“帮助”查看本地问法。';
  const job = r.candidates[Number(match[2]) - 1];
  if (!job) return '没有这个编号，先输入“岗位”查看列表。';
  if (match[1] !== '详情')
    return `${header}\n仅供参考，未发送：${clean(match[1] === '问' ? job.ask : job.follow)}`;
  return [
    header,
    `${clean(job.title)} · ${clean(job.salary)} · ${clean(job.fit)}`,
    `${clean(job.publisher)} · ${clean(job.channel)} · ${clean(job.source)} · 直签待确认`,
    clean(job.requirements),
    !demo && jobURL(job.url),
  ]
    .filter(Boolean)
    .join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const demo = args[0] === '--demo';
  if (demo) args.shift();
  const q = args.join(' ');
  if (!demo && q === 'init') {
    console.log(
      (await initRules(local)) ? '已创建 local/rules.json，请按需修改。' : '配置已存在，保留原件。',
    );
    return;
  }
  if (!demo && q === 'demo') {
    const dir = join(root, 'demo-output');
    await mkdir(dir, { recursive: true });
    await atomic(join(dir, 'index.html'), render(demoReport(), [], true));
    console.log('已生成 demo-output/index.html（纯合成演示，无在线链接）。');
    return;
  }
  if (['--help', '-h', '帮助', 'help'].includes(q)) return console.log(help);
  const session = demo ? { report: demoReport(), prefix: '虚构演示', demo } : await localSession(local);
  if (q || !process.stdin.isTTY) return console.log(answer(session, q || '概览'));
  console.log(help);
  console.log(answer(session, '概览'));
  const rl = createInterface({ input: process.stdin, output: process.stdout, historySize: 0 });
  try {
    for (;;) {
      const line = await rl.question('watch > ');
      if (/^(退出|exit|quit)$/i.test(line.trim())) break;
      console.log(answer(session, line));
    }
  } finally {
    rl.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === here) {
  main().catch(() => {
    console.error('本地数据缺失、损坏或绑定不一致，请核对本地目录。');
    process.exitCode = 1;
  });
}
