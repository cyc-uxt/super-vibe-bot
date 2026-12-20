import { pickRoute } from './route-picker.js'
import { routeFromContext } from './predict-route.js'
import { supportedReasoningEfforts } from './predict-attempt.js'

// null means the host could not tell us. An empty list means no reasoning control.
export async function predictionLevels(llm, body) {
  if (typeof llm?.resolveModelInfo !== 'function') return null
  try {
    const route = routeFromContext(body) || await pickRoute(llm)
    const info = await llm.resolveModelInfo(route.provider, route.model, AbortSignal.timeout(4000))
    return info ? supportedReasoningEfforts(info) : null
  } catch {
    return null
  }
}
