/** Latest input wins within a session. Probe without a key sees all sessions. */
import { PREDICT_TIMEOUT_MS } from './constants.js'

const active = new Map()
export function sessionKey(context) {
  return typeof context?.sessionId === 'string' ? context.sessionId : ''
}
export function isPredictInFlight(key) {
  return key === undefined ? active.size > 0 : active.has(key)
}
export function resetStalePredictLock() {
  for (const [key, job] of active) {
    if (Date.now() - job.start < PREDICT_TIMEOUT_MS + 5000) continue
    active.delete(key)
    job.owner.abort()
  }
}
export function abortInflight(key = '') {
  active.get(key)?.owner.abort()
}
export function beginPredict(owner, key = '') {
  active.set(key, { owner, start: Date.now() })
}
export function endPredict(owner, key = '') {
  if (active.get(key)?.owner === owner) active.delete(key)
}
