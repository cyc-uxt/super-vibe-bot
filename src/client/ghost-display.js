GC.define('ghost-display', function (require) {
  'use strict'
  const { GHOST_MAX_CHARS, GHOST_COLOR_LOCAL, GHOST_COLOR_LLM, GHOST_COLOR_SUGGEST } = require('constants')
  const { currentKeyConfig } = require('config')
  const { t, dir } = require('i18n')

function createDisplay(ed) {
  let ghostEl = null
  createGhost()
  function createGhost() {
    ghostEl = document.createElement('span')
    ghostEl.setAttribute('data-ghost-inline', '')
    ghostEl.setAttribute('aria-hidden', 'true')
    ghostEl.style.position = 'fixed'
    ghostEl.style.pointerEvents = 'none'
    ghostEl.style.zIndex = '30' /* 低于宿主弹层: 菜单/弹窗永远盖住虚影 */
    ghostEl.style.whiteSpace = 'pre'
    ghostEl.style.overflow = 'hidden'
    ghostEl.style.display = 'none'
    ghostEl.style.color = 'var(--dsw-alias-fg-muted, rgba(128,128,128,.55))'
    ghostEl.style.opacity = '0.85'
    document.body.appendChild(ghostEl)
  }

  function paintInline(rect, insertText, tier) {
    if (ghostEl === null) return
    if (rect === null || rect === undefined) { hideDisplay(); return }
    try {
      const cs = window.getComputedStyle(ed, null)
      const items = ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'letterSpacing', 'wordSpacing']
      for (const item of items) ghostEl.style[item] = cs[item]
      const lineH = Number.isFinite(parseFloat(cs.lineHeight)) ? cs.lineHeight : (rect.height || 20) + 'px'
      ghostEl.style.lineHeight = lineH
      const shown = insertText.length > GHOST_MAX_CHARS ? insertText.slice(0, GHOST_MAX_CHARS) + '…' : insertText
      ghostEl.textContent = shown
      ghostEl.style.color = tier === 'llm' ? GHOST_COLOR_LLM : (tier === 'suggest' ? GHOST_COLOR_SUGGEST : GHOST_COLOR_LOCAL)
      ghostEl.setAttribute('data-ghost-tier', tier === 'pending' ? 'pending' : 'text')

      /* 夹在输入框内容区内: 行尾剩余空间不足就折到下一行行首,
         再不行就上移/裁剪 —— 否则整句会铺到卡片外面去。 */
      const edRect = ed.getBoundingClientRect()
      const padLeft = parseFloat(cs.paddingLeft) || 0
      const padRight = parseFloat(cs.paddingRight) || 0
      const padBottom = parseFloat(cs.paddingBottom) || 0
      const contentLeft = edRect.left + padLeft
      const contentRight = edRect.right - padRight
      const contentBottom = edRect.bottom - padBottom
      const linePx = parseFloat(lineH) || rect.height || 18
      let left = rect.left
      let top = rect.top
      const MIN_ROOM = 48
      if (left > contentRight - MIN_ROOM) {
        left = contentLeft
        top = rect.top + linePx
      }
      if (top + linePx > contentBottom) top = Math.max(edRect.top, contentBottom - linePx)
      if (left < contentLeft) left = contentLeft
      const maxWidth = Math.max(40, contentRight - left)
      ghostEl.style.left = left + 'px'
      ghostEl.style.top = top + 'px'
      ghostEl.style.maxWidth = maxWidth + 'px'
      ghostEl.style.display = 'block'
      setGhostActive(true) /* 虚影优先于 placeholder */
    } catch (error) {
      void error
      hideDisplay()
    }
  }

    function setGhostActive(on) {
    const card = ed !== null ? ed.closest('[data-composer-card]') : null
    if (card === null) return
    try {
      if (on === true) card.setAttribute('data-ghost-active', '1')
      else card.removeAttribute('data-ghost-active')
    } catch (error) {
      void error
    }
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
  const buttons = ['accept','next','hide'].map(name => {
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
    @media (prefers-color-scheme:dark){[data-svb-status]{color-scheme:dark;color:var(--dsw-alias-fg-muted,#b1bdce)}}
    @media (prefers-reduced-motion:reduce){[data-ghost-inline][data-ghost-tier="pending"],[data-svb-status] .svb-dots{animation:none}}`
  document.head.appendChild(css)
  document.body.appendChild(bar)

  function status(text, index, count, canNext, busy) {
    const card = ed.closest('[data-composer-card]') || ed
    const box = card.getBoundingClientRect()
    const left = Math.max(4, box.left)
    const width = Math.min(box.right, window.innerWidth - 4) - left
    if (width < 140 || box.top < 37 || box.top >= window.innerHeight) {
      bar.style.display = 'none'
      return
    }
    bar.dir = dir()
    preview.textContent = text || t('status.thinking')
    counter.textContent = count ? (index + 1) + '/' + count : ''
    counter.hidden = !count
    dots.hidden = !busy
    const bindings = [currentKeyConfig().accept, 'Shift+Esc', 'Esc']
    buttons.forEach(({group, key, label, name}, i) => {
      group.hidden = i === 0 ? !count : i === 1 && !canNext
      key.textContent = bindings[i]
      label.textContent = t('status.' + name)
    })
    bar.toggleAttribute('data-waiting', !count)
    bar.toggleAttribute('data-compact', width < 480)
    bar.toggleAttribute('data-small', width < 320)
    Object.assign(bar.style, {display:'flex', left:left+'px', width:width+'px', top:(box.top - 6)+'px', transform:'translateY(-100%)'})
  }

  function hideDisplay() {
    ghostEl.style.display = bar.style.display = 'none'
    setGhostActive(false)
  }
  function destroyDisplay() {
    hideDisplay()
    ghostEl.remove()
    css.remove()
    bar.remove()
  }
  return {ghostEl, paintInline, status, hideDisplay, destroyDisplay}

}
  return { createDisplay }
})
