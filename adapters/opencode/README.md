# Super Vibe Bot · OpenCode 适配

把 super-vibe-bot 的**本地词库**和**下一句预测**接到 OpenCode TUI 上。适配目标是
**OpenCode 2.1.4（CLI/TUI）**：不改 OpenCode 源码，使用 OpenCode 插件 API 和 OpenTUI
渲染接口；其中 `renderer.currentFocusedEditor` / `editor.lineInfo` 是 OpenTUI 底层接口，
不在 OpenCode 公开插件 API 的稳定承诺范围内（见“已知限制”）。不依赖 Desktop/GUI。

适配包含两部分：

| 部分 | 文件 | 作用 |
|---|---|---|
| server | `index.js` | 自动挂载本地词库 MCP server |
| TUI | `tui.tsx` | 输入框内联下一句预测、状态行、`/super-vibe-bot` 设置页、命令面板入口 |

TUI 预测走 `client.generate.text`（`POST /api/experimental/generate`）：一次**无状态生成**，
只发送「预测规则 + 最近几条对话 + 草稿末尾 + 词库命中 + 可选工作方向」，不会把整段会话历史
塞进去，也不写会话、不跑工具循环。接受候选用 `renderer.currentFocusedEditor.insertText()`，
所以按 Tab 就是把句子直接接在草稿后面。相比 `session.generate`，每次请求从十几万 token
降到一两千 token，延迟通常 1–10 秒。

---

## 功能

### 1. 输入框内联 ghost text

- 停顿（默认 900ms）后，候选以**灰色幽灵文本**画在光标后面，和草稿在同一行：

  ```
  先确认波特率|，再把 TX/RX 短接做一次回环测试。
  ```

  `|` 前是已输入的草稿，后面是灰字候选；灰字不会被提交，也不进入草稿。
- 光标处保留一个块状光标格；只有光标停在**草稿末尾**时才显示预测。
- 候选超过当前行剩余宽度时自动折行：首行贴着 caret，后续行从输入框左侧开始；
  输入框会临时增高容纳灰字（最多 5 行，超出以 `…` 结尾），隐藏后恢复原高度。
- `Tab` 采用当前候选，并**立刻预测下一句**，可以连续 Tab 链式续写；
  `Shift+Tab` 跳过这条，当前候选用完时换一个思路；`Esc` 忽略当前草稿的预测。
- 只有以下条件全部满足才会请求模型：
  - 光标在草稿末尾；
  - 位于新会话首页，或现有会话空闲；
  - keymap 处于 `base` 模式（没开对话框）；
  - 草稿不以 `/`、`!` 开头，也不在 `@文件` 补全中；
  - 可以空白开始；非空草稿不少于「最少字数」（默认 2 字），且「模型整句预测」开关打开。

### 2. 输入框上方状态行

只在请求中、有候选或出错时占一行，平时不占布局高度：

```
▸ 候选预览                    1/3 · Tab 采用 · Shift+Tab 换一条 · Esc 忽略
```

- 请求中：`Super Vibe Bot 思考中…`
- 出错：`Super Vibe Bot 预测失败：<原因>`
- 有候选：候选预览 + 序号 + 按键提示

### 3. 设置页（`/super-vibe-bot`）

`↑↓` 选择、`←→` / 空格 / Enter 修改、`Esc` 返回；行数多时自动滚动。包含：

- 总开关、**预测模型**（跟随会话 / 指定 provider+model）
- **外部词库**导入 / 浏览 / 清空
- **预测流量**：请求次数、失败数、平均/最近耗时、估算 token 入/出
- **当前会话真实 tokens**：输入 / 输出 / 推理 / 缓存读写
- 接受键、忽略键、最少字数、候选条数、停顿时长
- 词库与预测层开关（布局与 DSH 设置页一致；个人词库 / 回合建议在 TUI 侧尚未实现，
  目前是展示位，见“已知限制”）

修改立即写入 TUI 持久化 storage，重启后保留。模型选择存 `{ providerID, modelID }`，
空值表示跟随当前会话。

### 4. 命令

| 入口 | 作用 |
|---|---|
| 命令面板「Super Vibe Bot: 立即预测」 | 不等停顿，立即预测当前草稿（`Ctrl+P` 打开命令面板） |
| 命令面板「Super Vibe Bot: 选择预测模型」 | 从当前 location 的模型列表里选预测模型，或改回「跟随会话」 |
| 命令面板「Super Vibe Bot: 导入词库文件」 | 输入文件路径，导入 `.txt/.md/.csv/.json` 外部词库 |
| `/super-vibe-bot` | 打开设置页 |

> 原仓库 `/ghost <前缀>` 的词库补全命令在 OpenCode 2.1.4 里拿不到输入框草稿，
> 空参数会静默无响应；这个适配不再注册单独的词库 slash command。词库能力通过
> 内联预测（自动把词库命中作为提示）和 MCP 工具（`super_vibe_bot_*`）保留。

### 5. MCP 工具

server 端自动挂载 `adapters/mcp/server.mjs`，注册名为 `super-vibe-bot-mcp`，五个工具：

```
super_vibe_bot_complete / super_vibe_bot_dicts / super_vibe_bot_direction / super_vibe_bot_stats / super_vibe_bot_explore
```

安装后在 `opencode mcp list` 里应看到 `super-vibe-bot-mcp connected`。工具不联网、不调用模型，
只跑本地词库与匹配算法。

---

## 安装

在 `opencode.json(c)` 的 `plugins` 数组里指向本目录（相对路径以配置文件所在目录为基准，
也可以写绝对路径或用 `file:///`）：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["./super-vibe-bot/adapters/opencode"]
}
```

`package.json` 同时导出：

```jsonc
{
  "exports": {
    ".": "./index.js",
    "./tui": "./tui.tsx"
  }
}
```

依赖 `@opencode/plugin`（OpenCode 插件 SDK，锁 `2.1.4`）。JSX 所需的 `@opentui/core`、
`@opentui/solid`、`solid-js` 由 OpenCode TUI 在运行时提供，因此列为可选 peerDependencies，
不需要在本目录安装。

> 改了 `tui.tsx` 或 `package.json` 后，TUI 的插件目录 watcher 会自动热重载
> （re-import + deactivate/activate），一般不用重启；只有**首次**新增 `./tui` 导出、
> 旧版本没有可替换实例时才需要重启一次。

---

## 数据边界与隐私

- 预测请求只包含：预测规则、最近 6 条对话摘要、草稿末尾（≤1600 字符）、最多 4 条词库命中、最近 6 条跳过记录、
  可选的工作方向。
- 不发送完整会话历史、不上传词库文件、不写会话记录、不跑工具循环。
- 请求走当前会话模型或设置里指定的模型，也就是你已经在用的 provider；插件本身不保存密钥、
  没有遥测。
- 设置页的 token 数是**本地估算**：`generate.text` 只返回 `{ text }`，OpenCode 2.1.4 不把
  usage 回传给 TUI；CJK 按 1 字 ≈ 1 token、其他字符按 4 字符 ≈ 1 token 估算。
  会话 tokens 行来自当前会话的真实统计。

---

## 命名与迁移

插件对外名称统一为 **Super Vibe Bot**。从旧版升级时注意这些入口已改名（破坏性）：

| 旧 | 新 |
|---|---|
| `/ghost-settings` | `/super-vibe-bot` |
| MCP server `super-vibe-bot` | `super-vibe-bot-mcp` |
| `ghost_complete` | `super_vibe_bot_complete` |
| `ghost_dicts` | `super_vibe_bot_dicts` |
| `ghost_direction` | `super_vibe_bot_direction` |
| `ghost_stats` | `super_vibe_bot_stats` |

原仓库的 `/ghost <前缀>` 词库命令**没有移植**：OpenCode 的 server command 拿不到输入框草稿，
保留它只会得到一个必须带参数、却补全不了当前输入的命令。词库能力由内联预测的 hints 和
MCP 工具承担。

MCP 工具改名会影响**所有** MCP 客户端（Claude Code、Codex CLI 等）：已有客户端配置或
提示词里写死的 `ghost_*` 需要同步更新，或重新添加 MCP server。

以下**内部标识**刻意保持不变，避免清空设置或让现有配置失效：

| 位置 | 标识 |
|---|---|
| TUI / server 插件 id | `super-vibe-bot.tui` / `super-vibe-bot` |
| 设置持久化键 | `plugin.super-vibe-bot.tui.settings` |
| 设置页路由 | `ghost.settings` |
| keymap 命令 id | `ghost.accept` / `ghost.next` / … |
| npm 包名 / bin | `super-vibe-bot` / `super-vibe-bot-install` |
| DSH 浏览器端 localStorage | `super-vibe-bot.*` |

这些不是用户可见入口；如果未来要彻底改名，需要单独做设置迁移（storage key）和插件 id 迁移。

---

## 实现说明

```tsx
// tui.tsx
// 1. 输入框上方的状态行（思考中 / 候选序号 / 按键提示）
context.ui.slot({ append: "session.composer.top", render: () => <StatusLine /> })

// 2. 画在光标处的 ghost；超过一行时用第二个节点画折行内容
const ghost = new TextRenderable(context.renderer, {
  position: "absolute", top: -1, zIndex: 1000, wrapMode: "none", truncate: false,
})
context.renderer.root.add(ghost)

// 每个轮询周期：用 editor.lineInfo 的 display 列布局把 caret 映射到屏幕格子，
// 再把候选写成 StyledText 画在 caret 处（含一个块状光标格）。
ghost.left = editor.screenX + caret.col
ghost.top = editor.screenY + caret.row

context.ui.router.register({ name: "ghost.settings", render: () => <SettingsPage /> })

context.keymap.layer(() => ({
  mode: "global",
  priority: 20,
  commands: [
    { id: "ghost.accept", bind: acceptBind(), enabled: () => visible(), run: accept },
    // ...
  ],
}))
```

- 预测轮询 `renderer.currentFocusedEditor.plainText`，最多 400ms 一次；文本变化后按
  「停顿时长」防抖。
- ghost 是挂在 `renderer.root` 上的绝对定位文本节点，**不是**编辑器缓冲区的一部分：
  不会被提交，接受时用 `insertText()` 插到光标处。
- 光标位置用 `editor.lineInfo` 的 `lineStartCols` / `lineWidthCols` 计算，单位是显示格
  （CJK 算 2 格、换行算 1 格），和 `editor.cursorOffset` 同一套坐标；不用
  `visualCursor.visualCol`（那个对 CJK 少算一半）。软换行和 `scrollY` 一起处理。
- 候选超过当前行剩余宽度时，`wrapGhostText()` 按显示格折行：首行贴着 caret，后续行用第二个
  TextRenderable 画在输入框左侧，同时把 textarea 的 `height` 临时调到需要的高度（隐藏时设回
  `undefined` 让宿主的自动高度生效）。因为输入框是底部对齐的，增高后会向上移动，折行后
  16ms 再重新定位一次 ghost。
- `Tab` 接受后清空 `lastAccepted`，立刻用新草稿再发一次 `generate.text`，所以可以连续 Tab
  链式续写；`Esc` 仍会把当前草稿记为“已忽略”，不立刻重算。
- `generate.text` 返回 `{ text }`，按行清洗（去掉编号/引号/回显草稿）后取前 N 条；草稿回显会
  切成「新增部分」再追加，避免重复。
- 外部词库按 DSH 的 `parseImportText` 规则解析，最多保留 2000 条；命中草稿尾部时作为提示词
  hints 参与预测，不进入内置词典索引。
- 设置页/快捷键层在 `modal`（对话框）时不会抢键；命令面板的「立即预测」也只在空闲时执行。

---

## 与其他适配器的边界

这次适配以 OpenCode 为目标，其他端的行为如下：

| 适配器 | 影响 |
|---|---|
| **DSH 浏览器端** | 代码未改；`src/client.js` 是生成产物，不应手工编辑。 |
| **VS Code 扩展** | 未改。 |
| **MCP 客户端（Claude Code / Codex 等）** | 共享的 `adapters/mcp/server.mjs` 改了 server 名和工具名，属于**有意的全局改名**；已有客户端需要更新配置/提示词。OpenCode 里通过 `disconnect` + `connect` 重连即可生效。 |
| **OpenCode** | 本次适配目标；server + TUI 两部分都在 `adapters/opencode/`。 |

本次适配涉及的文件：

```
adapters/opencode/index.js
adapters/opencode/tui.tsx
adapters/opencode/README.md
adapters/opencode/package.json
adapters/opencode/package-lock.json
adapters/mcp/server.mjs
adapters/mcp/README.md
adapters/common.mjs        # 仅注释改名
tests/mcp.test.mjs
README.md
README.zh.md
CHANGELOG.md
```

`src/client.js`、`src/client/*.js`、`src/shared/*.js`、`adapters/vscode/**` 都没有逻辑改动。

---

## 验证

- `node --test "tests/*.test.mjs"`：**101/101 通过**（MCP、engine、install、pack、build 等）。
- `node tests/client-smoke.mjs`：`SMOKE-OK`（DSH 客户端 bundle 未受影响）。
- TUI 离线端到端（真实 OpenTUI 渲染帧）：候选与草稿同一行、状态行显示 `2/3` 与按键、
  Shift+Tab 原位切换、Tab 插入并立刻出现下一句、26 列宽时灰字折到第二行且 textarea 高度增长。
- 线上 MCP：`opencode mcp list` 显示 `super-vibe-bot-mcp connected`；
  直接调用 `super_vibe_bot_stats` 返回词库统计，`super_vibe_bot_complete("串口调")`
  返回 `串口调试 [nouns]`。
- OpenCode 2.1.4 真实 TUI 热重载后插件加载成功，无 WARN/ERROR。

---

## 已知限制

- `renderer.currentFocusedEditor` 与 `editor.lineInfo` 是 OpenTUI 的底层接口，不在 OpenCode
  插件文档承诺范围内。当前 2.1.4 可用；未来若改名，表现是“灰字预测不再出现”，不影响 MCP。
- ghost 是绝对定位覆盖层，用显示列坐标贴在 caret 处；如果宿主以后给输入框加左右 padding
  或滚动条，位置会偏一两个格子，需要跟着调整 `caretCell()`。
- 折行时会把输入框**临时增高**来容纳灰字，隐藏后恢复；最多 5 行，超出以 `…` 结尾。
  如果输入框已经顶到宿主的 `maxHeight`，多出的行可能压到下方的元信息行。
- `generate.text` 只返回 `{ text }`，不返回 usage；设置页 token 数是本地估算，不是账单数据。
- 模型预测会按所选 provider 计费；默认跟随会话模型。`opencode/*-free` 免费额度用尽时，
  状态行会提示，需要到设置里换一个已配置 key 的模型；不确定时先关掉「模型整句预测」。
- OpenCode 2.1.4 只有 CLI/TUI，没有 Desktop/GUI 构建；本适配不包含 `./gui` 面板。
- 个人学习词库与接受统计仍只在 DSH 浏览器端；OpenCode TUI 当前不采集个人学习数据，
  “个人词库”开关是展示位。“回合建议”也只在 DSH 侧实现，TUI 暂未启用。
- `tui.tsx` 没有自动化测试/类型检查；101 条测试覆盖的是引擎、MCP、安装器等原有部分。
- 单独发布 `adapters/opencode` 为 npm 包时，`tui.tsx` 依赖的 `../common.mjs`、
  `../../src/server/prompts.js`、`../../src/shared/engine.js` 不在其 `files` 里；
  在完整仓库内使用没问题，独立发布需要把共享文件一起打包。
