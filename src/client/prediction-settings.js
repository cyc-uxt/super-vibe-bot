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
