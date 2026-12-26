# BOSS Watch Agent

**BOSS 直聘本地只读求职助手 · 职位追踪、变化检测、本地问答**

在自己的电脑上整理求职线索。先看**哪些岗位还在招、和上次比变了什么**，再决定要问谁、问什么。适合已经在 BOSS 直聘积累沟通记录，希望核对企业发布、猎头和访客线索的求职者。

BOSS Watch Agent is an unofficial, local-first, read-only job tracking and inbox assistant for BOSS Zhipin. It compares verified job leads across checks, applies local filtering rules, generates a local HTML report, and drafts questions for the job seeker's own use. It is a rule-based CLI and can be used as an Agent tool, not an LLM chatbot or an automated job-application bot. Optional Hermes WeChat summaries require the user's own configuration.

[离线试用 / Offline demo](#先用虚构数据试一下) · [Agent 调用约定 / Agent skill](SKILL.md) · [隐私与数据边界 / Privacy](PRIVACY.md) · [MIT License](LICENSE)

## 核心功能 / Features

- **职位追踪与变化检测（Job tracking & change detection）**：按轮比较已核验岗位的新增、变化和移出，整理可见的新来信信号；不可见不等于关闭。
- **本地规则筛选（Local filtering）**：按城市、招聘月薪、岗位标题及用工线索筛选，区分企业发布、猎头、历史沟通和简历访客，合同主体仍需本人确认。
- **交互式命令与离线看板（CLI & local report）**：固定指令查看候选、变化和岗位详情，为本人草拟问题；无需模型密钥、数据库或 npm 运行时依赖。
- **可控的在线检查（Read-only workflow）**：本人发起一轮检查；不会自动投递、联系招聘方、修改简历或执行全站职位搜索。可选提醒只在本人明确配置后启用。

## 先用虚构数据试一下

准备 Node.js 22.14 或更高版本，下载源码并在根目录运行。无需登录，也不需要安装依赖。

```sh
node agent.mjs --demo 变化
node agent.mjs --demo 问 2
npm run demo
```

打开 `demo-output/index.html` 查看离线看板，或运行 `node agent.mjs --demo` 进入交互模式。演示不加载本人的设置，不访问网站，不触发通知。

```text
watch > 变化
[虚构演示] BOSS｜2024/03/10 15:00｜核验完成｜新增 1 · 变化 1 · 移出 1
来信提醒 1 · 移出 1（移出不一定是关闭）
1. 更新 · 企业发布 · 示例团队甲 · 平台研发工程师 · 18-27K
2. 新增 · 猎头 · 示例顾问乙 · 产品设计师 · 18-26K·13薪
```

| 输入 | 做什么 |
| --- | --- |
| `概览` / `变化` | 显示上次检查时间、计数或具体变化 |
| `岗位` / `企业` / `猎头` | 列出已核实的候选，筛选后仍保留完整列表编号 |
| `详情 2` | 查看第 2 个岗位的薪资、来源、直签状态；真实模式给出职位链接 |
| `问 2` / `追问 2` | 草拟合同主体问题和后续问题，不写入招聘平台 |
| `退出` | 关闭本地会话 |

这是固定指令，不是自由聊天机器人。交互期间使用打开时的快照；完成新巡检后重新打开会话。

## 常见问题 / FAQ

**Does it require an AI model or API key? / 是否需要 AI 模型？**

不需要。实际功能由 Node.js 和本地规则实现。接入外部 Agent 时，调用方可能收集命令和输出，应按 [SKILL.md](SKILL.md) 与 [PRIVACY.md](PRIVACY.md) 限制数据范围。

**Does it apply to jobs or message recruiters? / 会自动投递或聊天吗？**

不会。只读核验与问题草拟供本人判断，不代替求职者操作招聘平台，也不绕过登录或验证。

**Can I try it without a BOSS account? / 不登录能体验吗？**

可以，Node.js 22.14+ 即可运行纯合成演示和离线测试。在线适配仅支持下文列出的 Windows、PowerShell 和 ego lite 环境。

**Where does the data go? / 数据保存在哪里？**

个人配置与报告保存在本机，不是加密存储。在线检查仍会访问招聘平台；如本人另行启用 Hermes，固定摘要会经本人配置的微信通道发送。请先阅读 [数据边界](PRIVACY.md)。

## 使用自己的账号

**在线适配环境：Windows、PowerShell 7、Node.js 22.14+、ego lite（ego-browser 指南 v2.3.1）。** 使用已安装的浏览器和本人正常登录的求职账号。浏览器客户端及 Hermes 不随本项目分发。其他系统可以运行合成演示、规则引擎和离线测试。

1. 双击 `Start.cmd`，选择 `1` 创建私有配置；或者执行 `node agent.mjs init`。已存在的设置不会被覆盖。
2. 编辑 **`local/rules.json`**，不要在跟踪的样例文件里填写个人偏好。下面所有值都是示例，在线模式只读取你的本地副本。

   | 字段 | 含义 |
   | --- | --- |
   | `city` | 中文城市名，例如杭州；不包含“市”后缀 |
   | `floorK`、`targetK` | 月薪目标区间，单位千元。招聘月薪**上限**达到下限可入选，不代表起薪达标 |
   | `titleKeywords` | 标题命中任意一个关键词即可，不区分英文大小写；空数组不按标题筛选 |
   | `excludeCompanies`、`holdCompanies` | 本人排除名单和归属待核名单。不同别名可分别列出，公开样例均为空 |
   | `maxHistoryPages`、`maxChecks`、`maxCarryDays` | 沟通记录页数、每轮详情页数和补查保留天数；允许范围分别为 1–20、1–40、1–90 |

3. 再次选择 `1`，或在 PowerShell 中运行：

   ```powershell
   pwsh -NoProfile -File .\watch.ps1 -Mode Bind
   pwsh -NoProfile -File .\watch.ps1 -Mode Check
   ```

   只在本机输入右上角显示名，不要输入密码或验证码。若浏览器不在默认位置或 PATH，可给检查命令追加 `-EgoExe '已安装的 ego-browser.exe 完整路径'`。遇到登录、验证或账号不符，先在对应的独立页面自行处理，再选 `2` 或用 `-Mode Resume` 明确接回。

4. 成功后打开 `local/latest.html`，或运行 `node agent.mjs` 查询本地快照。`-Mode Status` 只读本机摘要，不会联网。再次运行 `-Mode Check -ChangesOnly` 只在建立基线、有变化或异常时输出摘要，检查结束即退出。

## 如何判断结果

- 检查可见的全部、未读、新招呼列表和个人中心的历史沟通、访客与感兴趣线索。它不是全站职位搜索，也不读取完整聊天。未读与新招呼可能重叠，访客不代表主动邀约。
- 只导航至允许的页面。详情页有招聘状态、职位说明和可用沟通入口才算开放；不会点击沟通按钮。城市、月薪、发布方等证据不足时保留为待核或跳过。页面结构变动可能使核验中止。
- 合并同一职位的不同来源，清除查询参数。关闭记录优先。明确或疑似外包、派遣、驻场按规则过滤；关键词可能误判。企业发布也不等于正式直签。草稿仅供本人判断。
- 首轮只建立基线，已读存量不作新来信；再次核验比较增减、调薪等变化。不可见不等于关闭。触及预算时报告部分覆盖，后续检查优先补查仍可见的待核链接。
- 详情、公司名和链接仅供本人在本机查看。默认控制台摘要只列计数；`岗位`、`变化`、`详情` 会显示更多信息，不要将输出直接贴进公开 issue。

## 可选：Hermes 微信私聊

默认关闭。先单独配置本机 `hermes.exe` 微信通道并核实目录中唯一的微信私聊确实是本人。选择菜单 `6` 确认绑定，`5` 查看状态，`8` 仅预览，`7` 停用。项目不安装网关、不接收微信指令、不创建定时任务。

```powershell
pwsh -NoProfile -File .\watch.ps1 -Mode NotifyOn
pwsh -NoProfile -File .\watch.ps1 -Mode NotifyPreview
pwsh -NoProfile -File .\watch.ps1 -Mode NotifyStatus
pwsh -NoProfile -File .\watch.ps1 -Mode NotifyOff
```

启用后每轮按变化通知。投递前复核本地绑定，目标不唯一、收件人变化或群聊时停止。通知只含时间、计数、类别、技术标签与薪资数字，不转发招聘人、聊天原文、公司、职位链接或文件。`NotifyNow` 提交最近一次尚未尝试的提醒；`NotifyRetry` 仅供本人决定是否补发最近一次本版本明确限流或会话失效的同一事件，至少间隔五分钟，最多一次。无回执、超时、未分类错误、旧版回执或已跳过不补发。成功回执不等于已读。

| 退出码 | 处理方法 |
| --- | --- |
| `0` | 命令执行完成；看摘要确认是否存在覆盖限制 |
| `1` | 环境或检查异常；先核对本机配置和页面 |
| `2` | 尚无本地报告 |
| `3` | 等待本人处理浏览器 |
| `4` | 通知异常；单独用 `-Mode Status` 核对巡检结果 |

## 贡献与发布

完整的调用约定见 [SKILL.md](SKILL.md)，数据边界见 [PRIVACY.md](PRIVACY.md)。贡献时请用合成数据。仅在 Git 仓库中运行提交内容检查，它读取索引而非工作区：

```sh
npm test
npm run check:public
git diff --cached --check
```

新增源码文件时一并审阅 `scripts/check-public.mjs` 中的公开清单。CI 只运行离线测试。`package.json` 的 `private` 用来防止意外发布到 npm，不影响源码开放。发布压缩包应使用 `git archive`，不要压缩已经运行过的整个目录。

本项目与 BOSS 直聘、ego lite 或 Hermes 无隶属关系。源码按 [MIT](LICENSE) 授权，第三方应用、服务与平台数据不在此许可内。
