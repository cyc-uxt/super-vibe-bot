/**
 * Super Vibe Bot — OpenCode plugin (server part).
 *
 * OpenCode plugins can register MCP servers through `ctx.mcp.transform`, so the
 * plugin does not re-implement the pipeline: it wires the repo's MCP server into
 * OpenCode automatically. That gives OpenCode the same four tools Claude Code
 * and Codex get from `adapters/mcp/server.mjs`.
 *
 * The upstream `/ghost <prefix>` dictionary command is intentionally not
 * registered here: a server command cannot read the composer draft, so it would
 * only work with an argument and still fail the "complete the current input"
 * promise. Dictionary value stays in the inline prediction hints and the MCP
 * tools. This half only owns the MCP registration; the TUI part lives in
 * `./tui.tsx`.
 *
 * Written against the documented V2 plugin API (`Plugin.define` + `setup(ctx)`).
 * Requires the @opencode/plugin package; see README for wiring.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Plugin } from '@opencode/plugin'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SERVER = path.join(HERE, '..', 'mcp', 'server.mjs')

/* OpenCode's server may run on Bun, so `process.execPath` is not always Node.
   The MCP server is a Node ESM script; fall back to `node` on PATH. */
const NODE = /node(\.exe)?$/i.test(process.execPath ?? '') ? process.execPath : 'node'

export default Plugin.define({
  id: 'ghost-completion',
  async setup(ctx) {
    /* Auto-register the MCP server: four tools show up without editing
       opencode.json by hand. `disabled` (not `enabled`) is the v2 field. */
    await ctx.mcp.transform((editor) => {
      editor.set('super-vibe-bot-mcp', {
        type: 'local',
        command: [NODE, SERVER],
        disabled: false,
      })
    })

    return () => {
      /* Registrations are owned by the transform API; nothing to clean up here. */
    }
  },
})
