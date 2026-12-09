#!/usr/bin/env node
/**
 * Super Vibe Bot — MCP server (stdio).
 *
 * Exposes the deterministic half of the plugin to any MCP client (Claude Code,
 * Codex CLI, OpenCode, or your own tooling): dictionary completion, dictionary
 * search, session direction and stats. No network, no model calls — the model
 * tier stays in the host that owns the account.
 *
 * Protocol: JSON-RPC 2.0 over newline-delimited stdin/stdout (MCP stdio
 * transport). One response per request line; notifications are ignored.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { completeFor, directionFor, searchEntries, stats, PKG_DIR } from '../common.mjs'

const PKG = JSON.parse(readFileSync(path.join(PKG_DIR, 'package.json'), 'utf8'))
const SERVER_INFO = { name: 'super-vibe-bot-mcp', version: typeof PKG.version === 'string' ? PKG.version : '0.0.0' }
const SUPPORTED_PROTOCOLS = ['2024-11-05', '2025-03-26', '2025-06-18']
const FALLBACK_PROTOCOL = '2024-11-05'

const TOOLS = [
  {
    name: 'super_vibe_bot_complete',
    description: 'Complete the token in front of the caret using the local dictionary (nouns / prompt constraints / slash commands). Returns ranked candidates with their source layer.',
    inputSchema: {
      type: 'object',
      properties: {
        prefix: { type: 'string', description: 'Text before the caret. Only the trailing token is matched.' },
        limit: { type: 'number', description: 'Max candidates (default 5, max 20).' },
      },
      required: ['prefix'],
      additionalProperties: false,
    },
  },
  {
    name: 'super_vibe_bot_dicts',
    description: 'Search the builtin dictionary and community packs by substring. Use it to find prompt constraints, domain nouns or slash commands.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Substring to look for (case-insensitive). Empty returns the head of the dictionary.' },
        layer: { type: 'string', enum: ['nouns', 'constraints', 'commands'], description: 'Restrict to one layer.' },
        limit: { type: 'number', description: 'Max entries (default 20, max 100).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'super_vibe_bot_direction',
    description: 'Detect the work domain and the next stage from session tokens (e.g. ["串口","烧录"] → 嵌入式/MCU, next suggestions).',
    inputSchema: {
      type: 'object',
      properties: {
        tokens: { type: 'array', items: { type: 'string' }, description: 'Recent user tokens / keywords.' },
      },
      required: ['tokens'],
      additionalProperties: false,
    },
  },
  {
    name: 'super_vibe_bot_stats',
    description: 'Dictionary size and pack count (sanity check after install).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
]

const textResult = (text) => ({ content: [{ type: 'text', text }] })

/* 0.10.x clients still call ghost_*; keep them as deprecated aliases for one
   release so an existing Codex/Claude config does not break mid-session.
   They are intentionally not listed in tools/list; canonical names are the
   super_vibe_bot_* tools. 0.12.0 is rename-only, so the planned alias removal
   moved to 0.13.0 — keep the map until then. */
const LEGACY_TOOL_ALIASES = {
  ghost_complete: 'super_vibe_bot_complete',
  ghost_dicts: 'super_vibe_bot_dicts',
  ghost_direction: 'super_vibe_bot_direction',
  ghost_stats: 'super_vibe_bot_stats',
}

class RpcError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function callTool(name, args) {
  const canonical = LEGACY_TOOL_ALIASES[name] ?? name
  switch (canonical) {
    case 'super_vibe_bot_complete': {
      const prefix = typeof args.prefix === 'string' ? args.prefix : ''
      if (prefix === '') throw new RpcError(-32602, 'prefix must be a non-empty string')
      const items = completeFor(prefix, args.limit)
      if (items.length === 0) return textResult('（没有匹配的候选）')
      return textResult(items.map((item, index) => `${index + 1}. ${item.text}    [${item.layer}]`).join('\n'))
    }
    case 'super_vibe_bot_dicts': {
      const items = searchEntries(typeof args.query === 'string' ? args.query : '', args.layer, args.limit)
      if (items.length === 0) return textResult('（没有匹配的词条）')
      return textResult(items.map((item) => `- ${item.text}    [${item.layer}${item.cat !== '' ? '/' + item.cat : ''}]`).join('\n'))
    }
    case 'super_vibe_bot_direction': {
      const list = Array.isArray(args.tokens) ? args.tokens : []
      const direction = directionFor(list)
      if (direction === null) return textResult('（没有识别到工作方向）')
      const lines = [`领域：${direction.domain}`, `阶段：${direction.stageIndex < 0 ? '未确定' : direction.stageIndex + 1}`]
      if (direction.next.length > 0) {
        lines.push('下一站建议：')
        for (const item of direction.next) lines.push(`- ${item}`)
      }
      return textResult(lines.join('\n'))
    }
    case 'super_vibe_bot_stats': {
      const s = stats()
      return textResult(`词库 v${s.version}：名词 ${s.nouns} / 约束 ${s.constraints} / 指令 ${s.commands}；社区包新增 ${s.packs} 条；领域 ${s.domains} 个`)
    }
    default:
      throw new RpcError(-32602, `unknown tool: ${name}`)
  }
}

function handle(request) {
  const method = request.method
  const params = request.params !== null && typeof request.params === 'object' ? request.params : {}

  if (method === 'initialize') {
    const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
    return {
      protocolVersion: SUPPORTED_PROTOCOLS.includes(requested) ? requested : FALLBACK_PROTOCOL,
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions: '本地词库补全：super_vibe_bot_complete 给候选，super_vibe_bot_dicts 搜词条，super_vibe_bot_direction 判断工作方向。不联网、不调用模型。',
    }
  }
  if (method === 'ping') return {}
  if (method === 'tools/list') return { tools: TOOLS }
  if (method === 'tools/call') {
    const name = typeof params.name === 'string' ? params.name : ''
    const args = params.arguments !== null && typeof params.arguments === 'object' ? params.arguments : {}
    try {
      return callTool(name, args)
    } catch (error) {
      if (error instanceof RpcError) throw error
      return { content: [{ type: 'text', text: `调用失败：${error instanceof Error ? error.message : String(error)}` }], isError: true }
    }
  }
  if (method === 'resources/list') return { resources: [] }
  if (method === 'prompts/list') return { prompts: [] }
  throw new RpcError(-32601, `method not found: ${method}`)
}

let buffer = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buffer += chunk
  let newline = buffer.indexOf('\n')
  while (newline !== -1) {
    const line = buffer.slice(0, newline).trim()
    buffer = buffer.slice(newline + 1)
    if (line !== '') dispatch(line)
    newline = buffer.indexOf('\n')
  }
})

function send(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}

function dispatch(line) {
  let request = null
  try {
    request = JSON.parse(line)
  } catch (error) {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } })
    return
  }
  if (request === null || typeof request !== 'object') return
  /* Notifications (no id) must not be answered. */
  const isNotification = request.id === undefined || request.id === null
  try {
    const result = handle(request)
    if (!isNotification) send({ jsonrpc: '2.0', id: request.id, result })
  } catch (error) {
    if (isNotification) return
    const code = error instanceof RpcError ? error.code : -32603
    send({ jsonrpc: '2.0', id: request.id, error: { code, message: error instanceof Error ? error.message : String(error) } })
  }
}

process.stdin.on('end', () => process.exit(0))
