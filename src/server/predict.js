/**
 * Single-sentence prediction tier: schedule -> route -> one attempt -> clean.
 *
 * Diagnostics (last raw output, chunk histogram, error, attempts) are kept here
 * because /health and /predict?debug=1 both read them.
 */
import { bestThree } from './candidates.js'
import { buildPredictUserPrompt, DSH_SYSTEM_PROMPT } from './prompts.js'
import { pickRoute } from './route-picker.js'
import { recordMetric } from './metrics.js'
import { resolveLlm } from './llm.js'
import { attemptPredict } from './predict-attempt.js'
import { buildAttemptRoutes, isBadRoute, markBadRoute, routeFromContext } from './predict-route.js'
import { resetRouteCache } from './route-picker.js'
import { abortInflight, beginPredict, endPredict, resetStalePredictLock } from './predict-lock.js'
import { recordPredictError, recordPrediction } from './predict-diagnostics.js'
import { containsSensitive } from '../shared/guard.js'
import { sessionKey } from './predict-lock.js'
import { PREDICT_TIMEOUT_MS } from './constants.js'

export async function runPredict(prefix, context, disconnected) {
  if (disconnected?.aborted) return { ok: false, error: { code: 'canceled' } }
  if (containsSensitive([prefix, context])) return { ok: false, error: { code: 'private-input', message: 'Prediction skipped' } }
  const key = sessionKey(context)
  resetStalePredictLock()
  /* 新输入优先: 取消在途请求再发新的。单飞锁 + 高延迟会把后续请求全部挡掉,
     导致用户越打字越拿不到结果。 */
  abortInflight(key)
  const llm = resolveLlm()
  if (llm === null) return { ok: false, error: { code: 'llm-unavailable', message: 'harness llm service is not available here' } }
  const controller = new AbortController()
  const onClose = () => controller.abort()
  disconnected?.addEventListener('abort', onClose, { once: true })
  beginPredict(controller, key)
  const timer = setTimeout(() => { try { controller.abort() } catch (error) { void error } }, PREDICT_TIMEOUT_MS)
  try {
    const picked = await pickRoute(llm)
    const override = routeFromContext(context)
    /* 默认只打一个路由; 只有用户显式开启同 provider 回退才会扩展 */
    const routes = await buildAttemptRoutes(llm, picked, override, context)
    const messages = [{ role: 'user', content: [{ type: 'text', text: buildPredictUserPrompt(prefix, context) }] }]
    /* 跳过近期实测不可用的路由(绝不因此绕到别的 provider) */
    const healthyRoutes = routes.filter((route) => !isBadRoute(route))
    const attemptRoutes = healthyRoutes.length > 0 ? healthyRoutes : routes
    const attempts = []
    let text = ''
    let counts = {}
    for (const route of attemptRoutes) {
      if (controller.signal.aborted) break
      let attempt = null
      const attemptStartedAt = Date.now()
      try {
        attempt = await attemptPredict(llm, route, messages, context, controller, DSH_SYSTEM_PROMPT)
      } catch (error) {
        attempts.push({ provider: route.provider, model: route.model, error: error instanceof Error ? error.message : String(error) })
        recordMetric({
          kind: 'predict',
          provider: route.provider,
          model: route.model,
          ms: Date.now() - attemptStartedAt,
          ok: false,
          inputTokens: 0,
          outputTokens: 0,
          chars: 0,
        })
        continue
      }
      attempts.push({ provider: route.provider, model: route.model, chunks: attempt.counts, textLen: attempt.text.length, finish: attempt.finish ?? null })
      recordMetric({
        kind: 'predict',
        provider: route.provider,
        model: route.model,
        ms: attempt.ms,
        ok: attempt.text.trim() !== '',
        inputTokens: attempt.usage === null ? 0 : Number(attempt.usage.inputTokens) || 0,
        outputTokens: attempt.usage === null ? 0 : Number(attempt.usage.outputTokens) || 0,
        chars: attempt.text.length,
      })
      counts = attempt.counts
      if (controller.signal.aborted) break
      if (attempt.text.trim() !== '') { text = attempt.text; break }
      markBadRoute(route) /* 空返回: 记下来, 10 分钟内不优先 */
    }
    if (controller.signal.aborted || containsSensitive(text)) return { ok: false, error: { code: 'discarded', message: 'Canceled or private result' } }
    if (text.trim() === '' && attempts.length > 0) {
      const finish = attempts[attempts.length - 1].finish
      if (finish !== null && finish !== undefined && finish.kind !== 'stop') {
        recordPredictError('empty prediction (finish=' + finish.kind + (typeof finish.code === 'string' ? ', code=' + finish.code : '') + ')')
      }
    }
    recordPrediction({ raw: '', chunkTypes: counts, attempts })
    const candidates = bestThree(text, prefix, context)
    if (candidates.length === 0) return { ok: true, data: { text: '', candidates: [] } }
    return { ok: true, data: { text: candidates[0], candidates } }
  } catch (error) {
    resetRouteCache()
    const message = error instanceof Error ? error.message : String(error)
    recordPredictError(message)
    return { ok: false, error: { code: 'predict-failed', message } }
  } finally {
    disconnected?.removeEventListener('abort', onClose)
    clearTimeout(timer)
    endPredict(controller, key)
  }
}


