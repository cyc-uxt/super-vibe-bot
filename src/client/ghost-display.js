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
