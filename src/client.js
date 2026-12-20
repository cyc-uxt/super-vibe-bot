/**
 * super-vibe-bot — client half (GENERATED — do not edit).
 *
 * Source of truth: src/client/*.js (one concern per file) + src/shared/engine.js.
 * Rebuild with: npm run build
 *
 * The DSH browser graph resolves exactly one bundle per package, so the modules
 * below are concatenated into this single factory at build time. Each module is
 * a plain GC.define(id, factory) registration; nothing here is transformed.
 *
 * The composer is a CONTENTEDITABLE rich editor ([data-composer-input], NOT a
 * textarea). The ghost is a position:fixed pale span parked at the caret's
 * client rect, repositioned on every recalc. TAB accepts the visible candidate
 * and cycles the rest; ESC dismisses until typing resumes.
 */
window.__ModuleLoader__.load({
  id: 'super-vibe-bot',
  factory: (hostRequire) => {
    const GC = (function () {
      const definitions = Object.create(null)
      const cache = Object.create(null)
      function require(id) {
        const cached = cache[id]
        if (cached !== undefined) return cached
        const factory = definitions[id]
        if (factory === undefined) return hostRequire(id)
        cache[id] = factory(require, {})
        return cache[id]
      }
      function define(id, factory) {
        if (definitions[id] !== undefined) throw new Error('duplicate client module: ' + id)
        definitions[id] = factory
      }
      return { define, require }
    })()

/* ---- shared verbatim: src/shared/engine.js ---- */
GC.define('engine', function (require) {
  'use strict'
/**
 * super-vibe-bot — pure completion engine (Node, no DOM).
 *
 * This module is deliberately free of browser/DOM dependencies so the Node
 * test suite (tests/engine.test.mjs) can exercise the exact matching rules the
 * browser half (src/client.js, where the same algorithms are inlined because
 * the DSH client graph may not resolve sibling files from there) relies on.
 *
 * Three builtin dictionary layers, matched against the token in front of the
 * caret:
 *   commands     — slash instructions ("/build-cmake …"), searched EXCLUSIVELY
 *                  when the typed token is a bare "/"
 *   constraints  — prompt-writing constraint phrases
 *   nouns        — general work-domain nouns
 * plus a fourth pseudo-layer "learned" built from the user's own sent
 * messages; learned entries always outrank the builtin layers.
 */

/* The CJK ideograph ranges used everywhere below: U+3007 (ideographic zero),
   U+3400-U+4DBF (Extension A) and U+4E00-U+9FFF (URO). */
const CJK_SEGMENT_RE = /[\u3007\u3400-\u4dbf\u4e00-\u9fff]+/g
const CJK_TAIL_RE = /[\u3007\u3400-\u4dbf\u4e00-\u9fff]+$/
const ASCII_TOKEN_RE = /[\w/]+$/

const LAYERS = ['learned', 'commands', 'constraints', 'nouns']

const LAYER_WEIGHT = { learned: 0, commands: 1, constraints: 2, nouns: 3 }

/** Case folding: lower-casing is the only normalization matching needs. */
function normalizeText(s) {
  return String(s === undefined || s === null ? '' : s).toLowerCase()
}

/**
 * Tokenize a sent message for the learning store.
 *
 *  - CJK runs: a whole run of length 2..12 is kept; runs of length 3..8 are
 *    additionally split into overlapping 2-grams so frequent short phrases
 *    settle into the learned layer too. Runs longer than 12 chars (raw text
 *    blobs, not phrases) are ignored; lone CJK characters are noise, ignored.
 *  - ASCII words: /[\w/]+/ — a leading "/" is preserved so slash instructions
 *    the user actually typed can be learned. A lone "/" is not a token.
 *
 * Returns the tokens in first-occurrence order, 同条去重.
 */
function tokenizeForLearning(text) {
  const raw = typeof text === 'string' ? text : String(text === undefined || text === null ? '' : text)
  const out = []
  const seen = new Set()
  const push = (token) => {
    if (token === '' || seen.has(token)) return
    seen.add(token)
    out.push(token)
  }
  for (const match of raw.matchAll(CJK_SEGMENT_RE)) {
    const seg = match[0]
    if (seg.length >= 2 && seg.length <= 12) push(seg)
    if (seg.length >= 3 && seg.length <= 8) {
      for (let i = 0; i + 2 <= seg.length; i++) push(seg.slice(i, i + 2))
    }
  }
  for (const match of raw.matchAll(/[\w/]+/g)) {
    const word = match[0]
    if (word === '/') continue
    push(word)
  }
  return out
}

/**
 * Merge the builtin dictionary { nouns, constraints, commands } with a learned
 * store { text: { count, last } } into one candidate list.
 *
 *  - Builtin entries may be plain strings or objects shaped { text, ... }
 *    (the shipped assets/builtin-dicts.json uses annotated objects; only
 *    .text is indexed).
 *  - Dedupe is by normalizeText(text); the learned layer wins, so a builtin
 *    entry the user already has history for appears exactly once, as learned.
 *  - Returns [{ text, layer, weight, count, last }]; final ranking happens in
 *    complete().
 */
function buildIndex(builtin, learned) {
  const out = []
  const seen = new Set()
  const learnObj = learned !== undefined && learned !== null && typeof learned === 'object' && !Array.isArray(learned)
    ? learned
    : {}
  for (const entry of Object.entries(learnObj)) {
    const text = entry[0]
    const meta = entry[1]
    if (typeof text !== 'string' || text === '') continue
    const key = normalizeText(text)
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    const count = Number(meta === undefined || meta === null ? 0 : meta.count)
    const last = Number(meta === undefined || meta === null ? 0 : meta.last)
    out.push({
      text,
      layer: 'learned',
      weight: LAYER_WEIGHT.learned,
      count: Number.isFinite(count) && count > 0 ? count : 1,
      last: Number.isFinite(last) ? last : 0,
    })
  }
  const base = builtin !== undefined && builtin !== null && typeof builtin === 'object' && !Array.isArray(builtin)
    ? builtin
    : {}
  for (const layer of ['commands', 'constraints', 'nouns']) {
    const list = base[layer]
    if (!Array.isArray(list)) continue
    for (const raw of list) {
      const text = typeof raw === 'string'
        ? raw
        : (raw !== null && typeof raw === 'object' && typeof raw.text === 'string' ? raw.text : '')
      if (text === '' || text.trim() === '') continue
      const key = normalizeText(text)
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ text, layer, weight: LAYER_WEIGHT[layer], count: 0, last: 0 })
    }
  }
  return out
}

/** Longest common (already folded) prefix length of a and b. */
function commonPrefixLength(a, b) {
  const limit = Math.min(a.length, b.length)
  let i = 0
  while (i < limit && a[i] === b[i]) i++
  return i
}

/**
 * Locate the completion token in front of the caret.
 *
 *  - ASCII token: the trailing /[\w/]+/ run. When that run STARTS with "/"
 *    (i.e. the caret sits directly after a freshly typed slash whose slash is
 *    the token's first character), only the commands layer is searched.
 *  - CJK token: the consecutive ideograph run in front of the caret.
 *  - Anything else (empty caret, trailing whitespace, punctuation) -> null.
 *
 * Returns { token, start, commandOnly } — start indexes into `value`.
 */
function locateToken(value, caret) {
  if (caret <= 0) return null
  const before = value.slice(0, caret)
  if (before.trim() === '') return null
  const ascii = ASCII_TOKEN_RE.exec(before)
  if (ascii !== null && ascii[0] !== '') {
    const token = ascii[0]
    const start = caret - token.length
    return { token, start, commandOnly: value.charAt(start) === '/' }
  }
  const zh = CJK_TAIL_RE.exec(before)
  if (zh !== null && zh[0] !== '') {
    return { token: zh[0], start: caret - zh[0].length, commandOnly: false }
  }
  return null
}

/**
 * Match one candidate ({ text, layer, ... }) against a located token.
 * Returns { insert, kind } with kind 0 = 完全前缀(大小写不敏感),
 * kind 1 = anchored subsequence ("fuzzy"), or null when no match.
 *
 * insert is the candidate tail with the typed portion stripped: for a prefix
 * match the candidate text minus the common run with the typed token; for
 * fuzzy the candidate text after the greedy subsequence match (accepting
 * reproduces a continuation, not necessarily the exact candidate — fuzzy
 * candidates rank below exact prefixes and exist for per-layer depth).
 */
function matchCandidate(cand, token, commandOnly) {
  const normToken = normalizeText(token)
  const normCand = normalizeText(cand.text)
  if (normCand === '' || normToken === '') return null
  if (commandOnly && cand.layer !== 'commands') return null
  /* Off command mode the slash must be TYPED to open a command: a plain word
     like "serial" never grows into "/serial" and vice versa. */
  if (!commandOnly && normCand.charAt(0) === '/' && normToken.charAt(0) !== '/') return null
  /* Exact prefix (case-insensitive) — the honest path. */
  const lcp = commonPrefixLength(normToken, normCand)
  if (lcp === normToken.length) {
    const insert = cand.text.slice(lcp)
    return insert === '' ? null : { insert, kind: 0 }
  }
  /* Fuzzy tier: anchored greedy subsequence FROM the candidate start. The
     candidate's first character must equal the token's first character, so a
     one-character token degrades to plain prefix matching and never floods. */
  if (normCand.charCodeAt(0) !== normToken.charCodeAt(0)) return null
  let pos = 1
  for (let i = 1; i < normToken.length; i++) {
    const found = normCand.indexOf(normToken[i], pos)
    if (found === -1) return null
    pos = found + 1
  }
  if (pos >= normCand.length) return null /* greedy match consumed it all */
  return { insert: cand.text.slice(pos), kind: 1 }
}

/**
 * qualityBoost(result) — the flywheel's sort key, applied BETWEEN exactness
 * (kind) and the static tier weight:
 *
 *   accepted > 0   -> 1000 + accepted   (个人接受热度可以跨越层级冒泡)
 *   shown >= 8 且从未被接受 -> -1000     (反复展示却从不被选的条目沉底, 不删除)
 *   其他            -> 0
 */
function qualityBoost(result) {
  const accepted = result === undefined || result === null ? 0 : Number(result._accepted) || 0
  if (accepted > 0) return 1000 + Math.min(accepted, 100)
  const shown = result === undefined || result === null ? 0 : Number(result._shown) || 0
  return shown >= 8 ? -1000 : 0
}

/**
 * applyQuality(index, stats) — annotate candidates with personal acceptance
 * statistics so complete() can rank by the flywheel.
 *
 * index  candidates as produced by buildIndex()
 * stats  { [normalizedText]: { shown, accepted, layer, last } } — the accepted
 *        store from the browser (localStorage), passed through unchanged
 *
 * Returns a NEW candidate array with _accepted/_shown attached; the input is
 * never mutated.
 */
function applyQuality(index, stats) {
  const list = Array.isArray(index) ? index : []
  const table = stats !== undefined && stats !== null && typeof stats === 'object' && !Array.isArray(stats) ? stats : {}
  return list.map((cand) => {
    if (cand === undefined || cand === null || typeof cand !== 'object' || typeof cand.text !== 'string') return cand
    const key = normalizeText(cand.text)
    const stat = table[key]
    const accepted = stat !== undefined && stat !== null && typeof stat === 'object' && Number.isFinite(Number(stat.accepted)) ? Number(stat.accepted) : 0
    const shown = stat !== undefined && stat !== null && typeof stat === 'object' && Number.isFinite(Number(stat.shown)) ? Number(stat.shown) : 0
    const annotated = Object.assign({}, cand)
    annotated._accepted = accepted
    annotated._shown = shown
    return annotated
  })
}

/**
 * complete(index, text, caret) — the main entry.
 *
 * index   candidates as produced by buildIndex()
 * text    the textarea content (or any string)
 * caret   caret offset; defaults to the end of text
 *
 * Returns the sorted候选 list [{ insert, layer }] ready for ghost display and
 * TAB cycling:
 *   - the token in front of the caret drives matching; an empty/whitespace
 *     prefix answers []
 *   - exact prefix matches rank above fuzzy subsequence guesses
 *   - order inside a tier: 个人学习命中 > 层级(commands > constraints > nouns)
 *     > learned count(降序) > text 更短 > 字典序
 *   - per layer at most 5 candidates, at most 8 in total
 *   - candidates whose insert would be empty (already fully typed) are
 *     dropped — fully-typed candidates never ghost.
 */
function complete(index, text, caret) {
  const value = typeof text === 'string' ? text : ''
  let at = caret === undefined || caret === null ? value.length : Number(caret)
  if (!Number.isFinite(at)) at = value.length
  at = Math.max(0, Math.min(Math.floor(at), value.length))
  const token = locateToken(value, at)
  if (token === null) return []
  const candList = Array.isArray(index) ? index : []
  const results = []
  const seenKey = new Set()
  for (const cand of candList) {
    if (cand === undefined || cand === null || typeof cand !== 'object' || typeof cand.text !== 'string' || cand.text === '') continue
    const m = matchCandidate(cand, token.token, token.commandOnly === true)
    if (m === null) continue
    if (m.insert === '') continue
    const key = normalizeText(cand.text)
    if (seenKey.has(key)) continue
    seenKey.add(key)
    results.push({
      insert: m.insert,
      layer: cand.layer,
      kind: m.kind,
      weight: cand.weight === undefined ? 99 : Number(cand.weight),
      count: cand.count === undefined ? 0 : Number(cand.count) || 0,
      last: cand.last === undefined ? 0 : Number(cand.last) || 0,
      text: cand.text,
      /* 数据飞轮: applyQuality() 注入的个人接受/展示统计 */
      _accepted: cand._accepted === undefined ? 0 : Number(cand._accepted) || 0,
      _shown: cand._shown === undefined ? 0 : Number(cand._shown) || 0,
    })
  }
  /* sort: kind(完全前缀 > 子序列模糊)；个人接受热度(飞轮) > 层级；count；更短；字典序 */
  results.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind - b.kind
    const boostA = qualityBoost(a)
    const boostB = qualityBoost(b)
    if (boostA !== boostB) return boostB - boostA
    if (a.weight !== b.weight) return a.weight - b.weight
    if (a.count !== b.count) return b.count - a.count
    if (a.text.length !== b.text.length) return a.text.length - b.text.length
    return a.text < b.text ? -1 : (a.text > b.text ? 1 : 0)
  })
  /* caps: ≤5 per layer, ≤8 in total, taken in the sorted order TAB cycles */
  const perLayer = new Map()
  const capped = []
  for (const result of results) {
    const layerKey = result.layer
    const used = perLayer.get(layerKey) || 0
    if (used >= 5) continue
    perLayer.set(layerKey, used + 1)
    capped.push({ insert: result.insert, layer: result.layer })
    if (capped.length >= 8) break
  }
  return capped
}

/**
 * detectDirection(directions, tokens) — session-aware direction detection.
 *
 * directions  the `directions` object from builtin-dicts.json
 *             ({ openingHints, domains: [{ id, name, signals, stages }] })
 * tokens      iterable of the session's tokens (user-typed words/phrases,
 *             lowercase not required — matching normalizes both sides)
 *
 * The domain with the most signal hits wins. Inside it, the FURTHEST stage
 * whose keywords hit any token marks progress; `nextStage` is the trajectory's
 * next station (the "下一站" the user is likely heading to). Returns null when
 * nothing matches.
 */
function detectDirection(directions, tokens) {
  if (directions === undefined || directions === null || typeof directions !== 'object') return null
  const domains = Array.isArray(directions.domains) ? directions.domains : []
  const tokenList = [...(tokens || [])].map((token) => String(token).toLowerCase()).filter((token) => token !== '')
  if (domains.length === 0 || tokenList.length === 0) return null
  const tokenHits = (needle) => tokenList.some((token) => token.includes(needle) || needle.includes(token))
  let best = null
  for (const domain of domains) {
    if (domain === undefined || domain === null || typeof domain !== 'object' || !Array.isArray(domain.signals)) continue
    let hits = 0
    for (const signal of domain.signals) {
      const needle = String(signal).toLowerCase()
      if (needle !== '' && tokenHits(needle)) hits++
    }
    if (hits > 0 && (best === null || hits > best.hits)) best = { domain, hits }
  }
  if (best === null) return null
  const domain = best.domain
  const stages = Array.isArray(domain.stages) ? domain.stages : []
  let stageIndex = -1
  stages.forEach((stage, index) => {
    if (stage === undefined || stage === null || typeof stage !== 'object' || !Array.isArray(stage.keywords)) return
    const hit = stage.keywords.some((keyword) => {
      const needle = String(keyword).toLowerCase()
      return needle !== '' && tokenHits(needle)
    })
    if (hit) stageIndex = index
  })
  const nextStage = stageIndex >= 0 && stageIndex + 1 < stages.length ? stages[stageIndex + 1] : (stageIndex < 0 && stages.length > 0 ? stages[0] : null)
  return {
    domain,
    name: typeof domain.name === 'string' ? domain.name : String(domain.id || ''),
    stageIndex,
    stage: stageIndex >= 0 ? stages[stageIndex] : null,
    nextStage,
  }
}

/**
 * directionCandidates(directions, tokens, sendCount) — the per-session extra
 * candidate rows the direction layer contributes on top of the static tiers.
 *
 *   sendCount <= 0  (新窗口)  -> the opening priors: role-setting / background
 *                               constraints users typically open with
 *   otherwise                -> the detected trajectory's NEXT-stage suggestions
 *                               ("写完外设代码 → 你大概率想要屏幕/LVGL")
 *
 * Returns [{ text, layer: 'direction', weight }] — weight 1 = commands tier,
 * so these outrank constraints/nouns but never learned hits. Empty when no
 * direction applies.
 */
/**
 * parseExternalWordlist(raw, fileName) — 解析用户自己整理的提示词文件。
 *
 * 支持:
 *   .txt / .md   每行一条, # 与 // 开头为注释
 *   .csv         取第一列
 *   .json        字符串数组 / {nouns,constraints,commands} / ghost-pack({dicts:{...}})
 *
 * 返回 [{ text, layer, source }]; 同文件内按 normalizeText 去重, 空行与超长行丢弃。
 * (浏览器半有一份行为一致的内联实现, 这里供测试与打包)
 */
function parseExternalWordlist(raw, fileName) {
  const out = []
  const seen = new Set()
  const source = 'import:' + String(fileName === undefined || fileName === null ? 'file' : fileName).slice(0, 40)
  const push = (text, layer) => {
    if (typeof text !== 'string') return
    const value = text.trim().replace(/^[-*•]\s*/, '')
    if (value === '' || value.length > 120) return
    const key = normalizeText(value)
    if (seen.has(key)) return
    seen.add(key)
    out.push({ text: value, layer: typeof layer === 'string' && layer !== '' ? layer : 'custom', source })
  }
  const trimmed = String(raw === undefined || raw === null ? '' : raw).trim()
  if (trimmed === '') return out
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        for (const item of parsed) push(typeof item === 'string' ? item : (item !== null && typeof item === 'object' && typeof item.text === 'string' ? item.text : ''))
        if (out.length > 0) return out
      } else if (parsed !== null && typeof parsed === 'object') {
        const dicts = parsed.dicts !== null && parsed.dicts !== undefined && typeof parsed.dicts === 'object' ? parsed.dicts : parsed
        for (const layer of ['nouns', 'constraints', 'commands']) {
          if (!Array.isArray(dicts[layer])) continue
          for (const item of dicts[layer]) {
            push(typeof item === 'string' ? item : (item !== null && typeof item === 'object' && typeof item.text === 'string' ? item.text : ''), layer)
          }
        }
        if (Array.isArray(parsed.entries)) {
          for (const item of parsed.entries) push(typeof item === 'string' ? item : (item !== null && typeof item === 'object' && typeof item.text === 'string' ? item.text : ''))
        }
        if (out.length > 0) return out
      }
    } catch (error) {
      void error /* 不是合法 JSON: 退化成逐行 */
    }
  }
  for (const line of trimmed.split(/\r?\n/)) {
    const text = line.trim()
    if (text === '' || text.startsWith('#') || text.startsWith('//')) continue
    push(text.split(',')[0])
  }
  return out
}

function directionCandidates(directions, tokens, sendCount) {
  if (directions === undefined || directions === null || typeof directions !== 'object') return []
  const out = []
  const pushAll = (list) => {
    for (const text of list) {
      if (typeof text === 'string' && text.trim() !== '') out.push({ text, layer: 'direction', weight: 1 })
    }
  }
  const count = sendCount === undefined || sendCount === null ? 0 : Number(sendCount)
  if (!Number.isFinite(count) || count <= 0) {
    pushAll(Array.isArray(directions.openingHints) ? directions.openingHints : [])
    return out
  }
  const direction = detectDirection(directions, tokens)
  if (direction === null) return []
  const stage = direction.nextStage !== null && direction.nextStage !== undefined ? direction.nextStage : direction.stage
  if (stage !== null && stage !== undefined && Array.isArray(stage.suggest)) pushAll(stage.suggest)
  return out
}

/** Best-effort guard, never a guarantee. Drop the request instead of sending a masked secret. */
function sensitiveText(value) {
  const text = typeof value === 'string' ? value : ''
  return /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{12,}|(?:Bearer|Basic)\s+[\w.+/=-]{8,}|(?:api[_ -]?key|access[_ -]?token|password|passwd|secret|密钥|密码|令牌|authorization|cookie|token)["']?\s*[:=：]\s*\S|(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^/\s]+:[^/\s]+@/i.test(text)
}

function containsSensitive(value) {
  const todo = [value]
  while (todo.length) {
    const item = todo.pop()
    if (sensitiveText(item)) return true
    if (item && typeof item === 'object') {
      for (const part of Object.values(item)) todo.push(part)
    }
  }
  return false
}

// Full key equality avoids hash collisions. Stored only in bounded, memory-only maps.
function predictionKey(prefix, context) {
  return JSON.stringify([prefix, context])
}

function reusableCandidate(value, draft) {
  const text = String(value ?? '').trim()
  if (!text || sensitiveText(text) || text.length > 320 || /^(?:作为AI|当然可以|我将为你|Sure[,!]|As an AI)/i.test(text)) return false
  return !draft.trimEnd().endsWith(text)
}

/** Local reranker. Scores order candidates; they are not probabilities. */
function intentTerms(text) {
  const lowered = String(text ?? '').toLowerCase().slice(-480)
  const terms = new Set(lowered.match(/[a-z][a-z0-9_+#-]{2,}/g) || [])
  for (const run of lowered.match(/[\u3400-\u9fff]+/g) || []) {
    for (let i = 1; i < run.length; i++) terms.add(run.slice(i-1,i+1))
  }
  return terms
}

function commonTerms(a,b) {
  let n=0
  for (const word of a) if (b.has(word)) n++
  return n
}

function rankSuggestions(items, draft, rows = [], statOf = () => null) {
  const recent = rows.slice(-6)
  const terms = intentTerms(draft + ' ' + (recent.at(-1)?.text || ''))
  const userTerms = intentTerms(recent.filter(row => row.kind === 'user').map(row => row.text).join(' '))
  const previous = []
  const result = []
  for (const raw of new Set(items.slice(0, 12))) {
    if (typeof raw !== 'string') continue
    const text = raw.trim()
    if (!text || text === draft.trim() || recent.some(r => r.kind === 'assistant' && r.text.trim() === text)) continue
    if (/^(?:已为你|作为一个|作为 AI|我会帮你|下面是|好的[，,]|Here (is|are)|I can help)/i.test(text)) continue
    const words = intentTerms(text)
    if (words.size && previous.some(p => 2*commonTerms(p,words)/(p.size+words.size) > 0.87)) continue
    const stat = statOf(text)
    const count = Number(stat?.shown) || 0
    const accepted = Number(stat?.accepted) || 0
    if (count >= 8 && !accepted) continue
    const weight = (accepted + 1) / (Math.max(count,accepted) + 2)
    const score = 2*weight + Math.min(3,commonTerms(terms,words))*0.38 +
      Math.min(2,commonTerms(userTerms,words))*0.22 - result.length*0.08 - Math.max(0,text.length-70)/150
    previous.push(words)
    result.push({text,score})
  }
  return result.sort((a,b) => b.score-a.score).map(item => item.text)
}

/** Contextual recall only on strong similarity and an unambiguous human phrase. */
function relatedDraft(draft, rows) {
  const prefix = draft.trimStart()
  if (prefix.length < 2 || !rows.length || rows.at(-1).kind !== 'assistant') return null
  const now = intentTerms(rows.at(-1).text)
  if (now.size < 4) return null
  const ranked = []
  for (let i=Math.max(1, rows.length-11); i<rows.length-1; i++) {
    const prev = rows[i-1], user = rows[i]
    if (prev.kind !== 'assistant' || user.kind !== 'user' || !user.text.startsWith(prefix)) continue
    const suffix = user.text.slice(prefix.length)
    if (!suffix.trim() || suffix.length > 90 || /发布|批准|删除|转账|扣款|授权|同意|deploy|delete|approve/i.test(user.text)) continue
    const old = intentTerms(prev.text)
    const similarity = 2*commonTerms(now,old)/(old.size+now.size)
    if (similarity >= 0.58) ranked.push({text:suffix,similarity})
  }
  ranked.sort((a,b) => b.similarity-a.similarity)
  if (!ranked.length || ranked.some(x => x.text !== ranked[0].text && x.similarity >= ranked[0].similarity-0.1)) return null
  return {type:'similar',text:ranked[0].text}
}

/** Retrieve a prior instruction only when the user's prefix is distinctive. */
function recallDraft(draft, rows) {
  const prefix = draft.trimStart()
  if (prefix.length < 4 || prefix.length > 120 || /[。\n]$/.test(prefix)) return null
  const matches = new Map()
  for (const row of rows.slice(-12)) {
    if (row.kind !== 'user' || !row.text.startsWith(prefix)) continue
    const suffix = row.text.slice(prefix.length)
    if (!suffix.trim() || suffix.length > 90 || /发布|批准|删除|转账|扣款|授权|同意|deploy|delete|approve/i.test(row.text)) continue
    matches.set(suffix, (matches.get(suffix) || 0) + 1)
  }
  const sorted = [...matches].sort((a,b) => b[1]-a[1])
  if (!sorted.length || sorted[0][1] === sorted[1]?.[1]) return null
  if (prefix.length < 7 && sorted[0][1] < 2) return null
  return { text: sorted[0][0], type:'recall' }
}
// Per-composer rejection memory. Selections are distinct from accepted user facts.
function freshChoices(items, skipped = []) {
  const key = text => String(text).toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'')
  const seen = new Set(skipped.map(key))
  return items.filter(item => {
    if (typeof item !== 'string') return false
    const norm = key(item)
    if (!norm || seen.has(norm)) return false
    seen.add(norm)
    return true
  })
}

function createFeedback() {
  let rejected = []
  return {
    skip(text) {
      if (typeof text !== 'string' || !text.trim()) return
      rejected = rejected.filter(x => x !== text).concat(text.slice(0,120)).slice(-6)
    },
    snapshot: () => rejected.slice(),
    reset() { rejected = [] },
    filter(items) { return freshChoices(items,rejected) },
  }
}


  return { LAYERS, normalizeText, tokenizeForLearning, buildIndex, locateToken, applyQuality, complete, detectDirection, parseExternalWordlist, directionCandidates, sensitiveText, containsSensitive, predictionKey, reusableCandidate, rankSuggestions, relatedDraft, recallDraft, freshChoices, createFeedback }
})

/* ---- src/client/constants.js ---- */
GC.define('constants', function () {
  'use strict'

  const NS = 'super-vibe-bot'
  const SETTINGS_KEY = 'super-vibe-bot'
  /* API base is MOUNT-RELATIVE (no leading slash): fetch resolves it against
     document.baseURI, which dsh serves as the mount the page was loaded from —
     the origin root, or a prefix-stripping proxy's sub-path. */
  const API_BASE = NS + '/api'

  const LS_LEARNED = NS + '.learned.v1'
  const LS_ENABLED = NS + '.enabled'
  const LS_ACCEPTED = NS + '.accepted.v1'
  const LS_CUSTOM = NS + '.custom.v1'
  const LS_KEYS = NS + '.keys.v1'
  const LS_MODEL = NS + '.model.v1'
  const LS_ROUTE = NS + '.route.v1'
  const LS_EFFORT = NS + '.effort.v1'
  const LS_FALLBACK = NS + '.fallback.v1'
  const LS_LAYERS = NS + '.layers.v1'
  const LS_LANG = NS + '.lang.v1'
  const LS_FREQUENT_UPLOAD = NS + '.frequent-upload.v1'

  /* 改名迁移（0.12.0）: 旧包名 dsh-ghost-completion 的浏览器端状态在首次加载时
     复制到新前缀，学习词库 / 导入词库 / 键位 / 分层开关 / 路由选择都不丢。
     新键已存在则不覆盖。constants 是所有存储模块的共同依赖，在这里执行可以
     保证迁移发生在 stores / config / dictionary 读取之前。 */
  const LEGACY_NS = 'dsh-ghost-completion'
  function migrateLegacyStorage() {
    if (typeof localStorage === 'undefined' || localStorage === null) return
    const keys = [SETTINGS_KEY, LS_LEARNED, LS_ENABLED, LS_ACCEPTED, LS_CUSTOM, LS_KEYS, LS_MODEL, LS_ROUTE, LS_FALLBACK, LS_LAYERS, LS_LANG]
    try {
      for (const key of keys) {
        if (localStorage.getItem(key) !== null) continue
        const legacy = localStorage.getItem(LEGACY_NS + key.slice(NS.length))
        if (legacy !== null) localStorage.setItem(key, legacy)
      }
    } catch (error) { void error }
  }
  migrateLegacyStorage()

  const LEARNED_CAP = 500
  const ACCEPTED_CAP = 2000
  const WRITE_THROTTLE_MS = 2000
  const RECALC_DEBOUNCE_MS = 60
  const RESCAN_THROTTLE_MS = 120
  const GHOST_MAX_CHARS = 120
  const PREDICT_IDLE_MS = 400
  const PREDICT_CACHE_MAX = 50

  const GHOST_COLOR_LOCAL = 'var(--dsw-alias-fg-muted, rgba(128,128,128,.55))'
  const GHOST_COLOR_LLM = 'var(--dsw-alias-accent-muted, rgba(96,140,215,.6))'
  const GHOST_COLOR_SUGGEST = 'var(--dsw-alias-fg-muted, rgba(150,120,60,.65))'

  return {
    NS, SETTINGS_KEY, API_BASE, VERSION: '0.18.0',
    LS_LEARNED, LS_ENABLED, LS_ACCEPTED, LS_CUSTOM, LS_KEYS, LS_MODEL,
    LS_ROUTE, LS_EFFORT, LS_FALLBACK, LS_LAYERS, LS_LANG, LS_FREQUENT_UPLOAD,
    LEARNED_CAP, ACCEPTED_CAP, WRITE_THROTTLE_MS, RECALC_DEBOUNCE_MS,
    RESCAN_THROTTLE_MS, GHOST_MAX_CHARS, PREDICT_IDLE_MS,
    PREDICT_CACHE_MAX, GHOST_COLOR_LOCAL, GHOST_COLOR_LLM, GHOST_COLOR_SUGGEST,
  }
})

/* ---- src/client/runtime.js ---- */
GC.define('runtime', function (require) {
  'use strict'
  const { NS } = require('constants')

  /** Render any thrown value as a message string. */
  function messageOf(error) {
    return error instanceof Error ? error.message : String(error)
  }

  /** Self-check snapshot for window.__superVibeBot.diag(). */
  const diagState = { lastPredictAt: 0, lastPrefixLen: 0, lastTranscriptCount: 0, lastTranscriptChars: 0, lastCandidates: 0, lastError: '' }
  /** Turn-suggestion pipeline diagnostics (module scope: bridge and console read it). */
  const suggestDiag = { lastTrigger: '', lastRequestAt: 0, lastOk: false, lastCount: 0, lastError: '' }
  /** Hooks the mounted overlay publishes for the debug bridge. */
  const refs = { suggestManual: null, dumpState: null }
  /** The builtin index must be rebuilt after learned/accepted/dictionary changes. */
  let indexDirty = true

  function markIndexDirty() { indexDirty = true }
  function takeIndexDirty() {
    if (indexDirty === false) return false
    indexDirty = false
    return true
  }
  function dispatchDictsChanged() {
    window.dispatchEvent(new Event(NS + ':dicts'))
  }

  /* 设置卡片的主题修正(一次性样式表): 原生 <select> 的弹层默认按浅色渲染,
     深色主题下就是白底 + 继承来的浅色文字 —— 加 color-scheme 让 UA 按深色画。
     option 背景/文字一律走主题 token, 不写死任何颜色。 */
  let settingsStyleEl = null
  function ensureSettingsStyle() {
    if (typeof document === 'undefined' || document.head === null) return
    if (settingsStyleEl !== null && settingsStyleEl.isConnected === true) return
    try {
      const el = document.createElement('style')
      el.setAttribute('data-ghost-settings-style', '')
      el.textContent = [
        '[data-ghost-settings]{color:var(--dsw-alias-label-primary)}',
        '[data-ghost-settings] select,[data-ghost-settings] button,[data-ghost-settings] input{color-scheme:light}',
        'body[data-ds-dark-theme] [data-ghost-settings] select,body[data-ds-dark-theme] [data-ghost-settings] button,body[data-ds-dark-theme] [data-ghost-settings] input{color-scheme:dark}',
        '[data-ghost-settings] select option{background-color:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary)}',
        '[data-ghost-settings] select:focus-visible,[data-ghost-settings] button:focus-visible,[data-ghost-settings] input:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}',
      ].join('\n')
      document.head.appendChild(el)
      settingsStyleEl = el
    } catch (error) { void error }
  }

  return { messageOf, diagState, suggestDiag, refs, markIndexDirty, takeIndexDirty, dispatchDictsChanged, ensureSettingsStyle }
})

/* ---- src/client/text-model.js ---- */
GC.define("text-model", function (require) {
  'use strict'
/* Editor plain-text model: the offsets below count TEXT-NODE characters
   only (no synthetic block newlines), so token matching on the tail and
   offset→Range conversion stay mutually consistent. */

/* placeholder 是渲染在 contenteditable 内部的灰色文字, 不是用户内容:
   不排除它, "输入框为空"永远不成立, 回合建议也就永远不触发。 */
function isPlaceholderNode(node) {
  try {
    let element = node.parentElement
    if (element === null || element === undefined) {
      element = node.parentNode !== null && node.parentNode.nodeType === 1 ? node.parentNode : null
    }
    if (element === null) return false
    return element.closest('[data-composer-placeholder], [class*="placeholder"], [class*="Placeholder"]') !== null
  } catch (error) {
    void error
    return false
  }
}

function collectTextNodes(root) {
  const out = []
  try {
    const walker = document.createTreeWalker(root, window.NodeFilter ? window.NodeFilter.SHOW_TEXT : 4, null, false)
    let current = walker.nextNode()
    while (current !== null) {
      if (isPlaceholderNode(current) === false) out.push(current)
      current = walker.nextNode()
    }
  } catch (error) {
    void error
  }
  return out
}

/* 文本模型: 文本节点之外, 还要把 <br> 和块级元素边界计成换行。
   否则换行后的光标偏移会映射回上一行 —— 表现为"换行后没预测、
   预测还停在换行前、Tab 把文字插到上一行"。 */
function buildTextModel(editor) {
  const atoms = []
  const boundaryOf = new Map()
  let total = 0
  const boundaryList = (element) => {
    let list = boundaryOf.get(element)
    if (list === undefined) {
      list = new Array(element.childNodes.length + 1).fill(0)
      boundaryOf.set(element, list)
    }
    return list
  }
  const pushText = (node) => {
    const len = node.data.length
    if (len === 0) return
    atoms.push({ kind: 'text', node, start: total, end: total + len })
    total += len
  }
  const pushBreak = (parent, index, after) => {
    atoms.push({ kind: 'break', parent, index, after: after === undefined ? null : after, start: total, end: total + 1 })
    total += 1
  }
  const walk = (element) => {
    const list = boundaryList(element)
    const children = element.childNodes
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (child.nodeType === 3) {
        list[i] = total
        pushText(child)
        continue
      }
      if (child.nodeType !== 1) continue
      if (isPlaceholderNode(child)) continue
      if (child.tagName === 'BR') {
        list[i] = total
        pushBreak(element, i + 1)
        continue
      }
      let display = 'block'
      try { display = window.getComputedStyle(child).display } catch (error) { void error }
      const isBlock = display !== 'inline' && display !== 'inline-block' && display !== 'contents' && display !== 'none'
      if (!isBlock) {
        list[i] = total
        walk(child)
        continue
      }
      /* 块级子节点前先补一个换行(与上一行分隔), 边界值取换行之后,
         这样光标落在块首时映射到"新行的开头"。 */
      if (total > 0) pushBreak(element, i, { parent: child, index: 0 })
      list[i] = total
      /* Lexical 的空白行是 <p><br></p>: 只算一个换行, 否则偏移会漂移 */
      const emptyLine = child.childNodes.length === 1 && child.firstChild !== null && child.firstChild.nodeName === 'BR'
      if (emptyLine) {
        const blockList = boundaryList(child)
        blockList[0] = total
        blockList[1] = total
        continue
      }
      walk(child)
    }
    list[children.length] = total
  }
  walk(editor)
  return { atoms, boundaryOf, total }
}

/* 光标 -> 纯文本偏移(含换行); -1 表示不在编辑器文本模型内 */
function caretCharOffset(model, range) {
  const container = range.startContainer
  const offset = range.startOffset
  if (container.nodeType === 3) {
    for (const atom of model.atoms) {
      if (atom.kind === 'text' && atom.node === container) {
        return atom.start + Math.min(offset, atom.node.data.length)
      }
    }
    return -1
  }
  if (container.nodeType === 1) {
    const list = model.boundaryOf.get(container)
    if (list !== undefined && offset >= 0 && offset < list.length) return list[offset]
    return model.total
  }
  return -1
}

/* 纯文本偏移 -> 编辑器内的折叠 Range(换行原子映射到相邻边界) */
function rangeAtOffset(editor, model, charOffset) {
  const range = document.createRange()
  const offset = Math.max(0, Math.min(charOffset, model.total))
  for (const atom of model.atoms) {
    if (offset < atom.start || offset > atom.end) continue
    if (atom.kind === 'text') {
      range.setStart(atom.node, Math.max(0, Math.min(offset - atom.start, atom.node.data.length)))
    } else if (offset >= atom.end && atom.after !== null && atom.after !== undefined) {
      /* 正好在换行之后: 落到下一段开头, 而不是上一段末尾 */
      range.setStart(atom.after.parent, Math.min(atom.after.index, atom.after.parent.childNodes.length))
    } else {
      range.setStart(atom.parent, Math.min(atom.index, atom.parent.childNodes.length))
    }
    range.setEnd(range.startContainer, range.startOffset)
    return range
  }
  const last = model.atoms[model.atoms.length - 1]
  if (last !== undefined) {
    if (last.kind === 'text') range.setStart(last.node, last.node.data.length)
    else if (last.after !== null && last.after !== undefined) range.setStart(last.after.parent, Math.min(last.after.index, last.after.parent.childNodes.length))
    else range.setStart(last.parent, Math.min(last.index, last.parent.childNodes.length))
  } else {
    range.setStart(editor, 0)
  }
  range.setEnd(range.startContainer, range.startOffset)
  return range
}

function modelTextSlice(model, start, end) {
  let out = ''
  for (const atom of model.atoms) {
    if (atom.end <= start) continue
    if (atom.start >= end) break
    if (atom.kind === 'break') { out += '\n'; continue }
    const from = Math.max(0, start - atom.start)
    const to = Math.min(atom.node.data.length, end - atom.start)
    out += atom.node.data.slice(from, to)
  }
  return out
}

  return { isPlaceholderNode, collectTextNodes, buildTextModel, caretCharOffset, rangeAtOffset, modelTextSlice }
})

/* ---- src/client/context.js ---- */
GC.define("context", function (require) {
  'use strict'
  const config = require('config')
  const { loadRouteConfig } = config
/* 从对话区摘真实上下文: [data-chat-flow] 下每行带 data-chat-flow-kind=
   user-message|assistant-message。宽容匹配(包含 user/assistant 即可),
   这是让预测真正"看见"上一轮结果的关键。 */
function harvestTranscriptFrom(doc) {
  try {
    if (doc === undefined || doc === null || typeof doc.querySelector !== 'function') return []
    const flow = doc.querySelector('[data-chat-flow]') || doc
    if (flow === null || flow === undefined) return []
    const rows = flow.querySelectorAll('[data-chat-flow-kind]')
    const out = []
    const start = Math.max(0, rows.length - 16)
    for (let i = start; i < rows.length; i++) {
      const row = rows[i]
      const kindRaw = String(row.getAttribute('data-chat-flow-kind') || '').toLowerCase()
      let kind = ''
      if (kindRaw.indexOf('user') !== -1 || kindRaw.indexOf('human') !== -1) kind = 'user'
      else if (kindRaw.indexOf('assistant') !== -1) kind = 'assistant'
      if (kind === '') continue
      const raw = typeof row.innerText === 'string' && row.innerText !== '' ? row.innerText : (row.textContent || '')
      const text = raw.replace(/\s+/g, ' ').trim()
      if (text === '') continue
      out.push({ kind, text: text.slice(0, 400) })
    }
    return out.slice(-12)
  } catch (error) {
    void error
    return []
  }
}

/* 只有 provider 与 model 都选定才发 route; 否则服务端用自己的默认路由 */
function routeForRequest() {
  const route = loadRouteConfig()
  if (route.provider === '' || route.model === '') return null
  return { provider: route.provider, model: route.model }
}

/* 当前会话 id: 宿主把 session 挂在对话桥节点上(data-cm-context-bridge="session-…")。
   一次性模型调用带真实 sessionId 才能被宿主正常受理(标题生成也这么做)。 */
function currentSessionId() {
  try {
    const node = document.querySelector('[data-cm-context-bridge]')
    if (node === null || node === undefined) return ''
    const value = node.getAttribute('data-cm-context-bridge') || ''
    return typeof value === 'string' ? value : ''
  } catch (error) {
    void error
    return ''
  }
}

/* 助手是否正在生成: 对话流上挂着 data-chat-running 时不要抢跑猜下一句 */
function conversationRunning() {
  try {
    return document.querySelector('[data-chat-flow][data-chat-running]') !== null
  } catch (error) {
    void error
    return false
  }
}

  return { harvestTranscriptFrom, routeForRequest, currentSessionId, conversationRunning }
})

/* ---- src/client/stores.js ---- */
GC.define("stores", function (require) {
  'use strict'
  const { LEARNED_CAP, ACCEPTED_CAP, WRITE_THROTTLE_MS, LS_LEARNED, LS_ACCEPTED } = require('constants')
  const { normalizeText, tokenizeForLearning } = require('engine')
  const runtime = require('runtime')
/* ---- 会话级状态(仅内存, 页面刷新即清): 方向层与预测上下文的来源 ---- */
const sessionTexts = []   /* 最近发送的原文, 最多 5 条, 每条截尾 200 字符 */
const sessionTokens = new Set()
let sessionSendCount = 0

/* ---- 数据飞轮: 接受信号统计(localStorage) ----
   accepted > 0 的候选跨越层级冒泡到前排; 反复展示却从未被接受的条目
   沉底(不删除)。所有个人数据只存本机, 导出/导入是唯一外流通道。 */

let acceptedStore = loadAccepted()
let acceptedWriteTimer = 0
let lastShownKey = ''
let lastShownAt = 0

function loadAccepted() {
  try {
    const raw = localStorage.getItem(LS_ACCEPTED)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out = {}
    for (const entry of Object.entries(parsed)) {
      const stat = entry[1]
      if (stat === null || typeof stat !== 'object') continue
      out[entry[0]] = {
        shown: Number(stat.shown) || 0,
        accepted: Number(stat.accepted) || 0,
        layer: typeof stat.layer === 'string' ? stat.layer : '',
        last: Number(stat.last) || 0,
      }
    }
    return out
  } catch (error) {
    void error
    return {}
  }
}

function capAccepted(store, cap) {
  const keys = Object.keys(store)
  if (keys.length <= cap) return
  const ranked = keys.map((key) => ({ key, accepted: Number(store[key].accepted) || 0, last: Number(store[key].last) || 0 }))
  ranked.sort((a, b) => (a.accepted - b.accepted) || (a.last - b.last))
  for (let i = 0; i < ranked.length - cap; i++) delete store[ranked[i].key]
}

function saveAcceptedSoon() {
  if (acceptedWriteTimer) return
  acceptedWriteTimer = setTimeout(() => {
    acceptedWriteTimer = 0
    try { localStorage.setItem(LS_ACCEPTED, JSON.stringify(acceptedStore)) } catch (error) { void error }
  }, WRITE_THROTTLE_MS)
}

function markShown(key, layer) {
  if (typeof key !== 'string' || key.trim() === '') return
  const now = Date.now()
  if (key === lastShownKey && now - lastShownAt < 3000) return /* 同一位置重复重算不重复计数 */
  lastShownKey = key
  lastShownAt = now
  const norm = normalizeText(key)
  const stat = acceptedStore[norm]
  if (stat === undefined) {
    if (Object.keys(acceptedStore).length >= ACCEPTED_CAP) capAccepted(acceptedStore, ACCEPTED_CAP)
    acceptedStore[norm] = { shown: 1, accepted: 0, layer, last: now }
  } else {
    stat.shown += 1
    stat.last = now
  }
  runtime.markIndexDirty() /* shown≥8 沉底与接受冒泡都要重排 */
  saveAcceptedSoon()
}

function markAccepted(key, layer) {
  if (typeof key !== 'string' || key.trim() === '') return
  const norm = normalizeText(key)
  const now = Date.now()
  const stat = acceptedStore[norm]
  if (stat === undefined) {
    if (Object.keys(acceptedStore).length >= ACCEPTED_CAP) capAccepted(acceptedStore, ACCEPTED_CAP)
    acceptedStore[norm] = { shown: 1, accepted: 1, layer, last: now }
  } else {
    stat.accepted += 1
    stat.last = now
  }
  runtime.markIndexDirty()
  saveAcceptedSoon()
}

/* ---- learned store (localStorage): 上限 500 条, 按 count+时间淘汰 ---- */

let learnedStore = loadLearned()
let learnedWriteTimer = 0

function capLearned(store, cap) {
  const keys = Object.keys(store)
  if (keys.length <= cap) return
  const ranked = keys.map((key) => ({ key, count: Number(store[key].count) || 0, last: Number(store[key].last) || 0 }))
  ranked.sort((a, b) => (a.count - b.count) || (a.last - b.last))
  for (let i = 0; i < ranked.length - cap; i++) delete store[ranked[i].key]
}

function loadLearned() {
  try {
    const raw = localStorage.getItem(LS_LEARNED)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out = {}
    for (const entry of Object.entries(parsed)) {
      const text = entry[0]
      const meta = entry[1]
      if (typeof text !== 'string' || text === '' || meta === null || typeof meta !== 'object') continue
      const count = Number(meta.count)
      const last = Number(meta.last)
      if (!Number.isFinite(count) || count <= 0) continue
      out[text] = { count: Math.min(count, 1000000), last: Number.isFinite(last) ? last : 0 }
    }
    capLearned(out, LEARNED_CAP)
    return out
  } catch (error) {
    void error
    return {}
  }
}

function flushLearnedWrite() {
  if (learnedWriteTimer === 0) return
  clearTimeout(learnedWriteTimer)
  learnedWriteTimer = 0
}

function scheduleLearnedWrite() {
  /* 节流: 每 2 秒最多写一次 localStorage */
  if (learnedWriteTimer) return
  learnedWriteTimer = setTimeout(() => {
    learnedWriteTimer = 0
    try { localStorage.setItem(LS_LEARNED, JSON.stringify(learnedStore)) } catch (error) { void error }
  }, WRITE_THROTTLE_MS)
}

function learnFromText(message) {
  if (typeof message !== 'string' || message.trim() === '') return false
  const tokens = tokenizeForLearning(message)
  if (tokens.length === 0) return false
  /* 会话级捕获(仅内存): 方向层与模型预测的上下文来源 */
  sessionSendCount += 1
  sessionTexts.push(message.length > 200 ? message.slice(-200) : message)
  if (sessionTexts.length > 5) sessionTexts.shift()
  for (const token of tokens) sessionTokens.add(normalizeText(token))
  const now = Date.now()
  for (const token of tokens) {
    const meta = learnedStore[token]
    if (meta === undefined || meta === null || typeof meta !== 'object') {
      learnedStore[token] = { count: 1, last: now }
    } else {
      meta.count = (Number(meta.count) || 0) + 1
      meta.last = now
    }
  }
  capLearned(learnedStore, LEARNED_CAP)
  runtime.markIndexDirty()
  scheduleLearnedWrite()
  return true
}

/* ---- 对外视图：entry 的形状只在本文件内定义 ----
    UI / 词库 / 调试桥一律通过下面这些函数读写；改字段不需要碰它们。 */

/** Learned tokens keyed by text (read-only view; do not mutate). */
function learnedMap() {
  return learnedStore
}

/** Show/accept statistics keyed by normalized text (read-only view). */
function acceptedMap() {
  return acceptedStore
}

/** Learned token list (settings card). */
function learnedTexts() {
  return Object.keys(learnedStore)
}

/** Statistic keys (settings card). */
function acceptedTexts() {
  return Object.keys(acceptedStore)
}

/** One statistic for a candidate text, or null. */
function acceptedStatOf(text) {
  const stat = acceptedStore[normalizeText(String(text === undefined || text === null ? '' : text))]
  return stat === undefined ? null : stat
}

/** shown/accepted totals per source layer (settings card). */
function acceptedLayerTotals() {
  const out = {}
  for (const stat of Object.values(acceptedStore)) {
    if (stat === null || typeof stat !== 'object') continue
    const key = typeof stat.layer === 'string' ? stat.layer : 'unknown'
    const row = out[key] || (out[key] = { shown: 0, accepted: 0 })
    row.shown += Number(stat.shown) || 0
    row.accepted += Number(stat.accepted) || 0
  }
  return out
}

/** Adopt community-pack popularity for entries WITHOUT local history. */
function adoptPopularity(popularity) {
  if (popularity === null || typeof popularity !== 'object' || Array.isArray(popularity)) return false
  let changed = false
  for (const entry of Object.entries(popularity)) {
    const key = normalizeText(entry[0])
    const stat = entry[1]
    if (key === '' || stat === null || typeof stat !== 'object') continue
    if (acceptedStore[key] !== undefined) continue
    acceptedStore[key] = { shown: Number(stat.shown) || 0, accepted: Number(stat.accepted) || 0, layer: 'pack', last: 0 }
    changed = true
  }
  if (changed) runtime.markIndexDirty()
  return changed
}

/** Merge an exported pack's popularity (counts take max). */
function mergePopularity(popularity) {
  if (popularity === null || typeof popularity !== 'object' || Array.isArray(popularity)) return false
  let changed = false
  for (const entry of Object.entries(popularity)) {
    const key = normalizeText(entry[0])
    const incoming = entry[1]
    if (key === '' || incoming === null || typeof incoming !== 'object') continue
    const shown = Number(incoming.shown) || 0
    const accepted = Number(incoming.accepted) || 0
    const stat = acceptedStore[key]
    if (stat === undefined) {
      acceptedStore[key] = { shown, accepted, layer: 'pack', last: 0 }
    } else {
      stat.shown = Math.max(stat.shown, shown)
      stat.accepted = Math.max(stat.accepted, accepted)
    }
    changed = true
  }
  if (changed) {
    capAccepted(acceptedStore, ACCEPTED_CAP)
    runtime.markIndexDirty()
    saveAcceptedSoon()
  }
  return changed
}

/** Merge an exported pack's learned tokens (counts take max). */
function mergeLearned(learned) {
  if (learned === null || typeof learned !== 'object' || Array.isArray(learned)) return false
  let changed = false
  for (const entry of Object.entries(learned)) {
    const text = entry[0]
    const incoming = entry[1]
    if (typeof text !== 'string' || text === '' || incoming === null || typeof incoming !== 'object') continue
    const count = Number(incoming.count) || 0
    const last = Number(incoming.last) || 0
    const stat = learnedStore[text]
    if (stat === undefined) {
      learnedStore[text] = { count, last }
      changed = true
    } else {
      if (count > stat.count) { stat.count = count; changed = true }
      if (last > stat.last) { stat.last = last; changed = true }
    }
  }
  if (changed) {
    capLearned(learnedStore, LEARNED_CAP)
    runtime.markIndexDirty()
    scheduleLearnedWrite()
  }
  return changed
}

/** Session context for the direction and prediction layers. */
function sessionSnapshot() {
  return { texts: sessionTexts, tokens: sessionTokens, sendCount: sessionSendCount }
}

/** Force both throttled writes to disk now (called when the overlay unmounts). */
function flushStores() {
  flushLearnedWrite()
  try { localStorage.setItem(LS_LEARNED, JSON.stringify(learnedStore)) } catch (error) { void error }
  if (acceptedWriteTimer) { clearTimeout(acceptedWriteTimer); acceptedWriteTimer = 0 }
  try { localStorage.setItem(LS_ACCEPTED, JSON.stringify(acceptedStore)) } catch (error) { void error }
}

  return {
    resetSession: () => { sessionTexts.length = 0; sessionTokens.clear(); sessionSendCount = 0; runtime.markIndexDirty() },
    markShown, markAccepted, learnFromText, flushStores,
    learnedMap, acceptedMap, learnedTexts, acceptedTexts, acceptedStatOf, acceptedLayerTotals,
    adoptPopularity, mergePopularity, mergeLearned, sessionSnapshot,
  }
})

/* ---- src/client/dictionary.js ---- */
GC.define("dictionary", function (require) {
  'use strict'
  const { API_BASE, LS_CUSTOM, NS } = require('constants')
  const { normalizeText, buildIndex, directionCandidates, detectDirection } = require('engine')
  const stores = require('stores')
  const { messageOf, markIndexDirty, takeIndexDirty } = require('runtime')
let builtinDicts = { version: 1, nouns: [], constraints: [], commands: [] }
let indexCache = null

let dirEntryCache = null
let dirEntryCacheKey = -1
let dirInfoCache = null

/* ---- 外部导入词库(用户自己的提示词文件) ----
   支持 .txt/.md(每行一条)、.csv(取首列)、.json(字符串数组 / {nouns,constraints,commands} / ghost-pack)。
   导入后存 localStorage, 作为 weight 1 的候选源(与指令层同级), 立刻参与补全。 */

let customEntries = loadCustomEntries()

function loadCustomEntries() {
  try {
    const raw = localStorage.getItem(LS_CUSTOM)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return []
    const list = Array.isArray(parsed.entries) ? parsed.entries : []
    const out = []
    const seen = new Set()
    for (const item of list) {
      if (item === null || typeof item !== 'object') continue
      const text = typeof item.text === 'string' ? item.text.trim() : ''
      if (text === '') continue
      const key = normalizeText(text)
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ text, layer: typeof item.layer === 'string' ? item.layer : 'custom', source: typeof item.source === 'string' ? item.source : 'import' })
    }
    return out
  } catch (error) {
    void error
    return []
  }
}

function saveCustomEntries(entries) {
  customEntries = entries
  try { localStorage.setItem(LS_CUSTOM, JSON.stringify({ version: 1, entries })) } catch (error) { void error }
  markIndexDirty()
}

/* 解析导入文件内容 -> 词条数组 */
function parseImportText(raw, fileName) {
  const out = []
  const seen = new Set()
  const push = (text, layer) => {
    if (typeof text !== 'string') return
    const value = text.trim().replace(/^[-*•]\s*/, '')
    if (value === '' || value.length > 120) return
    const key = normalizeText(value)
    if (seen.has(key)) return
    seen.add(key)
    out.push({ text: value, layer: typeof layer === 'string' && layer !== '' ? layer : 'custom', source: 'import:' + String(fileName || 'file').slice(0, 40) })
  }
  const trimmed = String(raw === undefined || raw === null ? '' : raw).trim()
  if (trimmed === '') return out
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        for (const item of parsed) push(typeof item === 'string' ? item : (item !== null && typeof item === 'object' && typeof item.text === 'string' ? item.text : ''))
        if (out.length > 0) return out
      } else if (parsed !== null && typeof parsed === 'object') {
        const dicts = parsed.dicts !== null && typeof parsed.dicts === 'object' ? parsed.dicts : parsed
        for (const layer of ['nouns', 'constraints', 'commands']) {
          if (Array.isArray(dicts[layer])) {
            for (const item of dicts[layer]) push(typeof item === 'string' ? item : (item !== null && typeof item === 'object' && typeof item.text === 'string' ? item.text : ''), layer)
          }
        }
        if (Array.isArray(parsed.entries)) {
          for (const item of parsed.entries) push(typeof item === 'string' ? item : (item !== null && typeof item === 'object' && typeof item.text === 'string' ? item.text : ''))
        }
        if (out.length > 0) return out
      }
    } catch (error) {
      void error /* 不是合法 JSON: 退化成逐行模式 */
    }
  }
  for (const line of trimmed.split(/\r?\n/)) {
    const text = line.trim()
    if (text === '' || text.startsWith('#') || text.startsWith('//')) continue
    push(text.split(',')[0])
  }
  return out
}

/* 导入词条 -> 补全候选(weight 1 = 与指令层同级, 排在约束/名词之前) */
function customCandidates() {
  if (!Array.isArray(customEntries) || customEntries.length === 0) return []
  return customEntries.map((entry) => ({ text: entry.text, layer: entry.layer || 'custom', weight: 1 }))
}

function sessionDirectionEntries() {
  const session = stores.sessionSnapshot()
  if (dirEntryCacheKey === session.sendCount && dirEntryCache !== null) return dirEntryCache
  const dirs = builtinDicts !== null && typeof builtinDicts === 'object' ? builtinDicts.directions : null
  dirEntryCache = directionCandidates(dirs, session.tokens, session.sendCount)
  const direction = dirs !== null && dirs !== undefined ? detectDirection(dirs, session.tokens) : null
  dirInfoCache = direction === null ? null : {
    name: direction.name,
    stageHint: direction.nextStage !== null && direction.nextStage !== undefined && Array.isArray(direction.nextStage.suggest)
      ? direction.nextStage.suggest.join('；')
      : '',
  }
  dirEntryCacheKey = session.sendCount
  return dirEntryCache
}

/** The parsed builtin dictionary (live: replaced when the fetch lands). */
function getBuiltinDicts() {
  return builtinDicts
}

/** Imported wordlist entries as a live array. */
function getCustomEntries() {
  return customEntries
}

/** Direction-layer hint for the model prompt (null until a domain is detected). */
function getDirectionInfo() {
  return dirInfoCache
}

function getIndex() {
  if (takeIndexDirty()) {
    indexCache = buildIndex(builtinDicts, stores.learnedMap())
  }
  return indexCache
}

/* ---- builtin dictionary fetch (same-origin, best effort) ---- */

let dictsFetchStarted = false
function fetchDicts() {
  if (dictsFetchStarted) return
  dictsFetchStarted = true
  try {
    fetch(API_BASE + '/dicts').then((resp) => {
      if (!resp.ok) throw new Error('HTTP ' + resp.status)
      return resp.json()
    }).then((body) => {
      if (body === null || typeof body !== 'object' || body.ok !== true) throw new Error('bad payload envelope')
      const data = body.data
      if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('bad data field')
      builtinDicts = {
        version: typeof data.version === 'number' ? data.version : 1,
        nouns: Array.isArray(data.nouns) ? data.nouns : [],
        constraints: Array.isArray(data.constraints) ? data.constraints : [],
        commands: Array.isArray(data.commands) ? data.commands : [],
      }
      if (data.directions !== undefined && data.directions !== null && typeof data.directions === 'object') builtinDicts.directions = data.directions
      /* 社区包热度: 只初始化本地没有的条目, 本人的接受记录优先 */
      const popularity = data.popularity !== undefined && data.popularity !== null && typeof data.popularity === 'object' && !Array.isArray(data.popularity) ? data.popularity : null
      if (popularity !== null) stores.adoptPopularity(popularity)
      window.dispatchEvent(new Event(NS + ':dicts'))
    }).catch((error) => {
      console.warn('[super-vibe-bot] builtin dictionary fetch failed, falling back to an empty one: ' + messageOf(error))
      window.dispatchEvent(new Event(NS + ':dicts'))
    })
  } catch (error) {
    console.warn('[super-vibe-bot] builtin dictionary fetch failed: ' + messageOf(error))
  }
}
fetchDicts()

  return {
    getBuiltinDicts, getCustomEntries, getDirectionInfo, getIndex, fetchDicts,
    loadCustomEntries, saveCustomEntries, parseImportText, customCandidates, sessionDirectionEntries,
  }
})

/* ---- src/client/config.js ---- */
GC.define("config", function (require) {
  'use strict'
  const {
    NS, LS_KEYS, LS_MODEL, LS_ROUTE, LS_EFFORT, LS_FALLBACK, LS_LAYERS, LS_ENABLED, LS_LANG, LS_FREQUENT_UPLOAD,
  } = require('constants')
const KEY_CHOICES = ['Tab','Shift+Escape','ArrowRight','Ctrl+Space','Ctrl+Enter',
  'Alt+Enter','Alt+ArrowRight','Alt+ArrowDown','Ctrl+ArrowRight','Ctrl+ArrowDown',
  'Ctrl+Shift+Space','Alt+Shift+ArrowDown','F2','F4','F8','F9']
const keyLabel = value => value.replace('Escape','Esc')
const REASONING_EFFORTS = ['off','none','minimal','low','medium','high','xhigh','max']
const REASONING_EFFORT_VALUES = ['auto','host', ...REASONING_EFFORTS]
function loadKeyConfig() {
  const keys = {accept:'Tab', next:'Shift+Escape'}
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_KEYS))
    if (KEY_CHOICES.includes(parsed?.accept)) keys.accept = parsed.accept
    if (KEY_CHOICES.includes(parsed?.next)) keys.next = parsed.next
    if (keys.accept === keys.next) keys.next = keys.accept === 'Tab' ? 'Shift+Escape' : 'Tab'
  } catch {}
  return keys
}

let keyConfig = loadKeyConfig()
/* 宿主快捷键服务(可选): 用于冲突检测; 由 apply() 注入 */
let shortcutsRef = null

function saveKeyConfig(next) {
  if (!KEY_CHOICES.includes(next.accept) || !KEY_CHOICES.includes(next.next) || next.accept === next.next) return false
  for (const name of ['accept','next']) {
    if (next[name] === keyConfig[name]) continue
    const info = describeKeys(shortcutsRef, next[name])
    if (info?.conflicts.length || info?.issue) return false
  }
  keyConfig = {...next}
  try { localStorage.setItem(LS_KEYS, JSON.stringify(next)) } catch (error) { void error }
  window.dispatchEvent(new Event(NS + ':keys'))
  return true
}

/* 每种词条一个开关。默认值按实测接受率决定: 个人词库/约束/模型开,
   暖色回合建议(0.8%)、方向轨迹(0%)、斜杠指令(0%) 默认关。 */
const LAYER_DEFS = [
  { key: 'learned', labelKey: 'layer.learned.label', hintKey: 'layer.learned.hint' },
  { key: 'constraints', labelKey: 'layer.constraints.label', hintKey: 'layer.constraints.hint' },
  { key: 'nouns', labelKey: 'layer.nouns.label', hintKey: 'layer.nouns.hint' },
  { key: 'custom', labelKey: 'layer.custom.label', hintKey: 'layer.custom.hint' },
  { key: 'direction', labelKey: 'layer.direction.label', hintKey: 'layer.direction.hint' },
  { key: 'commands', labelKey: 'layer.commands.label', hintKey: 'layer.commands.hint' },
  { key: 'llm', labelKey: 'layer.llm.label', hintKey: 'layer.llm.hint' },
  { key: 'suggest', labelKey: 'layer.suggest.label', hintKey: 'layer.suggest.hint' },
]
const LAYER_DEFAULTS = { learned: true, constraints: true, nouns: true, custom: true, direction: false, commands: false, llm: true, suggest: false }

/* 设置页选定的 provider/model; 未选则留空走服务端默认路由 */
function loadRouteConfig() {
  try {
    const raw = localStorage.getItem(LS_ROUTE)
    if (!raw) return { provider: '', model: '' }
    const parsed = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return { provider: '', model: '' }
    return {
      provider: typeof parsed.provider === 'string' ? parsed.provider : '',
      model: typeof parsed.model === 'string' ? parsed.model : '',
    }
  } catch (error) {
    void error
    return { provider: '', model: '' }
  }
}

function saveRouteConfig(next) {
  try { localStorage.setItem(LS_ROUTE, JSON.stringify(next)) } catch (error) { void error }
}

/* 预测思考档位: auto=优先 low / host=跟随宿主默认 / 具体档位。只影响补全预测。 */
function effortKey() {
  const { provider, model } = loadRouteConfig()
  return provider && model ? LS_EFFORT + '.' + JSON.stringify([provider, model]) : LS_EFFORT
}
function readReasoningEffort() {
  try {
    const value = localStorage.getItem(effortKey())
    return REASONING_EFFORT_VALUES.includes(value) ? value : 'auto'
  } catch (error) { void error; return 'auto' }
}

function writeReasoningEffort(value) {
  if (!REASONING_EFFORT_VALUES.includes(value)) return false
  try { localStorage.setItem(effortKey(), value); return true } catch (error) { void error; return false }
}

function readPredictionTokens() {
  try {
    const n = Number(localStorage.getItem(NS + '.maxTokens.v1'))
    if (Number.isInteger(n) && n >= 64 && n <= 8192) return n
  } catch {}
  return 500
}
function writePredictionTokens(n) {
  if (!Number.isInteger(n) || n < 64 || n > 8192) return false
  try { localStorage.setItem(NS + '.maxTokens.v1', String(n)); return true } catch { return false }
}
function predictionOptions() {
  return { maxTokens: readPredictionTokens(), reasoningEffort: readReasoningEffort() }
}
/* 是否允许"同 provider 内换模型重试"。默认关闭: 用户不点头, 绝不多花一分钱。
   跨 provider 回退在服务端已被永久禁止, 这里只是同 provider 内的模型替换。 */
function readFallbackEnabled() {
  try { return localStorage.getItem(LS_FALLBACK) === '1' } catch (error) { void error; return false }
}

function writeFallbackEnabled(on) {
  try { localStorage.setItem(LS_FALLBACK, on ? '1' : '0') } catch (error) { void error }
}

function loadLayerConfig() {
  const out = Object.assign({}, LAYER_DEFAULTS)
  try {
    const raw = localStorage.getItem(LS_LAYERS)
    if (raw !== null && raw !== '') {
      const parsed = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object' && Array.isArray(parsed) === false) {
        for (const def of LAYER_DEFS) {
          if (typeof parsed[def.key] === 'boolean') out[def.key] = parsed[def.key]
        }
      }
    }
  } catch (error) {
    void error
  }
  return out
}

let layerConfig = loadLayerConfig()

function layerOn(key) {
  return layerConfig[key] !== false
}

function saveLayerConfig(next) {
  layerConfig = Object.assign({}, LAYER_DEFAULTS, next)
  try { localStorage.setItem(LS_LAYERS, JSON.stringify(layerConfig)) } catch (error) { void error }
  window.dispatchEvent(new Event(NS + ':dicts'))
}

function readModelEnabled() {
  try { return localStorage.getItem(LS_MODEL) !== '0' } catch (error) { void error; return true }
}

function writeModelEnabled(on) {
  try { localStorage.setItem(LS_MODEL, on ? '1' : '0') } catch (error) { void error }
}

/* 键位字符串 -> 事件匹配 */
function keyMatches(ev, spec) {
  if (ev.metaKey || typeof spec !== 'string' || typeof ev.key !== 'string') return false
  const parts = spec.split('+')
  const key = parts[parts.length - 1]
  const needCtrl = parts.includes('Ctrl')
  const needShift = parts.includes('Shift')
  const needAlt = parts.includes('Alt')
  if (needCtrl !== (ev.ctrlKey === true)) return false
  if (needShift !== (ev.shiftKey === true)) return false
  if (needAlt !== (ev.altKey === true)) return false
  const matches = key === 'Space' ? ev.key === ' ' || ev.key === 'Spacebar' : ev.key === key
  if (!matches) return false
  // Host bindings may have changed since the user saved this preference.
  const info = describeKeys(shortcutsRef, spec)
  return !info?.conflicts.length && !info?.issue
}

/* 宿主的 binding 形状是 { code: 'Tab', modifiers: ['control'|'shift'|'alt'] },
   使用实际的 Control 修饰键，避免在 macOS 上把它映射到 Command。 */
function specToBinding(spec) {
  const parts = String(spec).split('+')
  const key = parts[parts.length - 1]
  const modifiers = []
  if (parts.includes('Ctrl')) modifiers.push('control')
  if (parts.includes('Shift')) modifiers.push('shift')
  if (parts.includes('Alt')) modifiers.push('alt')
  return { code:key, modifiers }
}

/* 把内部的 inspect 方式收敛成"我用了哪些键"的可读描述 */
function describeKeys(shortcuts, spec) {
  if (shortcuts === null || shortcuts === undefined || typeof shortcuts.describeBinding !== 'function') return null
  try {
    const result = shortcuts.describeBinding(specToBinding(spec))
    if (result === null || typeof result !== 'object') return null
    return {
      keys: Array.isArray(result.keys) ? result.keys : [],
      issue: typeof result.issue === 'string' ? result.issue : null,
      conflicts: Array.isArray(result.conflicts) ? result.conflicts : [],
    }
  } catch (error) {
    void error
    return null
  }
}

  function currentKeyConfig() { return keyConfig }
  function getLayerConfig() { return layerConfig }
  function getShortcutsRef() { return shortcutsRef }
  function setShortcutsRef(service) { shortcutsRef = service }

  /** Master switch: localStorage '0' disables the whole overlay. */
/** Master switch: persist the overlay on/off state. */
  function writeEnabled(on) {
    try { localStorage.setItem(LS_ENABLED, on ? '1' : '0') } catch (error) { void error }
  }

  function readEnabled() {
    try {
      return localStorage.getItem(LS_ENABLED) !== '0'
    } catch (error) {
      void error
      return true
    }
  }

  /** 插件界面的语言选择 (null = 还没有选过, 由 i18n 跟随浏览器)。 */
  function readLang() {
    try {
      const raw = localStorage.getItem(LS_LANG)
      return typeof raw === 'string' && raw !== '' ? raw : null
    } catch (error) { void error; return null }
  }

  function writeLang(code) {
    try { localStorage.setItem(LS_LANG, String(code)) } catch (error) { void error }
  }

  /** 高频词上传开关: 默认关, 只在用户显式打开后才允许提交。 */
  function readFrequentUpload() {
    try { return localStorage.getItem(LS_FREQUENT_UPLOAD) === '1' } catch (error) { void error; return false }
  }

  function writeFrequentUpload(on) {
    try { localStorage.setItem(LS_FREQUENT_UPLOAD, on ? '1' : '0') } catch (error) { void error }
  }

  // Remember the display preference even when storage is unavailable for this view.
  let mode = 'inline'
  const modes = ['inline', 'bar', 'both']
  try {
    const saved = localStorage.getItem(NS + '.display.v1')
    if (modes.includes(saved)) mode = saved
  } catch {}
  function setDisplayMode(next) {
    if (!modes.includes(next)) return
    mode = next
    try { localStorage.setItem(NS + '.display.v1', next) } catch {}
    window.dispatchEvent(new Event(NS + ':display'))
  }

  // Keep the original adaptive delay when delay = 0.
  const tuning = {
    delay: [0, 200, 400, 600, 800, 1200, 2000],
    prefix: [2, 1, 3, 4, 6, 8, 12],
    history: [8, 6, 4, 2],
    count: [3, 2, 1],
    blank: [1, 0],
  }
  function readTuning(key) {
    try {
      const value = localStorage.getItem(NS + '.tuning.' + key)
      if (value !== null && tuning[key].includes(Number(value))) return Number(value)
    } catch {}
    return tuning[key][0]
  }
  function saveTuning(key, value) {
    if (!tuning[key]?.includes(value)) return
    try { localStorage.setItem(NS + '.tuning.' + key, String(value)) } catch {}
  }
  function readPanels() {
    try {
      const saved = JSON.parse(localStorage.getItem(NS + '.panels.v1'))
      if (Array.isArray(saved)) return saved.filter(id => typeof id === 'string')
    } catch {}
    return ['model']
  }
  function savePanels(ids) {
    try { localStorage.setItem(NS + '.panels.v1', JSON.stringify(ids)) } catch {}
  }

  return {
    tuning, readTuning, saveTuning, readPanels, savePanels,
    displayMode: () => mode, setDisplayMode,
    guideOn: () => { try { return localStorage.getItem('super-vibe-bot:guide') !== '0' } catch { return true } },
    setGuide: on => { try { localStorage.setItem('super-vibe-bot:guide', on ? '1' : '0') } catch {} },
    KEY_CHOICES, keyLabel, LAYER_DEFS, currentKeyConfig, getLayerConfig,
    getShortcutsRef, setShortcutsRef, saveKeyConfig, layerOn, saveLayerConfig,
    readEnabled, writeEnabled, readModelEnabled, writeModelEnabled, readFallbackEnabled, writeFallbackEnabled,
    readLang, writeLang, readFrequentUpload, writeFrequentUpload,
    loadRouteConfig, saveRouteConfig, readReasoningEffort, writeReasoningEffort, REASONING_EFFORTS, readPredictionTokens, writePredictionTokens, predictionOptions, keyMatches, specToBinding, describeKeys,
  }
})

/* ---- src/client/lang-zh-hans.js ---- */
GC.define('lang-zh-hans', function () {
  'use strict'
  return {
    'lang.title': '语言',
    'lang.label': '界面语言',
    'shortcuts.title': '快捷键',
    'shortcuts.accept': '接受补全',
    'status.accept': '采用',
    'status.next': '换一条',
    'status.thinking': '思考中',
    'shortcuts.hostUnavailable': '宿主快捷键服务不可用, 无法检测冲突',
    'shortcuts.conflict': '被占用: {keys}',
    'shortcuts.noConflict': '未发现冲突',
    'model.title': '模型',
    'model.provider': '预测模型',
    'model.autoRoute': '自动(默认路由)',
    'model.auto': '自动',
    'model.testing': '测试中…',
    'model.needSelection': '请先选 provider 与模型',
    'model.test': '测试',
    'model.testNoResult': '测试失败: 无结果',
    'model.testFailed': '失败: {message}',
    'model.emptyResponse': '(空响应)',
    'model.currentAuto': '当前: 自动(优先 opencode-go 套餐, 默认 deepseek-v4.1-flash; 不可用会自动回落)',
    'model.current': '当前: {provider} / {model}',
    'model.effort': '思考档位',
    'model.advanced': '预测高级设置',
    'model.tokens': '单次输出上限（Token）',
    'model.tokenNote': '默认 500，包含模型计入输出的推理 Token。Auto 优先选 low，不支持时用最低可用档。',
    'layers.title': '词条类型（每种一个开关）',
    'layers.noData': '暂无数据',
    'layers.stats': '展示 {shown} / 接受 {accepted}',
    'layers.statsRate': '展示 {shown} / 接受 {accepted} · {rate}%',
    'layers.noteA': '默认值按实测接受率设定：个人词库(36%)、约束短语(27%)、模型整句(19%) 开启；',
    'layers.noteB': '回合建议(0.8%)、方向轨迹(0%)、斜杠指令(0%) 默认关闭——它们的模型调用很贵，但几乎没人接受。',
    'layer.learned.label': '个人词库',
    'layer.learned.hint': '你自己说过、被沉淀下来的词',
    'layer.constraints.label': '约束短语',
    'layer.constraints.hint': '提示词条款（如“先给方案再动手”）',
    'layer.nouns.label': '名词术语',
    'layer.nouns.hint': '串口调试、LVGL 这类专业名词',
    'layer.custom.label': '外部导入',
    'layer.custom.hint': '设置页导入的词库文件',
    'layer.direction.label': '方向轨迹',
    'layer.direction.hint': '技术栈的“下一站”建议',
    'layer.commands.label': '斜杠指令',
    'layer.commands.hint': '/plan、/gcc 这类命令',
    'layer.llm.label': '模型整句预测',
    'layer.llm.hint': '蓝色整句（消耗 token）',
    'layer.suggest.label': '回合建议',
    'layer.suggest.hint': '暖色下一步（消耗 token）',
    'priority.title': '显示优先级',
    'priority.host': '1. 宿主菜单 / 弹窗（斜杠菜单、命令弹窗、审批框）—— 最高，虚影自动让位',
    'priority.ime': '2. 输入法组合态 —— 虚影隐藏，Tab 不被拦截',
    'priority.empty': '3. 输入框为空 → 回合建议（暖色）；输入框有内容 → 只有模型预测（蓝色）',
    'priority.emptySub': '   词库命中的候选不再单独显示，而是作为「参考约束」喂给模型，由模型统一输出',
    'priority.placeholder': '4. Placeholder —— 虚影出现时自动隐藏，虚影消失后恢复',
    'fallback.label': '允许失败时自动换用同一 provider 内的其它模型',
    'fallback.noteA': '默认关闭：只调用你选定的那一个模型，失败就不显示预测，绝不会动别的官方通道。',
    'fallback.noteB': '跨 provider 回退已永久禁止（不会自动切到原厂账号/API 计费）。',
    'toggles.title': '开关',
    'toggles.enabled': '启用幽灵补全',
    'toggles.model': '启用模型预测(整句)',
    'metrics.title': '流量监控',
    'metrics.requests': '请求 {n}',
    'metrics.input': '输入 {n} tok',
    'metrics.output': '输出 {n} tok',
    'metrics.avg': '平均 {n} ms',
    'metrics.empty': '还没有请求记录 —— 在输入框里打几个字、或等一轮对话，就会出现在这里',
    'metrics.kindSuggest': '建议',
    'metrics.kindPredict': '预测',
    'metrics.note': '只统计本插件发起的模型调用（预测 / 回合建议），保留最近 50 条；输入/输出为 token 数，耗时为服务端到完成的时间。',
    'dict.title': '词库概览',
    'dict.nouns': '名词 {n}',
    'dict.constraints': '约束 {n}',
    'dict.commands': '指令 {n}',
    'dict.directions': '方向轨迹 {n} 个领域',
    'dict.learned': '个人学习 {n}',
    'dict.accepted': '接受统计 {n}',
    'dict.custom': '外部导入 {n}',
    'dict.sourceNote': '来源: 内置词库(assets/builtin-dicts.json) · 个人学习(你发送过的消息自动沉淀) · 社区包(package/packs/*.json) · 方向层(内置轨迹的下一站建议)',
    'import.title': '外部词库',
    'import.failed': '导入失败: 文件里没有可用词条',
    'import.done': '已导入 {n} 条, 当前外部词库共 {total} 条',
    'import.readError': '读取文件失败: {message}',
    'import.choose': '导入词库文件',
    'import.clear': '清空',
    'import.cleared': '已清空外部词库',
    'import.current': '当前 {n} 条',
    'import.hint': '支持 .txt / .md（每行一条，可用 # 注释）、.csv（取第一列）、.json（字符串数组 / {nouns,constraints,commands} / ghost-pack）。导入的词条与内置词库同级参与补全，可用上方搜索框查看与来源筛选。',
    'browse.title': '词库与预测词来源',
    'browse.search': '搜索词条…',
    'browse.allSources': '全部来源',
    'browse.matched': '匹配 {n} 条',
    'browse.noMatch': '没有匹配的词条',
    'browse.stat': '见{shown} / 收{accepted}',
    'source.noun': '内置·名词',
    'source.constraint': '内置·约束',
    'source.command': '内置·指令',
    'source.learned': '个人学习',
    'source.custom': '外部导入',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Ctrl + 空格',
    'key.arrowRight': '→ (行尾)',
    'key.ctrlEnter': 'Ctrl + Enter',
    'key.esc': 'Esc',
    'key.shiftEsc': 'Shift + Esc',
    'frequent.title': "个人高频词",
    'frequent.summary': "{terms} 个词 · 共 {count} 次",
    'frequent.updated': "更新于 {when}",
    'frequent.syncing': "保存中…",
    'frequent.topN': "数量",
    'frequent.filter': "显示",
    'frequent.all': "全部",
    'frequent.new': "新词",
    'frequent.base': "基础词库已有",
    'frequent.empty': "还没有高频词 —— 多发送几条消息，重复出现的词会出现在这里。",
    'frequent.baseBadge': "基础",
    'frequent.newBadge': "新词",
    'frequent.verify': "查证",
    'frequent.path': "保存位置：{path}",
    'frequent.pathError': "本地文件不可用：{message}",
    'frequent.export': "导出",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "参与基础词库优化",
    'frequent.uploadHelp': "只有在你检查并亲自于 GitHub 提交后，才会分享聚合后的词和次数；不包含消息、草稿、上下文或身份信息。关闭时不会有任何内容离开本机。",
    'frequent.uploadPreview': "预览",
    'frequent.uploadCopy': "复制 JSON",
    'frequent.uploadIssue': "打开 GitHub Issue",
    'frequent.privacy': "词条只保存在本机；导出文件包含你打过的词，分享前请注意范围。",
  }
})

/* ---- src/client/lang-zh-hant.js ---- */
GC.define('lang-zh-hant', function () {
  'use strict'
  return {
    'lang.title': '語言',
    'lang.label': '介面語言',
    'shortcuts.title': '快速鍵',
    'shortcuts.accept': '接受補全',
    'status.accept': '採用',
    'status.next': '換一條',
    'status.thinking': '思考中',
    'shortcuts.hostUnavailable': '宿主快速鍵服務不可用，無法偵測衝突',
    'shortcuts.conflict': '被佔用：{keys}',
    'shortcuts.noConflict': '未發現衝突',
    'model.title': '模型',
    'model.provider': '預測模型',
    'model.autoRoute': '自動（預設路由）',
    'model.auto': '自動',
    'model.testing': '測試中…',
    'model.needSelection': '請先選 provider 與模型',
    'model.test': '測試',
    'model.testNoResult': '測試失敗：沒有結果',
    'model.testFailed': '失敗：{message}',
    'model.emptyResponse': '（空白回應）',
    'model.currentAuto': '目前：自動（優先 opencode-go 套餐，預設 deepseek-v4.1-flash；不可用時自動回落）',
    'model.current': '目前：{provider} / {model}',
    'model.effort': '思考檔位',
    'model.advanced': '預測進階設定',
    'model.tokens': '單次輸出上限（Token）',
    'model.tokenNote': '預設 500，包含計入輸出的推理 Token。Auto 優先選 low，不支援時使用最低可用檔位。',
    'layers.title': '詞條類型（每種一個開關）',
    'layers.noData': '尚無資料',
    'layers.stats': '顯示 {shown} / 接受 {accepted}',
    'layers.statsRate': '顯示 {shown} / 接受 {accepted} · {rate}%',
    'layers.noteA': '預設值依實測接受率設定：個人詞庫(36%)、約束短語(27%)、模型整句(19%) 開啟；',
    'layers.noteB': '回合建議(0.8%)、方向軌跡(0%)、斜線指令(0%) 預設關閉——它們的模型呼叫很貴，但幾乎沒人接受。',
    'layer.learned.label': '個人詞庫',
    'layer.learned.hint': '你自己說過、被沉澱下來的詞',
    'layer.constraints.label': '約束短語',
    'layer.constraints.hint': '提示詞條款（例如「先給方案再動手」）',
    'layer.nouns.label': '名詞術語',
    'layer.nouns.hint': '序列埠除錯、LVGL 這類專業名詞',
    'layer.custom.label': '外部匯入',
    'layer.custom.hint': '設定頁匯入的詞庫檔案',
    'layer.direction.label': '方向軌跡',
    'layer.direction.hint': '技術棧的「下一站」建議',
    'layer.commands.label': '斜線指令',
    'layer.commands.hint': '/plan、/gcc 這類指令',
    'layer.llm.label': '模型整句預測',
    'layer.llm.hint': '藍色整句（消耗 token）',
    'layer.suggest.label': '回合建議',
    'layer.suggest.hint': '暖色下一步（消耗 token）',
    'priority.title': '顯示優先級',
    'priority.host': '1. 宿主選單／彈窗（斜線選單、指令面板、審批框）—— 最高，虛影自動讓位',
    'priority.ime': '2. 輸入法組字狀態 —— 虛影隱藏，Tab 不被攔截',
    'priority.empty': '3. 輸入框為空 → 回合建議（暖色）；輸入框有內容 → 只有模型預測（藍色）',
    'priority.emptySub': '   詞庫命中的候選不再單獨顯示，而是作為「參考約束」餵給模型，由模型統一輸出',
    'priority.placeholder': '4. Placeholder —— 虛影出現時自動隱藏，虛影消失後恢復',
    'fallback.label': '允許失敗時自動換用同一 provider 內的其他模型',
    'fallback.noteA': '預設關閉：只呼叫你選定的那一個模型，失敗就不顯示預測，絕不會動其他官方通道。',
    'fallback.noteB': '跨 provider 回退已永久禁止（不會自動切到原廠帳號／API 計費）。',
    'toggles.title': '開關',
    'toggles.enabled': '啟用幽靈補全',
    'toggles.model': '啟用模型預測（整句）',
    'metrics.title': '流量監控',
    'metrics.requests': '請求 {n}',
    'metrics.input': '輸入 {n} tok',
    'metrics.output': '輸出 {n} tok',
    'metrics.avg': '平均 {n} ms',
    'metrics.empty': '還沒有請求紀錄 —— 在輸入框裡打幾個字、或等一輪對話，就會出現在這裡',
    'metrics.kindSuggest': '建議',
    'metrics.kindPredict': '預測',
    'metrics.note': '只統計本外掛發起的模型呼叫（預測／回合建議），保留最近 50 筆；輸入／輸出為 token 數，耗時為伺服器端到完成的時間。',
    'dict.title': '詞庫概覽',
    'dict.nouns': '名詞 {n}',
    'dict.constraints': '約束 {n}',
    'dict.commands': '指令 {n}',
    'dict.directions': '方向軌跡 {n} 個領域',
    'dict.learned': '個人學習 {n}',
    'dict.accepted': '接受統計 {n}',
    'dict.custom': '外部匯入 {n}',
    'dict.sourceNote': '來源：內建詞庫(assets/builtin-dicts.json) · 個人學習(你送出過的訊息自動沉澱) · 社群套件(package/packs/*.json) · 方向層(內建軌跡的下一站建議)',
    'import.title': '外部詞庫',
    'import.failed': '匯入失敗：檔案裡沒有可用的詞條',
    'import.done': '已匯入 {n} 條，目前外部詞庫共 {total} 條',
    'import.readError': '讀取檔案失敗：{message}',
    'import.choose': '匯入詞庫檔案',
    'import.clear': '清空',
    'import.cleared': '已清空外部詞庫',
    'import.current': '目前 {n} 條',
    'import.hint': '支援 .txt / .md（每行一條，可用 # 註解）、.csv（取第一欄）、.json（字串陣列／{nouns,constraints,commands}／ghost-pack）。匯入的詞條與內建詞庫同級參與補全，可用上方搜尋框查看與來源篩選。',
    'browse.title': '詞庫與預測詞來源',
    'browse.search': '搜尋詞條…',
    'browse.allSources': '全部來源',
    'browse.matched': '符合 {n} 條',
    'browse.noMatch': '沒有符合的詞條',
    'browse.stat': '見{shown} / 收{accepted}',
    'source.noun': '內建·名詞',
    'source.constraint': '內建·約束',
    'source.command': '內建·指令',
    'source.learned': '個人學習',
    'source.custom': '外部匯入',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Ctrl + 空格',
    'key.arrowRight': '→（行尾）',
    'key.ctrlEnter': 'Ctrl + Enter',
    'key.esc': 'Esc',
    'key.shiftEsc': 'Shift + Esc',
    'frequent.title': "個人高頻詞",
    'frequent.summary': "{terms} 個詞 · 共 {count} 次",
    'frequent.updated': "更新於 {when}",
    'frequent.syncing': "儲存中…",
    'frequent.topN': "數量",
    'frequent.filter': "顯示",
    'frequent.all': "全部",
    'frequent.new': "新詞",
    'frequent.base': "基礎詞庫已有",
    'frequent.empty': "還沒有高頻詞 —— 多傳送幾則訊息，重複出現的詞會出現在這裡。",
    'frequent.baseBadge': "基礎",
    'frequent.newBadge': "新詞",
    'frequent.verify': "查證",
    'frequent.path': "儲存位置：{path}",
    'frequent.pathError': "本機檔案不可用：{message}",
    'frequent.export': "匯出",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "參與基礎詞庫最佳化",
    'frequent.uploadHelp': "只有在你檢查並親自於 GitHub 提交後，才會分享彙整後的詞與次數；不包含訊息、草稿、上下文或身分資訊。關閉時不會有任何內容離開本機。",
    'frequent.uploadPreview': "預覽",
    'frequent.uploadCopy': "複製 JSON",
    'frequent.uploadIssue': "開啟 GitHub Issue",
    'frequent.privacy': "詞條只保存在本機；匯出檔案包含你打過的詞，分享前請注意範圍。",
  }
})

/* ---- src/client/lang-en.js ---- */
GC.define('lang-en', function () {
  'use strict'
  return {
    'lang.title': 'Language',
    'lang.label': 'Interface language',
    'shortcuts.title': 'Shortcuts',
    'shortcuts.accept': 'Accept completion',
    'status.accept': 'Accept',
    'status.next': 'Next',
    'status.thinking': 'Thinking',
    'shortcuts.hostUnavailable': 'Host shortcut service unavailable; conflicts cannot be checked',
    'shortcuts.conflict': 'In use: {keys}',
    'shortcuts.noConflict': 'No conflicts found',
    'model.title': 'Model',
    'model.provider': 'Prediction model',
    'model.autoRoute': 'Auto (default route)',
    'model.auto': 'Auto',
    'model.testing': 'Testing…',
    'model.needSelection': 'Pick a provider and a model first',
    'model.test': 'Test',
    'model.testNoResult': 'Test failed: no result',
    'model.testFailed': 'Failed: {message}',
    'model.emptyResponse': '(empty response)',
    'model.currentAuto': 'Current: auto (prefers the OpenCode Go plan, defaults to deepseek-v4.1-flash; falls back when unavailable)',
    'model.current': 'Current: {provider} / {model}',
    'model.effort': 'Thinking effort',
    'model.advanced': 'Advanced prediction settings',
    'model.tokens': 'Output tokens per call',
    'model.tokenNote': 'Default 500, including reasoning where applicable. Auto prefers low, then the lowest available level.',
    'layers.title': 'Entry types (one switch each)',
    'layers.noData': 'No data yet',
    'layers.stats': 'Shown {shown} / accepted {accepted}',
    'layers.statsRate': 'Shown {shown} / accepted {accepted} · {rate}%',
    'layers.noteA': 'Defaults follow measured acceptance: personal dictionary (36%), constraint phrases (27%) and whole-sentence model (19%) are on;',
    'layers.noteB': 'turn suggestions (0.8%), direction track (0%) and slash commands (0%) are off — they cost model calls but are rarely accepted.',
    'layer.learned.label': 'Personal dictionary',
    'layer.learned.hint': 'Words you have used and that were learned',
    'layer.constraints.label': 'Constraint phrases',
    'layer.constraints.hint': 'Prompt clauses such as “give a plan before acting”',
    'layer.nouns.label': 'Terms',
    'layer.nouns.hint': 'Domain terms such as serial debugging or LVGL',
    'layer.custom.label': 'Imported',
    'layer.custom.hint': 'Dictionary files imported on the settings page',
    'layer.direction.label': 'Direction track',
    'layer.direction.hint': 'Suggested “next stop” for your stack',
    'layer.commands.label': 'Slash commands',
    'layer.commands.hint': 'Commands such as /plan or /gcc',
    'layer.llm.label': 'Whole-sentence model',
    'layer.llm.hint': 'Blue sentence (uses tokens)',
    'layer.suggest.label': 'Turn suggestions',
    'layer.suggest.hint': 'Warm-coloured next step (uses tokens)',
    'priority.title': 'Display priority',
    'priority.host': '1. Host menus / dialogs (slash menu, command palette, approval) — highest; the ghost steps aside',
    'priority.ime': '2. IME composition — the ghost hides and Tab is not intercepted',
    'priority.empty': '3. Empty composer → turn suggestions (warm); non-empty → model prediction only (blue)',
    'priority.emptySub': '   Dictionary hits are no longer shown separately; they feed the model as reference constraints',
    'priority.placeholder': '4. Placeholder — hidden while the ghost is visible, restored afterwards',
    'fallback.label': 'Allow falling back to another model of the same provider on failure',
    'fallback.noteA': 'Off by default: only the model you picked is called; on failure no prediction is shown. Other official channels are never touched.',
    'fallback.noteB': 'Cross-provider fallback is permanently disabled (no automatic switch to the official account/API billing).',
    'toggles.title': 'Switches',
    'toggles.enabled': 'Enable ghost completion',
    'toggles.model': 'Enable whole-sentence model prediction',
    'metrics.title': 'Traffic',
    'metrics.requests': 'Requests {n}',
    'metrics.input': 'Input {n} tok',
    'metrics.output': 'Output {n} tok',
    'metrics.avg': 'Avg {n} ms',
    'metrics.empty': 'No requests yet — type a few characters in the composer or wait for a turn and they will show up here',
    'metrics.kindSuggest': 'Suggest',
    'metrics.kindPredict': 'Predict',
    'metrics.note': 'Only model calls made by this plugin (prediction / turn suggestions) are counted; the last 50 are kept. Input/output are token counts; latency is server-side time to completion.',
    'dict.title': 'Dictionary overview',
    'dict.nouns': 'Nouns {n}',
    'dict.constraints': 'Constraints {n}',
    'dict.commands': 'Commands {n}',
    'dict.directions': 'Direction track {n} domains',
    'dict.learned': 'Learned {n}',
    'dict.accepted': 'Accept stats {n}',
    'dict.custom': 'Imported {n}',
    'dict.sourceNote': 'Sources: built-in dictionary (assets/builtin-dicts.json) · personal learning (messages you sent) · community packs (package/packs/*.json) · direction layer (next-stop hints)',
    'import.title': 'External dictionary',
    'import.failed': 'Import failed: no usable entries in the file',
    'import.done': 'Imported {n} entries; external dictionary now has {total}',
    'import.readError': 'Failed to read the file: {message}',
    'import.choose': 'Import dictionary file',
    'import.clear': 'Clear',
    'import.cleared': 'External dictionary cleared',
    'import.current': 'Currently {n} entries',
    'import.hint': 'Supports .txt / .md (one per line, # comments allowed), .csv (first column) and .json (string array / {nouns,constraints,commands} / ghost-pack). Imported entries complete alongside the built-in dictionary; use the search box above to browse them by source.',
    'browse.title': 'Dictionary and prediction sources',
    'browse.search': 'Search entries…',
    'browse.allSources': 'All sources',
    'browse.matched': 'Matched {n} entries',
    'browse.noMatch': 'No matching entries',
    'browse.stat': 'Shown {shown} / accepted {accepted}',
    'source.noun': 'Built-in · nouns',
    'source.constraint': 'Built-in · constraints',
    'source.command': 'Built-in · commands',
    'source.learned': 'Personal learning',
    'source.custom': 'Imported',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Ctrl + Space',
    'key.arrowRight': '→ (end of line)',
    'key.ctrlEnter': 'Ctrl + Enter',
    'key.esc': 'Esc',
    'key.shiftEsc': 'Shift + Esc',
    'frequent.title': "Frequent terms",
    'frequent.summary': "{terms} terms · {count} occurrences",
    'frequent.updated': "updated {when}",
    'frequent.syncing': "Saving…",
    'frequent.topN': "Top",
    'frequent.filter': "Show",
    'frequent.all': "All",
    'frequent.new': "New terms",
    'frequent.base': "In base dictionary",
    'frequent.empty': "No frequent terms yet — send a few messages and the ones you repeat will show up here.",
    'frequent.baseBadge': "base",
    'frequent.newBadge': "new",
    'frequent.verify': "Verify",
    'frequent.path': "Saved to {path}",
    'frequent.pathError': "Local file unavailable: {message}",
    'frequent.export': "Export",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "Contribute to the base dictionary",
    'frequent.uploadHelp': "Only aggregated terms and counts are shared, and only after you review and submit them yourself on GitHub. Messages, drafts, context and identity are never included. Leave this off and nothing leaves this machine.",
    'frequent.uploadPreview': "Preview",
    'frequent.uploadCopy': "Copy JSON",
    'frequent.uploadIssue': "Open GitHub issue",
    'frequent.privacy': "Terms are stored locally; exports contain words you typed — share carefully.",
  }
})

/* ---- src/client/lang-ja.js ---- */
GC.define('lang-ja', function () {
  'use strict'
  return {
    'lang.title': '言語',
    'lang.label': '表示言語',
    'shortcuts.title': 'ショートカット',
    'shortcuts.accept': '補完を確定',
    'status.accept': '採用',
    'status.next': '次の候補',
    'status.thinking': '考え中',
    'shortcuts.hostUnavailable': 'ホストのショートカットサービスが利用できず、競合を確認できません',
    'shortcuts.conflict': '使用中: {keys}',
    'shortcuts.noConflict': '競合は見つかりません',
    'model.title': 'モデル',
    'model.provider': '予測モデル',
    'model.autoRoute': '自動（既定ルート）',
    'model.auto': '自動',
    'model.testing': 'テスト中…',
    'model.needSelection': '先に provider とモデルを選んでください',
    'model.test': 'テスト',
    'model.testNoResult': 'テスト失敗: 結果がありません',
    'model.testFailed': '失敗: {message}',
    'model.emptyResponse': '（空の応答）',
    'model.currentAuto': '現在: 自動（OpenCode Go プランを優先、既定は deepseek-v4.1-flash。利用できない場合は自動でフォールバック）',
    'model.current': '現在: {provider} / {model}',
    'model.effort': '思考レベル',
    'model.advanced': '予測の詳細設定',
    'model.tokens': '1 回の出力トークン上限',
    'model.tokenNote': '既定は500。対象モデルでは推論分を含みます。Auto は low を優先し、未対応なら最低設定を使います。',
    'layers.title': 'エントリ種別（それぞれ個別スイッチ）',
    'layers.noData': 'データなし',
    'layers.stats': '表示 {shown} / 採用 {accepted}',
    'layers.statsRate': '表示 {shown} / 採用 {accepted} · {rate}%',
    'layers.noteA': '既定値は実測の採用率に基づきます: 個人辞書(36%)、制約フレーズ(27%)、モデル全文(19%) はオン、',
    'layers.noteB': 'ターン提案(0.8%)、方向トラック(0%)、スラッシュコマンド(0%) はオフ — モデル呼び出しの割にほとんど採用されないためです。',
    'layer.learned.label': '個人辞書',
    'layer.learned.hint': 'あなたが使った言葉から学習した語',
    'layer.constraints.label': '制約フレーズ',
    'layer.constraints.hint': '「まず案を出してから動く」などのプロンプト条項',
    'layer.nouns.label': '専門用語',
    'layer.nouns.hint': 'シリアルデバッグや LVGL などの専門用語',
    'layer.custom.label': '外部取り込み',
    'layer.custom.hint': '設定ページで取り込んだ辞書ファイル',
    'layer.direction.label': '方向トラック',
    'layer.direction.hint': '技術スタックの「次の一歩」提案',
    'layer.commands.label': 'スラッシュコマンド',
    'layer.commands.hint': '/plan や /gcc などのコマンド',
    'layer.llm.label': 'モデル全文予測',
    'layer.llm.hint': '青い全文（トークンを消費）',
    'layer.suggest.label': 'ターン提案',
    'layer.suggest.hint': '暖色の次の一手（トークンを消費）',
    'priority.title': '表示の優先順位',
    'priority.host': '1. ホストのメニュー／ダイアログ（スラッシュメニュー、コマンドパレット、承認）— 最優先。ゴーストは自動で退きます',
    'priority.ime': '2. IME 変換中 — ゴーストは非表示、Tab は横取りされません',
    'priority.empty': '3. 入力欄が空 → ターン提案（暖色）／入力あり → モデル予測のみ（青）',
    'priority.emptySub': '   辞書ヒットは単独表示せず、参照制約としてモデルに渡し、モデルがまとめて出力します',
    'priority.placeholder': '4. Placeholder — ゴースト表示中は隠れ、消えると戻ります',
    'fallback.label': '失敗時に同じ provider 内の別モデルへの切り替えを許可',
    'fallback.noteA': '既定はオフ: 選んだモデルだけを呼び、失敗時は予測を表示しません。他の公式チャネルには一切触れません。',
    'fallback.noteB': 'provider をまたぐフォールバックは恒久的に無効（公式アカウント/API の課金に自動で切り替わることはありません）。',
    'toggles.title': 'スイッチ',
    'toggles.enabled': 'ゴースト補完を有効にする',
    'toggles.model': 'モデル全文予測を有効にする',
    'metrics.title': 'トラフィック',
    'metrics.requests': 'リクエスト {n}',
    'metrics.input': '入力 {n} tok',
    'metrics.output': '出力 {n} tok',
    'metrics.avg': '平均 {n} ms',
    'metrics.empty': 'まだリクエストがありません — 入力欄に数文字打つか、1 ターン待つとここに表示されます',
    'metrics.kindSuggest': '提案',
    'metrics.kindPredict': '予測',
    'metrics.note': 'このプラグインによるモデル呼び出し（予測／ターン提案）のみを集計し、直近 50 件を保持します。入力/出力はトークン数、時間はサーバー側の完了までの時間です。',
    'dict.title': '辞書の概要',
    'dict.nouns': '名詞 {n}',
    'dict.constraints': '制約 {n}',
    'dict.commands': 'コマンド {n}',
    'dict.directions': '方向トラック {n} 領域',
    'dict.learned': '個人学習 {n}',
    'dict.accepted': '採用統計 {n}',
    'dict.custom': '外部取り込み {n}',
    'dict.sourceNote': 'ソース: 内蔵辞書(assets/builtin-dicts.json) · 個人学習(送信したメッセージから自動学習) · コミュニティパック(package/packs/*.json) · 方向レイヤー(内蔵トラックの次の一歩)',
    'import.title': '外部辞書',
    'import.failed': '取り込み失敗: ファイルに使用可能なエントリがありません',
    'import.done': '{n} 件を取り込みました。外部辞書は合計 {total} 件です',
    'import.readError': 'ファイルの読み取りに失敗: {message}',
    'import.choose': '辞書ファイルを取り込む',
    'import.clear': 'クリア',
    'import.cleared': '外部辞書をクリアしました',
    'import.current': '現在 {n} 件',
    'import.hint': '.txt / .md（1 行 1 件、# コメント可）、.csv（先頭列）、.json（文字列配列 / {nouns,constraints,commands} / ghost-pack）に対応。取り込んだエントリは内蔵辞書と同列に補完へ参加し、上の検索ボックスでソース別に確認できます。',
    'browse.title': '辞書と予測語のソース',
    'browse.search': 'エントリを検索…',
    'browse.allSources': 'すべてのソース',
    'browse.matched': '{n} 件が一致',
    'browse.noMatch': '一致するエントリはありません',
    'browse.stat': '表示{shown} / 採用{accepted}',
    'source.noun': '内蔵·名詞',
    'source.constraint': '内蔵·制約',
    'source.command': '内蔵·コマンド',
    'source.learned': '個人学習',
    'source.custom': '外部取り込み',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Ctrl + Space',
    'key.arrowRight': '→（行末）',
    'key.ctrlEnter': 'Ctrl + Enter',
    'key.esc': 'Esc',
    'key.shiftEsc': 'Shift + Esc',
    'frequent.title': "よく使う語句",
    'frequent.summary': "{terms} 語 · {count} 回",
    'frequent.updated': "更新 {when}",
    'frequent.syncing': "保存中…",
    'frequent.topN': "表示件数",
    'frequent.filter': "表示",
    'frequent.all': "すべて",
    'frequent.new': "新しい語",
    'frequent.base': "基本辞書にあり",
    'frequent.empty': "まだ頻出語がありません — 何通か送信すると、繰り返し使った語がここに表示されます。",
    'frequent.baseBadge': "基本",
    'frequent.newBadge': "新規",
    'frequent.verify': "確認",
    'frequent.path': "保存先: {path}",
    'frequent.pathError': "ローカルファイルを利用できません: {message}",
    'frequent.export': "エクスポート",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "基本辞書の改善に協力",
    'frequent.uploadHelp': "集計した語と回数のみを、あなたが確認して GitHub で自ら送信した場合に共有します。メッセージ・下書き・文脈・身元は含まれません。オフのままなら本機から何も送信されません。",
    'frequent.uploadPreview': "プレビュー",
    'frequent.uploadCopy': "JSON をコピー",
    'frequent.uploadIssue': "GitHub Issue を開く",
    'frequent.privacy': "語句は本機にのみ保存されます。エクスポートには入力した語が含まれるため、共有範囲に注意してください。",
  }
})

/* ---- src/client/lang-ko.js ---- */
GC.define('lang-ko', function () {
  'use strict'
  return {
    'lang.title': '언어',
    'lang.label': '인터페이스 언어',
    'shortcuts.title': '단축키',
    'shortcuts.accept': '자동완성 수락',
    'status.accept': '적용',
    'status.next': '다음',
    'status.thinking': '생각 중',
    'shortcuts.hostUnavailable': '호스트 단축키 서비스를 사용할 수 없어 충돌을 확인할 수 없습니다',
    'shortcuts.conflict': '사용 중: {keys}',
    'shortcuts.noConflict': '충돌 없음',
    'model.title': '모델',
    'model.provider': '예측 모델',
    'model.autoRoute': '자동(기본 경로)',
    'model.auto': '자동',
    'model.testing': '테스트 중…',
    'model.needSelection': '먼저 provider와 모델을 선택하세요',
    'model.test': '테스트',
    'model.testNoResult': '테스트 실패: 결과 없음',
    'model.testFailed': '실패: {message}',
    'model.emptyResponse': '(빈 응답)',
    'model.currentAuto': '현재: 자동(OpenCode Go 플랜 우선, 기본 deepseek-v4.1-flash, 사용 불가 시 자동 폴백)',
    'model.current': '현재: {provider} / {model}',
    'model.effort': '추론 강도',
    'model.advanced': '예측 고급 설정',
    'model.tokens': '호출당 출력 토큰 한도',
    'model.tokenNote': '기본 500이며 해당 시 추론 토큰을 포함합니다. Auto는 low 또는 지원되는 가장 낮은 단계를 사용합니다.',
    'layers.title': '항목 유형(각각 개별 스위치)',
    'layers.noData': '데이터 없음',
    'layers.stats': '표시 {shown} / 수락 {accepted}',
    'layers.statsRate': '표시 {shown} / 수락 {accepted} · {rate}%',
    'layers.noteA': '기본값은 실측 수락률 기준입니다: 개인 사전(36%), 제약 구문(27%), 모델 전체 문장(19%)은 켜져 있고,',
    'layers.noteB': '턴 제안(0.8%), 방향 트랙(0%), 슬래시 명령(0%)은 기본으로 꺼져 있습니다 — 모델 호출 비용에 비해 거의 수락되지 않습니다.',
    'layer.learned.label': '개인 사전',
    'layer.learned.hint': '내가 쓴 말에서 학습된 단어',
    'layer.constraints.label': '제약 구문',
    'layer.constraints.hint': '“먼저 계획을 제시한 뒤 실행” 같은 프롬프트 조항',
    'layer.nouns.label': '용어',
    'layer.nouns.hint': '시리얼 디버깅, LVGL 같은 전문 용어',
    'layer.custom.label': '외부 가져오기',
    'layer.custom.hint': '설정 페이지에서 가져온 사전 파일',
    'layer.direction.label': '방향 트랙',
    'layer.direction.hint': '기술 스택의 “다음 단계” 제안',
    'layer.commands.label': '슬래시 명령',
    'layer.commands.hint': '/plan, /gcc 같은 명령',
    'layer.llm.label': '모델 전체 문장',
    'layer.llm.hint': '파란 전체 문장(토큰 사용)',
    'layer.suggest.label': '턴 제안',
    'layer.suggest.hint': '따뜻한 색 다음 단계(토큰 사용)',
    'priority.title': '표시 우선순위',
    'priority.host': '1. 호스트 메뉴/대화상자(슬래시 메뉴, 명령 팔레트, 승인) — 최우선, 고스트는 자동으로 물러납니다',
    'priority.ime': '2. IME 조합 상태 — 고스트 숨김, Tab 가로채지 않음',
    'priority.empty': '3. 입력창이 비어 있음 → 턴 제안(따뜻한 색); 내용 있음 → 모델 예측만(파란색)',
    'priority.emptySub': '   사전 일치 항목은 따로 표시하지 않고 참조 제약으로 모델에 전달되어 모델이 한 번에 출력합니다',
    'priority.placeholder': '4. Placeholder — 고스트가 보이면 숨기고 사라지면 복원',
    'fallback.label': '실패 시 같은 provider의 다른 모델로 자동 전환 허용',
    'fallback.noteA': '기본 꺼짐: 선택한 모델만 호출하고 실패하면 예측을 표시하지 않습니다. 다른 공식 채널은 건드리지 않습니다.',
    'fallback.noteB': 'provider 간 폴백은 영구 비활성(공식 계정/API 과금으로 자동 전환되지 않음).',
    'toggles.title': '스위치',
    'toggles.enabled': '고스트 자동완성 사용',
    'toggles.model': '모델 전체 문장 예측 사용',
    'metrics.title': '트래픽',
    'metrics.requests': '요청 {n}',
    'metrics.input': '입력 {n} tok',
    'metrics.output': '출력 {n} tok',
    'metrics.avg': '평균 {n} ms',
    'metrics.empty': '아직 요청 기록이 없습니다 — 입력창에 몇 글자 입력하거나 한 턴 기다리면 여기에 표시됩니다',
    'metrics.kindSuggest': '제안',
    'metrics.kindPredict': '예측',
    'metrics.note': '이 플러그인이 만든 모델 호출(예측/턴 제안)만 집계하며 최근 50건을 보관합니다. 입력/출력은 토큰 수, 소요 시간은 서버 완료까지의 시간입니다.',
    'dict.title': '사전 개요',
    'dict.nouns': '명사 {n}',
    'dict.constraints': '제약 {n}',
    'dict.commands': '명령 {n}',
    'dict.directions': '방향 트랙 {n}개 영역',
    'dict.learned': '개인 학습 {n}',
    'dict.accepted': '수락 통계 {n}',
    'dict.custom': '외부 가져오기 {n}',
    'dict.sourceNote': '출처: 내장 사전(assets/builtin-dicts.json) · 개인 학습(보낸 메시지에서 자동 학습) · 커뮤니티 팩(package/packs/*.json) · 방향 레이어(내장 트랙의 다음 단계)',
    'import.title': '외부 사전',
    'import.failed': '가져오기 실패: 파일에 사용할 수 있는 항목이 없습니다',
    'import.done': '{n}개를 가져왔습니다. 외부 사전은 총 {total}개입니다',
    'import.readError': '파일 읽기 실패: {message}',
    'import.choose': '사전 파일 가져오기',
    'import.clear': '비우기',
    'import.cleared': '외부 사전을 비웠습니다',
    'import.current': '현재 {n}개',
    'import.hint': '.txt / .md(줄당 하나, # 주석 가능), .csv(첫 열), .json(문자열 배열 / {nouns,constraints,commands} / ghost-pack) 지원. 가져온 항목은 내장 사전과 같은 등급으로 자동완성에 참여하며, 위 검색창에서 출처별로 확인할 수 있습니다.',
    'browse.title': '사전 및 예측어 출처',
    'browse.search': '항목 검색…',
    'browse.allSources': '모든 출처',
    'browse.matched': '{n}개 일치',
    'browse.noMatch': '일치하는 항목이 없습니다',
    'browse.stat': '표시{shown} / 수락{accepted}',
    'source.noun': '내장·명사',
    'source.constraint': '내장·제약',
    'source.command': '내장·명령',
    'source.learned': '개인 학습',
    'source.custom': '외부 가져오기',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Ctrl + Space',
    'key.arrowRight': '→(줄 끝)',
    'key.ctrlEnter': 'Ctrl + Enter',
    'key.esc': 'Esc',
    'key.shiftEsc': 'Shift + Esc',
    'frequent.title': "자주 쓰는 용어",
    'frequent.summary': "{terms}개 용어 · {count}회",
    'frequent.updated': "{when} 업데이트",
    'frequent.syncing': "저장 중…",
    'frequent.topN': "표시 개수",
    'frequent.filter': "표시",
    'frequent.all': "전체",
    'frequent.new': "새 용어",
    'frequent.base': "기본 사전에 있음",
    'frequent.empty': "아직 빈도 용어가 없습니다 — 메시지를 몇 번 보내면 반복해서 쓴 용어가 여기에 나타납니다.",
    'frequent.baseBadge': "기본",
    'frequent.newBadge': "새 용어",
    'frequent.verify': "확인",
    'frequent.path': "저장 위치: {path}",
    'frequent.pathError': "로컬 파일을 사용할 수 없습니다: {message}",
    'frequent.export': "내보내기",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "기본 사전 개선에 참여",
    'frequent.uploadHelp': "집계된 용어와 횟수만, 사용자가 검토한 뒤 GitHub에서 직접 제출할 때 공유됩니다. 메시지·초안·문맥·신원은 포함되지 않습니다. 꺼 두면 이 컴퓨터를 벗어나는 내용은 없습니다.",
    'frequent.uploadPreview': "미리보기",
    'frequent.uploadCopy': "JSON 복사",
    'frequent.uploadIssue': "GitHub 이슈 열기",
    'frequent.privacy': "용어는 이 컴퓨터에만 저장됩니다. 내보내기 파일에는 입력한 단어가 포함되니 공유 범위에 주의하세요.",
  }
})

/* ---- src/client/lang-fr.js ---- */
GC.define('lang-fr', function () {
  'use strict'
  return {
    'lang.title': 'Langue',
    'lang.label': "Langue de l'interface",
    'shortcuts.title': 'Raccourcis',
    'shortcuts.accept': 'Accepter la complétion',
    'status.accept': 'Accepter',
    'status.next': 'Suivant',
    'status.thinking': 'Réflexion',
    'shortcuts.hostUnavailable': "Service de raccourcis de l'hôte indisponible ; impossible de vérifier les conflits",
    'shortcuts.conflict': 'Déjà utilisé : {keys}',
    'shortcuts.noConflict': 'Aucun conflit',
    'model.title': 'Modèle',
    'model.provider': 'Modèle de prédiction',
    'model.autoRoute': 'Auto (route par défaut)',
    'model.auto': 'Auto',
    'model.testing': 'Test en cours…',
    'model.needSelection': "Choisissez d'abord un provider et un modèle",
    'model.test': 'Tester',
    'model.testNoResult': 'Échec du test : aucun résultat',
    'model.testFailed': 'Échec : {message}',
    'model.emptyResponse': '(réponse vide)',
    'model.currentAuto': "Actuel : auto (privilégie l'offre OpenCode Go, deepseek-v4.1-flash par défaut ; repli automatique si indisponible)",
    'model.current': 'Actuel : {provider} / {model}',
    'model.effort': 'Niveau de réflexion',
    'model.advanced': 'Prédiction avancée',
    'model.tokens': 'Tokens de sortie par appel',
    'model.tokenNote': '500 par défaut, raisonnement inclus si applicable. Auto privilégie low ou le minimum disponible.',
    'layers.title': "Types d'entrées (un interrupteur chacun)",
    'layers.noData': 'Aucune donnée',
    'layers.stats': 'Affichées {shown} / acceptées {accepted}',
    'layers.statsRate': 'Affichées {shown} / acceptées {accepted} · {rate} %',
    'layers.noteA': "Les valeurs par défaut suivent le taux d'acceptation mesuré : dictionnaire personnel (36 %), phrases de contrainte (27 %) et modèle phrase entière (19 %) sont activés ;",
    'layers.noteB': 'suggestions de tour (0,8 %), piste de direction (0 %) et commandes slash (0 %) sont désactivées — elles coûtent des appels modèle mais sont rarement acceptées.',
    'layer.learned.label': 'Dictionnaire personnel',
    'layer.learned.hint': 'Mots que vous avez utilisés et qui ont été appris',
    'layer.constraints.label': 'Phrases de contrainte',
    'layer.constraints.hint': "Clauses de prompt du type « donner un plan avant d'agir »",
    'layer.nouns.label': 'Termes',
    'layer.nouns.hint': 'Termes métier comme le débogage série ou LVGL',
    'layer.custom.label': 'Importé',
    'layer.custom.hint': 'Fichiers de dictionnaire importés dans les réglages',
    'layer.direction.label': 'Piste de direction',
    'layer.direction.hint': '« Prochaine étape » suggérée pour votre stack',
    'layer.commands.label': 'Commandes slash',
    'layer.commands.hint': 'Commandes comme /plan ou /gcc',
    'layer.llm.label': 'Modèle phrase entière',
    'layer.llm.hint': 'Phrase en bleu (consomme des tokens)',
    'layer.suggest.label': 'Suggestions de tour',
    'layer.suggest.hint': 'Étape suivante en couleur chaude (consomme des tokens)',
    'priority.title': "Priorité d'affichage",
    'priority.host': "1. Menus / dialogues de l'hôte (menu slash, palette de commandes, approbation) — priorité maximale ; le ghost s'efface",
    'priority.ime': "2. Composition IME — le ghost se cache et Tab n'est pas intercepté",
    'priority.empty': '3. Champ vide → suggestions de tour (chaud) ; non vide → prédiction du modèle seulement (bleu)',
    'priority.emptySub': "   Les correspondances du dictionnaire ne s'affichent plus séparément ; elles sont fournies au modèle comme contraintes de référence",
    'priority.placeholder': "4. Placeholder — masqué pendant l'affichage du ghost, restauré ensuite",
    'fallback.label': "Autoriser le repli vers un autre modèle du même provider en cas d'échec",
    'fallback.noteA': "Désactivé par défaut : seul le modèle choisi est appelé ; en cas d'échec, aucune prédiction n'est affichée. Les autres canaux officiels ne sont jamais touchés.",
    'fallback.noteB': 'Le repli entre providers est définitivement désactivé (aucun basculement automatique vers la facturation du compte/API officiel).',
    'toggles.title': 'Interrupteurs',
    'toggles.enabled': 'Activer la complétion ghost',
    'toggles.model': 'Activer la prédiction de phrase entière',
    'metrics.title': 'Trafic',
    'metrics.requests': 'Requêtes {n}',
    'metrics.input': 'Entrée {n} tok',
    'metrics.output': 'Sortie {n} tok',
    'metrics.avg': 'Moyenne {n} ms',
    'metrics.empty': "Aucune requête pour l'instant — tapez quelques caractères dans le champ ou attendez un tour pour les voir ici",
    'metrics.kindSuggest': 'Suggestion',
    'metrics.kindPredict': 'Prédiction',
    'metrics.note': "Seuls les appels modèle de ce plugin (prédiction / suggestions de tour) sont comptés ; les 50 derniers sont conservés. Entrée/sortie sont des nombres de tokens ; la latence est le temps serveur jusqu'à l'achèvement.",
    'dict.title': 'Aperçu du dictionnaire',
    'dict.nouns': 'Noms {n}',
    'dict.constraints': 'Contraintes {n}',
    'dict.commands': 'Commandes {n}',
    'dict.directions': 'Piste de direction {n} domaines',
    'dict.learned': 'Apprentissage {n}',
    'dict.accepted': "Statistiques d'acceptation {n}",
    'dict.custom': 'Importés {n}',
    'dict.sourceNote': 'Sources : dictionnaire intégré (assets/builtin-dicts.json) · apprentissage personnel (messages envoyés) · packs communautaires (package/packs/*.json) · couche direction (suggestions de prochaine étape)',
    'import.title': 'Dictionnaire externe',
    'import.failed': "Échec de l'import : aucune entrée utilisable dans le fichier",
    'import.done': 'Entrées importées : {n} ; le dictionnaire externe en compte maintenant {total}',
    'import.readError': 'Échec de lecture du fichier : {message}',
    'import.choose': 'Importer un fichier de dictionnaire',
    'import.clear': 'Vider',
    'import.cleared': 'Dictionnaire externe vidé',
    'import.current': 'Actuellement {n} entrées',
    'import.hint': "Prend en charge .txt / .md (une par ligne, commentaires # autorisés), .csv (première colonne) et .json (tableau de chaînes / {nouns,constraints,commands} / ghost-pack). Les entrées importées complètent au même niveau que le dictionnaire intégré ; utilisez la recherche ci-dessus pour les parcourir par source.",
    'browse.title': 'Sources du dictionnaire et des prédictions',
    'browse.search': 'Rechercher des entrées…',
    'browse.allSources': 'Toutes les sources',
    'browse.matched': '{n} entrées correspondantes',
    'browse.noMatch': 'Aucune entrée correspondante',
    'browse.stat': 'Affichées {shown} / acceptées {accepted}',
    'source.noun': 'Intégré · noms',
    'source.constraint': 'Intégré · contraintes',
    'source.command': 'Intégré · commandes',
    'source.learned': 'Apprentissage personnel',
    'source.custom': 'Importé',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Ctrl + Espace',
    'key.arrowRight': '→ (fin de ligne)',
    'key.ctrlEnter': 'Ctrl + Entrée',
    'key.esc': 'Échap',
    'key.shiftEsc': 'Maj + Échap',
    'frequent.title': "Termes fréquents",
    'frequent.summary': "{terms} termes · {count} occurrences",
    'frequent.updated': "mis à jour {when}",
    'frequent.syncing': "Enregistrement…",
    'frequent.topN': "Afficher",
    'frequent.filter': "Filtre",
    'frequent.all': "Tous",
    'frequent.new': "Nouveaux termes",
    'frequent.base': "Déjà dans le dictionnaire de base",
    'frequent.empty': "Aucun terme fréquent pour l'instant — envoyez quelques messages, ceux que vous répétez apparaîtront ici.",
    'frequent.baseBadge': "base",
    'frequent.newBadge': "nouveau",
    'frequent.verify': "Vérifier",
    'frequent.path': "Enregistré dans {path}",
    'frequent.pathError': "Fichier local indisponible : {message}",
    'frequent.export': "Exporter",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "Contribuer au dictionnaire de base",
    'frequent.uploadHelp': "Seuls les termes agrégés et leurs compteurs sont partagés, et uniquement après votre vérification et votre envoi manuel sur GitHub. Les messages, brouillons, contexte et identité ne sont jamais inclus. Laissez cette option désactivée : rien ne quitte cette machine.",
    'frequent.uploadPreview': "Aperçu",
    'frequent.uploadCopy': "Copier le JSON",
    'frequent.uploadIssue': "Ouvrir un ticket GitHub",
    'frequent.privacy': "Les termes restent en local ; les exports contiennent vos mots — partagez avec prudence.",
  }
})

/* ---- src/client/lang-de.js ---- */
GC.define('lang-de', function () {
  'use strict'
  return {
    'lang.title': 'Sprache',
    'lang.label': 'Oberflächensprache',
    'shortcuts.title': 'Tastenkürzel',
    'shortcuts.accept': 'Vervollständigung übernehmen',
    'status.accept': 'Annehmen',
    'status.next': 'Weiter',
    'status.thinking': 'Denke nach',
    'shortcuts.hostUnavailable': 'Host-Kürzeldienst nicht verfügbar; Konflikte können nicht geprüft werden',
    'shortcuts.conflict': 'Belegt: {keys}',
    'shortcuts.noConflict': 'Keine Konflikte',
    'model.title': 'Modell',
    'model.provider': 'Vorhersagemodell',
    'model.autoRoute': 'Automatisch (Standardroute)',
    'model.auto': 'Automatisch',
    'model.testing': 'Teste…',
    'model.needSelection': 'Zuerst Provider und Modell wählen',
    'model.test': 'Testen',
    'model.testNoResult': 'Test fehlgeschlagen: kein Ergebnis',
    'model.testFailed': 'Fehlgeschlagen: {message}',
    'model.emptyResponse': '(leere Antwort)',
    'model.currentAuto': 'Aktuell: automatisch (bevorzugt den OpenCode-Go-Tarif, standardmäßig deepseek-v4.1-flash; bei Nichtverfügbarkeit automatischer Fallback)',
    'model.current': 'Aktuell: {provider} / {model}',
    'model.effort': 'Denkstufe',
    'model.advanced': 'Erweiterte Vorhersageoptionen',
    'model.tokens': 'Ausgabetoken pro Aufruf',
    'model.tokenNote': 'Standard 500 inklusive etwaiger Denktoken. Auto bevorzugt low, sonst die niedrigste Stufe.',
    'layers.title': 'Eintragstypen (je ein Schalter)',
    'layers.noData': 'Noch keine Daten',
    'layers.stats': 'Angezeigt {shown} / übernommen {accepted}',
    'layers.statsRate': 'Angezeigt {shown} / übernommen {accepted} · {rate} %',
    'layers.noteA': 'Standardwerte nach gemessener Übernahmerate: persönliches Wörterbuch (36 %), Constraint-Phrasen (27 %) und Modell-Ganzsatz (19 %) sind an;',
    'layers.noteB': 'Turn-Vorschläge (0,8 %), Richtungspfad (0 %) und Slash-Befehle (0 %) sind aus — sie kosten Modellaufrufe, werden aber selten übernommen.',
    'layer.learned.label': 'Persönliches Wörterbuch',
    'layer.learned.hint': 'Wörter, die du verwendet hast und die gelernt wurden',
    'layer.constraints.label': 'Constraint-Phrasen',
    'layer.constraints.hint': 'Prompt-Klauseln wie „erst einen Plan geben, dann handeln“',
    'layer.nouns.label': 'Fachbegriffe',
    'layer.nouns.hint': 'Fachbegriffe wie serielle Fehlersuche oder LVGL',
    'layer.custom.label': 'Importiert',
    'layer.custom.hint': 'In den Einstellungen importierte Wörterbuchdateien',
    'layer.direction.label': 'Richtungspfad',
    'layer.direction.hint': 'Vorgeschlagener „nächster Schritt“ für deinen Stack',
    'layer.commands.label': 'Slash-Befehle',
    'layer.commands.hint': 'Befehle wie /plan oder /gcc',
    'layer.llm.label': 'Modell-Ganzsatz',
    'layer.llm.hint': 'Blauer Satz (verbraucht Tokens)',
    'layer.suggest.label': 'Turn-Vorschläge',
    'layer.suggest.hint': 'Warm eingefärbter nächster Schritt (verbraucht Tokens)',
    'priority.title': 'Anzeigepriorität',
    'priority.host': '1. Host-Menüs / Dialoge (Slash-Menü, Befehlspalette, Genehmigung) — höchste; der Ghost weicht',
    'priority.ime': '2. IME-Komposition — der Ghost wird ausgeblendet, Tab nicht abgefangen',
    'priority.empty': '3. Eingabefeld leer → Turn-Vorschläge (warm); nicht leer → nur Modellvorhersage (blau)',
    'priority.emptySub': '   Wörterbuchtreffer werden nicht mehr separat angezeigt, sondern dem Modell als Referenzbedingungen übergeben',
    'priority.placeholder': '4. Placeholder — während des Ghost ausgeblendet, danach wiederhergestellt',
    'fallback.label': 'Bei Fehlschlag automatisch auf ein anderes Modell desselben Providers ausweichen',
    'fallback.noteA': 'Standardmäßig aus: nur das gewählte Modell wird aufgerufen; bei Fehlschlag wird keine Vorhersage angezeigt. Andere offizielle Kanäle werden nie berührt.',
    'fallback.noteB': 'Providerübergreifender Fallback ist dauerhaft deaktiviert (kein automatischer Wechsel zur offiziellen Konto-/API-Abrechnung).',
    'toggles.title': 'Schalter',
    'toggles.enabled': 'Ghost-Vervollständigung aktivieren',
    'toggles.model': 'Ganzsatz-Modellvorhersage aktivieren',
    'metrics.title': 'Traffic',
    'metrics.requests': 'Anfragen {n}',
    'metrics.input': 'Eingabe {n} tok',
    'metrics.output': 'Ausgabe {n} tok',
    'metrics.avg': 'Ø {n} ms',
    'metrics.empty': 'Noch keine Anfragen — tippe ein paar Zeichen ins Eingabefeld oder warte einen Turn ab',
    'metrics.kindSuggest': 'Vorschlag',
    'metrics.kindPredict': 'Vorhersage',
    'metrics.note': 'Gezählt werden nur Modellaufrufe dieses Plugins (Vorhersage / Turn-Vorschläge); die letzten 50 werden behalten. Ein-/Ausgabe sind Token-Zahlen; die Latenz ist die Serverzeit bis zum Abschluss.',
    'dict.title': 'Wörterbuch-Übersicht',
    'dict.nouns': 'Nomen {n}',
    'dict.constraints': 'Constraints {n}',
    'dict.commands': 'Befehle {n}',
    'dict.directions': 'Richtungspfad {n} Bereiche',
    'dict.learned': 'Gelernt {n}',
    'dict.accepted': 'Übernahme-Statistik {n}',
    'dict.custom': 'Importiert {n}',
    'dict.sourceNote': 'Quellen: eingebautes Wörterbuch (assets/builtin-dicts.json) · persönliches Lernen (gesendete Nachrichten) · Community-Packs (package/packs/*.json) · Richtungsebene (Hinweise zum nächsten Schritt)',
    'import.title': 'Externes Wörterbuch',
    'import.failed': 'Import fehlgeschlagen: keine brauchbaren Einträge in der Datei',
    'import.done': '{n} Einträge importiert; das externe Wörterbuch hat jetzt {total}',
    'import.readError': 'Datei konnte nicht gelesen werden: {message}',
    'import.choose': 'Wörterbuchdatei importieren',
    'import.clear': 'Leeren',
    'import.cleared': 'Externes Wörterbuch geleert',
    'import.current': 'Derzeit {n} Einträge',
    'import.hint': 'Unterstützt .txt / .md (eins pro Zeile, #-Kommentare erlaubt), .csv (erste Spalte) und .json (String-Array / {nouns,constraints,commands} / ghost-pack). Importierte Einträge vervollständigen gleichrangig mit dem eingebauten Wörterbuch; die Suche oben filtert nach Quelle.',
    'browse.title': 'Quellen für Wörterbuch und Vorhersagen',
    'browse.search': 'Einträge suchen…',
    'browse.allSources': 'Alle Quellen',
    'browse.matched': '{n} Einträge passen',
    'browse.noMatch': 'Keine passenden Einträge',
    'browse.stat': 'Angezeigt {shown} / übernommen {accepted}',
    'source.noun': 'Eingebaut · Nomen',
    'source.constraint': 'Eingebaut · Constraints',
    'source.command': 'Eingebaut · Befehle',
    'source.learned': 'Persönliches Lernen',
    'source.custom': 'Importiert',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Strg + Leertaste',
    'key.arrowRight': '→ (Zeilenende)',
    'key.ctrlEnter': 'Strg + Eingabe',
    'key.esc': 'Esc',
    'key.shiftEsc': 'Umschalt + Esc',
    'frequent.title': "Häufige Begriffe",
    'frequent.summary': "{terms} Begriffe · {count} Vorkommen",
    'frequent.updated': "aktualisiert {when}",
    'frequent.syncing': "Speichern…",
    'frequent.topN': "Anzeigen",
    'frequent.filter': "Filter",
    'frequent.all': "Alle",
    'frequent.new': "Neue Begriffe",
    'frequent.base': "Im Basiswörterbuch",
    'frequent.empty': "Noch keine häufigen Begriffe — sende ein paar Nachrichten, dann erscheinen hier die wiederholten.",
    'frequent.baseBadge': "Basis",
    'frequent.newBadge': "neu",
    'frequent.verify': "Prüfen",
    'frequent.path': "Gespeichert unter {path}",
    'frequent.pathError': "Lokale Datei nicht verfügbar: {message}",
    'frequent.export': "Exportieren",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "Zum Basiswörterbuch beitragen",
    'frequent.uploadHelp': "Nur aggregierte Begriffe und Zähler werden geteilt, und erst nachdem du sie geprüft und selbst auf GitHub eingereicht hast. Nachrichten, Entwürfe, Kontext und Identität sind nie enthalten. Bleibt dies aus, verlässt nichts diesen Rechner.",
    'frequent.uploadPreview': "Vorschau",
    'frequent.uploadCopy': "JSON kopieren",
    'frequent.uploadIssue': "GitHub-Issue öffnen",
    'frequent.privacy': "Begriffe bleiben lokal; Exporte enthalten von dir getippte Wörter — teile sie sorgfältig.",
  }
})

/* ---- src/client/lang-tr.js ---- */
GC.define('lang-tr', function () {
  'use strict'
  return {
    'lang.title': 'Dil',
    'lang.label': 'Arayüz dili',
    'shortcuts.title': 'Kısayollar',
    'shortcuts.accept': 'Tamamlamayı kabul et',
    'status.accept': 'Kabul',
    'status.next': 'Sonraki',
    'status.thinking': 'Düşünüyor',
    'shortcuts.hostUnavailable': 'Ana makine kısayol hizmeti kullanılamıyor; çakışmalar denetlenemiyor',
    'shortcuts.conflict': 'Kullanımda: {keys}',
    'shortcuts.noConflict': 'Çakışma yok',
    'model.title': 'Model',
    'model.provider': 'Tahmin modeli',
    'model.autoRoute': 'Otomatik (varsayılan yol)',
    'model.auto': 'Otomatik',
    'model.testing': 'Test ediliyor…',
    'model.needSelection': 'Önce provider ve model seçin',
    'model.test': 'Test et',
    'model.testNoResult': 'Test başarısız: sonuç yok',
    'model.testFailed': 'Başarısız: {message}',
    'model.emptyResponse': '(boş yanıt)',
    'model.currentAuto': 'Geçerli: otomatik (OpenCode Go paketini tercih eder, varsayılan deepseek-v4.1-flash; kullanılamazsa otomatik geri döner)',
    'model.current': 'Geçerli: {provider} / {model}',
    'model.effort': 'Düşünme düzeyi',
    'model.advanced': 'Gelişmiş tahmin ayarları',
    'model.tokens': 'Çağrı başına çıktı token sınırı',
    'model.tokenNote': 'Varsayılan 500, varsa düşünme tokenleri dahil. Auto önce low, yoksa en düşük düzeyi seçer.',
    'layers.title': 'Girdi türleri (her biri için bir anahtar)',
    'layers.noData': 'Henüz veri yok',
    'layers.stats': 'Gösterim {shown} / kabul {accepted}',
    'layers.statsRate': 'Gösterim {shown} / kabul {accepted} · %{rate}',
    'layers.noteA': 'Varsayılanlar ölçülen kabul oranına göre: kişisel sözlük (%36), kısıt ifadeleri (%27) ve model tam cümle (%19) açık;',
    'layers.noteB': 'tur önerileri (%0,8), yön izi (%0) ve eğik çizgi komutları (%0) kapalı — model çağrısı maliyetine karşın nadiren kabul ediliyorlar.',
    'layer.learned.label': 'Kişisel sözlük',
    'layer.learned.hint': 'Kullandığınız ve öğrenilen kelimeler',
    'layer.constraints.label': 'Kısıt ifadeleri',
    'layer.constraints.hint': '“önce plan ver, sonra uygula” gibi istem maddeleri',
    'layer.nouns.label': 'Terimler',
    'layer.nouns.hint': 'seri hata ayıklama, LVGL gibi teknik terimler',
    'layer.custom.label': 'İçe aktarılan',
    'layer.custom.hint': 'Ayarlar sayfasından içe aktarılan sözlük dosyaları',
    'layer.direction.label': 'Yön izi',
    'layer.direction.hint': 'Teknoloji yığınınız için önerilen “sonraki durak”',
    'layer.commands.label': 'Eğik çizgi komutları',
    'layer.commands.hint': '/plan, /gcc gibi komutlar',
    'layer.llm.label': 'Model tam cümle',
    'layer.llm.hint': 'Mavi cümle (token tüketir)',
    'layer.suggest.label': 'Tur önerileri',
    'layer.suggest.hint': 'Sıcak renkli sonraki adım (token tüketir)',
    'priority.title': 'Görüntüleme önceliği',
    'priority.host': '1. Ana makine menüleri / iletişim kutuları (eğik çizgi menüsü, komut paleti, onay) — en yüksek; hayalet geri çekilir',
    'priority.ime': '2. IME birleştirme durumu — hayalet gizlenir, Tab yakalanmaz',
    'priority.empty': '3. Giriş alanı boş → tur önerileri (sıcak); dolu → yalnızca model tahmini (mavi)',
    'priority.emptySub': '   Sözlük eşleşmeleri artık ayrı gösterilmez; modele referans kısıt olarak verilir',
    'priority.placeholder': '4. Placeholder — hayalet görünürken gizlenir, kaybolunca geri gelir',
    'fallback.label': 'Başarısızlıkta aynı provider içindeki başka modele otomatik geçişe izin ver',
    'fallback.noteA': 'Varsayılan kapalı: yalnızca seçtiğiniz model çağrılır; başarısız olursa tahmin gösterilmez. Diğer resmi kanallara asla dokunulmaz.',
    'fallback.noteB': "Provider'lar arası geri dönüş kalıcı olarak kapalı (resmi hesap/API faturalandırmasına otomatik geçiş yok).",
    'toggles.title': 'Anahtarlar',
    'toggles.enabled': 'Hayalet tamamlamayı etkinleştir',
    'toggles.model': 'Tam cümle model tahminini etkinleştir',
    'metrics.title': 'Trafik',
    'metrics.requests': 'İstek {n}',
    'metrics.input': 'Giriş {n} tok',
    'metrics.output': 'Çıkış {n} tok',
    'metrics.avg': 'Ort. {n} ms',
    'metrics.empty': 'Henüz istek yok — giriş alanına birkaç karakter yazın veya bir tur bekleyin, burada görünecekler',
    'metrics.kindSuggest': 'Öneri',
    'metrics.kindPredict': 'Tahmin',
    'metrics.note': 'Yalnızca bu eklentinin model çağrıları (tahmin / tur önerileri) sayılır; son 50 tutulur. Giriş/çıkış token sayısıdır; gecikme sunucunun tamamlanma süresidir.',
    'dict.title': 'Sözlük özeti',
    'dict.nouns': 'Adlar {n}',
    'dict.constraints': 'Kısıtlar {n}',
    'dict.commands': 'Komutlar {n}',
    'dict.directions': 'Yön izi {n} alan',
    'dict.learned': 'Öğrenilen {n}',
    'dict.accepted': 'Kabul istatistiği {n}',
    'dict.custom': 'İçe aktarılan {n}',
    'dict.sourceNote': 'Kaynaklar: yerleşik sözlük (assets/builtin-dicts.json) · kişisel öğrenme (gönderdiğiniz mesajlar) · topluluk paketleri (package/packs/*.json) · yön katmanı (sonraki durak ipuçları)',
    'import.title': 'Dış sözlük',
    'import.failed': 'İçe aktarma başarısız: dosyada kullanılabilir girdi yok',
    'import.done': '{n} girdi içe aktarıldı; dış sözlükte artık {total} girdi var',
    'import.readError': 'Dosya okunamadı: {message}',
    'import.choose': 'Sözlük dosyası içe aktar',
    'import.clear': 'Temizle',
    'import.cleared': 'Dış sözlük temizlendi',
    'import.current': 'Şu anda {n} girdi',
    'import.hint': '.txt / .md (satır başına bir, # yorumları), .csv (ilk sütun) ve .json (dize dizisi / {nouns,constraints,commands} / ghost-pack) desteklenir. İçe aktarılan girdiler yerleşik sözlükle aynı düzeyde tamamlamaya katılır; yukarıdaki arama kutusundan kaynağa göre inceleyebilirsiniz.',
    'browse.title': 'Sözlük ve tahmin kaynakları',
    'browse.search': 'Girdi ara…',
    'browse.allSources': 'Tüm kaynaklar',
    'browse.matched': '{n} girdi eşleşti',
    'browse.noMatch': 'Eşleşen girdi yok',
    'browse.stat': 'Gösterim{shown} / kabul{accepted}',
    'source.noun': 'Yerleşik · adlar',
    'source.constraint': 'Yerleşik · kısıtlar',
    'source.command': 'Yerleşik · komutlar',
    'source.learned': 'Kişisel öğrenme',
    'source.custom': 'İçe aktarılan',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Ctrl + Boşluk',
    'key.arrowRight': '→ (satır sonu)',
    'key.ctrlEnter': 'Ctrl + Enter',
    'key.esc': 'Esc',
    'key.shiftEsc': 'Shift + Esc',
    'frequent.title': "Sık kullanılan terimler",
    'frequent.summary': "{terms} terim · {count} kullanım",
    'frequent.updated': "{when} güncellendi",
    'frequent.syncing': "Kaydediliyor…",
    'frequent.topN': "Göster",
    'frequent.filter': "Filtre",
    'frequent.all': "Tümü",
    'frequent.new': "Yeni terimler",
    'frequent.base': "Temel sözlükte",
    'frequent.empty': "Henüz sık terim yok — birkaç mesaj gönderin, tekrarladıklarınız burada görünecek.",
    'frequent.baseBadge': "temel",
    'frequent.newBadge': "yeni",
    'frequent.verify': "Doğrula",
    'frequent.path': "Kayıt yeri: {path}",
    'frequent.pathError': "Yerel dosya kullanılamıyor: {message}",
    'frequent.export': "Dışa aktar",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "Temel sözlüğe katkıda bulun",
    'frequent.uploadHelp': "Yalnızca toplanmış terimler ve sayıları, siz gözden geçirip GitHub üzerinde kendiniz gönderdikten sonra paylaşılır. Mesajlar, taslaklar, bağlam ve kimlik asla dahil edilmez. Kapalı bırakırsanız bu makineden hiçbir şey çıkmaz.",
    'frequent.uploadPreview': "Önizleme",
    'frequent.uploadCopy': "JSON'u kopyala",
    'frequent.uploadIssue': "GitHub sorunu aç",
    'frequent.privacy': "Terimler yerelde saklanır; dışa aktarılan dosyalar yazdığınız kelimeleri içerir — dikkatli paylaşın.",
  }
})

/* ---- src/client/lang-fa.js ---- */
GC.define('lang-fa', function () {
  'use strict'
  return {
    'lang.title': 'زبان',
    'lang.label': 'زبان رابط کاربری',
    'shortcuts.title': 'میانبرها',
    'shortcuts.accept': 'پذیرش تکمیل',
    'status.accept': 'پذیرش',
    'status.next': 'بعدی',
    'status.thinking': 'در حال فکر',
    'shortcuts.hostUnavailable': 'سرویس میانبر میزبان در دسترس نیست؛ تضادها بررسی نمی‌شوند',
    'shortcuts.conflict': 'در حال استفاده: {keys}',
    'shortcuts.noConflict': 'تضادی یافت نشد',
    'model.title': 'مدل',
    'model.provider': 'مدل پیش‌بینی',
    'model.autoRoute': 'خودکار (مسیر پیش‌فرض)',
    'model.auto': 'خودکار',
    'model.testing': 'در حال آزمون…',
    'model.needSelection': 'ابتدا provider و مدل را انتخاب کنید',
    'model.test': 'آزمون',
    'model.testNoResult': 'آزمون ناموفق: نتیجه‌ای نیست',
    'model.testFailed': 'ناموفق: {message}',
    'model.emptyResponse': '(پاسخ خالی)',
    'model.currentAuto': 'کنونی: خودکار (اولویت با بسته OpenCode Go، پیش‌فرض deepseek-v4.1-flash؛ در صورت نبود، به‌طور خودکار جایگزین می‌شود)',
    'model.current': 'کنونی: {provider} / {model}',
    'model.effort': 'سطح تفکر',
    'model.advanced': 'تنظیمات پیشرفته پیش‌بینی',
    'model.tokens': 'توکن خروجی هر درخواست',
    'model.tokenNote': 'پیش‌فرض ۵۰۰ با احتساب استدلال در صورت اعمال. Auto ابتدا low و سپس کمترین سطح موجود را انتخاب می‌کند.',
    'layers.title': 'انواع ورودی (هر کدام یک کلید)',
    'layers.noData': 'هنوز داده‌ای نیست',
    'layers.stats': 'نمایش {shown} / پذیرش {accepted}',
    'layers.statsRate': 'نمایش {shown} / پذیرش {accepted} · {rate}٪',
    'layers.noteA': 'پیش‌فرض‌ها بر اساس نرخ پذیرش اندازه‌گیری‌شده: واژه‌نامه شخصی (۳۶٪)، عبارات محدودیت (۲۷٪) و جمله کامل مدل (۱۹٪) روشن‌اند؛',
    'layers.noteB': 'پیشنهادهای نوبت (۰٫۸٪)، مسیر جهت (۰٪) و فرمان‌های اسلش (۰٪) خاموش‌اند — هزینه فراخوانی مدل دارند اما به‌ندرت پذیرفته می‌شوند.',
    'layer.learned.label': 'واژه‌نامه شخصی',
    'layer.learned.hint': 'واژه‌هایی که استفاده کرده‌اید و آموخته شده‌اند',
    'layer.constraints.label': 'عبارات محدودیت',
    'layer.constraints.hint': 'بندهای دستور مانند «اول برنامه بده، بعد عمل کن»',
    'layer.nouns.label': 'اصطلاحات',
    'layer.nouns.hint': 'اصطلاحات تخصصی مانند اشکال‌زدایی سریال یا LVGL',
    'layer.custom.label': 'واردشده',
    'layer.custom.hint': 'فایل‌های واژه‌نامه واردشده در صفحه تنظیمات',
    'layer.direction.label': 'مسیر جهت',
    'layer.direction.hint': '«ایستگاه بعدی» پیشنهادی برای پشته فناوری شما',
    'layer.commands.label': 'فرمان‌های اسلش',
    'layer.commands.hint': 'فرمان‌هایی مانند /plan یا /gcc',
    'layer.llm.label': 'جمله کامل مدل',
    'layer.llm.hint': 'جمله آبی (مصرف توکن)',
    'layer.suggest.label': 'پیشنهادهای نوبت',
    'layer.suggest.hint': 'گام بعدی با رنگ گرم (مصرف توکن)',
    'priority.title': 'اولویت نمایش',
    'priority.host': '۱. منوها / دیالوگ‌های میزبان (منوی اسلش، پالت فرمان، تأیید) — بالاترین؛ شبح کنار می‌رود',
    'priority.ime': '۲. حالت ترکیب IME — شبح پنهان می‌شود و Tab گرفته نمی‌شود',
    'priority.empty': '۳. کادر ورودی خالی → پیشنهادهای نوبت (گرم)؛ دارای متن → فقط پیش‌بینی مدل (آبی)',
    'priority.emptySub': '   موارد یافته‌شده در واژه‌نامه دیگر جدا نمایش داده نمی‌شوند و به‌عنوان محدودیت مرجع به مدل داده می‌شوند',
    'priority.placeholder': '۴. Placeholder — هنگام نمایش شبح پنهان و پس از آن بازگردانده می‌شود',
    'fallback.label': 'در صورت شکست، جایگزینی خودکار با مدل دیگری از همان provider مجاز باشد',
    'fallback.noteA': 'پیش‌فرض خاموش: فقط مدل انتخاب‌شده فراخوانی می‌شود؛ در صورت شکست هیچ پیش‌بینی‌ای نمایش داده نمی‌شود. هرگز به کانال‌های رسمی دیگر دست زده نمی‌شود.',
    'fallback.noteB': 'جایگزینی بین providerها برای همیشه غیرفعال است (تغییر خودکار به صورت‌حساب/API رسمی رخ نمی‌دهد).',
    'toggles.title': 'کلیدها',
    'toggles.enabled': 'فعال‌کردن تکمیل شبح',
    'toggles.model': 'فعال‌کردن پیش‌بینی جمله کامل',
    'metrics.title': 'ترافیک',
    'metrics.requests': 'درخواست‌ها {n}',
    'metrics.input': 'ورودی {n} tok',
    'metrics.output': 'خروجی {n} tok',
    'metrics.avg': 'میانگین {n} ms',
    'metrics.empty': 'هنوز درخواستی نیست — چند نویسه در کادر ورودی تایپ کنید یا یک نوبت صبر کنید تا اینجا نمایش داده شود',
    'metrics.kindSuggest': 'پیشنهاد',
    'metrics.kindPredict': 'پیش‌بینی',
    'metrics.note': 'فقط فراخوانی‌های مدل این افزونه (پیش‌بینی / پیشنهادهای نوبت) شمرده می‌شوند و ۵۰ مورد آخر نگه داشته می‌شود. ورودی/خروجی تعداد توکن و تأخیر زمان سمت سرور تا تکمیل است.',
    'dict.title': 'نمای کلی واژه‌نامه',
    'dict.nouns': 'اسم‌ها {n}',
    'dict.constraints': 'محدودیت‌ها {n}',
    'dict.commands': 'فرمان‌ها {n}',
    'dict.directions': 'مسیر جهت {n} حوزه',
    'dict.learned': 'آموخته {n}',
    'dict.accepted': 'آمار پذیرش {n}',
    'dict.custom': 'واردشده {n}',
    'dict.sourceNote': 'منابع: واژه‌نامه داخلی (assets/builtin-dicts.json) · یادگیری شخصی (پیام‌های ارسالی) · بسته‌های انجمن (package/packs/*.json) · لایه جهت (نکات ایستگاه بعدی)',
    'import.title': 'واژه‌نامه خارجی',
    'import.failed': 'واردکردن ناموفق: هیچ ورودی قابل استفاده‌ای در فایل نیست',
    'import.done': '{n} ورودی وارد شد؛ واژه‌نامه خارجی اکنون {total} مورد دارد',
    'import.readError': 'خواندن فایل ناموفق: {message}',
    'import.choose': 'واردکردن فایل واژه‌نامه',
    'import.clear': 'پاک‌کردن',
    'import.cleared': 'واژه‌نامه خارجی پاک شد',
    'import.current': 'اکنون {n} مورد',
    'import.hint': 'پشتیبانی از .txt / .md (یک مورد در هر خط، توضیح # مجاز)، .csv (ستون اول) و .json (آرایه رشته / {nouns,constraints,commands} / ghost-pack). ورودی‌های واردشده هم‌سطح واژه‌نامه داخلی در تکمیل شرکت می‌کنند؛ از کادر جستجوی بالا برای مرور بر اساس منبع استفاده کنید.',
    'browse.title': 'منابع واژه‌نامه و پیش‌بینی',
    'browse.search': 'جستجوی ورودی‌ها…',
    'browse.allSources': 'همه منابع',
    'browse.matched': '{n} مورد مطابقت',
    'browse.noMatch': 'موردی مطابقت ندارد',
    'browse.stat': 'نمایش {shown} / پذیرش {accepted}',
    'source.noun': 'داخلی · اسم‌ها',
    'source.constraint': 'داخلی · محدودیت‌ها',
    'source.command': 'داخلی · فرمان‌ها',
    'source.learned': 'یادگیری شخصی',
    'source.custom': 'واردشده',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Ctrl + Space',
    'key.arrowRight': '→ (پایان خط)',
    'key.ctrlEnter': 'Ctrl + Enter',
    'key.esc': 'Esc',
    'key.shiftEsc': 'Shift + Esc',
    'frequent.title': "اصطلاحات پرتکرار",
    'frequent.summary': "{terms} اصطلاح · {count} بار",
    'frequent.updated': "به‌روزرسانی {when}",
    'frequent.syncing': "در حال ذخیره…",
    'frequent.topN': "تعداد نمایش",
    'frequent.filter': "نمایش",
    'frequent.all': "همه",
    'frequent.new': "اصطلاحات جدید",
    'frequent.base': "در واژه‌نامه پایه",
    'frequent.empty': "هنوز اصطلاح پرتکراری نیست — چند پیام بفرستید تا موارد تکراری اینجا ظاهر شوند.",
    'frequent.baseBadge': "پایه",
    'frequent.newBadge': "جدید",
    'frequent.verify': "بررسی",
    'frequent.path': "ذخیره در {path}",
    'frequent.pathError': "فایل محلی در دسترس نیست: {message}",
    'frequent.export': "خروجی",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "مشارکت در واژه‌نامه پایه",
    'frequent.uploadHelp': "فقط اصطلاحات تجمیعی و تعدادشان به اشتراک گذاشته می‌شود، آن هم پس از بازبینی و ارسال دستی شما در GitHub. پیام‌ها، پیش‌نویس‌ها، زمینه و هویت هرگز شامل نمی‌شوند. اگر خاموش بماند، چیزی از این دستگاه خارج نمی‌شود.",
    'frequent.uploadPreview': "پیش‌نمایش",
    'frequent.uploadCopy': "کپی JSON",
    'frequent.uploadIssue': "بازکردن ایشوی GitHub",
    'frequent.privacy': "اصطلاحات فقط روی همین دستگاه ذخیره می‌شوند؛ فایل خروجی شامل واژه‌هایی است که تایپ کرده‌اید — با احتیاط به اشتراک بگذارید.",
  }
})

/* ---- src/client/lang-es.js ---- */
GC.define('lang-es', function () {
  'use strict'
  return {
    'lang.title': 'Idioma',
    'lang.label': 'Idioma de la interfaz',
    'shortcuts.title': 'Atajos',
    'shortcuts.accept': 'Aceptar finalización',
    'status.accept': 'Aceptar',
    'status.next': 'Siguiente',
    'status.thinking': 'Pensando',
    'shortcuts.hostUnavailable': 'Servicio de atajos del host no disponible; no se pueden comprobar conflictos',
    'shortcuts.conflict': 'En uso: {keys}',
    'shortcuts.noConflict': 'No se han encontrado conflictos',
    'model.title': 'Modelo',
    'model.provider': 'Modelo de predicción',
    'model.autoRoute': 'Automático (ruta predeterminada)',
    'model.auto': 'Automático',
    'model.testing': 'Probando…',
    'model.needSelection': 'Elige primero un provider y un modelo',
    'model.test': 'Probar',
    'model.testNoResult': 'Prueba fallida: sin resultado',
    'model.testFailed': 'Falló: {message}',
    'model.emptyResponse': '(respuesta vacía)',
    'model.currentAuto': 'Actual: automático (prefiere el plan OpenCode Go, deepseek-v4.1-flash por defecto; si no está disponible, se repliega automáticamente)',
    'model.current': 'Actual: {provider} / {model}',
    'model.effort': 'Nivel de razonamiento',
    'model.advanced': 'Predicción avanzada',
    'model.tokens': 'Tokens de salida por llamada',
    'model.tokenNote': '500 por defecto, incluido el razonamiento si corresponde. Auto prioriza low o el mínimo disponible.',
    'layers.title': 'Tipos de entrada (un interruptor cada uno)',
    'layers.noData': 'Aún no hay datos',
    'layers.stats': 'Mostradas {shown} / aceptadas {accepted}',
    'layers.statsRate': 'Mostradas {shown} / aceptadas {accepted} · {rate} %',
    'layers.noteA': 'Los valores por defecto siguen la tasa de aceptación medida: diccionario personal (36 %), frases de restricción (27 %) y modelo de frase completa (19 %) están activados;',
    'layers.noteB': 'sugerencias de turno (0,8 %), pista de dirección (0 %) y comandos de barra (0 %) están desactivados — cuestan llamadas al modelo pero casi nunca se aceptan.',
    'layer.learned.label': 'Diccionario personal',
    'layer.learned.hint': 'Palabras que has usado y se han aprendido',
    'layer.constraints.label': 'Frases de restricción',
    'layer.constraints.hint': 'Cláusulas de prompt como «dar un plan antes de actuar»',
    'layer.nouns.label': 'Términos',
    'layer.nouns.hint': 'Términos técnicos como depuración serie o LVGL',
    'layer.custom.label': 'Importado',
    'layer.custom.hint': 'Archivos de diccionario importados en los ajustes',
    'layer.direction.label': 'Pista de dirección',
    'layer.direction.hint': '«Próxima parada» sugerida para tu stack',
    'layer.commands.label': 'Comandos de barra',
    'layer.commands.hint': 'Comandos como /plan o /gcc',
    'layer.llm.label': 'Modelo de frase completa',
    'layer.llm.hint': 'Frase azul (consume tokens)',
    'layer.suggest.label': 'Sugerencias de turno',
    'layer.suggest.hint': 'Siguiente paso en color cálido (consume tokens)',
    'priority.title': 'Prioridad de visualización',
    'priority.host': '1. Menús / diálogos del host (menú de barra, paleta de comandos, aprobación) — máxima; el ghost se aparta',
    'priority.ime': '2. Composición IME — el ghost se oculta y Tab no se intercepta',
    'priority.empty': '3. Cuadro vacío → sugerencias de turno (cálido); con contenido → solo predicción del modelo (azul)',
    'priority.emptySub': '   Las coincidencias del diccionario ya no se muestran por separado; se pasan al modelo como restricciones de referencia',
    'priority.placeholder': '4. Placeholder — oculto mientras el ghost es visible, restaurado después',
    'fallback.label': 'Permitir cambiar automáticamente a otro modelo del mismo provider si falla',
    'fallback.noteA': 'Desactivado por defecto: solo se llama al modelo elegido; si falla, no se muestra predicción. Nunca se tocan otros canales oficiales.',
    'fallback.noteB': 'El repliegue entre providers está deshabilitado permanentemente (sin cambio automático a la facturación de la cuenta/API oficial).',
    'toggles.title': 'Interruptores',
    'toggles.enabled': 'Activar finalización fantasma',
    'toggles.model': 'Activar predicción de frase completa',
    'metrics.title': 'Tráfico',
    'metrics.requests': 'Peticiones {n}',
    'metrics.input': 'Entrada {n} tok',
    'metrics.output': 'Salida {n} tok',
    'metrics.avg': 'Media {n} ms',
    'metrics.empty': 'Aún no hay peticiones — escribe unos caracteres en el cuadro o espera un turno y aparecerán aquí',
    'metrics.kindSuggest': 'Sugerencia',
    'metrics.kindPredict': 'Predicción',
    'metrics.note': 'Solo se cuentan las llamadas al modelo de este plugin (predicción / sugerencias de turno); se conservan las últimas 50. Entrada/salida son números de tokens; la latencia es el tiempo del servidor hasta completar.',
    'dict.title': 'Resumen del diccionario',
    'dict.nouns': 'Sustantivos {n}',
    'dict.constraints': 'Restricciones {n}',
    'dict.commands': 'Comandos {n}',
    'dict.directions': 'Pista de dirección {n} dominios',
    'dict.learned': 'Aprendido {n}',
    'dict.accepted': 'Estadísticas de aceptación {n}',
    'dict.custom': 'Importado {n}',
    'dict.sourceNote': 'Fuentes: diccionario integrado (assets/builtin-dicts.json) · aprendizaje personal (mensajes enviados) · paquetes de la comunidad (package/packs/*.json) · capa de dirección (sugerencias de próxima parada)',
    'import.title': 'Diccionario externo',
    'import.failed': 'Importación fallida: no hay entradas utilizables en el archivo',
    'import.done': 'Se importaron {n} entradas; el diccionario externo tiene ahora {total}',
    'import.readError': 'No se pudo leer el archivo: {message}',
    'import.choose': 'Importar archivo de diccionario',
    'import.clear': 'Vaciar',
    'import.cleared': 'Diccionario externo vaciado',
    'import.current': 'Actualmente {n} entradas',
    'import.hint': 'Admite .txt / .md (una por línea, comentarios # permitidos), .csv (primera columna) y .json (array de cadenas / {nouns,constraints,commands} / ghost-pack). Las entradas importadas completan al mismo nivel que el diccionario integrado; usa el buscador de arriba para revisarlas por fuente.',
    'browse.title': 'Fuentes del diccionario y de las predicciones',
    'browse.search': 'Buscar entradas…',
    'browse.allSources': 'Todas las fuentes',
    'browse.matched': '{n} entradas coinciden',
    'browse.noMatch': 'No hay entradas coincidentes',
    'browse.stat': 'Mostradas {shown} / aceptadas {accepted}',
    'source.noun': 'Integrado · sustantivos',
    'source.constraint': 'Integrado · restricciones',
    'source.command': 'Integrado · comandos',
    'source.learned': 'Aprendizaje personal',
    'source.custom': 'Importado',
    'key.tab': 'Tab',
    'key.ctrlSpace': 'Ctrl + Espacio',
    'key.arrowRight': '→ (final de línea)',
    'key.ctrlEnter': 'Ctrl + Intro',
    'key.esc': 'Esc',
    'key.shiftEsc': 'Mayús + Esc',
    'frequent.title': "Términos frecuentes",
    'frequent.summary': "{terms} términos · {count} apariciones",
    'frequent.updated': "actualizado {when}",
    'frequent.syncing': "Guardando…",
    'frequent.topN': "Mostrar",
    'frequent.filter': "Filtro",
    'frequent.all': "Todos",
    'frequent.new': "Términos nuevos",
    'frequent.base': "En el diccionario base",
    'frequent.empty': "Aún no hay términos frecuentes — envía algunos mensajes y aparecerán los que repitas.",
    'frequent.baseBadge': "base",
    'frequent.newBadge': "nuevo",
    'frequent.verify': "Verificar",
    'frequent.path': "Guardado en {path}",
    'frequent.pathError': "Archivo local no disponible: {message}",
    'frequent.export': "Exportar",
    'frequent.exportJson': "JSON",
    'frequent.exportCsv': "CSV",
    'frequent.exportMd': "Markdown",
    'frequent.exportTxt': "TXT",
    'frequent.upload': "Contribuir al diccionario base",
    'frequent.uploadHelp': "Solo se comparten los términos agregados y sus recuentos, y solo después de que tú los revises y los envíes manualmente en GitHub. Nunca se incluyen mensajes, borradores, contexto ni identidad. Si lo dejas apagado, nada sale de esta máquina.",
    'frequent.uploadPreview': "Vista previa",
    'frequent.uploadCopy': "Copiar JSON",
    'frequent.uploadIssue': "Abrir incidencia en GitHub",
    'frequent.privacy': "Los términos se guardan en local; las exportaciones contienen palabras que escribiste — compártelas con cuidado.",
  }
})

/* ---- src/client/i18n.js ---- */
GC.define('i18n', function (require) {
  'use strict'

  const config = require('config')

  /** 语言包: 模块 id -> 词条表。 */
  const PACKS = {
    'zh-Hans': require('lang-zh-hans'),
    'zh-Hant': require('lang-zh-hant'),
    'en': require('lang-en'),
    'ja': require('lang-ja'),
    'ko': require('lang-ko'),
    'fr': require('lang-fr'),
    'de': require('lang-de'),
    'tr': require('lang-tr'),
    'fa': require('lang-fa'),
    'es': require('lang-es'),
  }

  /* 下拉里显示各语言的本名; 顺序 = 选择器里的顺序。 */
  const LANGUAGES = [
    { code: 'zh-Hans', label: '简体中文' },
    { code: 'zh-Hant', label: '繁體中文' },
    { code: 'en', label: 'English' },
    { code: 'ja', label: '日本語' },
    { code: 'ko', label: '한국어' },
    { code: 'fr', label: 'Français' },
    { code: 'de', label: 'Deutsch' },
    { code: 'tr', label: 'Türkçe' },
    { code: 'fa', label: 'فارسی' },
    { code: 'es', label: 'Español' },
  ]

  const RTL = new Set(['fa'])
  const CODES = new Set(Object.keys(PACKS))

  /* 浏览器语言 -> 支持的语言。zh 按简/繁分: Hant / TW / HK / MO 走繁中。 */
  function resolveLanguage(tag) {
    const t = String(tag === undefined || tag === null ? '' : tag).toLowerCase()
    if (t === '') return 'en'
    if (t.indexOf('zh') === 0) return /(hant|tw|hk|mo)/.test(t) ? 'zh-Hant' : 'zh-Hans'
    for (const code of ['ja', 'ko', 'fr', 'de', 'tr', 'fa', 'es', 'en']) {
      if (t === code || t.indexOf(code + '-') === 0) return code
    }
    return 'en'
  }

  function browserLanguage() {
    try {
      if (typeof navigator === 'undefined' || navigator === null) return ''
      if (typeof navigator.language === 'string' && navigator.language !== '') return navigator.language
      if (Array.isArray(navigator.languages) && typeof navigator.languages[0] === 'string') return navigator.languages[0]
    } catch (error) { void error }
    return ''
  }

  /* 首次运行跟随浏览器语言; 之后以存储为准。 */
  const stored = config.readLang()
  let current = typeof stored === 'string' && CODES.has(stored) ? stored : resolveLanguage(browserLanguage())

  function t(key, vars) {
    const pack = PACKS[current] ?? PACKS.en
    let text = pack[key]
    if (typeof text !== 'string') text = PACKS.en[key]
    if (typeof text !== 'string') return key
    if (vars !== undefined && vars !== null) {
      text = text.replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined ? match : String(vars[name])))
    }
    return text
  }

  function getLang() { return current }
  function setLang(code) {
    if (!CODES.has(code)) return
    current = code
    config.writeLang(code)
  }
  function isRTL() { return RTL.has(current) }
  function dir() { return isRTL() ? 'rtl' : 'ltr' }
  function languageLabel() {
    for (const lang of LANGUAGES) if (lang.code === current) return lang.label
    return current
  }

  return { t, getLang, setLang, isRTL, dir, languageLabel, resolveLanguage, LANGUAGES }
})

/* ---- src/client/frequent.js ---- */
GC.define('frequent', function (require) {
  'use strict'
  const { API_BASE, NS } = require('constants')

  /* A candidate joins the document after it has been seen this many times. */
  const MIN_COUNT = 5
  const MAX_TERMS = 2000
  const SAVE_DEBOUNCE_MS = 1200
  const MAX_CANDIDATES_PER_MESSAGE = 120
  const MAX_MESSAGE_CHARS = 2000

  /* Greetings, acknowledgements and onomatopoeia are never "professional terms". */
  const NOISE = new Set([
    '你好', '您好', '大家好', '在吗', '在么', '谢谢', '多谢', '感谢', '辛苦了', '早上好', '下午好', '晚上好', '晚安', '再见', '拜拜',
    '好的', '好', '行', '可以', '收到', '明白', '了解', '没问题', '没事', '不客气', '辛苦了',
    '嗯', '哦', '啊', '呀', '哈', '嘿', '呵', '嘻嘻', '嘿嘿', '哈哈', '哈哈哈', '233', '666', '888',
    'ok', 'okay', 'hi', 'hello', 'hey', 'thanks', 'thankyou', 'goodmorning', 'goodnight', 'bye', 'lol',
  ])
  const ONOMATOPOEIA = /^[哈嘿嘻呵嗯哦啊呀哇呜嗷嘤唔]+$/
  const FILLER = /^(这个|那个|然后|所以|因为|但是|如果|就是|还是|现在|已经|没有|一个|什么|怎么|我们|你们|他们|自己)+$/

  /* Engineering / architecture vocabulary used together with the built-in
     dictionary to keep the personal document professional rather than chit-chat. */
  const LEXICON = [
    '串口', '并口', '总线', '协议', '驱动', '固件', '烧录', '寄存器', '中断', '时钟', '电源', '通信',
    '网络', '数据库', '缓存', '线程', '进程', '内存', '日志', '监控', '报警', '容器', '集群', '部署',
    '编译', '构建', '依赖', '版本', '分支', '提交', '测试', '调试', '接口', '架构', '模块', '服务',
    'uart', 'i2c', 'spi', 'can', 'rtos', 'dma', 'gpio', 'adc', 'pwm', 'usb', 'tcp', 'udp', 'http',
    'mqtt', 'modbus', 'rs485', 'lvgl', 'freertos', 'stm32', 'esp32', 'rust', 'docker', 'kubernetes',
    'ci', 'cd', 'git', 'api', 'sdk', 'json', 'yaml', 'sql', 'linux', 'windows',
  ]

  let doc = { version: 1, updatedAt: null, terms: [] }
  let ready = false
  let path = null
  let error = null
  let saving = false
  let saveTimer = 0
  let initialized = false
  let queued = []
  let listeners = []

  function keyOf(text) {
    try {
      return String(text).normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
    } catch (error) {
      void error
      return String(text).toLowerCase().replace(/\s+/g, '')
    }
  }
  function cleanText(text) {
    return String(text).normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim()
  }
  function baseSetOf(dicts) {
    const set = new Set()
    if (dicts === null || typeof dicts !== 'object') return set
    const addList = (list) => {
      if (!Array.isArray(list)) return
      for (const item of list) {
        const text = typeof item === 'string' ? item : (item !== null && typeof item === 'object' && typeof item.text === 'string' ? item.text : '')
        if (text !== '') set.add(keyOf(text))
      }
    }
    addList(dicts.nouns)
    addList(dicts.constraints)
    addList(dicts.commands)
    if (dicts.directions !== null && typeof dicts.directions === 'object' && Array.isArray(dicts.directions.domains)) {
      for (const domain of dicts.directions.domains) {
        if (domain !== null && typeof domain === 'object' && typeof domain.name === 'string') set.add(keyOf(domain.name))
      }
    }
    return set
  }
  function hasBase(key, bases) {
    if (bases === null || bases === undefined) return false
    for (const base of bases) {
      if (base.length >= 2 && key.indexOf(base) !== -1) return true
    }
    return false
  }
  function hasLexicon(key) {
    for (const word of LEXICON) if (key.indexOf(word) !== -1) return true
    return false
  }
  function isProfessional(key, bases) {
    return hasBase(key, bases) || hasLexicon(key) || /(调[试优]|驱动|协议|接口|配置|编译|烧录|部署|架构|模块|线程|缓存|内存|日志|固件|总线|串口|寄存器|中断|时钟|电源|通信|网络|数据库|服务|版本|分支|提交|依赖|构建|容器|集群|监控|报警)/.test(key)
  }
  function isNoise(key) {
    if (NOISE.has(key)) return true
    if (ONOMATOPOEIA.test(key)) return true
    if (FILLER.test(key)) return true
    if (key.length < 2 || key.length > 40) return true
    if (!/[\u3400-\u4dbf\u4e00-\u9fff]/.test(key) && !/[a-z]{2,}/.test(key)) return true
    if (/^[0-9]+$/.test(key)) return true
    return false
  }

  /* Candidate windows around CJK dictionary/lexicon hits; this keeps the
     n-gram explosion out and only proposes phrases that already look
     professional. Latin-only phrases are ignored in v1. */
  function extractCandidates(message, bases) {
    const text = String(message === undefined || message === null ? '' : message).slice(0, MAX_MESSAGE_CHARS)
    const lower = text.toLowerCase()
    const out = new Map()
    const add = (raw) => {
      const display = cleanText(raw)
      const key = keyOf(display)
      if (display === '' || out.has(key)) return
      if (!/[\u3400-\u4dbf\u4e00-\u9fff]/.test(display)) return
      if (isNoise(key)) return
      if (!isProfessional(key, bases)) return
      out.set(key, display)
    }
    const seeds = []
    const collect = (word) => {
      if (word.length < 2 || !/[\u3400-\u4dbf\u4e00-\u9fff]/.test(word)) return
      let from = 0
      while (seeds.length < 200) {
        const at = lower.indexOf(word, from)
        if (at === -1) break
        seeds.push({ at, length: word.length })
        from = at + 1
      }
    }
    if (bases !== null && bases !== undefined) for (const base of bases) collect(base)
    for (const word of LEXICON) collect(word)
    for (const seed of seeds) {
      const startMin = Math.max(0, seed.at - 3)
      const endMax = Math.min(text.length, seed.at + seed.length + 6)
      for (let start = startMin; start <= seed.at; start += 1) {
        for (let end = seed.at + seed.length; end <= Math.min(endMax, start + 24); end += 1) {
          add(text.slice(start, end))
          if (out.size >= MAX_CANDIDATES_PER_MESSAGE) break
        }
        if (out.size >= MAX_CANDIDATES_PER_MESSAGE) break
      }
      if (out.size >= MAX_CANDIDATES_PER_MESSAGE) break
    }
    return [...out.entries()].map(([key, display]) => ({ key, text: display }))
  }

  function levenshtein(a, b) {
    if (a === b) return 0
    const m = a.length
    const n = b.length
    if (m === 0) return n
    if (n === 0) return m
    let prev = new Array(n + 1)
    for (let j = 0; j <= n; j += 1) prev[j] = j
    for (let i = 1; i <= m; i += 1) {
      const row = [i]
      for (let j = 1; j <= n; j += 1) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      }
      prev = row
    }
    return prev[n]
  }
  function similar(a, b) {
    if (a === b) return true
    if (a.length < 2 || b.length < 2) return false
    const short = a.length <= b.length ? a : b
    const long = a.length <= b.length ? b : a
    if (short.length >= 3 && long.indexOf(short) !== -1 && long.length - short.length <= 6) return true
    if (short.length >= 3 && long.length - short.length <= 3 && levenshtein(a, b) <= (short.length <= 8 ? 2 : 3)) return true
    return false
  }

  function ensureDocShape(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { version: 1, updatedAt: null, terms: [] }
    const terms = Array.isArray(value.terms) ? value.terms.filter((item) => item !== null && typeof item === 'object' && typeof item.text === 'string' && item.text.trim() !== '' && Number(item.count) > 0).map((item) => ({
      id: typeof item.id === 'string' && item.id !== '' ? item.id : keyOf(item.text),
      text: String(item.text).slice(0, 80),
      count: Math.max(1, Math.floor(Number(item.count))),
      first: Number.isFinite(item.first) ? item.first : Date.now(),
      last: Number.isFinite(item.last) ? item.last : Date.now(),
      base: item.base === true,
      variants: Array.isArray(item.variants) ? item.variants.filter((v) => v !== null && typeof v === 'object' && typeof v.text === 'string' && Number(v.count) > 0).map((v) => ({ text: String(v.text).slice(0, 80), count: Math.max(1, Math.floor(Number(v.count))), last: Number.isFinite(v.last) ? v.last : null })).slice(0, 20) : [],
    })) : []
    return { version: 1, updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : null, terms }
  }
  function capDoc(value) {
    if (value.terms.length <= MAX_TERMS) return value
    value.terms.sort((a, b) => b.count - a.count || (b.last || 0) - (a.last || 0))
    value.terms = value.terms.slice(0, MAX_TERMS)
    return value
  }

  function mergeCandidate(next, key, display, now, bases) {
    let target = null
    for (const term of next.terms) {
      if (similar(term.id, key) || term.variants.some((variant) => similar(keyOf(variant.text), key))) { target = term; break }
    }
    if (target === null) {
      const term = {
        id: key,
        text: display,
        count: 1,
        first: now,
        last: now,
        base: false,
        variants: [{ text: display, count: 1, last: now }],
      }
      term.base = bases !== null && bases !== undefined && bases.has(key)
      next.terms.push(term)
      return
    }
    target.count += 1
    target.last = now
    const variant = target.variants.find((item) => keyOf(item.text) === key || similar(keyOf(item.text), key))
    if (variant === undefined) target.variants.push({ text: display, count: 1, last: now })
    else { variant.count += 1; variant.last = now }
    target.variants.sort((a, b) => b.count - a.count || (b.last || 0) - (a.last || 0))
    if (target.variants.length > 20) target.variants = target.variants.slice(0, 20)
    target.text = target.variants[0].text
    target.base = bases !== null && bases !== undefined && bases.has(keyOf(target.text))
    return
  }

  function observeMessage(message, dicts) {
    const bases = baseSetOf(dicts)
    if (!ready) { if (queued.length < 20) queued.push({ message, dicts }); return }
    ingest(message, bases)
  }
  function ingest(message, bases) {
    const now = Date.now()
    const candidates = extractCandidates(message, bases)
    if (candidates.length === 0) return
    /* One message counts once per canonical phrase: collapse similar windows
       first (keep the longest surface form), then bump each group. */
    const collapsed = []
    for (const candidate of candidates) {
      const existing = collapsed.find((item) => similar(item.key, candidate.key))
      if (existing === undefined) collapsed.push(candidate)
      else if (candidate.text.length > existing.text.length) { existing.key = candidate.key; existing.text = candidate.text }
    }
    const next = ensureDocShape(doc)
    for (const candidate of collapsed) mergeCandidate(next, candidate.key, candidate.text, now, bases)
    doc = capDoc(next)
    doc.updatedAt = now
    notify()
    scheduleSave()
  }

  function promotedFrom(value, bases) {
    return ensureDocShape(value).terms
      .filter((term) => term.count >= MIN_COUNT)
      .map((term) => ({
        ...term,
        base: term.base === true || (bases !== null && bases !== undefined && bases.has(keyOf(term.text))),
      }))
      .sort((a, b) => b.count - a.count || (b.last || 0) - (a.last || 0))
  }
  function promotedTerms(baseOverride) { return promotedFrom(doc, baseOverride) }

  function summarizeDoc(value, options) {
    const opts = options !== null && typeof options === 'object' ? options : {}
    const topN = Number.isFinite(opts.topN) ? Math.max(1, Math.floor(opts.topN)) : 20
    const filter = opts.filter === 'new' || opts.filter === 'base' ? opts.filter : 'all'
    const bases = opts.bases === null || opts.bases === undefined ? null : opts.bases
    const all = promotedFrom(value, bases)
    const filtered = all.filter((term) => filter === 'all' || (filter === 'new' ? term.base !== true : term.base === true))
    return {
      terms: filtered.slice(0, topN),
      stats: {
        terms: all.length,
        count: all.reduce((sum, term) => sum + term.count, 0),
        base: all.filter((term) => term.base === true).length,
        fresh: all.filter((term) => term.base !== true).length,
        updatedAt: ensureDocShape(value).updatedAt,
      },
    }
  }
  function summarize(options) { return summarizeDoc(doc, options) }

  function isoOrDash(value) {
    if (!Number.isFinite(value)) return '—'
    try { return new Date(value).toISOString().slice(0, 10) } catch (error) { void error; return '—' }
  }
  function csvCell(value) {
    const text = String(value)
    return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
  }
  function formatDoc(value, format) {
    const terms = promotedFrom(value, null)
    if (format === 'csv') {
      const lines = ['text,count,last,base']
      for (const term of terms) lines.push([csvCell(term.text), term.count, csvCell(isoOrDash(term.last)), term.base === true ? '1' : '0'].join(','))
      return { filename: filename('csv'), mime: 'text/csv;charset=utf-8', content: '\uFEFF' + lines.join('\r\n') + '\r\n' }
    }
    if (format === 'md') {
      const lines = ['| Term | Count | Last used | Source |', '|---|---|---|---|']
      for (const term of terms) lines.push('| ' + term.text.replaceAll('|', '\\|') + ' | ' + term.count + ' | ' + isoOrDash(term.last) + ' | ' + (term.base ? 'base' : 'new') + ' |')
      return { filename: filename('md'), mime: 'text/markdown;charset=utf-8', content: lines.join('\n') + '\n' }
    }
    if (format === 'txt') {
      return { filename: filename('txt'), mime: 'text/plain;charset=utf-8', content: terms.map((term) => term.text + '\t' + term.count).join('\n') + '\n' }
    }
    const payload = {
      schemaVersion: 1,
      generator: NS,
      exportedAt: new Date().toISOString(),
      totalTerms: terms.length,
      totalCount: terms.reduce((sum, term) => sum + term.count, 0),
      terms: terms.map((term) => ({ text: term.text, count: term.count, last: term.last, base: term.base === true, variants: term.variants.map((variant) => ({ text: variant.text, count: variant.count })) })),
    }
    return { filename: filename('json'), mime: 'application/json;charset=utf-8', content: JSON.stringify(payload, null, 2) + '\n' }
  }
  function exportAs(format) { return formatDoc(doc, format) }
  function filename(extension) {
    const date = new Date().toISOString().slice(0, 10)
    return 'super-vibe-bot-frequent-' + date + '.' + extension
  }

  function contributionDoc(value, topN) {
    const terms = promotedFrom(value, null).filter((term) => term.base !== true).slice(0, Number.isFinite(topN) ? Math.max(1, Math.floor(topN)) : 100)
    const payload = {
      schemaVersion: 1,
      kind: 'personal-frequent',
      generator: NS,
      generatedAt: new Date().toISOString(),
      terms: terms.map((term) => ({ text: term.text, count: term.count })),
    }
    const title = encodeURIComponent('[frequent] personal high-frequency terms (' + String(terms.length) + ')')
    const body = encodeURIComponent('Only aggregated terms and counts are included — no messages, drafts, context or identity.\n\n```json\n' + JSON.stringify(payload, null, 2) + '\n```\n')
    return { terms, payload, issueUrl: 'https://github.com/cyc-uxt/super-vibe-bot/issues/new?title=' + title + '&body=' + body }
  }
  function searchUrl(term) {
    return 'https://www.bing.com/search?q=' + encodeURIComponent(String(term))
  }

  function notify() { for (const listener of listeners) { try { listener() } catch (error) { void error } } }
  function subscribe(listener) { if (typeof listener === 'function') listeners.push(listener); return () => { listeners = listeners.filter((item) => item !== listener) } }
  function getState() { return { ready, path, error, saving, doc, updatedAt: doc.updatedAt } }

  function scheduleSave() {
    if (saveTimer !== 0) return
    saveTimer = setTimeout(() => { saveTimer = 0; void saveNow() }, SAVE_DEBOUNCE_MS)
  }
  async function saveNow() {
    if (saving) return false
    saving = true
    notify()
    try {
      const response = await fetch(API_BASE + '/frequent', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ doc }),
      })
      const body = await response.json()
      if (body !== null && body.ok === true && body.data !== null && typeof body.data === 'object') {
        if (typeof body.data.path === 'string') path = body.data.path
        if (body.data.doc !== undefined) doc = ensureDocShape(body.data.doc)
        error = null
      } else {
        error = body !== null && body.error !== null && typeof body.error === 'object' && typeof body.error.message === 'string' ? body.error.message : 'save failed'
      }
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure)
    } finally {
      saving = false
      notify()
    }
    return error === null
  }
  async function init() {
    if (initialized) return
    initialized = true
    try {
      const response = await fetch(API_BASE + '/frequent')
      const body = await response.json()
      if (body !== null && body.ok === true && body.data !== null && typeof body.data === 'object') {
        doc = ensureDocShape(body.data.doc)
        path = typeof body.data.path === 'string' ? body.data.path : null
        error = typeof body.data.error === 'string' ? body.data.error : null
      } else {
        error = 'frequent endpoint unavailable'
      }
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure)
    }
    ready = true
    const pending = queued
    queued = []
    for (const item of pending) ingest(item.message, baseSetOf(item.dicts))
    notify()
  }

  function contribution(topN) { return contributionDoc(doc, topN) }

  return {
    MIN_COUNT, MAX_TERMS, SAVE_DEBOUNCE_MS,
    init, observeMessage, summarize, exportAs, contribution, searchUrl, getState, subscribe,
    keyOf, cleanText, extractCandidates, similar, ensureDocShape, baseSetOf, isNoise, isProfessional,
    summarizeDoc, formatDoc, contributionDoc, promotedFrom, mergeCandidate,
  }
})

/* ---- src/client/frequent-card.js ---- */
GC.define('frequent-card', function (require) {
  'use strict'
  const React = require('react')
  const E = React.createElement
  const i18n = require('i18n')
  const frequent = require('frequent')
  const config = require('config')
  const dictionary = require('dictionary')
  const { NS } = require('constants')
  const t = i18n.t

  const rowStyle = { display: 'flex', alignItems: 'center', gap: '10px', padding: '4px 0', borderBottom: '1px solid var(--dsw-alias-border-l2)' }
  const muted = { color: 'var(--dsw-alias-label-tertiary)', fontSize: '12px' }
  const badge = { display: 'inline-block', padding: '1px 6px', borderRadius: '4px', fontSize: '11px', background: 'var(--dsw-alias-bg-module-platform)' }
  const selectStyle = { padding: '2px 6px', borderRadius: '4px', background: 'var(--dsw-alias-bg-module-platform)', color: 'var(--dsw-alias-label-primary)', border: '1px solid var(--dsw-alias-border-l2)' }
  const buttonStyle = { ...selectStyle, cursor: 'pointer' }

  function download(result) {
    try {
      const blob = new Blob([result.content], { type: result.mime })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = result.filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => { try { URL.revokeObjectURL(url) } catch (error) { void error } }, 2000)
    } catch (error) { void error }
  }

  function FrequentSection() {
    const [, setTick] = React.useState(0)
    const [topN, setTopN] = React.useState(20)
    const [filter, setFilter] = React.useState('all')
    const [uploadOn, setUploadOn] = React.useState(config.readFrequentUpload())
    const [preview, setPreview] = React.useState('')

    React.useEffect(() => {
      frequent.init()
      const off = frequent.subscribe(() => setTick((value) => value + 1))
      return off
    }, [])

    const state = frequent.getState()
    const dicts = dictionary.getBuiltinDicts()
    const bases = frequent.baseSetOf(dicts)
    const summary = frequent.summarize({ topN, filter, bases })
    const stats = summary.stats
    const updated = stats.updatedAt === null ? '' : new Date(stats.updatedAt).toISOString().slice(0, 16).replace('T', ' ')

    function exportFormat(format) {
      download(frequent.exportAs(format))
    }

    const contribution = uploadOn ? frequent.contribution(100) : { terms: [], payload: null, issueUrl: '' }

    return E('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
      E('div', { style: { ...muted, display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        E('span', { style: badge }, t('frequent.summary', { terms: stats.terms, count: stats.count })),
        updated === '' ? null : E('span', null, t('frequent.updated', { when: updated })),
        state.saving ? E('span', null, t('frequent.syncing')) : null,
      ),

      E('div', { style: { ...muted, display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginTop: '4px' } },
        E('span', null, t('frequent.topN')),
        E('select', { style: selectStyle, value: String(topN), onChange: (ev) => setTopN(Number(ev.target.value)) },
          [20, 50, 100].map((n) => E('option', { key: String(n), value: String(n) }, String(n)))),
        E('span', null, t('frequent.filter')),
        E('select', { style: selectStyle, value: filter, onChange: (ev) => setFilter(ev.target.value) },
          E('option', { value: 'all' }, t('frequent.all')),
          E('option', { value: 'new' }, t('frequent.new')),
          E('option', { value: 'base' }, t('frequent.base')),
        ),
      ),

      summary.terms.length === 0
        ? E('div', { style: { ...muted, marginTop: '4px' } }, t('frequent.empty'))
        : E('div', { style: { maxHeight: '260px', overflowY: 'auto', marginTop: '6px' } },
          summary.terms.map((term, index) => E('div', { key: term.id, style: rowStyle },
            E('span', { style: { ...badge, minWidth: '28px', textAlign: 'center' } }, String(index + 1)),
            E('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: term.text }, term.text),
            E('span', { style: badge }, t(term.base ? 'frequent.baseBadge' : 'frequent.newBadge')),
            E('span', { style: { width: '52px', textAlign: 'end' } }, String(term.count)),
            E('span', { style: { ...muted, width: '90px', textAlign: 'end' } }, term.last === null || term.last === undefined ? '—' : new Date(term.last).toISOString().slice(0, 10)),
            E('a', { href: frequent.searchUrl(term.text), target: '_blank', rel: 'noreferrer', style: { ...buttonStyle, textDecoration: 'none' } }, t('frequent.verify')),
          )),
        ),

      E('div', { style: { ...muted, marginTop: '6px', wordBreak: 'break-all' } },
        state.error === null
          ? t('frequent.path', { path: state.path === null ? '—' : state.path })
          : t('frequent.pathError', { message: state.error }),
      ),

      E('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' } },
        E('span', { style: muted }, t('frequent.export')),
        E('button', { type: 'button', style: buttonStyle, onClick: () => exportFormat('json') }, t('frequent.exportJson')),
        E('button', { type: 'button', style: buttonStyle, onClick: () => exportFormat('csv') }, t('frequent.exportCsv')),
        E('button', { type: 'button', style: buttonStyle, onClick: () => exportFormat('md') }, t('frequent.exportMd')),
        E('button', { type: 'button', style: buttonStyle, onClick: () => exportFormat('txt') }, t('frequent.exportTxt')),
      ),

      E('div', { style: { ...rowStyle, marginTop: '8px', gap: '8px', flexWrap: 'wrap' } },
        E('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
          E('input', {
            type: 'checkbox',
            checked: uploadOn,
            onChange: (ev) => { const on = ev.target.checked; setUploadOn(on); config.writeFrequentUpload(on); if (!on) setPreview('') },
          }),
          t('frequent.upload'),
        ),
        E('span', { title: t('frequent.uploadHelp'), style: { ...badge, cursor: 'help', borderRadius: '50%', width: '16px', textAlign: 'center' } }, '?'),
      ),
      uploadOn
        ? E('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
          E('button', {
            type: 'button',
            style: buttonStyle,
            onClick: () => setPreview(JSON.stringify(contribution.payload, null, 2)),
          }, t('frequent.uploadPreview')),
          E('button', {
            type: 'button',
            style: buttonStyle,
            onClick: async () => {
              try { await navigator.clipboard.writeText(JSON.stringify(contribution.payload, null, 2)) } catch (error) { void error }
            },
          }, t('frequent.uploadCopy')),
          E('a', {
            href: contribution.issueUrl,
            target: '_blank',
            rel: 'noreferrer',
            style: { ...buttonStyle, textDecoration: 'none' },
          }, t('frequent.uploadIssue')),
        )
        : null,
      uploadOn && preview !== ''
        ? E('textarea', { readOnly: true, value: preview, style: { width: '100%', minHeight: '120px', marginTop: '4px', fontFamily: 'monospace', fontSize: '11px', background: 'var(--dsw-alias-bg-module-platform)', color: 'var(--dsw-alias-label-primary)', border: '1px solid var(--dsw-alias-border-l2)' } })
        : null,
      E('div', { style: { ...muted, marginTop: '4px' } }, t('frequent.privacy')),
    )
  }

  return { FrequentSection }
})

/* ---- src/client/bridge.js ---- */
GC.define("bridge", function (require) {
  'use strict'
  const { NS } = require('constants')
  const runtime = require('runtime')
  const dictionary = require('dictionary')
  const stores = require('stores')
  const { harvestTranscriptFrom } = require('context')
  const { diagState, suggestDiag, refs } = runtime
/* ---- 个人词包导出/导入 (数据飞轮的个人层/社区层最小通道) ----
   控制台入口: window.__superVibeBot.exportPack() 下载 ghost-pack.json;
   importPack(fileOrJson) 合并 popularity/learned(计数取 max, 去重)。
   共享完整词库请把 pack 文件放进插件包的 packs/ 目录(服务端自动加载)。 */

function exportPack() {
  try {
    const pack = {
      schemaVersion: 1,
      generator: NS,
      exportedAt: new Date().toISOString(),
      dicts: dictionary.getBuiltinDicts(),
      popularity: stores.acceptedMap(),
      learned: stores.learnedMap(),
    }
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'ghost-pack.json'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => { try { URL.revokeObjectURL(url) } catch (error) { void error } }, 2000)
    return true
  } catch (error) {
    void error
    return false
  }
}

async function importPack(source) {
  try {
    const text = typeof source === 'string' ? source : (source !== undefined && source !== null && typeof source.text === 'function' ? await source.text() : '')
    const pack = JSON.parse(text)
    if (pack === null || typeof pack !== 'object' || Array.isArray(pack)) return false
    stores.mergePopularity(pack.popularity)
    stores.mergeLearned(pack.learned)
    window.dispatchEvent(new Event(NS + ':dicts'))
    return true
  } catch (error) {
    void error
    return false
  }
}

/* 热更新会让本模块被再次执行: 必须允许重复定义,
   否则 configurable:false 的第二次 defineProperty 会抛 TypeError,
   整个 factory 失败、插件不挂载(表现: 什么都不显示, 服务端零请求)。 */
const bridgeDescriptor = {
  configurable: true,
  get: () => ({
    exportPack,
    importPack,
    version: NS,
    diag: () => Object.assign({}, diagState, { harvest: harvestTranscriptFrom(typeof document === 'undefined' ? null : document) }),
    /* 手动触发一次建议(排查用): 会打印请求/返回日志 */
    suggestNow: () => {
      if (typeof refs.suggestManual !== 'function') return 'not-mounted'
      try { refs.suggestManual(); return true } catch (error) { return String(error) }
    },
    suggestDiag: () => Object.assign({}, suggestDiag),
    /* 运行时快照: 复现问题后调用它, 把结果发出来即可定位 */
    dump: () => (typeof refs.dumpState === 'function' ? refs.dumpState() : 'not-mounted'),
  }),
}
try {
  Object.defineProperty(window, '__superVibeBot', bridgeDescriptor)
} catch (error) {
  void error
}

  return { exportPack, importPack }
})

/* ---- src/client/preferences-text.js ---- */
GC.define('preferences-text', function () {
  'use strict'
  const names = 'title inline bar both note check checking current error install installing cancel release manualRestart manual restart failed'.split(' ')
  const languages = {
    'zh-Hans': [
      '候选显示','仅下方虚影','仅上方预览','上下都显示','仅显示虚影时，上方只保留序号和快捷键。',
      '检查更新','正在检查…','已是最新版本。','检查失败，请稍后重试。','确认更新','正在校验并更新…','暂不更新','查看版本和下载',
      '确认后将备份并替换 DSH 插件文件，保留个人词库和设置。完成后需重启 DSH。','请在发布页下载并手动更新。','更新已安装，请重启 DSH。','更新未完成，请重新检查或手动下载。'
    ],
    'zh-Hant': [
      '候選顯示','僅下方虛影','僅上方預覽','上下都顯示','僅顯示虛影時，上方只保留序號和快捷鍵。',
      '檢查更新','正在檢查…','已是最新版本。','檢查失敗，請稍後重試。','確認更新','正在驗證並更新…','暫不更新','查看版本和下載',
      '確認後備份並替換外掛，保留個人詞庫和設定。完成後請重啟 DSH。','請到發佈頁下載並手動更新。','更新已安裝，請重啟 DSH。','更新未完成，請重試或手動下載。'
    ],
    en: [
      'Suggestions','Inline only','Preview above','Both','Inline mode keeps the counter and shortcuts above the input.',
      'Check for updates','Checking…','Up to date.','Check failed. Try again later.','Confirm update','Verifying and installing…','Not now','Release notes and download',
      'Backs up and replaces DSH plugin files. Personal dictionaries and settings are kept. Restart DSH afterwards.','Download and update manually from the release page.','Update installed. Restart DSH.','Update incomplete. Retry or download manually.'
    ],
    ja: ['候補','入力欄のみ','上部のみ','両方','入力欄のみでも上部に番号とキーを表示します。','更新を確認','確認中…','最新版です。','確認できません。','更新する','更新中…','後で','リリースとダウンロード','バックアップして更新します。辞書と設定は保持されます。更新後は DSH を再起動してください。','リリースから手動で更新してください。','更新済み。DSH を再起動してください。','更新できません。再試行してください。'],
    ko: ['추천 표시','입력란만','상단만','둘 다','입력란 모드에서도 상단에 번호와 단축키를 표시합니다.','업데이트 확인','확인 중…','최신 버전입니다.','확인 실패','업데이트 설치','업데이트 중…','나중에','릴리스 및 다운로드','백업 후 업데이트합니다. 사전과 설정을 유지합니다. DSH를 다시 시작하세요.','릴리스에서 직접 업데이트하세요.','업데이트 완료. DSH를 다시 시작하세요.','업데이트 실패. 다시 시도하세요.'],
    de: ['Vorschläge','Im Text','Oben','Beides','Nummer und Tasten bleiben oben sichtbar.','Nach Updates suchen','Suche…','Aktuell.','Prüfung fehlgeschlagen.','Update bestätigen','Installation…','Später','Release und Download','Sicherung vor dem Update. Wörterbuch und Einstellungen bleiben erhalten. Danach DSH neu starten.','Manuell über die Release-Seite aktualisieren.','Installiert. DSH neu starten.','Update fehlgeschlagen. Erneut versuchen.'],
    fr: ['Suggestions','Dans le texte','En haut','Les deux','Le numéro et les raccourcis restent en haut.','Vérifier les mises à jour','Vérification…','À jour.','Vérification impossible.','Confirmer la mise à jour','Installation…','Plus tard','Version et téléchargement','Sauvegarde avant installation. Dictionnaire et réglages conservés. Redémarrez DSH ensuite.','Mise à jour manuelle depuis la page de publication.','Installation terminée. Redémarrez DSH.','Échec de la mise à jour. Réessayez.'],
    es: ['Sugerencias','En el texto','Arriba','Ambas','El número y los atajos siguen arriba.','Buscar actualizaciones','Buscando…','Al día.','Error al comprobar.','Confirmar actualización','Instalando…','Ahora no','Versión y descarga','Se crea una copia de seguridad y se conservan el diccionario y los ajustes. Reinicia DSH después.','Descarga e instala desde la página de la versión.','Instalado. Reinicia DSH.','No se pudo actualizar. Vuelve a intentarlo.'],
    tr: ['Öneriler','Satır içi','Üstte','İkisi de','Sıra ve kısayollar üstte kalır.','Güncellemeleri denetle','Denetleniyor…','Güncel.','Denetim başarısız.','Güncellemeyi onayla','Yükleniyor…','Şimdi değil','Sürüm ve indirme','Yedek alınır. Sözlük ve ayarlar korunur. Ardından DSH uygulamasını yeniden başlatın.','Sürüm sayfasından elle güncelleyin.','Yüklendi. DSH uygulamasını yeniden başlatın.','Güncellenemedi. Yeniden deneyin.'],
    fa: ['پیشنهادها','داخل متن','بالا','هر دو','شماره و میانبرها در بالا می‌مانند.','بررسی به‌روزرسانی','در حال بررسی…','به‌روز است.','بررسی ناموفق بود.','تأیید به‌روزرسانی','در حال نصب…','بعداً','نسخه و دانلود','پشتیبان تهیه می‌شود و واژه‌نامه و تنظیمات حفظ می‌شوند. سپس DSH را دوباره اجرا کنید.','از صفحه انتشار دستی نصب کنید.','نصب شد. DSH را دوباره اجرا کنید.','نصب انجام نشد. دوباره تلاش کنید.']
  }
  function labels(code) {
    const text = Object.fromEntries(names.map((key,i)=>[key,languages[code]?.[i] || languages.en[i]]))
    const reasons = {
      quota:'GitHub 查询次数已达上限，请稍后再试。',
      timeout:'连接 GitHub 超时，请检查网络后再试。',
      release:'未能读取稳定版本，请查看发布页。',
      network:'无法连接 GitHub，请检查网络或代理设置。',
      origin:'DSH 未允许检查更新，请从本机 DSH 窗口重试。',
      service:'更新服务未就绪，请完全退出并重新打开 DSH。'
    }
    text.reason = key => code==='zh-Hans' ? reasons[key] || reasons.service :
      text.error+' ('+(Object.hasOwn(reasons,key)?key:'service')+')'
    return text
  }
  return { labels }
})

/* ---- src/client/preferences.js ---- */
GC.define('preferences', function (require) {
  'use strict'
  const React = require('react')
  const E = React.createElement
  const config = require('config')
  const { getLang } = require('i18n')
  const { API_BASE, VERSION } = require('constants')
  const { labels } = require('preferences-text')
  const modes = ['inline', 'bar', 'both']

  async function updateRequest(action, payload = {}) {
    const query = action==='check'
    const response = await fetch(API_BASE + '/update/' + action, {
      method: query?'GET':'POST',cache:'no-store',mode:'same-origin',
      headers: {'x-svb-update':'settings',...(query?{}:{'content-type':'application/json'})},
      signal:AbortSignal.timeout(query?18000:300000),
      ...(query?{}:{body:JSON.stringify(payload)}),
    })
    const result = await response.json().catch(()=>null)
    if (!response.ok || !result?.ok || !result.data) {
      throw Error(result?.code || (response.status===403?'origin':'service'))
    }
    return result.data
  }

  // An older DSH host may keep its previous routes until the next restart.
  // This read-only fallback never supplies a download ticket.
  async function checkRelease() {
    try { return await updateRequest('check') } catch (error) {
      if (['quota','timeout','network','release'].includes(error.message)) throw error
      try {
        const r = await fetch('https://api.github.com/repos/cyc-uxt/super-vibe-bot/releases/latest',
          {credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(7500)})
        if (!r.ok) throw error
        const data = await r.json()
        if (data.draft || data.prerelease || !/^v(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(data.tag_name)) throw error
        const latest = data.tag_name.slice(1)
        const diff = latest.split('.').map((n,i)=>Number(n)-Number(VERSION.split('.')[i])).find(n=>n!==0)
        return {current:VERSION,latest,available:diff>0,url:'https://github.com/cyc-uxt/super-vibe-bot/releases/tag/v'+latest}
      } catch { throw error }
    }
  }

  function Preferences() {
    const [mode, changeMode] = React.useState(config.displayMode)
    const [state, setState] = React.useState({phase:'idle'})
    const l = labels(getLang())
    const phase = state.phase
    const busy = phase === 'checking' || phase === 'installing'
    const button = {border:'1px solid var(--dsw-alias-border-l2,#8885)',borderRadius:7,
      color:'inherit',background:'transparent',padding:'5px 10px',fontSize:12,cursor:'pointer'}
    const row = {display:'flex', flexWrap:'wrap', gap:8, alignItems:'center'}
    const action = (text, onClick, props={}) => E('button',{type:'button',style:button,onClick,...props},text)
    const check = async () => {
      setState({phase:'checking'})
      try {
        const result = await checkRelease()
        setState({...result,phase:result.available?'available':result.current===VERSION?'current':'restart'})
      } catch (error) {
        const code = error.name==='TimeoutError'?'timeout':error.message
        setState({phase:'error',code})
      }
    }
    const install = async () => {
      setState({...state,phase:'installing'})
      try {
        await updateRequest('install', {ticket:state.ticket, version:state.latest})
        setState({phase:'restart'})
      } catch { setState({...state,phase:'failed'}) }
    }
    return E('section', {'data-svb-preferences':'',style:{display:'grid',minWidth:0,gap:10,fontSize:13}},
      E('div',{style:row},
        E('strong',{style:{fontSize:15}}, 'Super Vibe Bot'),
        E('span',{style:{opacity:.7}},'v'+VERSION),
        action(phase==='checking'?l.checking:l.check,check,{disabled:busy || phase==='restart','data-svb-check':''})),
      phase!=='idle' && phase!=='checking' && E('div',{role:'status',style:{...row,lineHeight:1.6}},
        phase==='available' && E('strong', {dir:'ltr'},'v'+state.current+' → v'+state.latest),
        phase==='available' && state.ticket && action(l.install,install,{'data-svb-install':''}),
        phase==='available' && action(l.cancel,()=>setState({phase:'idle'})),
        phase==='current' && state.latest!==state.current
          ? E('span',null,getLang()==='zh-Hans'?'本地版本高于 GitHub 稳定版 v'+state.latest+'，无需更新。':'v'+state.current+' > GitHub v'+state.latest)
          : phase!=='available' && E('span',null,phase==='error'?l.reason(state.code):l[phase]),
        (phase==='available' || phase==='failed' || phase==='error') &&
          E('a',{href:state.url || 'https://github.com/cyc-uxt/super-vibe-bot/releases/latest',target:'_blank',rel:'noopener noreferrer'},l.release),
        phase==='available' && E('small',{style:{width:'100%',opacity:.8}},state.ticket?l.manualRestart:l.manual)),
      E('div',{style:{...row,marginTop:5},role:'group','aria-label':l.title},
        E('strong',null,l.title),
        ...modes.map(value=>action(l[value],()=>{
          config.setDisplayMode(value)
          changeMode(value)
        },{key:value,'data-svb-mode':value,'aria-pressed':mode===value,
          style:mode!==value ? button : {...button,background:'var(--dsw-alias-accent-solid,#265eb9)',color:'white',borderColor:'transparent'}}))),
      E('small',{style:{opacity:.75,lineHeight:1.55}},l.note))
  }
  return { Preferences }
})

/* ---- src/client/settings-panels.js ---- */
GC.define('settings-panels', function (require) {
  const React = require('react')
  const E = React.createElement
  const config = require('config')
  const i18n = require('i18n')
  const strings = {
    'zh-Hans': '全部展开|全部收起|输入停顿时间|最少输入字数|最近对话条数|每组候选上限|空输入框自动预测|恢复预测默认值|自适应|词条类型',
    'zh-Hant': '全部展開|全部收合|輸入停頓時間|最少輸入字數|最近對話筆數|每組候選上限|空白輸入框自動預測|還原預測預設值|自動調整|詞條類型',
    en: 'Expand all|Collapse all|Typing pause|Minimum characters|Recent messages|Suggestions per set|Predict in an empty composer|Reset prediction defaults|Adaptive|Entry types',
    de: 'Alle öffnen|Alle schließen|Tipp-Pause|Mindestzeichen|Letzte Nachrichten|Vorschläge pro Satz|Bei leerer Eingabe vorhersagen|Vorhersage zurücksetzen|Adaptiv|Eintragstypen',
    es: 'Expandir todo|Contraer todo|Pausa de escritura|Caracteres mínimos|Mensajes recientes|Sugerencias por grupo|Predecir con la entrada vacía|Restablecer predicción|Adaptativa|Tipos de entrada',
    fr: 'Tout ouvrir|Tout replier|Pause de saisie|Caractères minimum|Messages récents|Suggestions par groupe|Prédire si le champ est vide|Réinitialiser la prédiction|Adaptative|Types d’entrée',
    ko: '모두 펼치기|모두 접기|입력 대기 시간|최소 글자 수|최근 메시지 수|그룹별 제안 수|빈 입력창 자동 예측|예측 초기화|자동 조절|항목 유형',
    ja: 'すべて開く|すべて閉じる|入力待ち時間|最小入力文字数|直近のメッセージ数|候補の最大数|空欄で自動予測|予測設定をリセット|自動調整|項目の種類',
    tr: 'Tümünü aç|Tümünü kapat|Yazma duraklaması|En az karakter|Son iletiler|Grup başına öneri|Boşken tahmin et|Tahmin ayarlarını sıfırla|Uyarlanır|Girdi türleri',
    fa: 'باز کردن همه|بستن همه|مکث تایپ|حداقل نویسه|پیام‌های اخیر|پیشنهاد در هر گروه|پیش‌بینی در ورودی خالی|بازنشانی پیش‌بینی|تطبیقی|انواع مدخل',
  }
  const labels = () => (strings[i18n.getLang()] || strings.en).split('|')
  const ids = ['model','advanced','shortcuts','lang','layers','dict','frequent','import','browse','metrics']
  function usePanels() {
    const [open, setOpen] = React.useState(config.readPanels)
    const [expand, collapse] = labels()
    const all = ids.every(id => open.includes(id))
    const save = next => { config.savePanels(next); setOpen(next) }
    const action = (title, next, disabled) => E('button', {
      type:'button', disabled, onClick:()=>save(next),
      style:{ background:'transparent', color:'inherit', opacity:disabled ? .45 : 1,
        cursor:disabled ? 'default' : 'pointer', fontSize:12, border:0, padding:'5px 0' },
    }, title)
    const toolbar = E('div', { style:{ display:'flex', gap:16, justifyContent:'flex-end' } },
      action(expand, ids, all), action(collapse, [], !open.length))
    function panel(id, title, hint, ...children) {
      const shown = open.includes(id)
      const region = 'svb-panel-' + id
      return E('section', { key:id, 'data-svb-panel':id,
        style:{ minWidth:0, borderBottom:'1px solid var(--dsw-alias-border-l2,#8884)' } },
        E('button', { type:'button', 'aria-expanded':shown, 'aria-controls':region,
          onClick:()=>save(shown ? open.filter(key=>key!==id) : open.concat(id)),
          style:{display:'flex',alignItems:'center',gap:10,width:'100%',color:'inherit',font:'inherit',
            textAlign:'start',cursor:'pointer',padding:'10px 2px',border:0,background:'transparent'} },
          E('strong',{style:{fontSize:13,flexShrink:0,maxWidth:'75%'}},title),
          E('span',{style:{marginInlineStart:'auto',fontSize:12,opacity:.7,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}},hint),
          E('span',{'aria-hidden':true,style:{display:'block',width:6,height:6,flexShrink:0,marginInline:'4px',
            borderRight:'1.5px solid currentColor',borderBottom:'1.5px solid currentColor',transform:shown?'rotate(225deg)':'rotate(45deg)'}})),
        E('div',{ id:region,hidden:!shown,style:{display:shown?'flex':'none',flexDirection:'column',gap:6,padding:'0 2px 12px'} },...children))
    }
    return { panel, toolbar, open }
  }
  return { labels, usePanels }
})

/* ---- src/client/prediction-settings.js ---- */
GC.define('prediction-settings', function (require) {
  const React = require('react')
  const E = React.createElement
  const config = require('config')
  const { API_BASE } = require('constants')
  const { readReasoningEffort, writeReasoningEffort, REASONING_EFFORTS } = config
  const t = require('i18n').t

  function PredictionSettings({ catalog, routeSel, modelRow, modelSelect, muted, refresh }) {
    const [, , delay, prefix, history, count, blank, reset, adaptive] = require('settings-panels').labels()
    const tuningField = (key, label) => E('label', { key, style: modelRow },
      E('span', { style:{flex:'1 1 140px'} }, label),
      E('select', {
        style: { ...modelSelect, width: 130 }, value: config.readTuning(key), 'aria-label': label,
        onChange: ev => { config.saveTuning(key, Number(ev.target.value)); refresh() },
      }, config.tuning[key].map(value => E('option', { key:value, value },
        key === 'delay' ? (value ? value + ' ms' : adaptive) : value))),
    )
    const [tokenInput, setTokenInput] = React.useState(() => String(config.readPredictionTokens()))
    const [resolved, setResolved] = React.useState(null)
    const { provider, model } = routeSel
    React.useEffect(() => {
      let live = true
      fetch(API_BASE + '/prediction-levels', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ route: { provider, model } }),
      }).then(r => r.json()).then(body => {
        const levels = body?.data?.levels
        if (live && Array.isArray(levels)) setResolved({ provider, model, levels })
      }).catch(() => {})
      return () => { live = false }
    }, [provider, model])
    const known = resolved?.provider === provider && resolved?.model === model
      ? resolved : catalog.efforts?.find(x => x.provider === routeSel.provider && x.model === routeSel.model)
    const levels = known ? REASONING_EFFORTS.filter(id => known.levels.includes(id)) : REASONING_EFFORTS
    const preferred = levels.includes('low') ? 'low' : levels[0]
    const effort = readReasoningEffort()
    React.useEffect(() => {
      if (known && effort !== 'host' && effort !== 'auto' && !levels.includes(effort)) {
        writeReasoningEffort('auto')
      }
    }, [known, effort])
    const limitValid = Number.isInteger(Number(tokenInput)) && Number(tokenInput) >= 64 && Number(tokenInput) <= 8192
    const commit = () => {
      if (limitValid) config.writePredictionTokens(Number(tokenInput))
      setTokenInput(String(config.readPredictionTokens()))
      refresh()
    }
    return E('div', { style: { display:'grid', minWidth:0, gap:4 } },
      E('label', { style: modelRow },
        E('span', { style: { flex:'1 1 140px' } }, t('model.effort')),
        E('select', {
          style: { ...modelSelect, width:130 }, disabled: levels.length === 0,
          value: levels.length === 0 ? 'auto' : levels.includes(effort) || effort === 'host' ? effort : 'auto',
          'aria-label': t('model.effort'),
          onChange: ev => { writeReasoningEffort(ev.target.value); refresh() },
        },
          E('option', { value: 'auto' }, !levels.length ? 'N/A' : known ? 'Auto (' + preferred + ')' : 'Auto'),
          E('option', { value: 'host' }, 'Host'),
          levels.map(level => E('option', { key: level, value: level }, level)),
        ),
      ),
      E('label', { style: modelRow },
        E('span', { style: { flex:'1 1 140px' } }, t('model.tokens')),
        E('input', {
          type: 'number', min: 64, max: 8192, step: 1, value: tokenInput,
          style: { ...modelSelect, width: '92px' }, 'aria-label': t('model.tokens'), 'aria-invalid': !limitValid,
          onChange: ev => setTokenInput(ev.target.value),
          onKeyDown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); ev.currentTarget.blur() } },
          onBlur: commit,
        }),
        E('span', { style: muted }, '64–8192'),
      ),
      E('div', { style: { ...muted, marginTop: '2px' } }, t('model.tokenNote')),
      tuningField('delay', delay),
      tuningField('prefix', prefix),
      tuningField('history', history),
      tuningField('count', count),
      E('label', { style: modelRow },
        E('input', { type:'checkbox', checked: !!config.readTuning('blank'),
          onChange: ev => { config.saveTuning('blank', Number(ev.target.checked)); refresh() } }),
        blank),
      E('button', { type:'button', style:{ ...modelSelect, justifySelf:'start', cursor:'pointer', marginTop:4 },
        onClick: () => {
          for (const [key, values] of Object.entries(config.tuning)) config.saveTuning(key, values[0])
          config.writePredictionTokens(500)
          config.writeFallbackEnabled(false)
          writeReasoningEffort('auto')
          setTokenInput('500')
          refresh()
        },
      }, reset),
    )
  }
  return { PredictionSettings }
})

/* ---- src/client/settings-card.js ---- */
GC.define("settings-card", function (require) {
  'use strict'
  const React = require('react')
  const E = React.createElement
  const { NS, API_BASE } = require('constants')
  const { normalizeText } = require('engine')
  const config = require('config')
  const dictionary = require('dictionary')
  const stores = require('stores')
  const { currentSessionId } = require('context')
  const runtime = require('runtime')
  const i18n = require('i18n')
  const { PredictionSettings } = require('prediction-settings')
  const { FrequentSection } = require('frequent-card')
  const t = i18n.t
  const {
    readEnabled, writeEnabled, readModelEnabled, writeModelEnabled, readFallbackEnabled, writeFallbackEnabled,

    layerOn, saveLayerConfig, describeKeys, loadRouteConfig, saveRouteConfig,
    LAYER_DEFS, KEY_CHOICES, saveKeyConfig,
  } = config
  const { saveCustomEntries, parseImportText } = dictionary
function GhostSettingsCard(props) {
  const { usePanels, labels } = require('settings-panels')
  const { panel, toolbar, open } = usePanels()
  const monitoring = open.includes('metrics')
  const React2 = React
  const [, setTick] = React2.useState(0)
  const [query, setQuery] = React2.useState('')
  const [layer, setLayer] = React2.useState('all')
  const [routeSel, setRouteSel] = React2.useState(loadRouteConfig())
  const [catalog, setCatalog] = React2.useState({ providers: [], models: {} })
  const [testState, setTestState] = React2.useState('')
  const [metrics, setMetrics] = React2.useState({ events: [], totals: null })
  const fileRef = React2.useRef(null)
  const [, force] = React2.useState(0)

  React2.useEffect(() => {
    const bump = () => setTick((value) => value + 1)
    window.addEventListener(NS + ':dicts', bump)
    window.addEventListener('storage', bump)
    const timer = setInterval(bump, 2000)
    return () => {
      window.removeEventListener(NS + ':dicts', bump)
      window.removeEventListener('storage', bump)
      clearInterval(timer)
    }
  }, [])

  /* 拉取宿主可用的 provider/model 目录(设置页的模型选择用) */
  React2.useEffect(() => {
    let alive = true
    fetch(API_BASE + '/providers').then((resp) => resp.json()).then((body) => {
      if (alive !== true) return
      if (body === null || typeof body !== 'object' || body.ok !== true) return
      const data = body.data !== null && typeof body.data === 'object' ? body.data : {}
      setCatalog({
        efforts: Array.isArray(data.efforts) ? data.efforts : [],
        providers: Array.isArray(data.providers) ? data.providers : [],
        models: data.models !== null && typeof data.models === 'object' ? data.models : {},
      })
    }).catch((error) => { void error })
    return () => { alive = false }
  }, [])

  /* Poll only while the traffic panel is visible. */
  React2.useEffect(() => {
    let alive = true
    if (!monitoring) return
    const pull = () => {
      fetch(API_BASE + '/metrics').then((resp) => resp.json()).then((body) => {
        if (alive !== true) return
        if (body === null || typeof body !== 'object' || body.ok !== true) return
        const data = body.data !== null && typeof body.data === 'object' ? body.data : {}
        setMetrics({
          events: Array.isArray(data.events) ? data.events : [],
          totals: data.totals !== null && typeof data.totals === 'object' ? data.totals : null,
        })
      }).catch((error) => { void error })
    }
    pull()
    const timer = setInterval(pull, 2000)
    return () => { alive = false; clearInterval(timer) }
  }, [monitoring])

  const rowStyle = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', padding: '6px 0', borderBottom: '1px solid var(--dsw-alias-border-l2)' }
  const muted = { color: 'var(--dsw-alias-label-tertiary)', fontSize: '12px' }
  const badge = { display: 'inline-block', padding: '1px 6px', borderRadius: '4px', fontSize: '11px', background: 'var(--dsw-alias-bg-module-platform)' }
  /* 原生控件一律用主题 token; 背景必须是实色 —— 半透明背景会让下拉弹层
     落到浏览器默认的浅色底上, 深色主题里就成了白底浅字。 */
  const selectStyle = { padding: '2px 6px', borderRadius: '4px', background: 'var(--dsw-alias-bg-module-platform)', color: 'var(--dsw-alias-label-primary)', border: '1px solid var(--dsw-alias-border-l2)' }

  const modelRow = { ...rowStyle, flexWrap: 'wrap' }
  const modelSelect = { ...selectStyle, maxWidth: '100%', minWidth: 0 }
  const enabled = readEnabled()
  const modelOn = readModelEnabled()
  const keyRow = (name, label, other, otherLabel) => {
    const keys = config.currentKeyConfig()
    const info = value => {
      if (keys[other] === value) return t('shortcuts.conflict', {keys:otherLabel})
      const result = describeKeys(config.getShortcutsRef(), value)
      if (!result) return null
      if (result.conflicts.length) return t('shortcuts.conflict', {keys:result.conflicts.join(', ')})
      return result.issue ? t('shortcuts.conflict', {keys:result.issue}) : ''
    }
    const warning = info(keys[name])
    return E('div', {style:{...rowStyle,flexWrap:'wrap'}, 'data-svb-key':name},
      E('span', {style:{minWidth:96}},label),
      E('select', {style:{...selectStyle,maxWidth:'100%'}, value:keys[name], 'aria-label':label,
        onFocus:()=>force(n=>n+1),
        onChange:ev=>{
          saveKeyConfig({...keys,[name]:ev.target.value})
          force(n=>n+1)
        }},KEY_CHOICES.map(value=>{
          const conflict = info(value)
          return E('option', {key:value,value,disabled:!!conflict,title:conflict || ''},
            config.keyLabel(value) + (conflict && value!==keys[name] ? ' · '+conflict : ''))
        })),
      E('span', {role:'status',style:{...muted,overflowWrap:'anywhere',
        ...(warning?{color:'var(--dsw-alias-state-warn-label,#c67c00)'}:{})}},
        warning===null?t('shortcuts.hostUnavailable'):warning || t('shortcuts.noConflict')))
  }

  const dicts = dictionary.getBuiltinDicts()
  const nouns = Array.isArray(dicts.nouns) ? dicts.nouns : []
  const constraints = Array.isArray(dicts.constraints) ? dicts.constraints : []
  const commands = Array.isArray(dicts.commands) ? dicts.commands : []
  const domains = dicts.directions !== undefined && dicts.directions !== null && Array.isArray(dicts.directions.domains) ? dicts.directions.domains : []
  const learnedKeys = stores.learnedTexts()
  const acceptedKeys = stores.acceptedTexts()
  /* 每层实测数据: 展示 / 接受 / 接受率(用于开关旁的决策依据) */
  const layerStats = stores.acceptedLayerTotals()

  const textOf = (entry) => (typeof entry === 'string' ? entry : (entry !== null && typeof entry === 'object' && typeof entry.text === 'string' ? entry.text : ''))
  const rows = []
  const pushRows = (list, source) => {
    for (const entry of list) {
      const text = textOf(entry)
      if (text === '') continue
      rows.push({ text, source })
    }
  }
  /* source 是稳定的内部 key; 展示与筛选文案都走 i18n, 不参与匹配。 */
  pushRows(nouns, 'noun')
  pushRows(constraints, 'constraint')
  pushRows(commands, 'command')
  for (const entry of dictionary.getCustomEntries()) rows.push({ text: entry.text, source: 'custom' })
  for (const key of learnedKeys) rows.push({ text: key, source: 'learned' })
  const statsOf = (text) => stores.acceptedStatOf(text)
  const filter = layer === 'all' ? null : layer
  const q = query.trim().toLowerCase()
  const filtered = rows.filter((row) => {
    if (filter !== null && row.source !== filter) return false
    if (q === '') return true
    return row.text.toLowerCase().indexOf(q) !== -1
  }).slice(0, 300)

  const hotkeys = config.currentKeyConfig()
  const tuningHint = config.readPredictionTokens() + ' tokens · ' + config.readReasoningEffort()
  runtime.ensureSettingsStyle()

  return E('div', { 'data-ghost-settings': '', dir: i18n.dir(), lang: i18n.getLang(), style: { display: 'flex', flexDirection: 'column', gap: '4px' } },

    E(require('preferences').Preferences),
    E('div', { style: {display:'flex',gap:'6px 20px',flexWrap:'wrap',marginTop:6} },
    E('div', { style: { paddingBlock: 4 } },
      E('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        E('input', {
          type: 'checkbox',
          checked: enabled,
          onChange: (ev) => { writeEnabled(ev.target.checked); window.dispatchEvent(new Event(NS + ':dicts')); force((n) => n + 1) },
        }),
        t('toggles.enabled'),
      ),
    ),
    E('div', { style: { paddingBlock: 4 } },
      E('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        E('input', {
          type: 'checkbox',
          checked: modelOn,
          onChange: (ev) => { writeModelEnabled(ev.target.checked); force((n) => n + 1) },
        }),
        t('toggles.model'),
      ),
    ),
    ),
    E('div', { style: muted }, '关闭模型整句预测可只用本地补全。模型开启时，未发出的草稿和最近对话也可能发送给模型服务。'),
    toolbar,
    panel('model', t('model.title'), open.includes('model') ? null : routeSel.model || t('model.auto'),
      E('div', { style: modelRow },
        E('span', { style: { minWidth: '96px' } }, t('model.provider')),
        E('select', {
          style: modelSelect,
          value: routeSel.provider,
          onChange: (ev) => {
            const provider = ev.target.value
            const next = { provider, model: '' }
            saveRouteConfig(next)
            setRouteSel(next)
          },
        },
          E('option', { value: '' }, t('model.autoRoute')),
          catalog.providers.map((provider) => E('option', { key: provider, value: provider }, provider)),
        ),
        E('select', {
          style: modelSelect,
          value: routeSel.model,
          disabled: routeSel.provider === '',
          onChange: (ev) => {
            const next = { provider: routeSel.provider, model: ev.target.value }
            saveRouteConfig(next)
            setRouteSel(next)
          },
        },
          E('option', { value: '' }, routeSel.provider === '' ? '—' : t('model.auto')),
          (catalog.models[routeSel.provider] || []).map((model) => E('option', { key: model, value: model }, model)),
        ),
        E('button', {
          type: 'button',
          style: { ...selectStyle, cursor: 'pointer' },
          onClick: () => {
            if (routeSel.provider === '' || routeSel.model === '') { setTestState(t('model.needSelection')); return }
            setTestState(t('model.testing'))
            fetch(API_BASE + '/probe', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ variant: 'prepare-session', prediction: config.predictionOptions(), prompt: '用一句中文打个招呼', route: routeSel, sessionId: currentSessionId() }),
            }).then((resp) => resp.json()).then((body) => {
              const first = body !== null && typeof body === 'object' && body.data !== null && typeof body.data === 'object' && Array.isArray(body.data.results) ? body.data.results[0] : null
              if (first === null) { setTestState(t('model.testNoResult')); return }
              if (typeof first.error === 'string' && first.error !== '') { setTestState(t('model.testFailed', { message: first.error.slice(0, 80) })); return }
              const text = typeof first.text === 'string' && first.text !== '' ? first.text : t('model.emptyResponse')
              setTestState('OK: ' + text.slice(0, 60))
            }).catch((error) => { setTestState(t('model.testFailed', { message: error && error.message ? error.message : String(error) })) })
          },
        }, t('model.test')),
      ),
      E('div', { style: { ...muted, marginTop: '2px' } },
        routeSel.provider === ''
          ? t('model.currentAuto')
          : t('model.current', { provider: routeSel.provider, model: routeSel.model === '' ? t('model.auto') : routeSel.model })),
      testState && E('div', { style: { ...muted, minHeight: '16px' } }, testState),
    ),
    panel('advanced', t('model.advanced'), open.includes('advanced') ? null : tuningHint,
      E(PredictionSettings, { catalog, routeSel, modelRow, modelSelect, muted, refresh: () => force(n => n + 1) }),
      /* 回退开关: 默认关闭。跨 provider 回退在服务端永久禁止。 */
      E('div', { style: rowStyle },
        E('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
          E('input', {
            type: 'checkbox',
            checked: readFallbackEnabled(),
            onChange: (ev) => { writeFallbackEnabled(ev.target.checked); force((n) => n + 1) },
          }),
          t('fallback.label'),
        ),
      ),
      E('div', { style: { ...muted, marginTop: '2px', lineHeight: '1.6' } },
        t('fallback.noteA'),
        E('br'),
        t('fallback.noteB'),
      ),
    ),
    panel('shortcuts', t('shortcuts.title'), [hotkeys.accept,hotkeys.next].map(config.keyLabel).join(' · '),
      keyRow('accept', t('shortcuts.accept'), 'next', t('status.next')),
      keyRow('next', t('status.next'), 'accept', t('shortcuts.accept')),
    ),
    panel('lang', t('lang.title'), i18n.LANGUAGES.find(x => x.code === i18n.getLang())?.label,
      E('div', { style: rowStyle },
        E('span', { style: { minWidth: '96px' } }, t('lang.label')),
        E('select', {
          style: selectStyle,
          value: i18n.getLang(),
          onChange: (ev) => { i18n.setLang(ev.target.value); setTick((value) => value + 1) },
        }, i18n.LANGUAGES.map((lang) => E('option', { key: lang.code, value: lang.code }, lang.label))),
      ),
    ),
    panel('layers', labels()[9], LAYER_DEFS.filter(d => layerOn(d.key)).length + ' / ' + LAYER_DEFS.length,
      E('label', { style: { display: 'block', marginBottom: '6px' } },
        E('input', { type: 'checkbox', checked: config.guideOn(),
          onChange: ev => { config.setGuide(ev.target.checked); force(n => n + 1) } }),
        ' 复用当前对话的常用表达 · Local recall'),
      layerStats.guide && E('div', { style: muted }, '本轮复用 · 展示 ' + layerStats.guide.shown + ' 次，采用 ' + layerStats.guide.accepted + ' 次'),
      LAYER_DEFS.map((def) => {
        const stat = layerStats[def.key]
        const rate = stat !== undefined && stat.shown > 0 ? Math.round((stat.accepted / stat.shown) * 100) : null
        return E('div', { key: def.key, style: rowStyle },
          E('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', minWidth: '200px' } },
            E('input', {
              type: 'checkbox',
              checked: layerOn(def.key),
              onChange: (ev) => {
                const next = Object.assign({}, config.getLayerConfig())
                next[def.key] = ev.target.checked
                saveLayerConfig(next)
                force((n) => n + 1)
              },
            }),
            t(def.labelKey),
          ),
          E('span', { style: { ...muted, flex: '1 1 140px' } }, t(def.hintKey)),
          E('span', { style: { ...muted, minWidth: '150px', textAlign: 'end' } },
            stat === undefined || stat.shown === 0
              ? t('layers.noData')
              : (rate === null
                ? t('layers.stats', { shown: stat.shown, accepted: stat.accepted })
                : t('layers.statsRate', { shown: stat.shown, accepted: stat.accepted, rate: rate })),
          ),
        )
      }),
      E('div', { style: { ...muted, marginTop: '4px', lineHeight: '1.6' } },
        t('layers.noteA'),
        E('br'),
        t('layers.noteB'),
      ),
    ),
    panel('dict', t('dict.title'), t('dict.learned', { n: learnedKeys.length }),
      E('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', ...muted } },
        E('span', { style: badge }, t('dict.nouns', { n: nouns.length })),
        E('span', { style: badge }, t('dict.constraints', { n: constraints.length })),
        E('span', { style: badge }, t('dict.commands', { n: commands.length })),
        E('span', { style: badge }, t('dict.directions', { n: domains.length })),
        E('span', { style: badge }, t('dict.learned', { n: learnedKeys.length })),
        E('span', { style: badge }, t('dict.accepted', { n: acceptedKeys.length })),
        E('span', { style: badge }, t('dict.custom', { n: dictionary.getCustomEntries().length })),
      ),
      E('div', { style: { ...muted, marginTop: '6px' } }, t('dict.sourceNote')),
    ),
    panel('frequent', t('frequent.title'), null,
      E(FrequentSection),
    ),
    panel('import', t('import.title'), t('import.current', { n: dictionary.getCustomEntries().length }),
      E('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        E('input', {
          type: 'file',
          accept: '.json,.txt,.md,.csv,application/json,text/plain',
          ref: fileRef,
          style: { display: 'none' },
          onChange: (ev) => {
            const input = ev.target
            const file = input.files && input.files[0]
            if (!file) return
            file.text().then((raw) => {
              const parsed = parseImportText(raw, file.name)
              if (parsed.length === 0) { setTestState(t('import.failed')); return }
              const merged = dictionary.getCustomEntries().slice()
              const seen = new Set(merged.map((entry) => normalizeText(entry.text)))
              for (const item of parsed) {
                const key = normalizeText(item.text)
                if (seen.has(key)) continue
                seen.add(key)
                merged.push(item)
              }
              saveCustomEntries(merged.slice(0, 2000))
              window.dispatchEvent(new Event(NS + ':dicts'))
              setTestState(t('import.done', { n: parsed.length, total: merged.length }))
              input.value = ''
            }).catch((error) => {
              setTestState(t('import.readError', { message: error && error.message ? error.message : String(error) }))
              input.value = ''
            })
          },
        }),
        E('button', {
          type: 'button',
          style: { ...selectStyle, cursor: 'pointer' },
          onClick: () => { if (fileRef.current) fileRef.current.click() },
        }, t('import.choose')),
        E('button', {
          type: 'button',
          style: { ...selectStyle, cursor: 'pointer' },
          onClick: () => {
            saveCustomEntries([])
            window.dispatchEvent(new Event(NS + ':dicts'))
            setTestState(t('import.cleared'))
          },
        }, t('import.clear')),
        E('span', { style: muted }, t('import.current', { n: dictionary.getCustomEntries().length })),
      ),
      E('div', { style: { ...muted, marginTop: '4px' } }, t('import.hint')),
    ),
    panel('browse', t('browse.title'), null,
      E('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        E('input', {
          placeholder: t('browse.search'),
          value: query,
          onChange: (ev) => setQuery(ev.target.value),
          style: { ...selectStyle, minWidth: '200px', padding: '4px 8px' },
        }),
        E('select', { style: selectStyle, value: layer, onChange: (ev) => setLayer(ev.target.value) },
          E('option', { value: 'all' }, t('browse.allSources')),
          E('option', { value: 'noun' }, t('source.noun')),
          E('option', { value: 'constraint' }, t('source.constraint')),
          E('option', { value: 'command' }, t('source.command')),
          E('option', { value: 'learned' }, t('source.learned')),
          E('option', { value: 'custom' }, t('source.custom')),
        ),
        E('span', { style: muted }, t('browse.matched', { n: filtered.length })),
      ),
      E('div', { style: { maxHeight: '260px', overflowY: 'auto', marginTop: '6px' } },
        filtered.length === 0
          ? E('div', { style: muted }, t('browse.noMatch'))
          : filtered.map((row, index) => {
            const stat = statsOf(row.text)
            return E('div', { key: row.text + ':' + index, style: { display: 'flex', gap: '8px', alignItems: 'center', padding: '3px 0', fontSize: '12px' } },
              E('span', { style: { ...badge, minWidth: '74px', textAlign: 'center' } }, t('source.' + row.source)),
              E('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, row.text),
              stat === null
                ? E('span', { style: muted }, '—')
                : E('span', { style: muted }, t('browse.stat', { shown: stat.shown, accepted: stat.accepted })),
            )
          }),
      ),
    ),
    panel('metrics', t('metrics.title'), metrics.totals && t('metrics.requests', { n: metrics.totals.count }),
      E('div', { style: { ...muted, display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        E('span', { style: badge }, t('metrics.requests', { n: metrics.totals === null ? 0 : (metrics.totals.count || 0) })),
        E('span', { style: badge }, t('metrics.input', { n: metrics.totals === null ? 0 : (metrics.totals.inputTokens || 0) })),
        E('span', { style: badge }, t('metrics.output', { n: metrics.totals === null ? 0 : (metrics.totals.outputTokens || 0) })),
        E('span', { style: badge }, t('metrics.avg', { n: metrics.totals === null ? 0 : (metrics.totals.avgMs || 0) })),
      ),
      E('div', { style: { maxHeight: '190px', overflowY: 'auto', marginTop: '6px', fontSize: '12px' } },
        metrics.events.length === 0
          ? E('div', { style: muted }, t('metrics.empty'))
          : metrics.events.slice().reverse().slice(0, 14).map((event, index) => E('div', {
            key: String(event.seq === undefined ? index : event.seq),
            style: { display: 'flex', gap: '8px', alignItems: 'center', padding: '2px 0' },
          },
            E('span', { style: { ...badge, minWidth: '46px', textAlign: 'center' } }, event.kind === 'suggest' ? t('metrics.kindSuggest') : t('metrics.kindPredict')),
            E('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
              String(event.provider || '') + '/' + String(event.model || '')),
            E('span', { style: { width: '62px', textAlign: 'end' } }, String(event.ms || 0) + ' ms'),
            E('span', { style: { width: '92px', textAlign: 'end' } },
              String(event.inputTokens || 0) + ' / ' + String(event.outputTokens || 0) + ' tok'),
            E('span', {
              style: { width: '18px', textAlign: 'center', color: event.ok === true ? 'inherit' : 'var(--dsw-alias-state-warn-label)' },
            }, event.ok === true ? '✓' : '✗'),
          )),
      ),
      E('div', { style: { ...muted, marginTop: '2px' } }, t('metrics.note')),
    ),
  )
}

  return { GhostSettingsCard }
})

/* ---- src/client/ghost-display.js ---- */
GC.define('ghost-display', function (require) {
  'use strict'
  const { GHOST_MAX_CHARS, GHOST_COLOR_LOCAL, GHOST_COLOR_LLM, GHOST_COLOR_SUGGEST } = require('constants')
  const { currentKeyConfig, displayMode, keyLabel } = require('config')
  const { t, dir } = require('i18n')

  // All geometry is in viewport pixels, including wrapped lines and mixed font sizes.
  function viewport() {
    const v = window.visualViewport
    const left = v?.offsetLeft || 0
    const top = v?.offsetTop || 0
    return { left, top, right: left + (v?.width || window.innerWidth), bottom: top + (v?.height || window.innerHeight) }
  }

  function visibleBounds(el) {
    const bounds = viewport()
    for (let p=el.parentElement; p && p!==document.body; p=p.parentElement) {
      const cs = getComputedStyle(p)
      if (cs.overflowY === 'visible' && cs.overflowX === 'visible') continue
      const r = p.getBoundingClientRect()
      if (cs.overflowY !== 'visible') {
        bounds.top = Math.max(bounds.top, r.top)
        bounds.bottom = Math.min(bounds.bottom, r.bottom)
      }
      if (cs.overflowX !== 'visible') {
        bounds.left = Math.max(bounds.left, r.left)
        bounds.right = Math.min(bounds.right, r.right)
      }
    }
    return bounds
  }

  function inlineSpace(ed, rect, cs) {
    if (!rect || cs.direction === 'rtl') return null
    const box = ed.getBoundingClientRect()
    const view = visibleBounds(ed)
    const line = parseFloat(cs.lineHeight) || rect.height || 20
    const top = Math.max(box.top, rect.top + (rect.height - line) / 2)
    const bottom = top + line
    if (top < view.top || rect.top + rect.height < box.top || bottom > Math.min(view.bottom, box.bottom) + 1) return null
    const right = Math.min(view.right, box.right - (parseFloat(cs.paddingRight) || 0) - 2)
    let left = Math.max(view.left, rect.left, box.left + (parseFloat(cs.paddingLeft) || 0))
    // A range over a paragraph also returns its full block box. Measure actual
    // text runs and non-editable inline widgets, not paragraph containers.
    const avoid = r => {
      if (r.width && r.height && r.top < bottom && r.bottom > top) left = Math.max(left, r.right + 4)
    }
    const range = document.createRange()
    const nodes = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT)
    while (nodes.nextNode()) {
      range.selectNodeContents(nodes.currentNode)
      for (const occupied of range.getClientRects()) avoid(occupied)
    }
    for (const chip of ed.querySelectorAll('img, svg, [contenteditable="false"], [data-lexical-decorator]')) {
      avoid(chip.getBoundingClientRect())
    }
    const width = Math.floor(right - left)
    if (width < Math.max(54, parseFloat(cs.fontSize) * 3)) return null
    return { left: left+'px', top: top+'px', maxWidth: width+'px', height: line+'px', lineHeight: line+'px' }
  }

  function createDisplay(ed) {
    const card = ed.closest('[data-composer-card]') || ed
    const ghostEl = document.createElement('span')
    ghostEl.setAttribute('data-ghost-inline', '')
    ghostEl.setAttribute('aria-hidden', 'true')
    Object.assign(ghostEl.style, {position:'fixed', pointerEvents:'none', zIndex:'30', whiteSpace:'pre',
      overflow:'hidden', textOverflow:'ellipsis', display:'none', opacity:'0.85'})
    document.body.appendChild(ghostEl)
    // If the composer is capped, reserve a row outside the scrollable editor.
    const extra = document.createElement('div')
    extra.setAttribute('data-svb-extra', '')
    extra.setAttribute('aria-hidden', 'true')
    let mode = displayMode()
    let active = false
    let inline = false

    function resetInline() {
      ghostEl.style.display = 'none'
      extra.remove()
      ed.removeAttribute('data-svb-wrap')
      ed.removeAttribute('data-svb-pulse')
      ed.style.removeProperty('--svb-ink')
      card.removeAttribute('data-ghost-active')
      inline = false
    }

    function paintInline(rect, insertText, tier) {
      resetInline()
      active = true
      mode = displayMode()
      const pending = tier === 'pending'
      const shown = insertText.length > GHOST_MAX_CHARS ? insertText.slice(0, GHOST_MAX_CHARS) + '…' : insertText
      ghostEl.textContent = shown
      ghostEl.setAttribute('data-ghost-tier', pending ? 'pending' : 'text')
      if (mode === 'bar') return
      const cs = getComputedStyle(ed)
      const color = tier === 'llm' ? GHOST_COLOR_LLM : (tier === 'suggest' ? GHOST_COLOR_SUGGEST : GHOST_COLOR_LOCAL)
      const space = inlineSpace(ed, rect, cs)
      if (space) {
        for (const prop of ['fontFamily','fontSize','fontStyle','fontWeight','letterSpacing','wordSpacing']) {
          ghostEl.style[prop] = cs[prop]
        }
        Object.assign(ghostEl.style, space, {color, display:'block'})
      } else {
        // Never clamp a new line up into an occupied row. The generated line
        // participates in layout but not in the editor model, selection or undo.
        ed.style.setProperty('--svb-ink', color)
        ed.setAttribute('data-svb-wrap', shown)
        ed.toggleAttribute('data-svb-pulse', pending)
        if (ed.scrollHeight > ed.clientHeight + ed.scrollTop + 1 || ed.getBoundingClientRect().bottom > visibleBounds(ed).bottom + 1) {
          resetInline()
          if (mode !== 'inline' || card === ed) return
          extra.textContent = shown
          extra.toggleAttribute('data-svb-pulse', pending)
          Object.assign(extra.style, {color,fontFamily:cs.fontFamily,fontSize:cs.fontSize,lineHeight:cs.lineHeight})
          let slot = ed
          while (slot && slot !== card) {
            slot.after(extra)
            const row = extra.getBoundingClientRect()
            const bounds = visibleBounds(extra)
            if (row.width >= 54 && row.height >= parseFloat(cs.fontSize) &&
                row.top >= ed.getBoundingClientRect().bottom - 1 &&
                row.top >= bounds.top - 1 && row.bottom <= bounds.bottom + 1 &&
                row.left >= bounds.left - 1 && row.right <= bounds.right + 1) break
            extra.remove()
            slot = slot.parentElement
          }
          if (!extra.isConnected) return
        }
      }
      card.setAttribute('data-ghost-active', '1')
      inline = true
    }

    // A sibling of the ghost, never a child of the host's contenteditable.
    const bar = document.createElement('div')
    bar.setAttribute('data-svb-status', '')
    bar.setAttribute('aria-hidden', 'true')
    const add = (tag, name) => {
      const node = document.createElement(tag)
      node.className = 'svb-' + name
      bar.appendChild(node)
      return node
    }
    const marker = add('span', 'marker')
    marker.textContent = '▸'
    const preview = add('span', 'preview')
    const dots = add('span', 'dots')
    dots.textContent = '···'
    const counter = add('span', 'counter')
    const buttons = ['accept','next'].map(name => {
      const group = add('span', 'binding')
      const key = document.createElement('kbd')
      const label = document.createElement('span')
      group.append(key, label)
      return {group,key,label,name}
    })
    const css = document.createElement('style')
    css.textContent = `
      [data-ghost-active="1"] [data-composer-placeholder]{visibility:hidden !important}
      @keyframes svb-breathe{0%,100%{opacity:.25}50%{opacity:1}}
      [data-ghost-inline][data-ghost-tier="pending"],[data-svb-status] .svb-dots{
        animation:svb-breathe 1s ease-in-out infinite;font-weight:700;letter-spacing:2px}
      [data-svb-status]{position:fixed;z-index:30;pointer-events:none;box-sizing:border-box;
        display:none;align-items:center;gap:9px;padding:5px 10px;border-radius:9px;
        font:12px/18px system-ui,sans-serif;white-space:nowrap;overflow:hidden;
        color:var(--dsw-alias-fg-muted,#657185);background:var(--dsw-alias-bg-surface,Canvas);
        border:1px solid color-mix(in srgb,currentColor 20%,transparent);box-shadow:0 2px 10px #0001}
      [data-svb-status] .svb-marker,[data-svb-status] .svb-counter{color:var(--dsw-alias-fg-info,#548edc);font-weight:650}
      [data-svb-status][data-waiting] .svb-preview{flex:0 1 auto}
      [data-svb-status][data-waiting] .svb-dots{margin-inline-end:auto}
      [data-svb-status] .svb-counter{font-variant-numeric:tabular-nums;direction:ltr}
      [data-svb-status] .svb-preview{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-fg,CanvasText)}
      [data-svb-status] kbd{font:inherit;font-weight:550;padding:1px 4px;margin-inline-end:4px;border-radius:4px;
        background:color-mix(in srgb,currentColor 9%,transparent);direction:ltr;unicode-bidi:isolate}
      [data-svb-status][data-compact] .svb-binding span{display:none}
      [data-svb-status][data-small]{gap:4px;padding-inline:4px;font-size:11px}
      [data-svb-status][data-small] .svb-marker{display:none}
      [data-svb-wrap]::after{content:attr(data-svb-wrap);display:block;clear:both;position:static;
        color:var(--svb-ink);opacity:.85;white-space:pre;overflow:hidden;text-overflow:ellipsis;
        user-select:none;pointer-events:none;max-width:100%;font:inherit}
      [data-svb-extra]{display:block;min-width:0;max-width:100%;overflow:hidden;white-space:pre;
        flex-shrink:0;text-overflow:ellipsis;opacity:.85;user-select:none;pointer-events:none}
      [data-svb-extra][data-svb-pulse],[data-svb-wrap][data-svb-pulse]::after{animation:svb-breathe 1s ease-in-out infinite;letter-spacing:2px}
      [data-svb-status] [hidden]{display:none!important}
      [data-svb-status]{flex-wrap:wrap;row-gap:3px}
      [data-svb-status] .svb-binding{flex:none}
      [data-svb-status][data-shortcuts]{justify-content:flex-end}
      [data-svb-status][data-stack] .svb-preview{flex:1 1 calc(100% - 36px)}
      [data-svb-status][data-stack] .svb-counter{margin-inline-start:auto}
      @media (prefers-color-scheme:dark){[data-svb-status]{color-scheme:dark;color:var(--dsw-alias-fg-muted,#b1bdce)}}
      @media (prefers-reduced-motion:reduce){[data-svb-extra][data-svb-pulse],[data-svb-wrap][data-svb-pulse]::after,[data-ghost-inline][data-ghost-tier="pending"],[data-svb-status] .svb-dots{animation:none}}`
    document.head.appendChild(css)
    document.body.appendChild(bar)

    function status(text, index, count, canNext, busy) {
      const view = viewport()
      const box = card.getBoundingClientRect()
      const left = Math.max(view.left + 4, box.left)
      const width = Math.min(box.right, view.right - 4) - left
      const showPreview = mode !== 'inline'
      if ((!count || !inline) && !showPreview) { bar.style.display = 'none'; return }
      const bindings = [currentKeyConfig().accept, currentKeyConfig().next].map(keyLabel)
      bar.dir = dir()
      marker.hidden = preview.hidden = !showPreview
      preview.textContent = showPreview ? text || t('status.thinking') : ''
      counter.textContent = count ? (index + 1) + '/' + count : ''
      counter.hidden = !count
      dots.hidden = !busy || (!count && !showPreview)
      buttons.forEach(({group, key, label, name}, i) => {
        group.hidden = i === 0 ? !count : i === 1 && !canNext
        key.textContent = bindings[i]
        label.textContent = t('status.' + name)
      })
      bar.toggleAttribute('data-waiting', !count)
      bar.toggleAttribute('data-compact', width < (showPreview ? 500 : 380))
      bar.toggleAttribute('data-small', width < 320)
      bar.toggleAttribute('data-shortcuts', !showPreview)
      bar.toggleAttribute('data-stack', showPreview && width < 420)
      Object.assign(bar.style, {display:'flex', maxWidth:Math.max(0,width)+'px',
        width:showPreview ? Math.max(0,width)+'px' : 'max-content', top:(box.top - 6)+'px',
        left:left+'px', transform:'translateY(-100%)'})
      if (bar.scrollWidth > bar.clientWidth) bar.setAttribute('data-compact','')
      if (bar.scrollWidth > bar.clientWidth) bar.setAttribute('data-small','')
      if (!showPreview) bar.style.left = (left + width - bar.offsetWidth) + 'px'
      if (width < 110 || box.top >= view.bottom || box.bottom <= view.top) {
        bar.style.display = 'none'
      } else if (box.top - bar.offsetHeight - 6 < view.top) {
        if (box.bottom + 6 + bar.offsetHeight <= view.bottom) {
          Object.assign(bar.style, {top:(box.bottom + 6)+'px',transform:'none'})
        } else bar.style.display = 'none'
      }
    }

    function invalidatePosition() {
      ghostEl.style.display = bar.style.display = 'none'
      if (!ed.hasAttribute('data-svb-wrap')) inline = false
    }
    function hideDisplay() {
      active = false
      bar.style.display = 'none'
      resetInline()
    }
    function destroyDisplay() {
      hideDisplay()
      ghostEl.remove()
      css.remove()
      bar.remove()
    }
    return {ghostEl, paintInline, status, hideDisplay, destroyDisplay, invalidatePosition,
      hasText: () => active, visible: () => active && (inline || (bar.style.display !== 'none' && !preview.hidden))}
  }
  return { createDisplay }
})

/* ---- src/client/overlay.js ---- */
GC.define("overlay", function (require) {
  'use strict'
  const React = require('react')
  const E = React.createElement
  const { useRef, useEffect } = React
  const {
    NS, API_BASE, RECALC_DEBOUNCE_MS, RESCAN_THROTTLE_MS, PREDICT_IDLE_MS,
    PREDICT_CACHE_MAX,
  } = require('constants')
  const engine = require('engine')
  const { complete, locateToken, applyQuality } = engine
  const tm = require('text-model')
  const { buildTextModel, caretCharOffset, rangeAtOffset, modelTextSlice, collectTextNodes } = tm
  const stores = require('stores')
  const { markShown, markAccepted, learnFromText, flushStores } = stores
  const dictionary = require('dictionary')
  const { getIndex, customCandidates, sessionDirectionEntries, getDirectionInfo } = dictionary
  const config = require('config')
  const frequent = require('frequent')
  const { readEnabled, readModelEnabled, readFallbackEnabled, predictionOptions, layerOn, keyMatches, currentKeyConfig } = config
  const context = require('context')
  const { harvestTranscriptFrom, routeForRequest, currentSessionId, conversationRunning } = context
  const runtime = require('runtime')
  const { diagState, suggestDiag, refs, markIndexDirty } = runtime
/* ======================================================================
   GhostLayer — the overlay seat. Renders a display:none holder (the real
   ghost is a position:fixed span parked at the caret rect) and does all
   DOM work in ONE effect; the cleanup reverts every listener/observer/
   timer it created.
   ====================================================================== */

function GhostLayer() {
  const holderRef = useRef(null)
  useEffect(() => {
    return mountGhostLayer()
  }, [])
  return E('div', {
    ref: holderRef,
    'data-ghost-layer': '',
    'aria-hidden': 'true',
    style: { display: 'none' },
  })
}

function mountGhostLayer() {
  frequent.init()
  /* ---- per-mount state ---- */
  let ed = null                  /* the attached composer editor (contenteditable) */
  let ghostEl = null             /* position:fixed pale suggestion span */
  let display = null
  let localIndex = 0
  let busyTimer = 0
  let waitingFor = ''
  let thinking = false
  let composing = false          /* compositionstart ~ compositionend */
  let blurred = true
  let inAccept = false           /* true while our own execCommand input fires */
  let recalcTimer = 0
  let rescanTimer = 0
  /* 回合结束后的三条建议: 以虚影呈现, Tab 接受 / Shift+Esc 切换 */
  let turnSuggestions = []
  let turnSuggestIndex = 0
  let turnGhostAt = -1
  let suggestTimer = 0
  let suggestWatch = 0
  let suggestSeq = 0
  let lastSuggestKey = ''
  let round = null               /* TAB cycling state: {list, index, start, end, inserted} */
  let lastCands = []
  let lastCaretOffset = -1       /* char offset of the caret in editor plain text */
  let lastCaretRange = null      /* cloned collapsed Range at the caret */
  let lastHints = []             /* 词库命中 -> 作为约束喂给模型 */
  let newlinePending = false     /* Shift+Enter 之后: 在新光标处重新起预测 */
  let predictPending = false     /* 模型请求在途: 显示"思考中"指示 */
  let llmCand = null             /* 模型预测候选: { text, at } — 词库未命中时的第二梯队 */
  let predictTimer = 0
  let predictSeq = 0
  let predictAbort = null
  const predictCache = new Map()
  let session = currentSessionId()
  const feedback = engine.createFeedback()
  let guide = null
  let lastShown = ''
  function checkSession() {
    const now = currentSessionId()
    if (now === session) return
    session = now
    feedback.reset()
    localIndex = 0
    stores.resetSession()
    cancelPredict()
    clearTurnSuggestions()
    lastSuggestKey = ''; lastShown = ''; lastHints = []; lastCands = []
    llmCand = null; round = null; guide = null
    predictCache.clear()
    hideNow()
  }
  let destroyed = false
  let edHandlers = null
  let mutationObserver = null
  let resizeObserver = null

  const onWindowDicts = () => {
    markIndexDirty()
    scheduleRecalc()
  }

  /* ---- tiny DOM helpers ---- */

  function editorComposing() {
    if (composing) return true
    if (ed === null) return false
    try { return ed.hasAttribute('data-composer-composing') } catch (error) { void error; return false }
  }

  function findEditor() {
    const found = document.querySelector('[data-composer-input]')
    if (found === null || found === undefined) return null
    if (typeof found.isContentEditable !== 'boolean' || found.isContentEditable === false) return null
    return found
  }

  /* 光标矩形: 折叠 Range 在空段落里常返回全 0(没有文本可布局),
     此时退到"光标所在块元素的内容盒首行", 保证仍能定位虚影。 */
  function caretRectOf(range) {
    try {
      const direct = range.getBoundingClientRect()
      if (direct !== null && direct !== undefined && (direct.width + direct.height > 0 || direct.top !== 0)) return direct
      const rects = typeof range.getClientRects === 'function' ? range.getClientRects() : []
      if (rects.length > 0 && rects[0] !== null && (rects[0].width + rects[0].height > 0 || rects[0].top !== 0)) return rects[0]
    } catch (error) {
      void error
    }
    try {
      let node = range.startContainer
      while (node !== null && node !== undefined && node !== ed && node.nodeType === 3) node = node.parentNode
      while (node !== null && node !== undefined && node !== ed) {
        if (node.nodeType === 1) {
          let style = null
          try { style = window.getComputedStyle(node) } catch (error) { void error }
          const display = style === null ? 'block' : style.display
          if (display !== 'inline' && display !== 'contents' && display !== 'none') {
            const box = node.getBoundingClientRect()
            if (box.width > 0 || box.height > 0) {
              return {
                left: box.left + (style === null ? 0 : (parseFloat(style.paddingLeft) || 0)),
                top: box.top + (style === null ? 0 : (parseFloat(style.paddingTop) || 0)),
                height: style === null ? 18 : (parseFloat(style.lineHeight) || Math.max(14, box.height - 8)),
              }
            }
          }
        }
        node = node.parentNode
      }
    } catch (error) {
      void error
    }
    return editorStartRect()
  }

  /* 虚影定位优先用"实时选区"的光标矩形: 换行后的偏移落在换行原子上,
     由偏移重建的 Range 会退到上一段末尾(画到旧行)。实时 selection 才是真光标。 */
  function liveCaretRect(at) {
    /* 跟着光标: 只要实时选区落在编辑器内就用它的矩形。
       不再要求"偏移与请求时一致" —— 换行后偏移映射本就不可靠,
       这个等式会把绘制打回旧 Range, 于是画在上一行并与原文字重叠。 */
    try {
      const sel = window.getSelection()
      if (sel !== null && sel !== undefined && sel.rangeCount > 0 && ed !== null) {
        const live = sel.getRangeAt(0)
        if (live.collapsed === true && ed.contains(live.startContainer) === true) {
          const rect = caretRectOf(live)
          if (rect !== null) return ghostAnchorRect(live, rect)
        }
      }
    } catch (error) {
      void error
    }
    return lastCaretRange === null ? null : caretRectOf(lastCaretRange)
  }

  /* 光标前的文本(用 Range.toString(), 与用户所见一致):
     用来判断"预测结果是否还适用于当前光标", 彻底绕开字符偏移。 */
  function livePrefixText() {
    try {
      const sel = window.getSelection()
      if (sel === null || sel === undefined || ed === null) return null
      if (sel.rangeCount === 0) return null
      const live = sel.getRangeAt(0)
      if (live.collapsed !== true || ed.contains(live.startContainer) !== true) return null
      const range = document.createRange()
      range.setStart(ed, 0)
      range.setEnd(live.startContainer, live.startOffset)
      return range.toString()
    } catch (error) {
      void error
      return null
    }
  }

  // ghost-display measures occupied text runs, excluding paragraph boxes.
  function ghostAnchorRect(caretRange, knownCaretRect) {
    const caret = knownCaretRect === undefined ? caretRectOf(caretRange) : knownCaretRect
    return caret ? {left:caret.left + (caret.width || 0) + 2, top:caret.top, height:caret.height || 18} : null
  }

  /* ---- ghost element ---- */

  /* "输入框为空"的判定: placeholder 已被排除, 这里再把零宽字符与空白视作空。 */
  function isEffectivelyEmpty(text) {
    return String(text === undefined || text === null ? '' : text).replace(/[\u200B-\u200D\uFEFF]/g, '').trim() === ''
  }

/* ---- 显示优先级: 宿主弹层 > IME > 我们的虚影 > placeholder ---- */

  /* 不依赖 selection 的全文读取(失焦时也能判断空/非空) */
  function editorTextOf() {
    try {
      if (ed === null) return ''
      const nodes = collectTextNodes(ed)
      let out = ''
      for (const node of nodes) out += node.data
      return out
    } catch (error) {
      void error
      return ''
    }
  }

  /* 编辑器起始处的矩形: 失焦没有 caret rect 时用它摆放虚影 */
  function editorStartRect() {
    try {
      if (ed === null) return null
      const range = document.createRange()
      range.setStart(ed, 0)
      range.collapse(true)
      let rect = range.getBoundingClientRect()
      if (rect === null || (rect.left === 0 && rect.top === 0)) {
        const box = ed.getBoundingClientRect()
        if (box.width <= 0 || box.height <= 0) return null
        rect = { left: box.left + 10, top: box.top + 10, height: Math.max(16, box.height - 20) }
      }
      return rect
    } catch (error) {
      void error
      return null
    }
  }

  /* 宿主交互层是否占用输入框区域(斜杠菜单/命令弹窗/审批/对话框)。
     只要存在可见的 listbox/dialog/menu(排除自身节点), 虚影让位。 */
  function hostOverlayBusy() {
    try {
      const nodes = document.querySelectorAll('[role="listbox"], [role="dialog"], [role="menu"], [role="alertdialog"]')
      for (const node of nodes) {
        if (node.getAttribute('data-ghost-inline') !== null) continue
        if (node.closest('[data-ghost-layer]') !== null) continue
        const rect = node.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) return true
      }
      return false
    } catch (error) {
      void error
      return false
    }
  }

  /* ---- model prediction tier (词库未命中时的异步第二梯队) ---- */

  function updateStatus() {
    if (!display || !display.hasText()) return
    if (ghostEl.getAttribute('data-ghost-tier') === 'pending') {
      display.status('', 0, 0, false, true)
      return
    }
    const turn = turnGhostAt >= 0 && !guide
    const model = !guide && !turn && llmCand?.at === lastCaretOffset
    const index = guide ? 0 : turn ? turnSuggestIndex : model ? llmCand.index : localIndex
    const count = guide ? 1 : turn ? turnSuggestions.length : model ? llmCand.list.length : lastCands.length
    const canRefresh = readModelEnabled() && (turn ? layerOn('suggest') : (guide || model) && layerOn('llm'))
    display.status(ghostEl.textContent, index, count, count > 1 || canRefresh, thinking)
  }

  function positionGhost(rect, text, tier) {
    display?.paintInline(rect, text, tier)
    updateStatus()
  }

  function drawWaiting() {
    if (!thinking || !ed?.isConnected || !display || editorComposing() ||
        hostOverlayBusy() || conversationRunning() || session !== currentSessionId() ||
        !readEnabled() || !readModelEnabled() || (blurred && waitingFor === 'predict')) return
    if (waitingFor === 'predict' && livePrefixText() !== pendingPrefix) return
    if (waitingFor === 'suggest' && !isEffectivelyEmpty(editorFullText())) return
    if (display?.visible() && ghostEl.getAttribute('data-ghost-tier') === 'text') {
      updateStatus()
      return
    }
    positionGhost(liveCaretRect(lastCaretOffset) || editorStartRect(), '···', 'pending')
  }

  // Painting the timeout directly avoids starting a second request via recalcNow.
  function stopWaiting(kind) {
    if (kind !== waitingFor) return
    clearTimeout(busyTimer)
    waitingFor = ''
    thinking = false
    if (ghostEl?.getAttribute('data-ghost-tier') === 'pending') hideNow()
    else updateStatus()
  }

  function startWaiting(kind) {
    if (waitingFor) stopWaiting(waitingFor)
    waitingFor = kind
    busyTimer = setTimeout(() => {
      thinking = true
      drawWaiting()
    }, 120)
  }

  function cancelPredict() {
    stopWaiting('predict')
    if (predictTimer) { clearTimeout(predictTimer); predictTimer = 0 }
    predictPending = false
    predictSeq += 1 /* 在途结果作废 */
    if (predictAbort !== null) {
      try { predictAbort.abort() } catch (error) { void error }
      predictAbort = null
    }
  }

  function harvestTranscript() {
    return harvestTranscriptFrom(document)
  }

  function currentLlmText() {
    if (llmCand === null) return null
    const list = llmCand.list
    if (!Array.isArray(list) || list.length === 0) return null
    const index = Math.min(Math.max(llmCand.index, 0), list.length - 1)
    return typeof list[index] === 'string' ? list[index] : null
  }

  function applyLlmResult(at, seq, data) {
    if (layerOn('llm') !== true) return
    if (seq !== predictSeq) return /* 已被更新的输入作废 */
    if (destroyed || ed === null || ghostEl === null) return
    /* 新鲜度判定: 优先比较"光标前文本"(与所见一致), 偏移仅兜底 */
    const liveNow = livePrefixText()
    let lateTrim = ''
    if (liveNow !== null && pendingPrefix !== null && liveNow !== pendingPrefix) {
      if (liveNow.startsWith(pendingPrefix) === true) {
        /* 请求发出后用户又打了几个字: 若结果仍以这些字开头, 裁掉继续用 */
        lateTrim = liveNow.slice(pendingPrefix.length)
      } else {

        return /* 用户已改动(删字/换行) */
      }
    }
    if (liveNow === null && (lastCaretOffset !== at || lastCaretRange === null)) return
    let incoming = Array.isArray(data.candidates) && data.candidates.length > 0
      ? data.candidates.filter((item) => typeof item === 'string' && engine.reusableCandidate(item, pendingPrefix || ''))
      : (typeof data.text === 'string' && data.text.trim() !== '' ? [data.text] : [])
    if (lateTrim !== '') {
      incoming = incoming
        .filter((item) => item.startsWith(lateTrim) === true)
        .map((item) => item.slice(lateTrim.length))
        .filter((item) => item !== '')
    }
    if (incoming.length === 0) return
    const first = incoming[0]
    /* 词库已并入预测: 模型结果直接接管, 不再和词库候选比长短 */
    guide = null
    if (blurred || !readEnabled() || editorComposing()) return
    llmCand = {
      list: incoming.slice(0, config.readTuning('count')),
      index: 0,
      at,
      base: liveNow !== null ? liveNow : (pendingPrefix !== null ? pendingPrefix : ''),
    }
    const rect = liveCaretRect(at) || (at === 0 ? editorStartRect() : null)
    markShown(first, 'llm')
    positionGhost(rect, first, 'llm')
  }

  /* Shift+Esc skips this idea. The next generation sees the skipped directions. */
  function cycleLlmCandidate() {
    if (llmCand === null) return false
    const list = llmCand.list
    if (!Array.isArray(list) || llmCand.index + 1 >= list.length) return false
    llmCand.index++
    const rect = liveCaretRect(llmCand.at) || editorStartRect()
    markShown(list[llmCand.index], 'llm')
    positionGhost(rect, list[llmCand.index], 'llm')
    return true
  }

  /* 运行时快照(排障用): 文本模型原子 / 光标 / 轮次 / 虚影 */
  function dumpState() {
    const out = {}
    try {
      if (engine.sensitiveText(editorFullText())) return { privateInput: true }
      const model = ed === null ? null : buildTextModel(ed)
      if (model !== null) {
        out.atoms = model.atoms.slice(0, 40).map((atom) => (
          atom.kind === 'text'
            ? 'T' + atom.start + ':' + JSON.stringify(atom.node.data.slice(0, 24))
            : 'B' + atom.start
        ))
        out.total = model.total
        out.text = modelTextSlice(model, 0, model.total).slice(0, 160)
      }
      out.caret = lastCaretOffset
      out.selectionAnchor = (() => {
        try {
          const sel = window.getSelection()
          if (sel === null || sel.rangeCount === 0) return null
          const node = sel.getRangeAt(0).startContainer
          return { nodeType: node.nodeType, name: node.nodeName, offset: sel.getRangeAt(0).startOffset }
        } catch (error) { return String(error) }
      })()
      out.round = round === null ? null : { index: round.index, len: round.list.length, start: round.start, end: round.end, inserted: String(round.inserted).slice(0, 24) }
      out.cands = lastCands.slice(0, 4).map((cand) => ({ insert: cand.insert, layer: cand.layer }))
      out.llm = llmCand === null ? null : { index: llmCand.index, at: llmCand.at, text: String(currentLlmText() || '').slice(0, 40) }
      out.turn = Array.isArray(turnSuggestions) ? turnSuggestions.length : -1
      out.newlinePending = newlinePending
      out.lastAccept = lastAccept === null ? null : Object.assign({}, lastAccept, { agoMs: Date.now() - lastAccept.at2 })
      out.ghost = ghostEl === null ? 'none' : (ghostEl.style.display + '|' + String(ghostEl.textContent || '').slice(0, 40))
    } catch (error) {
      out.error = error instanceof Error ? error.message : String(error)
    }
    return out
  }

  /* Shift+Enter 换行后: 旧的轮次/虚影都基于上一行, 必须整组丢弃,
     等 Lexical 把新段落插好(DOM 稳定)后按"新光标"重新预测。
     这样不依赖对文本块结构的推断, 换行实现怎么变都不影响。 */
  function reanchorAfterNewline() {
    round = null
    llmCand = null
    lastCands = []
    lastHints = []
    cancelPredict()
    hideNow()
    const again = () => {
      if (destroyed) return
      recalcNow()
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(again)
    } else {
      setTimeout(again, 0)
    }
    /* Lexical 的段落插入时机不确定(可能晚于一次 rAF): 在 400ms 窗口内
       连续以"最新光标"重算, 每次都会按当前文本决定候选/预测。 */
    for (const delay of [50, 120, 250, 400]) setTimeout(again, delay)
  }

  /* Copilot 式消费: 用户继续打字且打的字与虚影开头一致时,
     逐步把虚影已经"猜到"的那几个字吃掉, 剩余部分位置与内容不变,
     直到按 Tab 接受或打偏(不一致就丢弃)。纯字符串比较, 不依赖偏移。 */
  function tryConsumeLlmGhost() {
    if (llmCand === null) return null
    const now = livePrefixText()
    if (now === null) return null
    const base = typeof llmCand.base === 'string' ? llmCand.base : ''
    if (now === base) return null
    if (now.startsWith(base) !== true) return '' /* 删字/移动光标: 放弃 */
    const typed = now.slice(base.length)
    if (typed === '') return null
    const remaining = llmCand.list.filter(item => item.startsWith(typed)).map(item => item.slice(typed.length)).filter(Boolean)
    const first = remaining[0]
    if (first === undefined || first === '') return '' /* 已经全部打完 */
    llmCand = { list: remaining, index: 0, at: lastCaretOffset, base: now }
    return first
  }

  function schedulePredict(prefix, at, delay, allowEmpty, manual = false) {
    if (layerOn('llm') !== true) return
    if (!readModelEnabled() || conversationRunning() || engine.sensitiveText(prefix)) return
    const empty = typeof prefix !== 'string' || isEffectivelyEmpty(prefix)
    if (empty) {
      if (allowEmpty !== true || (!manual && !config.readTuning('blank'))) return
    } else if (!manual && prefix.length < config.readTuning('prefix')) return
    /* 命令层场景词库必然独占, 不浪费模型调用 */
    if (/\/[\w]*$/.test(prefix)) return
    if (predictPending && pendingPrefix === livePrefixText()) return
    if (predictTimer) { clearTimeout(predictTimer); predictTimer = 0 }
    if (predictAbort !== null) { stopWaiting('predict'); predictPending = false; try { predictAbort.abort() } catch (error) { void error } predictAbort = null }
    const pause = !empty && !manual ? config.readTuning('delay') : 0
    const seq = ++predictSeq
    predictTimer = setTimeout(() => {
      predictTimer = 0
      if (session !== currentSessionId() || seq !== predictSeq || !readModelEnabled() || !readEnabled() || editorComposing()) return
      firePredict(prefix, at, seq)
    }, pause || delay || PREDICT_IDLE_MS)
  }

  let pendingPrefix = null

  function firePredict(prefix, at, seq) {
    predictPending = true
    pendingPrefix = livePrefixText() === null ? prefix : livePrefixText()
    /* 缓存键带上下文指纹: 同样的 draft 但对话推进了, 不能复用旧预测 */
    const transcript = harvestTranscript()
    diagState.lastPredictAt = Date.now()
    diagState.lastPrefixLen = typeof prefix === 'string' ? prefix.length : 0
    diagState.lastTranscriptCount = transcript.length
    diagState.lastTranscriptChars = transcript.reduce((sum, item) => sum + item.text.length, 0)
    const requestContext = {
      sessionId: currentSessionId(), route: routeForRequest(), skipped: feedback.snapshot(),
      fallback: readFallbackEnabled() ? 'same-provider' : 'none',
      ...predictionOptions(),
      hints: lastHints.slice(0,4).map(h => h.slice(0,80)), transcript: transcript.slice(-config.readTuning('history')).map(row => ({kind:row.kind,text:row.text.slice(0,240)})),
      recent: session && !transcript.length ? stores.sessionSnapshot().texts.slice(-3) : [],
      fresh: stores.sessionSnapshot().sendCount <= 0, direction: getDirectionInfo(),
    }
    if (engine.containsSensitive([prefix, requestContext, transcript, editorFullText()])) { predictPending = false; return }
    const cacheKey = engine.predictionKey(prefix.slice(-400), [requestContext,transcript])
    const cached = predictCache.get(cacheKey)
    if (cached !== undefined) predictPending = false
    if (cached !== undefined) { applyLlmResult(at, seq, cached); return }
    try {
      startWaiting('predict')
      predictAbort = new AbortController()
      const controller = predictAbort
      fetch(API_BASE + '/predict', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        /* context: 真实对话历史(transcript) + 会话方向 + 新窗口先验 */
        body: JSON.stringify({
          prefix: prefix.slice(-400),
          context: requestContext,
        }),
        signal: controller.signal,
      }).then((resp) => {
        if (!resp.ok) throw new Error('HTTP ' + resp.status)
        return resp.json()
      }).then((body) => {
        if (controller !== predictAbort || seq !== predictSeq || destroyed) return
        predictAbort = null
        predictPending = false
        stopWaiting('predict')
        if (requestContext.maxTokens !== predictionOptions().maxTokens || requestContext.reasoningEffort !== predictionOptions().reasoningEffort ||
            currentSessionId() !== requestContext.sessionId || JSON.stringify(routeForRequest()) !== JSON.stringify(requestContext.route) ||
            JSON.stringify(harvestTranscript()) !== JSON.stringify(transcript) || !readModelEnabled()) return
        if (body === null || typeof body !== 'object' || body.ok !== true) return
        const data = body.data !== null && typeof body.data === 'object' ? body.data : {}
        const text = engine.reusableCandidate(data.text, prefix) ? data.text : ''
        const options = Array.isArray(data.candidates) && data.candidates.length ? data.candidates : [text]
        const candidates = engine.rankSuggestions(feedback.filter(options).filter(item => typeof item === 'string' && engine.reusableCandidate(item, prefix)), prefix, transcript, stores.acceptedStatOf)
        if (!candidates.length) return
        const payload = { text: candidates[0], candidates }
        predictCache.set(cacheKey, payload)
        if (predictCache.size > PREDICT_CACHE_MAX) {
          const oldest = predictCache.keys().next().value
          if (oldest !== undefined) predictCache.delete(oldest)
        }
        diagState.lastCandidates = payload.candidates.length
        diagState.lastError = ''
        console.debug('[super-vibe-bot] predict ok', JSON.stringify({ transcript: diagState.lastTranscriptCount, chars: diagState.lastTranscriptChars, cands: payload.candidates.length }))
        applyLlmResult(at, seq, payload)
        if (destroyed === false) recalcSoon()
      }).catch((error) => {
        if (seq !== predictSeq || predictAbort !== controller) return
        predictPending = false
        stopWaiting('predict')
        if (predictAbort === controller) predictAbort = null
        if (error !== null && typeof error === 'object' && error.name === 'AbortError') return
        /* 静默降级: 模型层失败只影响第二梯队, 词库层不受影响 */
      })
    } catch (error) {
      void error
      predictPending = false
      stopWaiting('predict')
      predictAbort = null
    }
  }

  /* 所述路径统一的重复守卫: 光标前文已经以这段内容结尾就不再插入。
     这是"这样这样这样"这类重复的兜底(无论来自词库、模型还是回合建议)。 */
  let lastAccept = null

  function insertRepeated(model, at, text, path) {
    try {
      const beforeText = modelTextSlice(model, 0, at).replace(/\s+$/, '')
      const probe = String(text).replace(/\s+$/, '')
      if (probe !== '' && beforeText.endsWith(probe) === true) {
        lastAccept = { path, at, text: probe.slice(0, 24), skipped: true, at2: Date.now() }
        console.debug('[super-vibe-bot] skip repeated insert', path)
        return true /* 视为已处理: 不再插入, 也不落到宿主默认行为 */
      }
    } catch (error) {
      void error
    }
    lastAccept = { path, at, text: String(text).slice(0, 24), skipped: false, at2: Date.now() }
    return false
  }

  function acceptLlmCand(model) {
    if (llmCand === null || lastCaretOffset !== llmCand.at) { llmCand = null; return false }
    const insert = currentLlmText()
    if (insert === null) { llmCand = null; return false }
    if (insertRepeated(model, llmCand.at, insert, 'llm') === true) {
      llmCand = null
      hideNow()
      return true
    }
    const space = startsCjk(insert) ? '' : ' '
    const replacement = insert + space
    const ok = insertReplacing(model, llmCand.at, llmCand.at, replacement)
    if (!ok) { llmCand = null; return false }
    round = { list: [{ insert }], index: 0, start: llmCand.at, end: llmCand.at + replacement.length, inserted: replacement }
    markAccepted(insert, 'llm')
    llmCand = null
    /* 链式续写: 用户选定了一整句, 立刻基于"已接受的新文本"预测下一句 —
       短延迟, 不等 400ms 完整停顿 */
    const endOffset = round.end
    recalcSoon()
    const chainModel = buildTextModel(ed)
    const chainPrefix = modelTextSlice(chainModel, 0, endOffset)
    schedulePredict(chainPrefix, endOffset, 250)
    return true
  }

  function hideNow() {
    display?.hideDisplay()
  }

  /* ---- recalculation ---- */

  function recalcNow() {
    checkSession()
    guide = null
    if (destroyed) return
    if (ed === null || ghostEl === null) { scheduleRescan(); return }
    if (!ed.isConnected) { detach(); scheduleRescan(); return }
    if (editorComposing()) { cancelPredict(); hideNow(); return }  /* IME 组合期间隐藏虚影 */
    if (hostOverlayBusy()) { hideNow(); return }  /* 宿主菜单/弹窗打开时让位 */
    /* 空输入框 + 有回合建议: 即使输入框没聚焦也展示(这是"邀请下一步") */
    if (layerOn('suggest') === true && readEnabled() && !conversationRunning() && isEffectivelyEmpty(editorTextOf())) {
      const turnTextIdle = currentTurnText()
      if (turnTextIdle !== null) {
        const startRect = editorStartRect()
        if (startRect !== null) {
          turnGhostAt = 0
          markShown(turnTextIdle, 'suggest')
          positionGhost(startRect, turnTextIdle, 'suggest')
          return
        }
      }
    }
    const enabled = readEnabled()
    const hiddenBase = !enabled || blurred
    let sel = null
    try { sel = window.getSelection() } catch (error) { void error }
    if (hiddenBase || sel === null || sel.rangeCount === 0) { hideNow(); return }
    const range = sel.getRangeAt(0)
    if (range.collapsed === false) { hideNow(); return } /* 选区非空不显示 */
    if (ed.contains(range.startContainer) === false) { hideNow(); return }
    const model = buildTextModel(ed)
    const at = caretCharOffset(model, range)
    lastCaretOffset = at
    lastCaretRange = at >= 0 ? rangeAtOffset(ed, model, at) : null
    if (at < 0) { hideNow(); return }
    /* 光标矩形: 空段落可能拿不到, 拿不到只是不画虚影, 预测仍要继续 */
    const rect = ghostAnchorRect(range) /* 行尾锚点, 不压原文 */
    const draft = modelTextSlice(model, 0, at)
    if (engine.sensitiveText(editorFullText())) { cancelPredict(); llmCand = null; lastCands = []; round = null; hideNow(); return }
    if (llmCand?.at !== at && !round && config.guideOn() && (at === model.total || isEffectivelyEmpty(modelTextSlice(model, at, model.total))) && !conversationRunning()) {
      const rows = harvestTranscript()
      const hint = engine.relatedDraft(draft, rows) || engine.recallDraft(draft, rows)
      if (hint && !engine.containsSensitive(rows) && feedback.filter([hint.text]).length && !engine.sensitiveText(draft + hint.text)) {
        llmCand = null; lastCands = []; turnGhostAt = -1
        guide = hint
        if (lastShown !== hint.text) { markShown(hint.type, 'guide'); lastShown = hint.text }
        positionGhost(rect || editorStartRect(), hint.text, 'suggest')
        schedulePredict(draft, at, 250)
        return
      }
    }
    /* TAB 轮次存续: 刚接受过且光标未动 → 保留 round, 本轮不重复显示,
       下一次 TAB 由 round.list 换下一个候选 */
    if (round !== null) {
      const intact = at === round.end && modelTextSlice(model, round.start, round.end) === round.inserted
      if (intact) {
        /* 接受后又来了链式预测: 它已经显示在同一光标处, 不能被清掉,
           否则下一次 Tab 就无处可接受(会落到宿主默认处理)。 */
        const freshLlm = llmCand !== null && llmCand.at === at ? currentLlmText() : null
        if (freshLlm === null) { llmCand = null; hideNow(); drawWaiting() }
        else positionGhost(rect, freshLlm, 'llm')
        return
      }
      round = null
    }
    if (hiddenBase) { hideNow(); return }
    /* 1) 已显示的模型虚影能否被新输入"吃掉"一部分 */
    const consumed = tryConsumeLlmGhost()
    if (consumed !== null && consumed !== '') {
      positionGhost(rect, consumed, 'llm')
      return
    }
    if (consumed === '') llmCand = null

    const before = modelTextSlice(model, 0, at)
    /* 方向层候选排最前 + 飞轮质量重排: 与词库重复的条目由 complete 去重
       时保留方向层的 weight 1, 接受过 personal stats 的条目跨层冒泡 */
    const cands = complete(customCandidates().concat(sessionDirectionEntries()).concat(applyQuality(getIndex(), stores.acceptedMap())), before, before.length)
      .filter((cand) => layerOn(cand.layer) !== false)
    if (cands[localIndex]?.insert !== lastCands[localIndex]?.insert) localIndex = 0
    lastCands = cands.slice(0, 3)
    if (cands.length === 0) {
      hideNow()
      lastHints = [] /* 空输入: 没有词库约束 */
      /* 回合结束后的三条建议: 空输入框时以虚影呈现, Tab 接受 / Shift+Esc 切换 */
      if (layerOn('suggest') === true && isEffectivelyEmpty(before) && !conversationRunning()) {
        const turnText = currentTurnText()
        if (turnText !== null) {
          turnGhostAt = at
          markShown(turnText, 'suggest')
          positionGhost(rect, turnText, 'suggest')
          return
        }
      }
      const kept = llmCand !== null && llmCand.at === at ? currentLlmText() : null
      if (kept !== null) {
        /* 已有模型预测且光标未动: 保留显示, 不重发请求 */
        positionGhost(rect || (at === 0 ? editorStartRect() : null), kept, 'llm')
        return
      }
      /* 2) 模型请求在途且暂时没有内容: 给一个"还在思考"的脉冲指示 */
      if ((predictPending && pendingPrefix === livePrefixText()) || waitingFor === 'suggest') {
        drawWaiting()
        return
      }
      llmCand = null
      /* 空输入框也预测: 用户刚清空/刚聚焦, 预测"接下来会打的第一句话" */
      const emptyDraft = isEffectivelyEmpty(before) && !conversationRunning()
      /* 空输入框且没有暖色建议时才预测开场语; 有建议就让建议唱主角 */
      if (emptyDraft && layerOn('suggest') && harvestTranscript().length >= 2) return
      if (emptyDraft === false || turnSuggestions.length === 0) {

        schedulePredict(before, at, emptyDraft ? 700 : PREDICT_IDLE_MS, emptyDraft)
      }
      return
    }
    /* 模型整句已在同一光标位置显示: 它是最终结果, 不要被词库临时值覆盖 */
    const keptLlm = llmCand !== null && llmCand.at === at ? currentLlmText() : null
    if (keptLlm !== null) {
      markShown(keptLlm, 'llm')
      positionGhost(rect, keptLlm, 'llm')
      return
    }
    llmCand = null
    /* 词库命中先即时显示(与模型层同一档颜色: 用户看到的就是"预测"),
       随后模型带着这些候选作为约束给出整句并接管虚影 */
    const local = lastCands[localIndex] || lastCands[0]
    positionGhost(rect, local.insert, 'llm')
    const shownToken = locateToken(before, before.length)
    const tokenText = shownToken === null ? '' : before.slice(shownToken.start)
    if (shownToken !== null) markShown(tokenText + local.insert, local.layer)
    lastHints = cands.slice(0, 3).map((entry) => tokenText + entry.insert)
    if (!localIndex) schedulePredict(before, at, 250) /* 短停顿即请求模型, 词库候选作为正向约束 */
  }

  function scheduleRecalc() {
    /* 同一输入位置 60ms 防抖: 还在节流窗口内的输入合并重算 */
    if (recalcTimer) return
    recalcTimer = setTimeout(() => {
      recalcTimer = 0
      recalcNow()
    }, RECALC_DEBOUNCE_MS)
  }

  function recalcSoon() {
    if (recalcTimer) { clearTimeout(recalcTimer); recalcTimer = 0 }
    recalcNow()
  }

  function scheduleRescan() {
    if (rescanTimer) return
    rescanTimer = setTimeout(() => {
      rescanTimer = 0
      rescanNow()
    }, RESCAN_THROTTLE_MS)
  }

  function rescanNow() {
    if (destroyed) return
    const found = findEditor()
    if (found === ed) return
    if (found === null) { detach(); return }
    attach(found)
  }

  /* ---- attaching / detaching the composer ---- */

  function attach(nextEd) {
    detach()
    ed = nextEd
    blurred = true
    display = require('ghost-display').createDisplay(ed)
    ghostEl = display.ghostEl
    edHandlers = {
      input: onEdInput,
      keydown: onEdKeydown,
      keyup: onEdKeyup,
      click: onEdClick,
      compositionstart: onCompositionStart,
      compositionend: onCompositionEnd,
      blur: onEdBlur,
      focus: onEdFocus,
    }
    ed.addEventListener('input', edHandlers.input, false)
    ed.addEventListener('keydown', edHandlers.keydown, true) /* capture */
    ed.addEventListener('keyup', edHandlers.keyup, false)
    ed.addEventListener('click', edHandlers.click, false)
    ed.addEventListener('compositionstart', edHandlers.compositionstart, false)
    ed.addEventListener('compositionend', edHandlers.compositionend, false)
    ed.addEventListener('blur', edHandlers.blur, false)
    ed.addEventListener('focus', edHandlers.focus, false)
    if (resizeObserver !== null) {
      try { resizeObserver.observe(ed); resizeObserver.observe(ed.closest('[data-composer-card]') || ed) } catch (error) { void error }
    }
    recalcSoon()
  }

  function detach() {
    if (ed !== null && edHandlers !== null) {
      const current = ed
      const handlers = edHandlers
      try { current.removeEventListener('input', handlers.input, false) } catch (e) { void e }
      try { current.removeEventListener('keydown', handlers.keydown, true) } catch (e) { void e }
      try { current.removeEventListener('keyup', handlers.keyup, false) } catch (e) { void e }
      try { current.removeEventListener('click', handlers.click, false) } catch (e) { void e }
      try { current.removeEventListener('compositionstart', handlers.compositionstart, false) } catch (e) { void e }
      try { current.removeEventListener('compositionend', handlers.compositionend, false) } catch (e) { void e }
      try { current.removeEventListener('blur', handlers.blur, false) } catch (e) { void e }
      try { current.removeEventListener('focus', handlers.focus, false) } catch (e) { void e }
    }
    display?.destroyDisplay()
    display = null
    edHandlers = null
    if (resizeObserver !== null) {
      try { resizeObserver.disconnect() } catch (e) { void e }
    }
    ed = null
    cancelPredict()
    llmCand = null
    clearTurnSuggestions()
    refs.suggestManual = null
    refs.dumpState = null
    ghostEl = null
    round = null
    lastCands = []
    lastCaretOffset = -1
    lastCaretRange = null
  }

  /* ---- per-editor event handlers ---- */

  function onEdInput() {
    if (inAccept) return /* 我们自己的 insertText 不清轮次 */
    localIndex = 0
    hideNow()
    if (newlinePending === true) {
      newlinePending = false
      clearTurnSuggestions()
      reanchorAfterNewline()
      return
    }
    /* 只有真实内容才取消回合建议: 空格/换行/零宽字符仍视作空,
       否则"按两个空格"就会把暖色建议顶掉, 换成蓝色预测。 */
    if (isEffectivelyEmpty(editorFullText()) === false) clearTurnSuggestions()
    round = null
    llmCand = null
    cancelPredict() /* 用户继续打字, 在途预测作废, 稍后按新前缀重发 */
    scheduleRecalc()
  }

  function onEdKeyup(ev) {
    if (ev?.key === 'Tab' && ev.shiftKey) return
    if (ev !== undefined && ev !== null && typeof ev.key === 'string' && (ev.key === 'Escape' || ev.key === 'Shift' || ev.key === 'Meta' || ev.key === 'Control' || ev.key === 'Alt')) return
    recalcSoon()
  }

  function onEdClick() {
    recalcSoon()
  }

  function onCompositionStart() {
    cancelPredict()
    composing = true   /* IME 组合开始：隐藏虚影 */
    hideNow()
  }

  function onCompositionEnd() {
    composing = false
    recalcSoon()
  }

  function onEdBlur() {
    blurred = true
    round = null
    llmCand = null
    cancelPredict()
    recalcSoon() /* 空输入时仍要展示回合建议, 非空才隐藏 */
  }

  function onEdFocus() {
    blurred = false
    recalcSoon()
  }

  /* ---- keyboard: configurable accept and next ---- */

  function startsCjk(text) {
    if (text === '') return false
    const code = text.charCodeAt(0)
    return (code >= 0x3000 && code <= 0x303f) /* CJK punctuation */
      || (code >= 0x3400 && code <= 0x4dbf)
      || (code >= 0x4e00 && code <= 0x9fff)
      || (code >= 0xff00 && code <= 0xffef)   /* fullwidth forms */
  }

  /* React/富文本兼容的插入路径: 选中 [start,end) 再 insertText 替换。 */
  function insertReplacing(model, start, end, text) {
    try {
      const range = start === end ? rangeAtOffset(ed, model, start) : rangeFromSpan(ed, model, start, end)
      if (range === null) return false
      ed.focus()
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      inAccept = true
      let ok = false
      try { ok = document.execCommand('insertText', false, text) } finally {
        setTimeout(() => { inAccept = false }, 0)
      }
      return ok
    } catch (error) {
      inAccept = false
      void error
      return false
    }
  }

  function rangeFromSpan(editor, model, start, end) {
    const startRange = rangeAtOffset(editor, model, start)
    const endRange = rangeAtOffset(editor, model, end)
    const range = document.createRange()
    range.setStart(startRange.startContainer, startRange.startOffset)
    range.setEnd(endRange.startContainer, endRange.startOffset)
    return range
  }

  function acceptAt(model, list, index, startOffset, endOffset, prior) {
    const cand = list[index]
    if (cand === undefined) return false
    const insert = String(cand.insert)
    /* 防重复: 光标前文已经以这段内容结尾(典型: 连续 Tab 把同一段插了多次) */
    const headTrimmed = insert.replace(/\s+$/, '')
    if (headTrimmed !== '') {
      const beforeText = modelTextSlice(model, 0, startOffset)
      const tail = beforeText.replace(/\s+$/, '')
      if (tail.endsWith(headTrimmed) === true) return false
    }
    const space = startsCjk(insert) ? '' : ' '   /* 中文候选后不加空格, ASCII 词候选后加一个空格 */
    const replacement = insert + space
    const ok = insertReplacing(model, startOffset, endOffset, replacement)
    if (!ok) return false
    /* 接受即信号: 飞轮重排的燃料。完整候选文本 = 已输入 token + insert */
    const tokenPart = endOffset > startOffset ? modelTextSlice(model, startOffset, endOffset) : ''
    markAccepted(tokenPart + insert, cand.layer)
    /* round 里保存每个候选"替换整段插入区"时的完整文本(full) —— 切换候选时
       直接用它替换 [start,end]。只存 insert(相对原 token 的剩余部分)会让
       第二次 Tab 拼出错乱内容。 */
    /* 追加(在光标处插入)时区间是空的: full 只能是 insert 本身;
       只有"替换已有 token"的场景才需要把 token 拼回去。
       拼错会让第二次 Tab 把 token 再插一遍(重复文字)。 */
    const regionBase = endOffset > startOffset ? tokenPart : ''
    round = {
      list: list.map((entry) => {
        const piece = String(entry.insert)
        const gap = startsCjk(piece) ? '' : ' '
        return {
          insert: piece,
          full: regionBase + piece + gap,
          layer: entry.layer === undefined ? 'custom' : entry.layer,
        }
      }),
      index,
      start: startOffset,
      end: startOffset + replacement.length,
      inserted: replacement,
    }
    void prior
    recalcSoon()
    /* 接受后继续预测下一段: 与整句链式续写一致, 让虚影不断档 */
    try {
      const nextModel = buildTextModel(ed)
      const nextPrefix = modelTextSlice(nextModel, 0, round.end)
      schedulePredict(nextPrefix, round.end, 250)
    } catch (error) {
      void error
    }
    return true
  }

  function roundIntactNow(model) {
    if (round === null) return false
    try {
      const at = lastCaretOffset
      if (at !== round.end) return false
      return modelTextSlice(model, round.start, round.end) === round.inserted
    } catch (error) {
      void error
      return false
    }
  }

  /* 用完整文本替换当前轮次区间, 并把轮次推进到下一条 */
  function replaceRoundWith(model, text, nextIndex) {
    if (round === null) return false
    const start = round.start
    const end = round.end
    const list = round.list
    const ok = insertReplacing(model, start, end, text)
    if (!ok) { round = null; return false }
    round = { list, index: nextIndex, start, end: start + text.length, inserted: text }
    const entry = list[nextIndex]
    if (entry !== undefined) markAccepted(String(entry.insert), entry.layer === undefined ? 'custom' : entry.layer)
    recalcSoon()
    return true
  }

  /**
   * One TAB step over the round state:
   *   round intact  -> 用下一条的完整文本替换当前插入区(循环)
   *   否则            -> 用当前光标处的候选开始新一轮
   */
  function applyTabCycle() {
    if (ed === null) { round = null; return }
    const model = buildTextModel(ed)
    const intact = roundIntactNow(model)
    if (intact && round !== null && round.list.length > 0) {
      const next = (round.index + 1) % round.list.length
      const entry = round.list[next]
      if (entry === undefined) { round = null; return }
      const text = typeof entry.full === 'string' && entry.full !== '' ? entry.full : String(entry.insert)
      replaceRoundWith(model, text, next)
      return
    }
    recalcSoon()
    if (lastCands.length === 0) { round = null; return }
    if (lastCaretOffset < 0) return
    const fresh = buildTextModel(ed)
    acceptAt(fresh, lastCands, 0, lastCaretOffset, lastCaretOffset, null)
  }

  function onEdKeydown(ev) {
    if (ed === null) return
    if (typeof ev.key !== 'string') return
    if (ev.isComposing === true || editorComposing()) return
    /* Enter / Shift+Enter 都可能是换行(不同版本绑定不同): 一律打标记。
       若它是"发送", 文本会被清空, 重锚定同样安全。 */
    if (ev.key === 'Enter') newlinePending = true
    if (ev.key === 'Tab' && ev.shiftKey) return
    if (keyMatches(ev, currentKeyConfig().next) &&
        !hostOverlayBusy() && readEnabled() && !blurred && ghostEl && display?.visible() && ghostEl.getAttribute('data-ghost-tier') === 'text') {
      if (!guide && turnGhostAt < 0 && !llmCand && lastCands.length > 1) {
        ev.preventDefault(); ev.stopPropagation()
        cancelPredict()
        localIndex = (localIndex + 1) % lastCands.length
        positionGhost(liveCaretRect(lastCaretOffset), lastCands[localIndex].insert, 'llm')
        return
      }
      const skipped = guide?.text || (turnGhostAt >= 0 ? currentTurnText() : currentLlmText())
      if (!skipped || (turnGhostAt < 0 && !llmCand && !layerOn('llm'))) return
      ev.preventDefault()
      ev.stopPropagation()
      feedback.skip(skipped)
      if (turnGhostAt >= 0 ? cycleTurnSuggestion() : cycleLlmCandidate()) return
      guide = null; round = null; llmCand = null
      const wasTurn = turnGhostAt >= 0
      clearTurnSuggestions()
      cancelPredict()
      hideNow()
      if (wasTurn && layerOn('suggest') && readModelEnabled()) {
        lastSuggestKey = ''
        fireSuggest()
      } else if (readModelEnabled() && layerOn('llm')) {
        const model = buildTextModel(ed)
        schedulePredict(modelTextSlice(model, 0, lastCaretOffset), lastCaretOffset, 40, true, true)
      }
      return
    }
    if (keyMatches(ev, currentKeyConfig().accept)) {
      if (!readEnabled() || hostOverlayBusy() || blurred) return
      recalcNow() /* 同步刷新候选状态 */
      const model = buildTextModel(ed)
      if (guide && ghostEl && display?.visible()) {
        const chosen = guide
        ev.preventDefault(); ev.stopPropagation()
        if (insertReplacing(model, lastCaretOffset, lastCaretOffset, chosen.text)) {
          markAccepted(chosen.type, 'guide')
          lastShown = ''; guide = null; hideNow(); recalcSoon()
        }
        return
      }
      if (engine.sensitiveText(editorFullText())) return
      if ((ghostEl === null || !display?.visible()) && !roundIntactNow(model)) return
      /* 决策顺序 = 屏幕上正在显示什么。之前先判"轮次存续", 导致接受后
         新出现的预测被跳过、Tab 落到宿主默认处理(焦点被切走)。 */
      const turnTextTab = turnGhostAt >= 0 ? currentTurnText() : null
      const visibleLlmTab = llmCand !== null && llmCand.at === lastCaretOffset ? currentLlmText() : null
      if (turnTextTab !== null) {
        ev.preventDefault()
        ev.stopPropagation()
        acceptTurnSuggestion(model)
        return
      }
      if (visibleLlmTab !== null) {
        ev.preventDefault()
        ev.stopPropagation()
        acceptLlmCand(model)
        return
      }
      /* 先处理"轮次切换": 接受后继续 Tab 应该替换成下一条, 而不是再追加一次 */
      if (roundIntactNow(model) && round !== null && round.list.length >= 2) {
        ev.preventDefault()
        ev.stopPropagation()
        applyTabCycle()
        return
      }
      if (lastCands.length > 0 && lastCaretOffset >= 0) {
        ev.preventDefault()
        ev.stopPropagation()
        acceptAt(model, lastCands, localIndex, lastCaretOffset, lastCaretOffset, null)
        return
      }
      return /* 屏幕上没有任何可接受内容: Tab 放行给宿主 */
    }
    /* 其它键放行 */
  }

  /* ---- learning: Enter (doc keydown capture, pre-clear) + send-button mousedown ---- */

  function editorFullText() {
    try {
      if (ed === null) return ''
      const nodes = collectTextNodes(ed)
      let out = ''
      for (const node of nodes) out += node.data
      return out
    } catch (error) {
      void error
      return ''
    }
  }

  function onDocumentKeydownCapture(ev) {
    if (destroyed || ed === null) return
    if (ev.key !== 'Enter' || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.altKey) return
    if (ev.isComposing === true || editorComposing()) return
    if (ev.target !== ed) return
    /* Enter 场景在 keydown 同步读 —— 清空竞态之前 */
    checkSession()
    const sent = editorFullText()
    feedback.reset()
    if (engine.sensitiveText(sent)) return
    learnFromText(sent)
    frequent.observeMessage(sent, dictionary.getBuiltinDicts())
    round = null
  }

  function onDocumentMousedownCapture(ev) {
    if (destroyed || ed === null) return
    let target = ev.target
    if (target === null || typeof target !== 'object') return
    if (typeof target.closest !== 'function') return
    try {
      const card = target.closest('[data-composer-card]')
      if (card === null || ed.closest('[data-composer-card]') !== card) return
      const sendHit = target.closest('button[type="submit"], [aria-label*="发送"], [aria-label*="send" i]')
      if (sendHit === null || !card.contains(sendHit)) return
    } catch (error) { void error; return }
    /* click/mousedown 场景在捕获阶段读 —— 清空竞态之前 */
    checkSession()
    const sent = editorFullText()
    feedback.reset()
    if (engine.sensitiveText(sent)) return
    learnFromText(sent)
    frequent.observeMessage(sent, dictionary.getBuiltinDicts())
    round = null
  }

  function onDocumentSelectionChange() {
    if (destroyed || ed === null) return
    let active = null
    try { active = document.activeElement } catch (error) { void error }
    if (active !== ed) return
    scheduleRecalc()
  }

  function onDocumentScrollCapture() {
    if (destroyed || ed === null) return
    display?.invalidatePosition()
    scheduleRecalc()
  }

  function onWindowResize() {
    if (destroyed) return
    display?.invalidatePosition()
    scheduleRecalc()
  }

  /* ---- 回合结束后的三条建议(虚影呈现, 不用 chip) ---- */

  function currentTurnText() {
    if (!Array.isArray(turnSuggestions) || turnSuggestions.length === 0) return null
    const index = Math.min(Math.max(turnSuggestIndex, 0), turnSuggestions.length - 1)
    const text = turnSuggestions[index]
    return typeof text === 'string' && text.trim() !== '' ? text : null
  }

  function clearTurnSuggestions() {
    if (waitingFor === 'suggest') lastSuggestKey = ''
    stopWaiting('suggest')
    suggestSeq++
    turnSuggestions = []
    turnSuggestIndex = 0
    turnGhostAt = -1
  }

  function acceptTurnSuggestion(model) {
    const text = currentTurnText()
    if (text === null || turnGhostAt < 0) return false
    const at = turnGhostAt
    if (insertRepeated(model, at, text, 'turn') === true) {
      clearTurnSuggestions()
      hideNow()
      return true
    }
    const ok = insertReplacing(model, at, at, text)
    if (!ok) return false
    /* 接受后仍可 Tab 切换到下一条: 用 round 承载整组建议 */
    round = {
      list: turnSuggestions.map((item) => ({ insert: item })),
      index: Math.min(Math.max(turnSuggestIndex, 0), turnSuggestions.length - 1),
      start: at,
      end: at + text.length,
      inserted: text,
    }
    markAccepted(text, 'suggest')
    clearTurnSuggestions()
    recalcSoon()
    return true
  }

  function cycleTurnSuggestion() {
    if (turnSuggestIndex + 1 >= turnSuggestions.length) return false
    turnSuggestIndex++
    recalcSoon()
    return true
  }

  function scheduleSuggest() {
    if (suggestTimer) { clearTimeout(suggestTimer); suggestTimer = 0 }
    suggestTimer = setTimeout(() => {
      suggestTimer = 0
      fireSuggest()
    }, 800)
  }

  function fireSuggest() {
    if (layerOn('suggest') !== true) return
    if (destroyed || ed === null) return
    if (!readModelEnabled()) return
    if (conversationRunning() || !readEnabled() || !isEffectivelyEmpty(editorFullText())) return
    const transcript = harvestTranscript()
    if (transcript.length < 2) return
    if (engine.containsSensitive(transcript)) return
    const key = engine.predictionKey(currentSessionId(), [routeForRequest(), predictionOptions(), config.readTuning('history'), transcript])
    if (key === lastSuggestKey) return
    lastSuggestKey = key
    suggestDiag.lastRequestAt = Date.now()
    const seq = ++suggestSeq
    const releaseKey = () => { if (lastSuggestKey === key && seq === suggestSeq) lastSuggestKey = '' }
    console.debug('[super-vibe-bot] suggest request', JSON.stringify({ transcript: transcript.length }))
    try {
      startWaiting('suggest')
      fetch(API_BASE + '/suggest', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          context: {
            transcript: transcript.slice(-config.readTuning('history')).map(row => ({kind:row.kind,text:row.text.slice(0,240)})),
            sessionId: currentSessionId(),
            skipped: feedback.snapshot(),
            route: routeForRequest(),
            fallback: readFallbackEnabled() ? 'same-provider' : 'none',
            ...predictionOptions(),
          },
        }),
      }).then((resp) => {
        if (!resp.ok) throw new Error('HTTP ' + resp.status)
        return resp.json()
      }).then((body) => {
        if (seq !== suggestSeq || destroyed) return
        stopWaiting('suggest')
        if (!readModelEnabled() || key !== engine.predictionKey(currentSessionId(), [routeForRequest(), predictionOptions(), config.readTuning('history'), harvestTranscript()])) return
        if (!body?.ok) { releaseKey(); return }
        const data = body.data !== null && typeof body.data === 'object' ? body.data : {}
        const list = Array.isArray(data.suggestions)
          ? data.suggestions.filter((item) => typeof item === 'string' && item.trim() !== '')
          : []
        suggestDiag.lastOk = true
        suggestDiag.lastCount = list.length
        suggestDiag.lastError = ''
        console.debug('[super-vibe-bot] suggest ok', JSON.stringify({ count: list.length }))
        if (list.length === 0) { releaseKey(); clearTurnSuggestions(); return }
        turnSuggestions = feedback.filter(list).filter(text => engine.reusableCandidate(text, '')).slice(0, config.readTuning('count'))
        turnSuggestIndex = 0
        recalcSoon() /* 直接以虚影显示, 不做 chip */
      }).catch((error) => {
        if (seq !== suggestSeq || destroyed) return
        stopWaiting('suggest')
        releaseKey()
        suggestDiag.lastOk = false
        suggestDiag.lastError = error instanceof Error ? error.message : String(error)
        console.debug('[super-vibe-bot] suggest failed', suggestDiag.lastError)
      })
    } catch (error) {
      stopWaiting('suggest')
      releaseKey()
      void error
    }
  }
  refs.suggestManual = () => {
    lastSuggestKey = ''
    fireSuggest()
  }
  refs.dumpState = dumpState


  /* ---- wiring ---- */

  function arm() {
    document.addEventListener('keydown', onDocumentKeydownCapture, true)
    document.addEventListener('mousedown', onDocumentMousedownCapture, true)
    document.addEventListener('selectionchange', onDocumentSelectionChange, false)
    document.addEventListener('scroll', onDocumentScrollCapture, true)
    window.addEventListener('resize', onWindowResize, false)
    window.addEventListener(NS + ':dicts', onWindowDicts, false)
    window.addEventListener(NS + ':display', recalcSoon)
    window.addEventListener(NS + ':keys', updateStatus)
    window.visualViewport?.addEventListener('resize', onWindowResize)
    window.visualViewport?.addEventListener('scroll', onWindowResize)

    try {
      mutationObserver = new MutationObserver(() => { scheduleRescan() })
      mutationObserver.observe(document.documentElement, { childList: true, subtree: true })
    } catch (error) {
      mutationObserver = null
    }
    try {
      if (typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(() => {
          if (destroyed) return
          display?.invalidatePosition()
          scheduleRecalc()
        })
      }
    } catch (error) {
      resizeObserver = null
    }

    rescanNow()
    /* 回合结束检测: 不看宿主的 running 属性(不同版本落点不同),
       而是看对话内容的签名是否连续两个周期稳定 —— 流式输出时会一直变,
       停下来就稳定, 此时触发一次建议。 */
    let lastSig = ''
    let stableSig = ''
    suggestWatch = setInterval(() => {
      if (destroyed) return
      checkSession()
      const running = conversationRunning()
      const transcript = harvestTranscript()
      if (transcript.length === 0) return
      const sig = engine.predictionKey(session, transcript)
      if (running) { clearTurnSuggestions(); cancelPredict(); llmCand = null; hideNow(); lastSig = sig; stableSig = ''; return }
      if (sig !== lastSig) { lastSig = sig; return }
      if (sig !== stableSig) {
        stableSig = sig
        suggestDiag.lastTrigger = 'stable'
        if (isEffectivelyEmpty(editorFullText()) && !blurred) {
          llmCand = null
          clearTurnSuggestions()
          cancelPredict()
          recalcSoon()
        }
        scheduleSuggest()
      }
    }, 1200)
  }

  function disarm() {
    destroyed = true
    cancelPredict()
    document.removeEventListener('keydown', onDocumentKeydownCapture, true)
    document.removeEventListener('mousedown', onDocumentMousedownCapture, true)
    document.removeEventListener('selectionchange', onDocumentSelectionChange, false)
    document.removeEventListener('scroll', onDocumentScrollCapture, true)
    window.removeEventListener('resize', onWindowResize, false)
    window.removeEventListener(NS + ':dicts', onWindowDicts, false)
    window.removeEventListener(NS + ':display', recalcSoon)
    window.removeEventListener(NS + ':keys', updateStatus)
    window.visualViewport?.removeEventListener('resize', onWindowResize)
    window.visualViewport?.removeEventListener('scroll', onWindowResize)
    if (mutationObserver !== null) { try { mutationObserver.disconnect() } catch (e) { void e } mutationObserver = null }
    if (recalcTimer) { clearTimeout(recalcTimer); recalcTimer = 0 }
    if (rescanTimer) { clearTimeout(rescanTimer); rescanTimer = 0 }
    if (suggestTimer) { clearTimeout(suggestTimer); suggestTimer = 0 }
    if (suggestWatch) { clearInterval(suggestWatch); suggestWatch = 0 }
    /* pending 节流写入立刻落地, 学习与飞轮数据不丢 */
    flushStores()
  }

  arm()
  return () => {
    disarm()
    detach()
  }
}

  return { GhostLayer }
})

/* ---- src/client/entry.js ---- */
GC.define("entry", function (require) {
  'use strict'
  const { NS, SETTINGS_KEY } = require('constants')
  const { GhostLayer } = require('overlay')
  const { GhostSettingsCard } = require('settings-card')
  const { messageOf } = require('runtime')
  const { setShortcutsRef } = require('config')
  require('bridge')

  const name = NS
  const inject = []
function apply(ctx) {
  /* 宿主快捷键服务: 只读, 用于设置页里的冲突检测 */
  try {
    ctx.inject(['shortcuts'], (shortcutCtx) => {
      let service = null
      try { service = shortcutCtx.shortcuts } catch (error) { void error }
      if ((service === null || service === undefined) && typeof shortcutCtx.get === 'function') {
        try { service = shortcutCtx.get('shortcuts') } catch (error) { void error }
      }
      if (service !== null && service !== undefined && typeof service.describeBinding === 'function') setShortcutsRef(service)
    })
  } catch (error) {
    void error
  }
  ctx.inject(['slots'], (slotCtx) => {
    const slots = slotCtx.get('slots')
    if (slots === undefined || slots === null || typeof slots.inject !== 'function'
      || typeof slots.register !== 'function') return
    /* effect() lives on the injected slotCtx scope (see dsh-ide-git). */
    const offOverlay = () => slots.inject('conversation.input.overlay', () => slots.register(
      { name: 'conversation.input.overlay', id: 'ghost-text', order: 50, locale: NS },
      GhostLayer,
    ))
    /* 设置卡片: 挂到插件详情页(plugins.bundle.config, key = 包名) */
    const offCard = () => slots.inject('plugins.bundle.config', () => slots.register(
      { name: 'plugins.bundle.config', key: SETTINGS_KEY, locale: NS },
      GhostSettingsCard,
    ))
    if (typeof slotCtx.effect === 'function') {
      slotCtx.effect(() => {
        const offA = offOverlay()
        const offB = offCard()
        return () => {
          try { offA() } catch (error) { void error }
          try { offB() } catch (error) { void error }
        }
      }, 'super-vibe-bot: slots')
    } else {
      try { offOverlay() } catch (error) { console.warn('[super-vibe-bot] overlay seat registration failed: ' + messageOf(error)) }
      try { offCard() } catch (error) { console.warn('[super-vibe-bot] settings card registration failed: ' + messageOf(error)) }
    }
  })
}

  return { name, inject, apply }
})

    return GC.require('entry')
  },
})
