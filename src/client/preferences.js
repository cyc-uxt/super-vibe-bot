GC.define('preferences', function (require) {
  'use strict'
  const React = require('react')
  const E = React.createElement
  const config = require('config')
  const { getLang } = require('i18n')
  const { API_BASE, VERSION } = require('constants')
  const { labels } = require('preferences-text')
  const modes = ['inline', 'bar', 'both']

  async function updateRequest(action, payload = {}) {
    const response = await fetch(API_BASE + '/update/' + action, {
      method: 'POST',
      headers: {'content-type':'application/json', 'x-svb-update':'settings'},
      body: JSON.stringify(payload),
    })
    if (!response.ok) throw Error('Update unavailable')
    const result = await response.json()
    if (!result.ok) throw Error('Update unavailable')
    return result.data
  }

  function Preferences() {
    const [mode, changeMode] = React.useState(config.displayMode)
    const [state, setState] = React.useState({phase:'idle'})
    const l = labels(getLang())
    const phase = state.phase
    const busy = phase === 'checking' || phase === 'installing'
    const button = {border:'1px solid var(--dsw-alias-border-l2,#8885)',borderRadius:7,
      color:'inherit',background:'transparent',padding:'5px 10px',fontSize:12,cursor:'pointer'}
    const row = {display:'flex', flexWrap:'wrap', gap:8, alignItems:'center'}
    const action = (text, onClick, props={}) => E('button',{type:'button',style:button,onClick,...props},text)
    const check = async () => {
      setState({phase:'checking'})
      try {
        const result = await updateRequest('check')
        setState({...result,phase:result.available?'available':result.current===VERSION?'current':'restart'})
      } catch { setState({phase:'error'}) }
    }
    const install = async () => {
      setState({...state,phase:'installing'})
      try {
        await updateRequest('install', {ticket:state.ticket, version:state.latest})
        setState({phase:'restart'})
      } catch { setState({...state,phase:'failed'}) }
    }
    return E('section', {'data-svb-preferences':'',style:{display:'grid',minWidth:0,gap:10,fontSize:13}},
      E('div',{style:row},
        E('strong',{style:{fontSize:15}}, 'Super Vibe Bot'),
        E('span',{style:{opacity:.7}},'v'+VERSION),
        action(phase==='checking'?l.checking:l.check,check,{disabled:busy || phase==='restart','data-svb-check':''})),
      phase!=='idle' && phase!=='checking' && E('div',{role:'status',style:{...row,lineHeight:1.6}},
        phase==='available' && E('strong', {dir:'ltr'},'v'+state.current+' → v'+state.latest),
        phase==='available' && state.ticket && action(l.install,install,{'data-svb-install':''}),
        phase==='available' && action(l.cancel,()=>setState({phase:'idle'})),
        phase!=='available' && E('span',null,l[phase]),
        (phase==='available' || phase==='failed' || phase==='error') &&
          E('a',{href:state.url || 'https://github.com/cyc-uxt/super-vibe-bot/releases/latest',target:'_blank',rel:'noopener noreferrer'},l.release),
        phase==='available' && E('small',{style:{width:'100%',opacity:.8}},state.ticket?l.manualRestart:l.manual)),
      E('div',{style:{...row,marginTop:5},role:'group','aria-label':l.title},
        E('strong',null,l.title),
        ...modes.map(value=>action(l[value],()=>{
          config.setDisplayMode(value)
          changeMode(value)
        },{key:value,'data-svb-mode':value,'aria-pressed':mode===value,
          style:mode!==value ? button : {...button,background:'var(--dsw-alias-accent-solid,#265eb9)',color:'white',borderColor:'transparent'}}))),
      E('small',{style:{opacity:.75,lineHeight:1.55}},l.note))
  }
  return { Preferences }
})
