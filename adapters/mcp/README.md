# Super Vibe Bot · MCP server

把插件的**确定性部分**（词库补全、词条搜索、方向识别）暴露成 MCP 工具，任何 MCP 客户端都能接：Claude Code、Codex CLI、OpenCode、Claude Desktop、你自己的 agent。

**不联网、不调用模型**——这里只跑本地词库与匹配算法。模型整句预测仍留在 DSH 那一侧（它需要宿主的 `llm` 服务）。

## 工具

| 工具 | 作用 | 典型用法 |
|---|---|---|
| `super_vibe_bot_explore` | 让当前宿主模型结合用户的感受探索可能性 | 参数可空，或提供 `idea` 与 `reactions` |
| `super_vibe_bot_complete` | 光标前 token 的补全候选 | “我这里打到「串口调」了，给几个候选” |
| `super_vibe_bot_dicts` | 按子串搜索词条（可限定层） | “有哪些边界类约束？” → `layer: constraints` |
| `super_vibe_bot_direction` | 从会话关键词判断领域与下一站 | `tokens: ["串口","烧录"]` → 嵌入式/MCU + 下一步建议 |
| `super_vibe_bot_stats` | 词库规模自检 | 装完确认 208/389/38 |

> 0.11.0 起工具名统一为 `super_vibe_bot_*`。旧名 `ghost_complete` / `ghost_dicts` /
> `ghost_direction` / `ghost_stats` 在 0.13.0 已**移除**，`tools/list` 只公布新名；
> 仍在使用旧名的 Codex/Claude 配置请改成 `super_vibe_bot_*`。

## 启动

```bash
node adapters/mcp/server.mjs
```

stdio 传输，JSON-RPC 2.0，逐行消息。手动试一下：

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | node adapters/mcp/server.mjs
```

## 接入各家

### Claude Code

```bash
claude mcp add super-vibe-bot-mcp -- node /绝对路径/super-vibe-bot/adapters/mcp/server.mjs
```

或写进项目的 `.mcp.json`：

```json
{
  "mcpServers": {
    "super-vibe-bot-mcp": {
      "command": "node",
      "args": ["/绝对路径/super-vibe-bot/adapters/mcp/server.mjs"]
    }
  }
}
```

### OpenCode

`opencode.json(c)`（V2 的结构是 `mcp.servers`，不是直接挂在 `mcp` 下）：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "super-vibe-bot-mcp": {
        "type": "local",
        "command": ["node", "/绝对路径/super-vibe-bot/adapters/mcp/server.mjs"]
      }
    }
  }
}
```

或用 CLI：`opencode mcp add super-vibe-bot-mcp -- node /绝对路径/.../server.mjs`

工具名会变成 `super-vibe-bot-mcp_super_vibe_bot_complete`。

### Codex CLI

`~/.codex/config.toml`（字段名以你本地 `codex --help` / 官方文档为准，各版本略有差异）：

```toml
[mcp_servers.super-vibe-bot-mcp]
command = "node"
args = ["/绝对路径/super-vibe-bot/adapters/mcp/server.mjs"]
```

### Claude Desktop / 其它

`claude_desktop_config.json` 与上面的 `.mcp.json` 同构（`mcpServers` 字段）。

## 在终端里实际怎么用

OpenCode TUI 另有 `adapters/opencode/tui.tsx` 做输入框内联预测；MCP 的用法仍是“让模型帮你查/补”：

```
> 我准备写一条提示词，想要“先给方案再动手”这类约束，super_vibe_bot_dicts 找一下
> 我打到「串口调」了，super_vibe_bot_complete 给候选
> 根据我最近在弄的东西（串口、屏幕），super_vibe_bot_direction 看看下一步该做什么
```

## 限制

- 只覆盖词库层；模型整句预测/回合建议需要宿主 `llm`，不在 MCP 里。
- 个人学习库与接受统计存在浏览器 `localStorage`，MCP 进程读不到（跨端同步是后续工作）。
- 工具输出是给模型读的文本，不是补全 UI；真正的“光标处虚影”由 DSH Web、VS Code 和 OpenCode TUI 各自绘制，MCP 不负责渲染。
