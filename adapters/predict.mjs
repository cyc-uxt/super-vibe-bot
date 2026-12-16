/** Optional API for a host that owns the input box. No credentials or connections are discovered. */
import { containsSensitive, reusableCandidate } from '../src/shared/guard.js'
import { rankSuggestions, relatedDraft, recallDraft, freshChoices } from '../src/shared/rank.js'
import { completeFor } from './common.mjs'
import { buildPredictUserPrompt, PREDICT_SYSTEM_PROMPT } from '../src/server/prompts.js'
import { parseCandidates } from '../src/server/candidates.js'

/** Return a callback for a trusted server-side host. Pass the full chat completions URL. */
export function chatProvider({url, model, apiKey, fetchImpl = fetch}) {
  const endpoint = new URL(url)
  if (endpoint.username || endpoint.password || !(endpoint.protocol === 'https:' ||
    (endpoint.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname)))) throw Error('HTTPS or loopback required')
  if (!model) throw Error('model is required')
  return async ({prompt,signal}) => {
    const headers = {'Content-Type':'application/json'}
    if (apiKey) headers.Authorization = 'Bearer ' + apiKey
    const response = await fetchImpl(endpoint, {
      method:'POST', redirect:'error', signal, headers,
      body:JSON.stringify({model,stream:false,messages:[{role:'system',content:PREDICT_SYSTEM_PROMPT},{role:'user',content:prompt}]})
    })
    if (!response.ok) throw Error('Prediction HTTP ' + response.status)
    return (await response.json()).choices?.[0]?.message?.content ?? ''
  }
}

/** rpc must unwrap JSON-RPC results and enable experimentalApi on the existing client. */
export function codexProvider({rpc,threadId,expectedTurnId}) {
  if (typeof rpc !== 'function' || !threadId || !expectedTurnId) throw Error('Loaded Codex thread + current turn required')
  return async ({prompt,signal}) => {
    const result = await rpc('thread/sample',{threadId,expectedTurnId,
      prompt:PREDICT_SYSTEM_PROMPT+'\n'+prompt,disableMcp:true},signal)
    return result.sourceTurnId === expectedTurnId ? result.text ?? '' : ''
  }
}

export async function predictDraft({draft='',rows=[],skipped=[],model,signal,timeout=6000,statOf}) {
  signal?.throwIfAborted()
  const recent = rows.slice(-12)
  if (containsSensitive([draft,recent,skipped])) return {source:'private',items:[]}
  const local = relatedDraft(draft,recent) || recallDraft(draft,recent)
  if (local && freshChoices([local.text],skipped).length) return {source:local.type, items:[local.text]}
  const dict = draft.trim() ? completeFor(draft,5) : []
  const fallback = {source:'dictionary',items:freshChoices(dict.map(entry=>entry.insert), skipped)}
  if (!model || /\/[\w]*$/.test(draft)) return fallback
  const abort = new AbortController()
  const onAbort = () => abort.abort()
  signal?.addEventListener('abort',onAbort,{once:true})
  const timer = setTimeout(onAbort,timeout)
  try {
    const prompt = buildPredictUserPrompt(draft.slice(-400), {transcript:recent,skipped,hints:dict.map(entry=>entry.text)})
    if (containsSensitive(prompt)) return fallback
    const text = await Promise.race([model({prompt,signal:abort.signal}),new Promise(resolve=>{
      abort.signal.addEventListener('abort',()=>resolve(''),{once:true})
    })])
    signal?.throwIfAborted()
    if (abort.signal.aborted || typeof text !== 'string' || containsSensitive(text)) return fallback
    const items = rankSuggestions(freshChoices(parseCandidates(text,draft),skipped).filter(s=>reusableCandidate(s,draft)),draft,recent,statOf)
    return items.length ? {source:'model',items:items.slice(0,3)} : fallback
  } catch {
    signal?.throwIfAborted()
    return fallback
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort',onAbort)
  }
}
