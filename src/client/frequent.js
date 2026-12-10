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
