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
