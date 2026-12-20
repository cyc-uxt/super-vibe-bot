# Changelog

本插件的版本记录：每个版本解决了什么问题、新增了什么能力。
格式参考 Keep a Changelog，版本号遵循语义化（`主.次.修订`）。

## [0.18.0] — 2026-12-20 — DSH 预测控制与折叠设置

- 设置页分为十个可折叠分组，记住展开状态。收起流量监控时暂停轮询，窄窗口内模型选择行自动换行。
- 预测单次输出默认上限为 500 tokens，可在 64–8192 之间调整。Auto 优先 low，模型不支持时使用最低可用档位。可按模型记忆档位，测试按钮也使用所选参数。
- 支持调整输入停顿时间、最少输入字数、最近对话条数、每组模型候选上限和空输入框预测，可一键恢复预测默认值。
- 补充推理预算耗尽和空返回诊断。感谢 @LHN-xiao-hai-tun 在 [PR #1](https://github.com/cyc-uxt/super-vibe-bot/pull/1) 中提供复现、修复和测试。
- 回退到 [v0.17.1](https://github.com/cyc-uxt/super-vibe-bot/releases/tag/v0.17.1) 时，请先退出 DSH，仅替换插件目录，保留个人词库与宿主数据。

## [0.17.1] — 2026-12-17 — DSH 更新检查、快捷键与安装简介

- 点击检查更新时优先查询本地服务。GitHub API 受限时可从稳定发布页读取版本，旧服务不可用时可从浏览器查询公开版本。备用结果只提供手动下载。区分检查失败原因，未确认不安装。
- 接受和切换均可改键，检测 DSH 占用和插件内部重复，提示栏同步更新。移除 Esc 收起和未配置的右方向键接受。
- 缩短安装包的说明与各语言 README，长文档保留在 docs/guide。删除设置页重复说明。

## [0.17.0] — 2026-12-16 — DSH 候选显示与手动检查更新

- 默认仅显示输入框虚影，上方保留序号与快捷键。插件设置中可选仅上方预览或上下都显示，选择保存在当前浏览器。
- 按文字、光标及可视区域计算剩余空间。行尾过窄时虚影另起一行，仅下方模式在输入框高度受限时尝试在下沿留出一行。窄窗口优先保留按键和序号。
- 点击插件名旁的“检查更新”才会查询 GitHub 稳定版本。支持本机标准目录的用户确认安装，校验 ZIP、备份旧文件后替换，重启 DSH 生效。其他安装方式提供手动下载链接。

## [0.16.1] — 2026-12-16 — DSH 多候选和输入提示栏

- 草稿预测及回合建议每次请求 5 条，去重、过滤已跳过的表达并结合当前对话排序，最多保留 3 条。输出预算由 180 增至 320 token。有效结果较少时展示实际数量，不补重复内容。
- 输入框上方显示当前候选、序号和快捷键。按 Shift+Esc 换一条，Tab 默认采用，Esc 收起。浏览完一组模型建议后再切换会请求新一组。Shift+Tab 留给宿主。
- 请求开始 120 毫秒后，独立定时器显示呼吸动画。词库或历史提示已出现时保留原提示，等待进度显示在上方。修复历史命中阻止模型生成，以及词库首条与模型相同时整组候选被丢弃。
- 原先配置为 Shift+Esc 收起的用户自动改用 Esc 收起。其他宿主的快捷键不变。

## [0.16.0] — 2026-12-16 — 从空白开始，随时换方向

### 这次可以从空白开始

- 在 DSH 或 OpenCode 的输入框里停一下，模型会结合当前对话和草稿给出不同想法。可以从一句抱怨、一个感觉或一个问题开始，不需要指定行业或按固定步骤推进。
- 按 Tab 填入建议，Shift+Tab 换方向，Esc 收起。看完当前候选后再换，插件会带上最近跳过的建议重新请求。填入后仍可编辑，发送由用户决定。
- 新增当前对话中的相似表达复用和候选排序。保留用户的问句，不再自动改成动作指令。
- Windows 用户可在完整项目目录双击 `START.cmd`，用独立配置启动 OpenCode。新增 MCP 工具 `super_vibe_bot_explore` 和提示 `explore`，由宿主模型结合当前对话处理。
- 开发者可以从 `super-vibe-bot/predict` 导入预测接口。Codex 适配需要已加载会话的实验性 App Server 连接。

### 修复与隐私

- 按会话管理预测请求，修复旧请求清理新请求、等长上下文误用缓存、空响应状态未清理的问题。
- 为常见凭据格式增加拦截，停止在调试响应中返回模型原文。过滤并不完备。模型层默认开启，未发送的草稿、近期对话和跳过的建议可能传给配置的模型服务并产生费用，敏感场景请关闭模型层。

### 升级

- 从 v0.14.0 直接升级到 v0.16.0。0.15 仅为本地试验，未公开发版。插件名称与原有配置键保持不变。
- 使用本地目录安装时，先备份自定义词库和本地改动，再更新整个目录并重启宿主。MCP 客户端重连后可看到新工具。Windows 独立启动器不会替换旧插件的全局配置。
- 预测需要可用模型。验证覆盖了自动化测试和模拟模型交互，实际建议质量取决于所选模型。

## [0.14.0] — 2026-12-10 — 个人高频词总结与导出

### 新增

- 发消息时自动抽取个人高频短语/短句：只保留专业/工程语境（命中内置词库或工程词表），排除问候、
  拟声词、口水词；语义相近变体合并，**累计出现 ≥5 次**才收录。
- 设置卡新增「个人高频词」区块：Top 列表、基础词/新词区分、每条「查证」链接、更新时间、保存路径。
- 导出 JSON / CSV / Markdown / TXT。
- 可选上传开关（默认关，问号悬浮说明隐私边界）：只做预览 / 复制 JSON / 打开预填 GitHub Issue，
  由用户自己在 GitHub 提交；不自动上传。
- 文档落盘 `~/.dsh/plugin-data/super-vibe-bot/frequent.json`（原子写、校验、上限）。

### 说明

- 共享的 `assets/builtin-dicts.json` 未做任何修改。
- 测试 120 项 + 客户端冒烟全过。
- 本次未更新界面截图；等后续内容更新后一起替换 README 图片。

## [0.13.0] — 2026-12-09 — 界面多语言（10 种）+ 移除 MCP 旧工具别名

### 新增

- 设置卡片新增「语言 / Language」，可切换：简体中文、繁體中文、English、日本語、한국어、Français、
  Deutsch、Türkçe、فارسی、Español。
- 首次运行跟随浏览器语言（`zh` 按简/繁分流），之后以插件存储为准；只影响插件自己的设置卡片，
  不改宿主 / 系统语言。
- 波斯语界面自动切换 RTL 布局。

### 变更（破坏性）

- 移除 MCP 旧工具别名 `ghost_complete` / `ghost_dicts` / `ghost_direction` / `ghost_stats`
  （0.11.0 预告、0.12.0 因改名顺延到本版）。仍在使用旧名的 Codex/Claude 配置请改为
  `super_vibe_bot_*`。

### 说明

- 模型提示词仍是中文：切 UI 语言不会改变预测/回合建议的输出语言。
- 测试 106 项 + 客户端冒烟全过。

## [0.12.1] — 2026-12-09 — 修复设置页深色主题

### 修复

- 设置卡片的原生 `<select>` 在深色主题下变成白底浅字、下拉看不清：改用宿主的真实主题 token
  （`--dsw-alias-bg-module-platform` / `--dsw-alias-label-primary` / `--dsw-alias-border-l2` /
  `--dsw-alias-state-warn-label`），并在卡片挂载时注入一次 `color-scheme` 样式表，让下拉弹层跟随深色主题。

### 说明

- 只改设置页样式：预测、虚影、存储、MCP、OpenCode 适配器都没有变化。
- 0.11.0 预告的 MCP 工具别名移除仍顺延在 0.13.0。

## [0.12.0] — 2026-12-09 — 改名 super-vibe-bot

**只改名，不改行为**：预测、虚影、设置页、计费策略、OpenCode TUI、MCP 工具名都没有变化。

### 变更

- 包名 / 仓库 / 插件 id：`dsh-ghost-completion` → `super-vibe-bot`。
- 随之一并改名（都是“名字”，不是新功能）：
  - 插件管理里显示的 loader 模块名、bundle 行 `id`/`name`、客户端模块 id
  - API 路由前缀 `/super-vibe-bot/api/*`
  - 调试桥 `window.__superVibeBot`
  - localStorage 前缀 `super-vibe-bot.*`
  - 设置卡片 key、locale 标题（Super Vibe Bot）
  - 安装器 bin（`super-vibe-bot-install`）、默认安装目录
  - 适配器包名：`opencode-super-vibe-bot`、`super-vibe-bot-vscode`、VS Code 配置键 `superVibeBot.*`
- **浏览器端旧状态自动迁移**：首次加载把 `dsh-ghost-completion.*` 复制到 `super-vibe-bot.*`
  （学习词库 / 导入词库 / 键位 / 分层开关 / 路由选择），新键已存在则不覆盖。

### 说明

- 0.11.0 里预告“0.12.0 移除 MCP 工具别名”顺延到 **0.13.0**；本版保留 `ghost_*` 别名，
  旧 MCP 客户端不会中断。
- 测试数量不变（101 项 + 客户端冒烟，含新增的迁移断言）。

### 升级（breaking：包名变了）

旧版本不能“原地升级”，需要重装一次：

```bash
dsh plugin --profile <profile 名> remove dsh-ghost-completion
dsh plugin --profile <profile 名> add <本目录路径或仓库链接>
```

或者重跑一键安装器。装完重启 DSH；浏览器端状态会被插件自动迁移，不需要重新配置。
完整说明见 `docs/MIGRATION-0.12.0.md`。

## [0.11.0] — 2026-12-06 — OpenCode TUI 适配 + MCP 命名统一

### 新增

- **OpenCode TUI 适配**（`adapters/opencode/tui.tsx`）：输入框内联 ghost text、CJK/软换行光标定位、
  多行折行、状态行、`/super-vibe-bot` 设置页、模型选择、外部词库导入与流量估算；
  Tab 采用并链式预测，Shift+Tab 换候选，Esc 忽略。
- OpenCode server 端只负责自动挂载 MCP；`/ghost <前缀>` 命令不再注册（server command 拿不到草稿）。
- 英文版 README（现为仓库主页 `README.md`）与中文版 `README.zh.md`、`docs/demo/` 演示素材。

### 变更（破坏性，已有配置需迁移）

- MCP server 名改为 `super-vibe-bot-mcp`；四个工具改名为
  `super_vibe_bot_complete` / `super_vibe_bot_dicts` / `super_vibe_bot_direction` /
  `super_vibe_bot_stats`。
- **0.11.x 兼容旧工具名**：服务端仍接受 `ghost_*` 作为弃用别名，`tools/list` 只公布新名；
  0.12.0 移除别名。旧 server key 仍可启动，但建议改为 `super-vibe-bot-mcp`。
- OpenCode 斜杠命令改为 `/super-vibe-bot`（设置页）；命令面板/设置页名称统一为 `Super Vibe Bot`。

### 修复

- MCP `serverInfo.version` 之前硬编码为 `0.9.0`，现在从 `package.json` 读取，避免与包版本漂移。
- OpenCode 不再注册无法补全当前输入的词库 slash command。

### 回滚

- 合并前备份与回滚步骤见 docs/MIGRATION-0.11.0.md。
- 完整步骤见 `docs/MIGRATION-0.11.0.md`。

## [0.10.1] — 2026-11-17 — 安装器路径修正

### 修复

- 只装 `--target mcp|vscode|opencode` 时，计划里引用的路径原来指向「尚未创建的 DSH 插件目录」，
  现在改为当前文件所在目录；只有包含 `--target dsh` 时才用稳定目标目录。
- 从 npx 缓存运行时给出提示：缓存清理后路径失效，建议先 `--target dsh --apply` 或 git clone。

## [0.10.0] — 2026-11-17 — 一键安装

### 新增

- **`scripts/install.mjs`**：零依赖安装器，默认 dry-run（只打印编号步骤与验证方法），
  `--apply` 才执行「复制运行时文件 + 注册到 DSH profile」。有 `dsh` CLI 时走
  `dsh plugin add`；没有时回退到 `pnpm --dir <profile> add link:<dir>`，
  并在写盘前备份 profile 的 `package.json`（`package.json.bak-ghost-*`）。
- `--target dsh|mcp|vscode|opencode|all`、`--profile`、`--dir`、`--json`、`--help`。
- `bin` 暴露为 `ghost-completion-install`，可用
  `npx -y github:cyc-uxt/dsh-ghost-completion-modular -- --profile <名字> --apply`。
- README 新增「一键安装（AI 可直接执行）」：给自己的一行命令 + 可整段丢给 AI 的指令块
  （含 dry-run 先行、成功判据、失败时不要乱改 profile 的约束）。
- `tests/install.test.mjs` 5 条：参数解析、计划形状、缺 profile 时告警、
  `--apply` 只复制运行时而不含 .git/tests、`--help`。

### 修复

- 复制实现改为显式递归：`fs.cpSync` 在 Windows + Node 24 上会触发原生崩溃
  （STATUS_STACK_BUFFER_OVERRUN）。

## [0.9.0] — 2026-11-17 — 开源化与多端适配

从「能用的私有插件」走向「可以被别人采用的插件」。

### 变更

- **协议改为 AGPL-3.0-or-later**（原 MIT）：允许商用与修改，分发衍生版须同样开源；
  作为网络服务提供时须向使用者提供源码（§13）。
- 新增 LICENSE、THIRD_PARTY_NOTICES.md（prompts.chat CC0 / Prompt-Engineering-Guide MIT），
  README 增加「隐私：会把什么发出去」，逐项列出请求里包含的文本与上限。

### 新增

- **MCP server**（dapters/mcp/server.mjs）：stdio + JSON-RPC，四个确定性工具
  ghost_complete / ghost_dicts / ghost_direction / ghost_stats；Claude Code、
  Codex CLI、OpenCode 通用，不联网、不调用模型。
- **VS Code 扩展**（dapters/vscode）：InlineCompletionItemProvider，编辑器原生 ghost text。
- **OpenCode 插件**（dapters/opencode）：ctx.mcp.transform 自动挂载 MCP，
  并注册 /ghost 命令。
- **词包分发底座**：scripts/pack.mjs（validate / index / new）+ packs/index.json 目录
  + GET /api/packs + docs/PACKS.md。

### 工具

- 测试从 78 条增至 93 条：MCP 集成 7 条（真实 spawn 子进程）、适配器 4 条、词包工具 4 条。
## [0.8.0] — 2026-11-06 — 分层开关 + 回显修复

依据真实埋点（1626 次展示 / 267 次接受 / 16.8%）重新配置默认值。

### 新增

- **每种词条一个开关**（设置页「词条类型」）：个人词库 / 约束短语 / 名词术语 / 外部导入 /
  方向轨迹 / 斜杠指令 / 模型整句预测 / 回合建议，逐层可关；开关旁直接显示该层实测「展示 / 接受 / 接受率」。
- 默认值按数据决定：个人词库(36.3%)、约束(27.4%)、名词、外部导入、模型(19.4%) 开启；
  回合建议(0.8%)、方向轨迹(0%)、斜杠指令(0%) 默认关闭——省掉约一半模型调用。

### 修复

- **蓝色虚影重复用户已打完的内容**：原防复述仅靠「连续 6 字重合」，草稿短于 6 字时失效，
  且模型改标点/空格后回显也能绕过字符串前缀比较。改为归一化（去空白/标点/符号）双向判定：
  候选以草稿开头 → 丢弃；草稿以候选开头（截断）→ 丢弃；短草稿回显先剥前缀、保留续写。

### 优化

- 提示词补充三条：禁止任何形式的回显（含只改标点）；第一条必须从草稿末尾话题顺势接下去；
  优先「架构式推进」（目标 → 方案比较 → 分步 → 验收），一句话点出下一步该确定什么。

### 测试

- 新增 `tests/echo.test.mjs` 8 条；合计 **68 项通过**。

## [0.7.0] — 2026-11-06 — 计费安全版

这一版只做一件事：**确保插件绝不在用户不知情时花掉别的通道的 token**。

### 修复

- **跨 provider 静默回退导致扣费**（严重）
  设置成 `opencode-go` 套餐模型后，预测仍会消耗原厂 DeepSeek 额度。
  根因：回退链 `routes = [用户选定, 默认路由, ...pickRoute.alternatives]` 会**跨 provider** 逐个重试；
  而 `opencode-go/deepseek-v4.1-flash` 的空返回率约 71%（推理 token 吃满 180 的预算、正文为空），
  失败后自动落到 `deepseek-account/deepseek-v4-pro`（原厂计费），界面上毫无提示。
  实测证据：50 条请求里有 9 条 `deepseek-account/deepseek-v4-pro`，消耗 763 输入 / 336 输出 token。

### 新增

- 设置页「**允许失败时自动换用同一 provider 内的其它模型**」开关，**默认关闭**。
  关闭时只调用用户选定的那一个模型；失败就不显示预测，不产生任何额外调用。
- `tests/fallback.test.mjs` 5 条回归，其中一条直接断言「原厂模型不得混入路由列表」。

### 变更

- 新增 `fallbackPolicyOf()`：只接受 `same-provider`，其余取值一律视作 `none`。
- 新增 `buildAttemptRoutes()`：预测与回合建议共用同一套路由策略，跨 provider 回退的代码路径已删除。
- 文档补 **C7**（扣费根因与证据）与经验第 15 条「花用户的钱必须是显式授权」。

### 已知副作用

- 零回退后，`deepseek-v4.1-flash` 的空返回会表现为「这一次没有虚影」——用可用性换费用安全。
  想提升命中率：把默认模型换成实测更稳的 `claude-haiku-5-5`，或调大 `PREDICT_MAX_TOKENS`（180 偏小）。

## [0.6.0] — 2026-11-05 — 首个发布版本

### 能力

- **三层补全**：词库补全（内置 208 名词 / 389 约束 / 38 指令 + 个人学习 + 外部导入 + 社区包）、
  模型整句预测（词库候选作为正向约束喂给模型）、回合建议（一轮对话后给出 3 条用户视角的下一步）。
- **设置页**：快捷键绑定与占用检测、模型选择与连通性测试、词库浏览与来源筛选、外部词库导入
  （`.txt/.md/.csv/.json`）、流量监控（耗时 + token）、显示优先级说明、各项开关。
- **数据飞轮**：接受信号统计驱动跨层级重排、个人词包导出/导入、`packs/` 社区词包。
- **观测工具**：`/api/health`、`/api/metrics`、`/api/providers`、`/api/probe`、`window.__ghostCompletion.dump()`。

### 修复（首发前积累的 43 项，详见 `docs/ISSUES-AND-IMPROVEMENTS.md`）

- 插件接入：`slots.effect` 用错作用域导致静默不挂载；cordis 服务必须 `inject`；调试桥 `configurable:false`
  导致热更新二次加载崩溃；区间替换误删函数定义导致 `ReferenceError`。
- 输入框：宿主是 **Lexical contenteditable** 而非 textarea；placeholder 渲染在编辑器内部导致「空判定」失效；
  换行未计入文本模型导致偏移漂移、虚影画在上一行；虚影压住右侧原文（改行尾锚点）。
- 模型链路：`deepseek-official` 模型清单为空导致「请求成功但无文本」；opencode-go 需要 `x-opencode-session`；
  单飞锁 + 高延迟把所有请求挡成 `busy`；改为新请求取消在途、硬预算 6s、默认模型按实测延迟排序。
- 预测质量：模型复述用户原话（提示词 + 6 字重合硬闸）；只补一个字（要求整句 + 词库短补全也触发模型）；
  「动作句」而非问句（提示词 + `questionizeToAction` 机械改写）。
- 交互状态机：第二次 TAB 焦点被切走；短补全二次 TAB 重复插入；打空格顶掉回合建议；
  接受后虚影断档；失焦不显示回合建议。

### 测试

- 60 项：引擎 36 / 文本模型 8 / 视角改写 6 / 词包 4 / 回退策略 5 / 客户端冒烟 1（含热更新二次加载与关键函数存在性检查）。
