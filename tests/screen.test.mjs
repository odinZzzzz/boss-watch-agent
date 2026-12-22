import test from 'node:test';
import assert from 'node:assert/strict';
import { screen, compare, defaults } from '../core.mjs';

const jobUrl = (id) => `https://www.zhipin.com/job_detail/test${String(id).padStart(2, '0')}.html`;

function job(id, overrides = {}) {
  return {
    url: jobUrl(id),
    title: 'Go 服务端开发',
    company: '示例公司',
    publisher: '示例公司',
    city: defaults.city,
    salary: '12-28K·14薪',
    desc: '负责 Go 服务端与云平台开发',
    role: '招聘专家',
    tags: [],
    source: '历史沟通',
    status: 'open',
    ...overrides,
  };
}

const scan = (...jobs) => screen({ jobs, messages: [], issues: [] }, defaults);

// 只比较职位身份，不要求特定排序或保留特定来源的查询参数。
function urls(result) {
  return result.candidates.map(({ url }) => url.split('?')[0]).sort();
}

function counts(previous, current) {
  const { added, changed, removed } = compare(previous, current);
  return { added: added.length, changed: changed.length, removed: removed.length };
}

test('企业发布不等于已确认直签，月薪区间不混入薪数', () => {
  const { candidates } = scan(job(1));
  assert.deepEqual(
    candidates.map(({ url, channel, signed, payMin, payMax, source }) => ({
      url,
      channel,
      signed,
      payMin,
      payMax,
      source,
    })),
    [
      {
        url: jobUrl(1),
        channel: '企业发布',
        signed: false,
        payMin: 12,
        payMax: 28,
        source: '历史沟通',
      },
    ],
  );
});

test('月薪上限恰达门槛入选，多薪不补足月薪', () => {
  const result = scan(job(1, { salary: '10-14K·16薪' }), job(2, { salary: '10-15K·13薪' }));
  assert.deepEqual(urls(result), [jobUrl(2)]);
});

test('仅保留目标城市开放岗位，未知状态不视为开放', () => {
  const result = scan(
    job(1, { city: '成都' }),
    job(2, { status: 'closed' }),
    job(3, { status: 'unknown' }),
    job(4),
  );
  assert.deepEqual(urls(result), [jobUrl(4)]);
});

test('匹配游戏服务端、平台、云和 AI 工程，排除无关方向', () => {
  const result = scan(
    job(1, { title: '游戏服务端开发', desc: '开发多人游戏服务器' }),
    job(2, { title: '平台开发工程师', desc: '负责基础平台研发' }),
    job(3, { title: '云计算研发工程师', desc: '开发云原生基础设施' }),
    job(4, { title: 'AI 工程师', desc: '负责 AI 应用开发与模型推理' }),
    job(5, { title: '财务经理', desc: '负责财务报表与成本核算' }),
  );
  assert.deepEqual(urls(result), [1, 2, 3, 4].map(jobUrl));
});

test('排除外包、劳务派遣和驻场，保留明确说明非外包的职位', () => {
  const result = scan(
    job(1, { desc: '软件外包项目' }),
    job(2, { desc: '用工方式为劳务派遣' }),
    job(3, { desc: '需长期驻场开发' }),
    job(4, { desc: '非外包，负责自研服务端开发' }),
  );
  assert.deepEqual(urls(result), [jobUrl(4)]);
});

test('公司全称和简称均命中排除名单，即使职位说明未提外包', () => {
  const result = screen(
    {
      jobs: [
        job(1, { company: '虚构样本甲有限公司', publisher: '虚构样本甲有限公司' }),
        job(2, { company: '样本甲', publisher: '样本甲' }),
        job(3),
      ],
    },
    { ...defaults, excludeCompanies: ['虚构样本甲', '样本甲'] },
  );
  assert.deepEqual(urls(result), [jobUrl(3)]);
});

test('简历访客中的猎头岗位作为待核线索，不标记直签', () => {
  const { candidates } = scan(job(1, { role: '猎头顾问', source: '简历访客' }));
  assert.deepEqual(
    candidates.map(({ channel, signed, source }) => ({ channel, signed, source })),
    [{ channel: '猎头', signed: false, source: '简历访客' }],
  );
});

test('同一职位跨来源、不同查询参数只计一次，其他职位独立保留', () => {
  const result = scan(
    job(1, { url: `${jobUrl(1)}?from=chat` }),
    job(1, { url: `${jobUrl(1)}?from=visit`, source: '简历访客' }),
    job(2),
  );
  assert.deepEqual(urls(result), [jobUrl(1), jobUrl(2)]);
});

test('同一职位的关闭记录优先于开放记录，与输入顺序无关', () => {
  const closed = (id) => job(id, { url: `${jobUrl(id)}?from=visit`, status: 'closed' });
  const result = scan(job(1), closed(1), closed(2), job(2), job(3));
  assert.deepEqual(urls(result), [jobUrl(3)]);
});

test('丢弃伪装域名、用户信息伪装和脚本链接，保留正常职位', () => {
  const result = scan(
    job(1, { url: 'https://www.zhipin.com.evil.invalid/job_detail/test01.html' }),
    job(2, { url: 'https://www.zhipin.com@evil.invalid/job_detail/test02.html' }),
    job(3, { url: 'javascript:void(0)' }),
    job(4),
  );
  assert.deepEqual(urls(result), [jobUrl(4)]);
});

test('空快照可初始化，新增只提示一次，重复扫描无差异', () => {
  const empty = scan();
  const first = scan(job(1));
  const none = { added: 0, changed: 0, removed: 0 };
  assert.deepEqual(
    [counts(null, empty), counts(empty, first), counts(first, scan(job(1)))],
    [none, { added: 1, changed: 0, removed: 0 }, none],
  );
});

test('同一职位薪资变动只记为变更，不重复新增或移除', () => {
  const before = scan(job(1), job(2));
  const after = scan(job(1, { salary: '12-29K·14薪' }), job(2));
  assert.deepEqual(counts(before, after), { added: 0, changed: 1, removed: 0 });
});

test('明示关闭只移除对应职位，其余职位继续保留', () => {
  const before = scan(job(1), job(2));
  const after = scan(job(1, { status: 'closed' }), job(2));
  assert.deepEqual(
    { urls: urls(after), ...counts(before, after) },
    { urls: [jobUrl(2)], added: 0, changed: 0, removed: 1 },
  );
});
