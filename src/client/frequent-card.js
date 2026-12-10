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
  const sectionTitle = { margin: '14px 0 6px', fontWeight: 600, fontSize: '13px' }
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
      E('div', { style: sectionTitle }, t('frequent.title')),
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
