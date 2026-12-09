# 0.13.0 迁移说明：界面多语言 + MCP 旧工具名移除

版本：`0.13.0`（2026-12-09）

---

## 1. 界面语言（新增）

设置卡片顶部新增 **「语言 / Language」**，可切换：

简体中文 · 繁體中文 · English · 日本語 · 한국어 · Français · Deutsch · Türkçe · فارسی · Español

行为：

- **首次运行跟随浏览器语言**（`zh-Hans` / `zh-Hant` 按浏览器 tag 分流）；之后以插件存储为准。
- 选择保存在 `super-vibe-bot.lang.v1`，重启后沿用。
- 只影响**插件自己的设置卡片**；宿主 UI、系统语言、模型输出语言都不变。
- 波斯语自动使用 RTL 布局（卡片根节点 `dir="rtl"`）。

## 2. MCP 旧工具名移除（破坏性）

0.11.0 起 MCP 工具名统一为 `super_vibe_bot_*`，旧名作为弃用别名保留；本版按计划移除：

| 旧名（已移除） | 新名 |
|---|---|
| `ghost_complete` | `super_vibe_bot_complete` |
| `ghost_dicts` | `super_vibe_bot_dicts` |
| `ghost_direction` | `super_vibe_bot_direction` |
| `ghost_stats` | `super_vibe_bot_stats` |

仍调用旧名的 MCP 客户端会收到 `-32602 unknown tool`。请修改 Codex / Claude Code 等配置里的工具名；
`tools/list` 只公布新名。

## 3. 升级步骤

### DSH

包名未变，不需要卸载重装：

```powershell
cd <插件目录>
git fetch --tags
git checkout v0.13.0
```

然后重启 DSH（新版本客户端才会加载）。

### MCP 客户端

把配置里的工具名从 `ghost_*` 改成 `super_vibe_bot_*`；server key 若还是旧名，建议一并改为
`super-vibe-bot-mcp`（0.11.0 已支持）。

### OpenCode / VS Code

无需改动：TUI 与 VS Code 扩展不依赖 MCP 工具名。

## 4. 回滚

- 回到 `v0.12.x`：语言设置项消失，设置页回到中文；MCP 旧名重新可用。
- 浏览器端语言键 `super-vibe-bot.lang.v1` 会留在 localStorage，回滚后不生效，但不影响其它数据。

## 5. 未包含

- 模型提示词仍是中文，切 UI 语言**不改变**预测/建议的输出语言（另一个功能）。
- DSH 插件管理里的标题/描述由宿主语言决定，不跟插件内开关变化。
