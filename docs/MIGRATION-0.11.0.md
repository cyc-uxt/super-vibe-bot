# 0.11.0 迁移与回滚说明

版本：`0.11.0`（2026-12-06）
目标：合并 OpenCode TUI 适配 + 统一 MCP 命名，同时保持 DSH 行为不变。
合并前备份：

- 目录：`<0.10.1-backup>\`
- 压缩包：`<0.10.1-backup>.zip`
- 0.11.0 合并后快照（用于对比/再次回滚）：`<0.11.0-snapshot>.zip`

---

## 1. 这次改了什么

| 区域 | 0.10.1 | 0.11.0 |
|---|---|---|
| DSH Web 插件 | 原有功能 | **不变**（`src/**` 未改逻辑） |
| MCP server 名 | `ghost-completion` | `super-vibe-bot-mcp` |
| MCP 工具名 | `ghost_complete` / `ghost_dicts` / `ghost_direction` / `ghost_stats` | `super_vibe_bot_complete` / `super_vibe_bot_dicts` / `super_vibe_bot_direction` / `super_vibe_bot_stats` |
| 旧工具名 | 唯一入口 | **0.11.x 仍可用（弃用别名）**，0.12.0 移除 |
| OpenCode | 自动挂载 MCP + `/ghost` 命令 | TUI 内联 ghost + `/super-vibe-bot` 设置页；`/ghost` 移除 |
| 版本 | 0.10.1 | 0.11.0 |

---

## 2. 升级步骤

### 2.1 DSH（应保持不变）

1. 用 0.11.0 目录替换/重装插件：
   ```powershell
   dsh plugin --profile desktop add "<repo>"
   ```
   或继续使用你原来的安装方式。
2. 重启 DSH，验证：
   ```powershell
   curl -s http://127.0.0.1:<端口>/dsh-ghost-completion/api/health
   ```
   期望 `ok=true`、`nouns=208`、`constraints=389`、`commands=38`。
3. 如果 DSH 行为异常，直接按第 3 节回滚；本次没有改 `src/**`，正常情况不需要回滚。

### 2.2 OpenCode（本次新增能力）

1. 在 `opencode.json(c)` 的 `plugins` 里指向目录：
   ```jsonc
   {
     "$schema": "https://opencode.ai/config.json",
     "plugins": ["G:\\super_vibe_bot\\adapters\\opencode"]
   }
   ```
   或按你本地 OpenCode 的配置位置（TUI 用 `cli.json`）写。
   当前机器的 OpenCode 配置实际指向
   `%USERPROFILE%\.config\opencode\vendor\super-vibe-bot\adapters\opencode`；
   该 vendor 目录已同步到 0.11.0（保留其 `node_modules`），重启/重载 OpenCode 即可。
2. 重启 OpenCode / 热重载插件。
3. 验证：
   - 输入框打几句中文，停顿后出现灰字；
   - `Tab` 采用，`Shift+Tab` 换候选，`Esc` 忽略；
   - `/super-vibe-bot` 能打开设置页；
   - 命令面板有 `Super Vibe Bot: 立即预测` 等入口。
4. 如果 OpenCode 里还有旧的 `ghost-completion` MCP server，删掉/禁用它，避免和新的
   `super-vibe-bot-mcp` 重复。

### 2.3 Codex / Claude Code（MCP）

新配置（推荐）：

```toml
# ~/.codex/config.toml
[mcp_servers.super-vibe-bot-mcp]
command = "node"
args = ['<repo>\adapters\mcp\server.mjs']
```

```bash
# Claude Code
claude mcp add super-vibe-bot-mcp -- node "<repo>\adapters\mcp\server.mjs"
```

旧配置不一定要立刻改：0.11.x 仍接受 `ghost_*` 工具名作为别名，但 `tools/list` 只显示新名；
建议把配置和提示词里的旧名更新掉，0.12.0 会移除别名。

---

## 3. 回滚到 0.10.1（出问题时）

### 方式 A：用目录备份（最快）

```powershell
# 1) 停止 DSH / OpenCode
# 2) 把当前目录改名保留，便于排查
Rename-Item "<repo>" "<repo>_0.11.0_failed_$(Get-Date -Format yyyyMMdd_HHmmss)"
# 3) 还原备份
Copy-Item "<0.10.1-backup>" "<repo>" -Recurse
# 4) 重启 DSH / OpenCode
```

### 方式 B：用 zip

```powershell
Expand-Archive "<0.10.1-backup>.zip" "<repo>_restore" -Force
# 确认内容后，用 <repo>_restore 替换 <repo>
```

### 回滚后检查

```powershell
# DSH
curl -s http://127.0.0.1:<端口>/dsh-ghost-completion/api/health
# MCP（旧名）
node <repo>\adapters\mcp\server.mjs
# 输入 initialize + tools/list，确认 ghost_* 工具名
```

OpenCode 回滚：把 `plugins` 指回旧目录/旧版本，或移除 0.11.0 的 `adapters/opencode` 配置；
旧的 `/ghost` 命令在 0.11.0 已移除，回滚后才会恢复。
本次同步过的 OpenCode vendor 备份在
`<opencode-vendor-backup>\`（含旧 `node_modules` 与旧适配器）；
回滚 OpenCode 时把该目录还原回 `%USERPROFILE%\.config\opencode\vendor\super-vibe-bot` 即可。

---

## 4. 已知缺口（0.11.0）

- OpenCode TUI 设置页仍显示“个人词库 / 回合建议”开关，但当前 TUI **没有实现**个人学习数据和
  回合建议；这两个开关是展示位，后续补齐或隐藏。
- OpenCode TUI 依赖 `renderer.currentFocusedEditor`、`editor.lineInfo`、`insertText` 等 OpenTUI
  接口，不是 OpenCode 公共插件 API 的稳定承诺；当前只验证 OpenCode 2.1.4。
- `tui.tsx` 目前没有自动化测试/类型检查；101 条测试覆盖的是引擎、MCP、安装器等原有部分。
- `adapters/opencode/package.json` 的 `files` 只有 `index.js / tui.tsx / README.md`；单独发布 npm
  包会缺 `../common.mjs` 与 `../../src/...`，在仓库内使用没问题。

这些不影响 DSH；如果 OpenCode 侧出问题，按第 3 节回滚即可。

---

## 5. 快速验收命令

```powershell
# 0.11.0 版本
node -e "console.log(require('G:/super_vibe_bot/package.json').version)"
# 101 条测试
cd <repo>
node --test "tests/*.test.mjs"
node tests/client-smoke.mjs
# MCP 新工具名
# 用 initialize + tools/list，期望 super_vibe_bot_* 四个工具
```
