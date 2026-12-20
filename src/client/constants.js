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
  const PREDICT_MIN_PREFIX = 2
  const PREDICT_CACHE_MAX = 50

  const GHOST_COLOR_LOCAL = 'var(--dsw-alias-fg-muted, rgba(128,128,128,.55))'
  const GHOST_COLOR_LLM = 'var(--dsw-alias-accent-muted, rgba(96,140,215,.6))'
  const GHOST_COLOR_SUGGEST = 'var(--dsw-alias-fg-muted, rgba(150,120,60,.65))'

  return {
    NS, SETTINGS_KEY, API_BASE, VERSION: '__SVB_VERSION__',
    LS_LEARNED, LS_ENABLED, LS_ACCEPTED, LS_CUSTOM, LS_KEYS, LS_MODEL,
    LS_ROUTE, LS_EFFORT, LS_FALLBACK, LS_LAYERS, LS_LANG, LS_FREQUENT_UPLOAD,
    LEARNED_CAP, ACCEPTED_CAP, WRITE_THROTTLE_MS, RECALC_DEBOUNCE_MS,
    RESCAN_THROTTLE_MS, GHOST_MAX_CHARS, PREDICT_IDLE_MS, PREDICT_MIN_PREFIX,
    PREDICT_CACHE_MAX, GHOST_COLOR_LOCAL, GHOST_COLOR_LLM, GHOST_COLOR_SUGGEST,
  }
})
