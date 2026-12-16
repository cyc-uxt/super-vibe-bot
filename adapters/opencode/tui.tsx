/**
 * Super Vibe Bot — OpenCode TUI part (inline ghost text).
 *
 * The server part (./index.js) mounts the local dictionary MCP server. This
 * part brings the two things the terminal was missing:
 *
 *   1. inline next-sentence prediction drawn as ghost text inside the prompt
 *      itself, using the stateless `client.generate.text` endpoint (no session
 *      context is sent, so a prediction costs a small prompt instead of the
 *      whole transcript);
 *   2. a settings page (open with `/super-vibe-bot` or the command palette)
 *      with layer switches, key choices, model selection, traffic counters and
 *      external dictionary import.
 *
 * Prediction reads the focused editor (`renderer.currentFocusedEditor`) and
 * inserts with `insertText()`. That is OpenTUI surface, not host API: when it
 * is unavailable the ghost text simply never appears.
 *
 * The ghost sits at the caret cell, which we compute from the editor's own
 * `lineInfo` display-column layout (CJK and soft wrap aware), not from
 * `visualCursor` — that one reports character columns, so it drifts on CJK.
 */
import { Plugin } from "@opencode/plugin/tui"
import { StyledText, TextAttributes, TextRenderable, bg, fg } from "@opentui/core"
import { For, Show, createSignal } from "solid-js"
import { existsSync, readFileSync, statSync } from "node:fs"
import { basename, resolve } from "node:path"
import { completeFor, directionFor, stats } from "../common.mjs"
import { rankSuggestions, relatedDraft, recallDraft, createFeedback } from "../../src/shared/rank.js"
import { sensitiveText, reusableCandidate } from "../../src/shared/guard.js"
import { normalizeText } from "../../src/shared/engine.js"
import { PREDICT_SYSTEM_PROMPT, buildPredictUserPrompt } from "../../src/server/prompts.js"

const ROUTE = "ghost.settings"
const FOLLOW_MODEL = ""
const CUSTOM_LIMIT = 2000
const VISIBLE_ROWS = 12
const MAX_GHOST_LINES = 5

/* Same layer set as the DSH overlay (src/client/config.js). Only `llm` gates
   prediction; `nouns` / `constraints` / `commands` gate the dictionary hints
   sent to the model; `direction` adds the session direction hint. The rest is
   kept so the settings page matches the desktop plugin. */
const LAYER_DEFS = [
  { key: "guide", label: "对话复用", hint: "从本轮对话寻找你用过的表达。Shift+Tab 换方向，Esc 收起。" },
  { key: "learned", label: "个人词库", hint: "你自己说过、被沉淀下来的词" },
  { key: "constraints", label: "约束短语", hint: "提示词条款（如“先给方案再动手”）" },
  { key: "nouns", label: "名词术语", hint: "串口调试、LVGL 这类专业名词" },
  { key: "custom", label: "外部导入", hint: "设置页导入的词库文件" },
  { key: "direction", label: "方向轨迹", hint: "技术栈的“下一站”建议" },
  { key: "commands", label: "斜杠指令", hint: "/plan、/gcc 这类命令" },
  { key: "llm", label: "模型整句预测", hint: "开启时草稿和近期对话会发送给模型，关闭后保留词库和本轮复用" },
  { key: "suggest", label: "回合建议", hint: "暖色下一步（DSH 侧能力，TUI 暂未启用）" },
]
const LAYER_DEFAULT = {
  learned: true,
  constraints: true,
  nouns: true,
  custom: true,
  direction: false,
  commands: false,
  guide: true,
  llm: true,
  suggest: false,
}

const ACCEPT_CHOICES = ["tab", "ctrl+space", "ctrl+return"]
const DISMISS_CHOICES = ["escape", "shift+escape"]
const MIN_CHARS = [2, 4, 6, 8]
const DEBOUNCE = [400, 700, 900, 1200]
const CANDIDATE_COUNTS = [1, 2, 3]

const STATS_INITIAL = {
  requests: 0,
  failures: 0,
  totalMs: 0,
  lastMs: 0,
  inputTokens: 0,
  outputTokens: 0,
  lastError: "",
}

const INITIAL = {
  enabled: true,
  accept: "tab",
  dismiss: "escape",
  minChars: 2,
  candidates: 3,
  debounce: 900,
  model: null,
  customEntries: [],
  stats: { ...STATS_INITIAL },
  layers: { ...LAYER_DEFAULT },
}

const POLL_MS = 400
const PREDICT_TIMEOUT_MS = 20_000

function pick(value, choices, fallback) {
  return choices.includes(value) ? value : fallback
}

function cycle(choices, value, dir) {
  const current = pick(value, choices, choices[0])
  const index = choices.indexOf(current)
  return choices[(index + (dir < 0 ? choices.length - 1 : 1)) % choices.length]
}

function keyLabel(spec) {
  const map = {
    tab: "Tab",
    escape: "Esc",
    "shift+escape": "Shift+Esc",
    "ctrl+space": "Ctrl+Space",
    "ctrl+return": "Ctrl+Enter",
  }
  return map[spec] ?? spec
}

/* Rough local estimate. `generate.text` returns text only, so real usage is
   not available to the client; CJK is counted as one token per character,
   everything else as four characters per token. */
function estimateTokens(text) {
  const value = typeof text === "string" ? text : ""
  let cjk = 0
  for (const char of value) {
    if (/[\u3400-\u9fff\uf900-\ufaff]/u.test(char)) cjk += 1
  }
  return Math.ceil(cjk + (value.length - cjk) / 4)
}

/* Display cells occupied by a string on the prompt line. The editor's own
   `lineInfo` speaks display columns, so the caret has to be measured the same
   way: East-Asian wide characters take two cells, combining marks none. */
function cellWidth(value) {
  let width = 0
  for (const char of String(value ?? "")) {
    const code = char.codePointAt(0) ?? 0
    if (char === "\n") {
      width += 1
      continue
    }
    if (char === "\t") {
      width += 4
      continue
    }
    if (code === 0x200b || (code >= 0x0300 && code <= 0x036f) || (code >= 0xfe00 && code <= 0xfe0f)) continue
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0x303e) ||
      (code >= 0x3041 && code <= 0x33ff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0xa000 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x1f300 && code <= 0x1f64f) ||
      (code >= 0x1f900 && code <= 0x1f9ff) ||
      (code >= 0x20000 && code <= 0x3fffd)
    width += wide ? 2 : 1
  }
  return width
}

/* Map the caret to a visual row / display column using the editor's laid-out
   line info. `cursorOffset` is already a display-column offset (wide chars
   count as two cells), the same unit as lineInfo, so no text slicing here.
   Falls back to `visualCursor` when the layout is not available. */
function caretCell(editor) {
  const offset = Math.max(0, Number(editor.cursorOffset) || 0)
  const info = editor.lineInfo
  const starts = Array.isArray(info?.lineStartCols) ? info.lineStartCols : null
  const widths = Array.isArray(info?.lineWidthCols) ? info.lineWidthCols : null
  if (starts === null || widths === null || starts.length === 0) {
    const cursor = editor.visualCursor
    return { row: Number(cursor?.visualRow) || 0, col: Number(cursor?.visualCol) || 0 }
  }
  let index = starts.length - 1
  for (let current = 0; current < starts.length; current += 1) {
    const start = starts[current]
    const end = start + (Number(widths[current]) || 0)
    if (offset >= start && offset < end) {
      index = current
      break
    }
    if (offset === end) {
      index = current
      /* A soft wrap boundary belongs to the next visual row when that row
         starts here and this row has content; a hard newline does not. */
      if (current + 1 < starts.length && starts[current + 1] === offset && end > start) index = current + 1
      break
    }
  }
  return { row: index - (Number(editor.scrollY) || 0), col: Math.max(0, offset - starts[index]) }
}

/* The caret is at the end of the draft when its display offset matches the
   display width of the whole text. */
function atDraftEnd(editor) {
  return Number(editor.cursorOffset) === cellWidth(typeof editor.plainText === "string" ? editor.plainText : "")
}

/* Split a candidate into visual lines. The first line is shorter because it
   starts at the caret column (minus the cursor block); the rest use the full
   editor width. ASCII words wrap at spaces; CJK breaks per character. */
function wrapGhostText(text, firstLimit, width, maxLines) {
  const lines = []
  const chars = Array.from(String(text ?? ""))
  let line = ""
  let used = 0
  let limit = Math.max(0, firstLimit)
  let index = 0
  let truncated = false
  while (index < chars.length) {
    const char = chars[index]
    const cells = cellWidth(char)
    if (used + cells <= limit) {
      line += char
      used += cells
      index += 1
      continue
    }
    if (line === "") {
      /* `firstLimit` can be zero at the right edge: keep the caret row empty
         and start the candidate on the next row. */
      if (lines.length === 0) {
        lines.push("")
        limit = Math.max(1, width)
        used = 0
        continue
      }
      /* A single glyph wider than the editor still has to go somewhere. */
      line = char
      used = cells
      index += 1
      continue
    }
    if (lines.length + 1 >= maxLines) {
      lines.push(line)
      line = ""
      truncated = index < chars.length
      break
    }
    const space = line.lastIndexOf(" ")
    const next = chars[index] ?? ""
    if (space > 0 && /[A-Za-z0-9]/.test(next) && /[A-Za-z0-9]/.test(line[space + 1] ?? "")) {
      const word = line.slice(space + 1)
      lines.push(line.slice(0, space))
      line = word
      used = cellWidth(word)
    } else {
      lines.push(line)
      line = ""
      used = 0
    }
    limit = Math.max(1, width)
  }
  if (line !== "") lines.push(line)
  if (truncated && lines.length > 0) lines[lines.length - 1] = lines[lines.length - 1] + "…"
  return lines
}

function friendlyError(message) {
  const value = typeof message === "string" ? message.trim() : ""
  if (value === "") return "未知错误"
  if (/free usage limit|usage limit reached/i.test(value)) return "免费模型额度已用尽，去设置里换个预测模型"
  if (/abort|timeout/i.test(value)) return "预测超时"
  return value.length > 160 ? value.slice(0, 160) + "…" : value
}

function messageText(message) {
  if (message === null || typeof message !== "object") return ""
  if (typeof message.text === "string") return message.text
  if (!Array.isArray(message.content)) return ""
  return message.content
    .filter((part) => part !== null && typeof part === "object" && part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n")
}

/* DSH import format: .txt/.md (one per line), .csv (first column), .json
   (string array / {nouns,constraints,commands} / ghost-pack). */
function parseImportEntries(raw, fileName) {
  const out = []
  const seen = new Set()
  const push = (value, layer) => {
    if (typeof value !== "string") return
    const text = value.trim().replace(/^[-*•]\s*/u, "").replace(/\s+/g, " ").trim()
    if (text === "" || text.length > 120) return
    const key = normalizeText(text)
    if (key === "" || seen.has(key)) return
    seen.add(key)
    out.push({ text, layer: typeof layer === "string" && layer !== "" ? layer : "custom" })
  }
  const trimmed = String(raw ?? "").trim()
  if (trimmed === "") return out
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          push(typeof item === "string" ? item : item !== null && typeof item === "object" && typeof item.text === "string" ? item.text : "")
        }
        if (out.length > 0) return out
      } else if (parsed !== null && typeof parsed === "object") {
        const dicts = parsed.dicts !== null && typeof parsed.dicts === "object" ? parsed.dicts : parsed
        for (const layer of ["nouns", "constraints", "commands"]) {
          if (!Array.isArray(dicts[layer])) continue
          for (const item of dicts[layer]) {
            push(typeof item === "string" ? item : item !== null && typeof item === "object" && typeof item.text === "string" ? item.text : "", layer)
          }
        }
        if (Array.isArray(parsed.entries)) {
          for (const item of parsed.entries) {
            push(typeof item === "string" ? item : item !== null && typeof item === "object" && typeof item.text === "string" ? item.text : "")
          }
        }
        if (out.length > 0) return out
      }
    } catch (error) {
      void error /* not JSON: fall back to line mode */
    }
  }
  for (const line of trimmed.split(/\r?\n/)) {
    const text = line.trim()
    if (text === "" || text.startsWith("#") || text.startsWith("//")) continue
    push(text.split(",")[0])
  }
  return out
}

/* `generate.text` returns prose. The prompt asks for five bare lines; keep the
   first few usable continuations and drop echo / markup / meta lines. */
function parseCandidates(raw, draft) {
  const text = typeof raw === "string" ? raw.trim() : ""
  if (text === "") return []
  const draftTrim = draft.trim()
  const out = []
  const seen = new Set()

  const push = (source) => {
    let line = String(source ?? "").trim()
    if (line === "") return
    line = line.replace(/^```[a-z]*$/iu, "").replace(/```/gu, "").trim()
    if (line === "") return
    line = line
      .replace(/^(?:候选\s*\d*\s*[:：]?|用户\s*[:：]|助手\s*[:：]|续写\s*[:：]?)\s*/u, "")
      .replace(/^\s*(?:[-*•·]|\d+\s*[.)、:])\s*/u, "")
      .replace(/^\*\*(.*)\*\*$/u, "$1")
      .replace(/^["'“”『』「」`]+|["'“”『』「」`]+$/gu, "")
      .trim()
    if (line === "") return
    if (/^(候选|示例|用户已输入|模式|输出格式|规则|说明|解释|这是|以下是|好的|当然|根据)[:：]?/u.test(line)) return
    /* The model often echoes the draft as a prefix; keep only the new part. */
    if (draftTrim !== "" && line.startsWith(draftTrim)) {
      const tail = line.slice(draftTrim.length).replace(/^[\s,，。.;；:：、-]+/u, "")
      if (tail.length < 2) return
      line = tail
    } else if (draftTrim !== "" && draftTrim.endsWith(line)) {
      return
    }
    if (line.length > 160) line = line.slice(0, 160)
    const key = line.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(line)
  }

  if (text.startsWith("[") || text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text)
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.candidates) ? parsed.candidates : []
      for (const item of list) {
        if (typeof item === "string") push(item)
        else if (item !== null && typeof item === "object" && typeof item.text === "string") push(item.text)
        if (out.length >= 5) break
      }
      if (out.length > 0) return out
    } catch (error) {
      void error
    }
  }

  for (const source of text.split(/\r?\n/)) {
    push(source)
    if (out.length >= 5) break
  }
  if (out.length === 0) {
    /* Last resort: one plain line that is not obviously a refusal or a meta
       explanation. Better to show something than a busy bar that disappears. */
    const first = text.split(/\r?\n/).map((line) => line.trim()).find((line) => line !== "" && !line.startsWith("```"))
    if (first !== undefined && first.length >= 2 && first.length <= 160 && !/^(我(?:无法|不能)|抱歉|作为|Sure|Here)/iu.test(first)) {
      out.push(first)
    }
  }
  return out
}

export default Plugin.define({
  id: "super-vibe-bot.tui",
  setup(context) {
    const [settings, updateSettings] = context.storage.store("settings", { initial: INITIAL })

    const layerOn = (key) => {
      const value = settings.layers?.[key]
      return typeof value === "boolean" ? value : LAYER_DEFAULT[key] !== false
    }
    const masterOn = () => settings.enabled !== false
    const minChars = () => pick(settings.minChars, MIN_CHARS, 2)
    const debounce = () => pick(settings.debounce, DEBOUNCE, 900)
    const candidateCount = () => pick(settings.candidates, CANDIDATE_COUNTS, 3)
    const acceptBind = () => pick(settings.accept, ACCEPT_CHOICES, "tab")
    const dismissBind = () => pick(settings.dismiss, DISMISS_CHOICES, "escape")
    const customEntries = () =>
      (Array.isArray(settings.customEntries) ? settings.customEntries : []).filter(
        (entry) => entry !== null && typeof entry === "object" && typeof entry.text === "string" && entry.text.trim() !== "",
      )

    const save = (mutation) =>
      updateSettings((draft) => {
        if (draft.layers === undefined || draft.layers === null) draft.layers = { ...LAYER_DEFAULT }
        mutation(draft)
      })

    /* ---------------------------------------------------------------- state */
    const [items, setItems] = createSignal([])
    const [selected, setSelected] = createSignal(0)
    const [busy, setBusy] = createSignal(false)
    const [lastError, setLastError] = createSignal("")

    let timer = null
    let active = null
    let lastStage = ""
    let notified = false
    let inflight = false
    const cancelJob = () => {
      if (timer !== null) clearTimeout(timer)
      timer = null
      seq++
      active?.abort()
      active = null
      inflight = false
      setBusy(false)
    }
    let seq = 0
    let lastSession = ""
    let lastText = ""
    let lastAccepted = null
    const feedback = createFeedback()
    let backRoute = null
    let ghostNode = null
    let ghostWrapNode = null
    let ghostEditor = null
    let ghostGrown = false
    let ghostBaseHeight = 0

    const currentItems = () => items()
    const currentCandidate = () => currentItems()[selected()] ?? ""
    const visible = () => masterOn() && currentItems().length > 0

    /* Ghost text is an absolutely-positioned text node on the renderer root,
       drawn at the caret cell inside the prompt. It is not part of the editor
       buffer, so it never gets submitted. When it needs more than one line we
       briefly grow the textarea's height so the continuation rows live inside
       the input instead of covering the footer. */
    const hideGhost = () => {
      if (ghostNode !== null) {
        ghostNode.top = -1
        ghostNode.content = ""
        ghostNode.requestRender()
      }
      if (ghostWrapNode !== null) {
        ghostWrapNode.top = -1
        ghostWrapNode.content = ""
        ghostWrapNode.requestRender()
      }
      if (ghostGrown) {
        if (ghostEditor !== null && !ghostEditor.isDestroyed) {
          ghostEditor.height = undefined
          ghostEditor.requestRender?.()
        }
        ghostGrown = false
        ghostBaseHeight = 0
        ghostEditor = null
      }
    }

    const makeGhostNode = (renderer, id) =>
      new TextRenderable(renderer, {
        id,
        content: "",
        fg: context.theme.text.muted,
        height: 1,
        width: 1,
        position: "absolute",
        left: 0,
        top: -1,
        zIndex: 1000,
        wrapMode: "none",
        truncate: false,
        selectable: false,
      })

    const syncGhost = () => {
      const editor = context.renderer?.currentFocusedEditor
      const candidate = currentCandidate()
      if (!editor || candidate === "" || !masterOn() || context.keymap.mode.current() !== "base") {
        hideGhost()
        return
      }
      const renderer = context.renderer
      if (!renderer?.root) return
      try {
        if (ghostNode === null) {
          ghostNode = makeGhostNode(renderer, "super-vibe-bot.inline")
          renderer.root.add(ghostNode)
        }
        if (ghostWrapNode === null) {
          ghostWrapNode = makeGhostNode(renderer, "super-vibe-bot.wrap")
          renderer.root.add(ghostWrapNode)
        }
      } catch (error) {
        void error
        ghostNode = null
        ghostWrapNode = null
        return
      }
      const spot = caretCell(editor)
      const editorX = Number(editor.screenX) || 0
      const editorY = Number(editor.screenY) || 0
      const editorWidth = Math.max(1, Math.floor(Number(editor.width) || 1))
      const muted = context.theme.text.muted
      const block = (editor.cursorStyle?.style ?? "block") === "block"
      const firstLimit = Math.max(0, editorWidth - spot.col - (block ? 1 : 0))
      const lines = wrapGhostText(candidate, firstLimit, editorWidth, MAX_GHOST_LINES)
      const first = lines[0] ?? ""
      const rest = lines.slice(1)

      if (spot.col < editorWidth) {
        ghostNode.left = Math.floor(editorX + spot.col)
        ghostNode.top = Math.floor(editorY + spot.row)
        ghostNode.width = Math.max(1, editorWidth - spot.col)
        ghostNode.content = block
          ? new StyledText([bg(context.theme.text.base)(fg(context.theme.text.base)(" ")), fg(muted)(first)])
          : new StyledText([fg(muted)(first)])
        ghostNode.requestRender()
      } else {
        ghostNode.top = -1
        ghostNode.content = ""
        ghostNode.requestRender()
      }

      if (rest.length > 0) {
        ghostWrapNode.left = Math.floor(editorX)
        ghostWrapNode.top = Math.floor(editorY + spot.row + 1)
        ghostWrapNode.width = editorWidth
        ghostWrapNode.height = rest.length
        ghostWrapNode.content = new StyledText([fg(muted)(rest.join("\n"))])
        ghostWrapNode.requestRender()
        const needed = spot.row + 1 + rest.length
        const current = Number(editor.height) || 0
        if (needed > current) {
          if (!ghostGrown) {
            ghostBaseHeight = current
            ghostEditor = editor
            ghostGrown = true
          }
          editor.height = needed
          editor.requestRender?.()
          /* Growing the input moves it up (the composer is bottom-anchored),
             so the caret's screen row changes. Re-anchor after the layout. */
          setTimeout(() => {
            try {
              syncGhost()
            } catch (error) {
              void error
            }
          }, 16)
        }
      } else {
        ghostWrapNode.top = -1
        ghostWrapNode.content = ""
        ghostWrapNode.requestRender()
        if (ghostGrown) {
          if (ghostEditor !== null && !ghostEditor.isDestroyed) {
            ghostEditor.height = undefined
            ghostEditor.requestRender?.()
          }
          ghostGrown = false
          ghostBaseHeight = 0
          ghostEditor = null
        }
      }
    }

    const clearPrediction = () => {
      cancelJob()
      setItems([])
      setSelected(0)
      hideGhost()
    }

    const readStats = () => {
      const value = settings.stats
      return value !== null && typeof value === "object" ? { ...STATS_INITIAL, ...value } : { ...STATS_INITIAL }
    }

    const recordStats = (ok, elapsed, input, output, error) => {
      void save((draft) => {
        const base = draft.stats !== null && typeof draft.stats === "object" ? draft.stats : {}
        draft.stats = {
          ...STATS_INITIAL,
          ...base,
          requests: (Number(base.requests) || 0) + 1,
          failures: (Number(base.failures) || 0) + (ok ? 0 : 1),
          totalMs: (Number(base.totalMs) || 0) + elapsed,
          lastMs: elapsed,
          inputTokens: (Number(base.inputTokens) || 0) + estimateTokens(input),
          outputTokens: (Number(base.outputTokens) || 0) + estimateTokens(output),
          lastError: ok ? "" : String(error ?? "").slice(0, 220),
        }
      }).catch((error) => {
        void error
      })
    }

    const HOME = "@new-conversation" // A local UI marker, never an API session ID.
    const idle = id => id === HOME || context.data.session.status(id) === "idle"
    const routeSessionID = () => {
      const route = context.ui.router.current()
      return route?.type === "session" ? route.sessionID : route?.type === "home" ? HOME : ""
    }

    const settingsSessionID = () => {
      const current = routeSessionID()
      if (current === HOME) return ""
      if (current !== "") return current
      if (backRoute !== null && backRoute.type === "session") return backRoute.sessionID
      return ""
    }

    const shouldPredict = (text) => {
      const trimmed = text.trim()
      if (!trimmed) return true
      if (trimmed.length < minChars()) return false
      if (trimmed.startsWith("/") || trimmed.startsWith("!")) return false
      /* Leave @file completion alone. */
      if (/(^|\s)@[^\s]*$/.test(text)) return false
      return true
    }

    const transcriptFor = (sessionID) => {
      if (sessionID === HOME) return []
      try {
        const list = context.data.session.message?.list?.(sessionID) ?? []
        return list
          .filter((message) => message !== null && typeof message === "object" && (message.type === "user" || message.type === "assistant"))
          .slice(-6)
          .map((message) => ({
            kind: message.type,
            text: messageText(message).replace(/\s+/g, " ").trim().slice(0, 240),
          }))
          .filter((item) => item.text !== "")
      } catch (error) {
        void error
        return []
      }
    }

    const customHintsFor = (draft) => {
      const entries = customEntries()
      if (entries.length === 0) return []
      const text = String(draft)
      const ascii = text.match(/[A-Za-z0-9_]+$/)?.[0]?.toLowerCase() ?? ""
      const tail = text.slice(-2)
      const out = []
      for (const entry of entries) {
        const key = normalizeText(entry.text)
        if (key === "") continue
        if ((ascii !== "" && key.includes(ascii)) || (tail !== "" && key.includes(tail))) {
          out.push(entry.text)
          if (out.length >= 2) break
        }
      }
      return out
    }

    const buildPrompt = (draft, sessionID) => {
      const layers = settings.layers ?? LAYER_DEFAULT
      const hints = []
      if (layerOn("custom")) hints.push(...customHintsFor(draft))
      const allowed = new Set(["nouns", "constraints", "commands"].filter((key) => layerOn(key)))
      if (allowed.size > 0 && hints.length < 4) {
        try {
          for (const item of completeFor(draft, 6)) {
            if (!allowed.has(item.layer)) continue
            hints.push(item.text)
            if (hints.length >= 4) break
          }
        } catch (error) {
          void error
        }
      }
      let direction = null
      if (layers.direction === true) {
        try {
          const found = directionFor(draft)
          if (found !== null) {
            const next = Array.isArray(found.next) && found.next.length > 0
              ? found.next.join(" / ")
              : Array.isArray(found.stage)
                ? found.stage.join(" / ")
                : ""
            direction = { name: found.domain, stageHint: next }
          }
        } catch (error) {
          void error
        }
      }
      return [
        PREDICT_SYSTEM_PROMPT,
        "",
        "再次强调：不要调用任何工具；只输出候选句子，不要解释。",
        "",
        buildPredictUserPrompt(String(draft).slice(-1600), {
          transcript: transcriptFor(sessionID),
          skipped: feedback.snapshot(),
          hints: hints.slice(0, 4),
          direction,
        }),
      ].join("\n")
    }

    const modelFor = (sessionID) => {
      const override = settings.model
      if (
        override !== null &&
        typeof override === "object" &&
        typeof override.providerID === "string" &&
        typeof override.modelID === "string" &&
        override.modelID !== ""
      ) {
        return { providerID: override.providerID, id: override.modelID }
      }
      const sessionModel = sessionID === HOME ? undefined : context.data.session.get?.(sessionID)?.model
      if (sessionModel !== null && typeof sessionModel === "object" && typeof sessionModel.providerID === "string" && typeof sessionModel.id === "string") {
        return {
          providerID: sessionModel.providerID,
          id: sessionModel.id,
          ...(typeof sessionModel.variant === "string" ? { variant: sessionModel.variant } : {}),
        }
      }
      const current = context.ui.model?.current?.()
      if (current !== null && typeof current === "object" && typeof current.providerID === "string" && typeof current.modelID === "string") {
        return {
          providerID: current.providerID,
          id: current.modelID,
          ...(typeof current.variant === "string" ? { variant: current.variant } : {}),
        }
      }
      return undefined
    }

    const runPredict = async (sessionID, draft) => {
      if (!masterOn() || !layerOn("llm") || sensitiveText(draft) || inflight) return
      if (routeSessionID() !== sessionID) return
      if (draft !== lastText || draft === lastAccepted) return
      if (!shouldPredict(draft)) return
      const editor = context.renderer?.currentFocusedEditor
      if (!editor || !atDraftEnd(editor)) return
      if (sensitiveText(draft) || transcriptFor(sessionID).some(row => sensitiveText(row.text))) return
      const prompt = buildPrompt(draft, sessionID)
      if (sensitiveText(prompt)) return
      const mySeq = ++seq
      inflight = true
      setBusy(true)
      setLastError("")
      const started = Date.now()
      const model = modelFor(sessionID)
      const controller = new AbortController()
      active = controller
      let timeout = null
      try {
        const result = await Promise.race([
          context.client.generate.text(
            { prompt, ...(model !== undefined ? { model } : {}) },
            { signal: controller.signal },
          ),
          new Promise((_, reject) => {
            controller.signal.addEventListener("abort", () => reject(new Error("prediction canceled")), { once: true })
            timeout = setTimeout(() => {
              reject(new Error("ghost predict timeout"))
              controller.abort()
            }, PREDICT_TIMEOUT_MS)
          }),
        ])
        if (mySeq !== seq) return
        if (routeSessionID() !== sessionID || lastText !== draft || editor.plainText !== draft ||
            !masterOn() || !layerOn("llm") || !idle(sessionID) || !atDraftEnd(editor) ||
            JSON.stringify(modelFor(sessionID)) !== JSON.stringify(model) ||
            buildPrompt(draft, sessionID) !== prompt) return
        const elapsed = Date.now() - started
        const raw = typeof result?.text === "string" ? result.text : ""
        const parsed = rankSuggestions(feedback.filter(parseCandidates(raw, draft)).filter(item => reusableCandidate(item, draft)), draft, transcriptFor(sessionID)).slice(0, candidateCount())
        notified = false
        recordStats(true, elapsed, prompt, raw, "")
        setItems(parsed)
        setSelected(0)
        syncGhost()
      } catch (error) {
        if (mySeq === seq) {
          const rawMessage = error instanceof Error ? error.message : String(error ?? "unknown")
          const message = friendlyError(rawMessage)
          setLastError(message)
          if (sessionID === HOME && !notified) {
            notified = true
            context.ui.toast.show({message:"暂时没有预测。可在 /super-vibe-bot 选择可用模型，或直接输入自己的想法。",variant:"warning"})
          }
          recordStats(false, Date.now() - started, prompt, "", rawMessage)
        }
      } finally {
        if (timeout !== null) clearTimeout(timeout)
        if (mySeq === seq) {
          active = null
          inflight = false
          setBusy(false)
          if (routeSessionID() === sessionID && lastText !== draft && lastText !== lastAccepted) {
            schedule(sessionID, lastText)
          }
        }
      }
    }

    const schedule = (sessionID, draft) => {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        void runPredict(sessionID, draft)
      }, Math.max(200, debounce()))
    }

    const showLocal = (text, rows) => {
      if (sensitiveText(text)) return true
      if (!layerOn("guide")) return false
      const hint = relatedDraft(text, rows) || recallDraft(text, rows)
      if (!hint || !feedback.filter([hint.text]).length || sensitiveText(text + hint.text)) return false
      setItems([hint.text])
      setSelected(0)
      syncGhost()
      return true
    }

    const tick = () => {
      const sessionID = routeSessionID()
      if (sessionID === "") {
        if (lastSession !== "") {
          feedback.reset()
          lastSession = ""
          lastText = ""
          clearPrediction()
          setLastError("")
        }
        return
      }
      if (sessionID !== lastSession) {
        lastStage = ""
        feedback.reset()
        lastSession = sessionID
        lastText = ""
        lastAccepted = null
        clearPrediction()
        setLastError("")
      }
      if (!masterOn()) {
        lastStage = ""
        clearPrediction()
        setLastError("")
        lastText = ""
        return
      }
      /* Dialogs push the "modal" keymap mode; only predict in the prompt's
         own base mode, never inside a dialog input. */
      if (context.keymap.mode.current() !== "base") {
        clearPrediction()
        lastStage = ""
        return
      }
      if (!idle(sessionID)) {
        lastStage = ""
        clearPrediction()
        return
      }
      const editor = context.renderer.currentFocusedEditor
      if (!editor) {
        hideGhost()
        return
      }
      let text = ""
      try {
        text = editor.plainText ?? ""
      } catch (error) {
        void error
        hideGhost()
        return
      }
      /* Inline ghost text only makes sense at the end of the draft. Keep the
         caret cell glued to the layout while the text is unchanged. */
      if (!atDraftEnd(editor)) {
        lastStage = ""
        if (currentItems().length > 0 || lastText !== "") clearPrediction()
        lastText = ""
        return
      }
      syncGhost()
      const rows = transcriptFor(sessionID)
      const stage = JSON.stringify([rows, layerOn("llm"), layerOn("guide"), modelFor(sessionID), candidateCount()])
      if (text === lastText && stage === lastStage) return
      lastAccepted = null
      if (stage !== lastStage && lastStage) feedback.reset()
      lastStage = stage
      lastText = text
      clearPrediction()
      setLastError("")
      if (showLocal(text, rows)) return
      if (!shouldPredict(text)) return
      if (!layerOn("llm")) {
        if (!text.trim()) return
        const local = completeFor(text, 4).filter(item => layerOn(item.layer)).map(item => item.insert).filter(Boolean)
        setItems(local)
        syncGhost()
        return
      }
      schedule(sessionID, text)
    }

    const accept = () => {
      if (!visible()) return false
      if (context.keymap.mode.current() !== "base") return false
      const editor = context.renderer.currentFocusedEditor
      if (!editor || editor.plainText !== lastText || !atDraftEnd(editor) || routeSessionID() !== lastSession || !idle(lastSession)) { clearPrediction(); return false }
      const candidate = currentCandidate()
      if (candidate === "") return false
      /* Restore the grown height first so the inserted text re-lays out at its
         natural height instead of staying clipped to the ghost's rows. */
      hideGhost()
      try {
        editor.insertText(candidate)
        lastText = editor.plainText ?? lastText + candidate
      } catch (error) {
        void error
        return false
      }
      lastAccepted = null
      setItems([])
      setSelected(0)
      const sessionID = routeSessionID()
      /* Tab accepts a sentence and immediately asks for the next one, so a
         user can keep tabbing through a chain of suggestions. */
      if (sessionID && showLocal(lastText, transcriptFor(sessionID))) return
      if (!layerOn("llm")) { lastStage = ""; return }
      if (sessionID !== "" && shouldPredict(lastText) && atDraftEnd(editor)) {
        void runPredict(sessionID, lastText)
      }
      return
    }

    const nextCandidate = () => {
      const count = currentItems().length
      if (count === 0) return false
      feedback.skip(currentCandidate())
      if (selected() + 1 < count) {
        setSelected(value => value + 1)
        syncGhost()
      } else {
        clearPrediction()
        if (layerOn("llm")) void runPredict(routeSessionID(),lastText)
      }
      return
    }

    const dismiss = () => {
      if (!visible()) return false
      lastAccepted = lastText
      clearPrediction()
      return
    }

    const predictNow = () => {
      if (!masterOn()) {
        context.ui.toast.show({ message: "Super Vibe Bot 已关闭，先在设置里启用", variant: "warning" })
        return
      }
      if (!layerOn("llm")) {
        context.ui.toast.show({ message: "模型整句预测已关闭", variant: "warning" })
        return
      }
      const sessionID = routeSessionID()
      if (sessionID === "") {
        context.ui.toast.show({ message: "请先进入一个会话", variant: "info" })
        return
      }
      /* The poll loop clears the bar while the session runs; refuse early so
         the command does not flash a candidate that disappears immediately. */
      if (!idle(sessionID)) {
        context.ui.toast.show({ message: "会话正在运行，等它空闲后再预测", variant: "info" })
        return
      }
      /* Palette commands run after the palette closes; at that moment the
         focused editor is the prompt again (or gone). Prefer its text, fall
         back to the draft the poll loop last observed. The slash form cannot
         work: command autocomplete only appears when the prompt starts with
         "/" and deletes that token before running. */
      let text
      let caretAtEnd = true
      if (context.keymap.mode.current() === "base") {
        const editor = context.renderer.currentFocusedEditor
        if (editor) {
          try {
            text = editor.plainText ?? ""
            caretAtEnd = atDraftEnd(editor)
          } catch (error) {
            void error
          }
        }
      }
      if (text === undefined) text = lastText
      if (!caretAtEnd) {
        context.ui.toast.show({ message: "把光标移到草稿末尾再预测", variant: "info" })
        return
      }
      if (text.trim() && text.trim().length < minChars()) {
        context.ui.toast.show({ message: `至少输入 ${minChars()} 个字再预测`, variant: "info" })
        return
      }
      lastAccepted = null
      lastText = text
      clearPrediction()
      setLastError("")
      void runPredict(sessionID, text)
    }

    /* ----------------------------------------------------------- model picker */
    const pickModel = async () => {
      const sessionID = settingsSessionID()
      const session = sessionID !== "" ? context.data.session.get?.(sessionID) : undefined
      const location = session?.location ?? context.location?.ref ?? context.location?.current
      let models = []
      if (location !== undefined) {
        try {
          models = context.data.location.model.list(location) ?? []
        } catch (error) {
          void error
        }
      }
      const options = [
        {
          value: FOLLOW_MODEL,
          title: "跟随当前会话模型",
          description: session?.model !== undefined ? `${session.model.providerID}/${session.model.id}` : "使用会话默认模型",
        },
        ...models.map((model) => ({
          value: `${model.providerID}\u0000${model.id}`,
          title: `${model.providerID}/${model.id}`,
          description: typeof model.name === "string" ? model.name : undefined,
        })),
      ]
      const current = settings.model !== null && typeof settings.model === "object" &&
        typeof settings.model.providerID === "string" && typeof settings.model.modelID === "string"
        ? `${settings.model.providerID}\u0000${settings.model.modelID}`
        : FOLLOW_MODEL
      const choice = await context.ui.dialog.select({
        title: "Super Vibe Bot: 预测模型",
        placeholder: "搜索模型（按 provider/model 过滤）",
        options,
        current,
        search: (query, list) => {
          const needle = query.trim().toLowerCase()
          if (needle === "") return list
          return list.filter((option) =>
            option.title.toLowerCase().includes(needle) ||
            (typeof option.description === "string" && option.description.toLowerCase().includes(needle))
          )
        },
      })
      if (choice === undefined) return
      if (choice === FOLLOW_MODEL) {
        await save((draft) => {
          draft.model = null
        })
        context.ui.toast.show({ message: "预测模型：跟随当前会话", variant: "info" })
        return
      }
      const [providerID, modelID] = String(choice).split("\u0000")
      if (providerID === undefined || modelID === undefined || providerID === "" || modelID === "") return
      await save((draft) => {
        draft.model = { providerID, modelID }
      })
      context.ui.toast.show({ message: `预测模型：${providerID}/${modelID}`, variant: "info" })
    }

    /* ------------------------------------------------------- dictionary import */
    const importDictionary = async () => {
      const directory = context.location?.ref?.directory ?? context.location?.current?.directory ?? process.cwd()
      const input = await context.ui.dialog.prompt({
        title: "Super Vibe Bot: 导入词库文件",
        description: `支持 .txt / .md / .csv / .json；相对路径基于 ${directory}`,
        placeholder: "words.txt",
      })
      if (input === undefined) return
      const trimmed = input.trim().replace(/^"(.*)"$/u, "$1")
      if (trimmed === "") return
      try {
        const file = resolve(directory, trimmed)
        if (!existsSync(file)) throw new Error("文件不存在")
        if (statSync(file).size > 2 * 1024 * 1024) throw new Error("文件超过 2MB")
        const entries = parseImportEntries(readFileSync(file, "utf8"), basename(file))
        if (entries.length === 0) throw new Error("没有解析到词条")
        let added = 0
        await save((draft) => {
          const existing = Array.isArray(draft.customEntries)
            ? draft.customEntries.filter((entry) => entry !== null && typeof entry === "object" && typeof entry.text === "string")
            : []
          const seen = new Set(existing.map((entry) => normalizeText(entry.text)))
          const merged = [...existing]
          for (const entry of entries) {
            const key = normalizeText(entry.text)
            if (key === "" || seen.has(key)) continue
            seen.add(key)
            merged.push(entry)
            added += 1
            if (merged.length >= CUSTOM_LIMIT) break
          }
          draft.customEntries = merged.slice(0, CUSTOM_LIMIT)
        })
        context.ui.toast.show({
          message: added > 0 ? `已导入 ${added} 条词条` : "没有新增词条（都已存在）",
          variant: added > 0 ? "success" : "info",
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        context.ui.toast.show({ message: `导入失败：${message}`, variant: "error" })
      }
    }

    const browseDictionary = async () => {
      const entries = customEntries()
      if (entries.length === 0) {
        context.ui.toast.show({ message: "还没有导入词库，先用「导入词库文件」加一份", variant: "info" })
        return
      }
      await context.ui.dialog.select({
        title: `Super Vibe Bot: 导入词库（${entries.length} 条）`,
        placeholder: "搜索词条",
        options: entries.map((entry, index) => ({
          value: String(index),
          title: entry.text,
          description: typeof entry.layer === "string" ? entry.layer : "custom",
        })),
        search: (query, list) => {
          const needle = query.trim().toLowerCase()
          if (needle === "") return list
          return list.filter((option) => option.title.toLowerCase().includes(needle))
        },
      })
    }

    const clearDictionary = async () => {
      const entries = customEntries()
      if (entries.length === 0) {
        context.ui.toast.show({ message: "导入词库已经是空的", variant: "info" })
        return
      }
      const confirmed = await context.ui.dialog.confirm({
        title: "Super Vibe Bot: 清空导入词库",
        message: `将删除 ${entries.length} 条外部导入词条，内置词库不受影响。`,
        label: { confirm: "清空", cancel: "取消" },
      })
      if (confirmed !== true) return
      await save((draft) => {
        draft.customEntries = []
      })
      context.ui.toast.show({ message: "已清空导入词库", variant: "success" })
    }

    /* ---------------------------------------------------------------- routes */
    const openSettings = () => {
      const current = context.ui.router.current()
      if (current?.type === "plugin" && current.name === ROUTE) return
      clearPrediction()
      backRoute = current ?? null
      context.ui.router.navigate({ type: "plugin", name: ROUTE })
    }

    const closeSettings = () => {
      const target = backRoute
      backRoute = null
      if (target?.type === "session") {
        context.ui.router.navigate({ type: "session", sessionID: target.sessionID })
        return
      }
      if (target?.type === "plugin") {
        context.ui.router.navigate({ type: "plugin", name: target.name, data: target.data })
        return
      }
      context.ui.router.navigate({ type: "home" })
    }

    /* ------------------------------------------------------------ key layer */
    context.keymap.layer(() => ({
      mode: "global",
      priority: 20,
      commands: [
        {
          id: "ghost.accept",
          title: "Super Vibe Bot: 采用预测",
          bind: acceptBind(),
          enabled: () => visible() && context.keymap.mode.current() === "base",
          run: accept,
        },
        {
          id: "ghost.next",
          title: "Super Vibe Bot: 下一条预测",
          bind: "shift+tab",
          enabled: () => visible() && context.keymap.mode.current() === "base",
          run: nextCandidate,
        },
        {
          id: "ghost.dismiss",
          title: "Super Vibe Bot: 忽略预测",
          bind: dismissBind(),
          enabled: () => visible() && context.keymap.mode.current() === "base",
          run: dismiss,
        },
        {
          id: "ghost.predict",
          title: "Super Vibe Bot: 立即预测",
          group: "Super Vibe Bot",
          palette: true,
          run: predictNow,
        },
        {
          id: "ghost.model",
          title: "Super Vibe Bot: 选择预测模型",
          group: "Super Vibe Bot",
          palette: true,
          run: () => void pickModel(),
        },
        {
          id: "ghost.import",
          title: "Super Vibe Bot: 导入词库文件",
          group: "Super Vibe Bot",
          palette: true,
          run: () => void importDictionary(),
        },
        {
          id: "ghost.settings.open",
          title: "Super Vibe Bot: 设置",
          group: "Super Vibe Bot",
          palette: true,
          slash: { name: "super-vibe-bot" },
          run: openSettings,
        },
      ],
    }))

    /* --------------------------------------------------------------- render */
    function StatusLine() {
      const theme = context.theme
      const hint = () =>
        `${Math.min(selected() + 1, currentItems().length)}/${currentItems().length} · ${keyLabel(acceptBind())} 采用 · Shift+Tab 换一条 · ${keyLabel(dismissBind())} 忽略`
      return (
        <Show when={masterOn() && (busy() || currentItems().length > 0 || lastError() !== "")}>
          <box width="100%" height={1} flexShrink={0} flexDirection="row" paddingLeft={1} paddingRight={2}>
            <Show
              when={currentItems().length > 0}
              fallback={
                <Show
                  when={lastError() !== ""}
                  fallback={<text fg={theme.text.muted} wrapMode="none" truncate>Super Vibe Bot 思考中…</text>}
                >
                  <text fg={theme.text.feedback?.error?.base ?? theme.text.muted} wrapMode="none" truncate>
                    {`Super Vibe Bot 预测失败：${lastError()}`}
                  </text>
                </Show>
              }
            >
              <text fg={theme.text.feedback.info.base} flexShrink={0}>{"▸ "}</text>
              <text fg={theme.text.base} flexGrow={1} wrapMode="none" truncate>{currentCandidate()}</text>
              <text fg={theme.text.muted} flexShrink={0}>{hint()}</text>
            </Show>
          </box>
        </Show>
      )
    }

    function SettingsPage() {
      const theme = context.theme
      const [cursor, setCursor] = createSignal(0)
      const session = () => {
        const id = settingsSessionID()
        return id !== "" ? context.data.session.get?.(id) : undefined
      }
      const currentModelLabel = () => {
        const override = settings.model
        if (
          override !== null &&
          typeof override === "object" &&
          typeof override.providerID === "string" &&
          typeof override.modelID === "string"
        ) {
          return `${override.providerID}/${override.modelID}`
        }
        const model = session()?.model
        if (model !== undefined && typeof model.id === "string") return `跟随 ${model.providerID}/${model.id}`
        return "跟随会话"
      }
      const basicRows = [
        {
          label: "启用 Super Vibe Bot",
          value: () => (masterOn() ? "开" : "关"),
          change: () => void save((draft) => { draft.enabled = draft.enabled === false }),
        },
        {
          label: "预测模型",
          value: currentModelLabel,
          change: () => void pickModel(),
        },
        {
          label: "导入词库文件",
          value: () => `${customEntries().length} 条`,
          change: () => void importDictionary(),
        },
        {
          label: "浏览导入词库",
          value: () => `${customEntries().length} 条`,
          change: () => void browseDictionary(),
        },
        {
          label: "清空导入词库",
          value: () => "清空",
          change: () => void clearDictionary(),
        },
        {
          label: "重置流量统计",
          value: () => "重置",
          change: () => {
            void save((draft) => {
              draft.stats = { ...STATS_INITIAL }
            })
            context.ui.toast.show({ message: "预测流量统计已重置", variant: "info" })
          },
        },
        {
          label: "接受键",
          value: () => keyLabel(acceptBind()),
          change: (dir) => void save((draft) => { draft.accept = cycle(ACCEPT_CHOICES, draft.accept, dir) }),
        },
        {
          label: "忽略键",
          value: () => keyLabel(dismissBind()),
          change: (dir) => void save((draft) => { draft.dismiss = cycle(DISMISS_CHOICES, draft.dismiss, dir) }),
        },
        {
          label: "最少字数",
          value: () => `${minChars()} 字`,
          change: (dir) => void save((draft) => { draft.minChars = cycle(MIN_CHARS, draft.minChars, dir) }),
        },
        {
          label: "候选条数",
          value: () => `${candidateCount()} 条`,
          change: (dir) => void save((draft) => { draft.candidates = cycle(CANDIDATE_COUNTS, draft.candidates, dir) }),
        },
        {
          label: "停顿时长",
          value: () => `${debounce()} ms`,
          change: (dir) => void save((draft) => { draft.debounce = cycle(DEBOUNCE, draft.debounce, dir) }),
        },
      ]
      const layerRows = LAYER_DEFS.map((def) => ({
        label: `层 · ${def.label}`,
        value: () => (layerOn(def.key) ? "开" : "关"),
        change: () =>
          void save((draft) => {
            if (draft.layers === undefined || draft.layers === null) draft.layers = { ...LAYER_DEFAULT }
            draft.layers[def.key] = !layerOn(def.key)
          }),
      }))
      const rows = () => [...basicRows, ...layerRows]
      const rowCount = () => rows().length
      const top = () => Math.max(0, Math.min(cursor() - Math.floor(VISIBLE_ROWS / 2), rowCount() - VISIBLE_ROWS))
      const move = (dir) => setCursor((value) => (value + dir + rowCount()) % rowCount())
      const change = (dir) => {
        const row = rows()[cursor()]
        if (row === undefined) return
        row.change?.(dir)
      }
      const active = (index) => cursor() === index

      let summary = null
      try {
        summary = stats()
      } catch (error) {
        void error
      }

      const statLines = () => {
        const value = readStats()
        const average = value.requests > 0 ? Math.round(value.totalMs / value.requests) : 0
        const lines = [
          `预测流量：${value.requests} 次 · 失败 ${value.failures} · 平均 ${average} ms · 最近 ${value.lastMs} ms · 估算 tokens 入 ${value.inputTokens} / 出 ${value.outputTokens}`,
        ]
        const tokens = session()?.tokens
        if (tokens !== undefined && tokens !== null) {
          lines.push(
            `会话 tokens：入 ${tokens.input} · 出 ${tokens.output} · 推理 ${tokens.reasoning} · 缓存读 ${tokens.cache?.read ?? 0} / 写 ${tokens.cache?.write ?? 0}`,
          )
        }
        if (typeof value.lastError === "string" && value.lastError !== "") lines.push(`最近错误：${value.lastError}`)
        return lines
      }

      context.keymap.layer(() => ({
        priority: 30,
        commands: [
          { id: "ghost.settings.up", title: "Super Vibe Bot 设置: 上一项", bind: "up", run: () => move(-1) },
          { id: "ghost.settings.down", title: "Super Vibe Bot 设置: 下一项", bind: "down", run: () => move(1) },
          { id: "ghost.settings.up.k", title: "Super Vibe Bot 设置: 上一项 (k)", bind: "k", run: () => move(-1) },
          { id: "ghost.settings.down.j", title: "Super Vibe Bot 设置: 下一项 (j)", bind: "j", run: () => move(1) },
          { id: "ghost.settings.left", title: "Super Vibe Bot 设置: 上一个值", bind: "left", run: () => change(-1) },
          { id: "ghost.settings.right", title: "Super Vibe Bot 设置: 下一个值", bind: "right", run: () => change(1) },
          { id: "ghost.settings.toggle", title: "Super Vibe Bot 设置: 切换", bind: "space", run: () => change(1) },
          { id: "ghost.settings.enter", title: "Super Vibe Bot 设置: 切换", bind: "return", run: () => change(1) },
          { id: "ghost.settings.close", title: "Super Vibe Bot 设置: 返回", bind: "escape", run: closeSettings },
        ],
      }))

      const Row = (props) => (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={active(props.index) ? theme.text.base : theme.text.muted} flexShrink={0}>
            {active(props.index) ? "› " : "  "}
          </text>
          <box width={28} flexShrink={0}>
            <text fg={active(props.index) ? theme.text.base : theme.text.muted} wrapMode="none" truncate>
              {props.row.label}
            </text>
          </box>
          <text fg={active(props.index) ? theme.text.feedback.info.base : theme.text.base} wrapMode="none" truncate flexGrow={1}>
            {props.row.value()}
          </text>
        </box>
      )

      return (
        <box flexDirection="column" flexGrow={1} paddingLeft={2} paddingRight={2} paddingTop={1}>
          <text attributes={TextAttributes.BOLD} fg={theme.text.base}>Super Vibe Bot 设置</text>
          <text fg={theme.text.muted} wrapMode="none" truncate>
            预测走 generate.text（无整段会话上下文）；修改立即保存。
          </text>
          <box height={1} flexShrink={0} />
          <For each={rows().slice(top(), top() + VISIBLE_ROWS)}>
            {(row, index) => <Row row={row} index={top() + index()} />}
          </For>
          <box height={1} flexShrink={0} />
          <For each={statLines()}>
            {(line, index) => (
              <text
                fg={index() === 2 ? (theme.text.feedback?.error?.base ?? theme.text.muted) : theme.text.muted}
                wrapMode="none"
                truncate
              >
                {line}
              </text>
            )}
          </For>
          <Show when={summary !== null}>
            <text fg={theme.text.muted} wrapMode="none" truncate>
              {`词库 v${summary.version} · 名词 ${summary.nouns} · 约束 ${summary.constraints} · 指令 ${summary.commands} · 领域 ${summary.domains} · 导入 ${customEntries().length}`}
            </text>
          </Show>
          <text fg={theme.text.muted} wrapMode="none" truncate>
            {`↑↓ 选择 · ←→ / 空格 修改 · Esc 返回 · ${top() + 1}-${Math.min(top() + VISIBLE_ROWS, rowCount())}/${rowCount()}`}
          </text>
        </box>
      )
    }

    const offSlot = context.ui.slot({ append: "session.composer.top", render: () => <StatusLine /> })
    const offRoute = context.ui.router.register({ name: ROUTE, render: () => <SettingsPage /> })

    const interval = setInterval(() => {
      try {
        tick()
      } catch (error) {
        void error
      }
    }, POLL_MS)

    return () => {
      clearInterval(interval)
      cancelJob()
      if (timer !== null) clearTimeout(timer)
      hideGhost()
      for (const node of [ghostNode, ghostWrapNode]) {
        if (node === null) continue
        try {
          context.renderer.root.remove(node)
        } catch (error) {
          void error
        }
        node.destroy()
      }
      ghostNode = null
      ghostWrapNode = null
      offSlot()
      offRoute()
    }
  },
})
