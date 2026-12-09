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
