# 0.12.0 改名迁移说明

版本：`0.12.0`（2026-12-09）

目标：把包内标识从 `dsh-ghost-completion` 统一为 `super-vibe-bot`——**只改名，不改行为**。

---

## 1. 这次改了什么

| 区域 | 0.11.0 | 0.12.0 |
|---|---|---|
| 包名 / 插件 id | `dsh-ghost-completion` / `dsh-external/dsh-ghost-completion` | `super-vibe-bot` / `dsh-external/super-vibe-bot` |
| 插件管理显示名（loader 模块名） | `dsh-ghost-completion` | `super-vibe-bot` |
| API 路由 | `/dsh-ghost-completion/api/*` | `/super-vibe-bot/api/*` |
| 调试桥 | `window.__ghostCompletion` | `window.__superVibeBot` |
| localStorage 前缀 | `dsh-ghost-completion.*` | `super-vibe-bot.*` |
| 设置卡片标题 | Ghost Completion / 幽灵补全 | Super Vibe Bot |
| 安装器 bin / 默认目录 | `ghost-completion-install` / `~/.dsh/plugins/ghost-completion` | `super-vibe-bot-install` / `~/.dsh/plugins/super-vibe-bot` |
| 适配器包名 / VS Code 配置键 | `opencode-ghost-completion` / `ghost-completion-vscode` / `ghostCompletion.*` | `opencode-super-vibe-bot` / `super-vibe-bot-vscode` / `superVibeBot.*` |
| MCP server / 工具名 | `super-vibe-bot-mcp` / `super_vibe_bot_*`（0.11.0 已改） | 不变 |

没有改动：预测/虚影算法、设置页、计费策略、OpenCode TUI 功能、MCP 工具名。

## 2. 升级步骤（DSH）

因为包名变了，不能原地 `pnpm update`：

```powershell
dsh plugin --profile <profile 名> remove dsh-ghost-completion
dsh plugin --profile <profile 名> add "<本目录路径>"
```

或者重跑一键安装器：

```powershell
npx -y github:cyc-uxt/super-vibe-bot -- --target dsh --profile <profile 名> --apply
```

重启 DSH 后验证：

```powershell
curl -s http://127.0.0.1:<端口>/super-vibe-bot/api/health
```

期望返回 `ok=true`、`nouns=208`、`constraints=389`、`commands=38`。

## 3. 数据迁移

插件首次加载时，会把浏览器端旧键复制到新前缀：

- 学习词库、导入词库、键位、分层开关、模型/路由选择
- 新键已存在则不覆盖；旧键保留不删

所以升级后不需要重新配置。DSH 设置页里的开关/词库应在 0.12.0 下原样出现。

## 4. 回滚

- 装回 0.11.x：先 `remove super-vibe-bot`，再 `add <0.11.x 目录>`。
- 浏览器端旧键仍在，0.11.x 直接读旧前缀，无需操作；0.12.0 期间新产生的学习词条在
  `super-vibe-bot.*` 下，回滚后不会丢，但 0.11.x 不会继续使用。
- MCP 工具别名本版未删，回滚不影响 MCP 客户端。

## 5. 未包含（版本管理说明）

- 0.11.0 预告的“移除 MCP 工具别名”顺延到 **0.13.0**：本版保留
  `ghost_complete` / `ghost_dicts` / `ghost_direction` / `ghost_stats` 四个别名。
- 设置页深色主题、预测/虚影逻辑：本版未改。
