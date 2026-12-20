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
