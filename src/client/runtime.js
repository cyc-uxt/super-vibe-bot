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
