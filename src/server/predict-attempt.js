/**
 * One model call, drained with a hard budget.
 *
 * The adapter defaults to low or the lowest supported effort (prediction must
 * be fast, not thoughtful). A client may request `host` to leave the effort at
 * the host's default or name any level the model supports; unsupported levels
 * fall back to the lowest. The stream is drained with Promise.race against a
 * timer because some adapters ignore abort and would otherwise hold the
 * single-flight lock forever.
 */
import { randomUUID } from 'node:crypto'
import { PREDICT_MAX_CHARS, predictionBudget, PREDICT_TIMEOUT_MS } from './constants.js'
import { PREDICT_SYSTEM_PROMPT } from './prompts.js'
import { recordPredictError } from './predict-diagnostics.js'

/* DSH reports supported thinking levels in ascending order today, but do not
   depend on that order: the first entry used to be taken as the lowest level. */
const REASONING_EFFORT_ORDER = ['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

export function supportedReasoningEfforts(model) {
  try {
    const efforts = model !== null && model !== undefined && model.reasoning !== null && model.reasoning !== undefined
      ? model.reasoning.efforts
      : null
    if (!Array.isArray(efforts)) return []
    return efforts
      .filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.id === 'string' && entry.id !== '')
      .map((entry) => entry.id)
  } catch (error) {
    return []
  }
}

export function lowestReasoningEffort(model) {
  const efforts = supportedReasoningEfforts(model)
  if (efforts.length === 0) return undefined
  let best
  let bestRank = Infinity
  for (const id of efforts) {
    const rank = REASONING_EFFORT_ORDER.indexOf(id)
    const score = rank === -1 ? REASONING_EFFORT_ORDER.length : rank
    if (score < bestRank) {
      bestRank = score
      best = id
    }
  }
  return best
}

/* 'auto' prefers low, 'lowest' explicitly selects the minimum;
   `host` -> leave reasoningEffort unset so the host resolves its default;
   an explicit level -> use it only when the model supports it, else fall back. */
export function resolveReasoningEffort(model, requested) {
  const efforts = supportedReasoningEfforts(model)
  if (efforts.length === 0) return undefined
  const choice = typeof requested === 'string' ? requested.trim().toLowerCase() : ''
  if (choice === 'host') return undefined
  if (choice === '' || choice === 'auto') return efforts.includes('low') ? 'low' : lowestReasoningEffort(model)
  return efforts.includes(choice) ? choice : lowestReasoningEffort(model)
}

// Older DSH versions ignore the prepareCall callback. Resolve controls first.
export async function predictionControls(llm, route, context, signal) {
  const config = { ...route, maxTokens: predictionBudget(context?.maxTokens) }
  const requested = context?.reasoningEffort
  if (typeof llm.resolveModelInfo === 'function' && requested !== 'host') {
    try {
      const info = await llm.resolveModelInfo(route.provider, route.model, signal)
      const effort = resolveReasoningEffort(info, requested)
      if (effort !== undefined) config.reasoningEffort = effort
    } catch {
      signal.throwIfAborted()
      // If metadata is unavailable the prepare callback can still supply it.
    }
  }
  return config
}

/* 客户端会把当前会话 id 随请求发来(一次性调用带上它更接近宿主原生形态) */
export function sessionIdOf(context) {
  if (context === null || context === undefined || typeof context !== 'object') return undefined
  return typeof context.sessionId === 'string' && context.sessionId !== '' ? context.sessionId : undefined
}

/* 单次尝试: 用指定 provider/model 发一次请求, 返回文本与 chunk 统计 */
export async function attemptPredict(llm, route, messages, context, controller, systemPrompt) {
  controller.signal.throwIfAborted()
  let timer, cancel
  const stop = new Promise((_, reject) => {
    cancel = () => reject(controller.signal.reason || new Error('prediction canceled'))
    controller.signal.addEventListener('abort', cancel, { once:true })
    timer = setTimeout(() => controller.abort(), PREDICT_TIMEOUT_MS)
  })
  try {
    return await Promise.race([collectPrediction(llm, route, messages, context, controller, systemPrompt), stop])
  } finally {
    clearTimeout(timer)
    controller.signal.removeEventListener('abort', cancel)
  }
}

async function collectPrediction(llm, route, messages, context, controller, systemPrompt) {
  const config = await predictionControls(llm, route, context, controller.signal)
  const startedAt = Date.now()
  const counts = {}
  let text = ''
  let usage = null
  let finish = null
  let stream = null
  const systemText = typeof systemPrompt === 'string' && systemPrompt !== '' ? systemPrompt : PREDICT_SYSTEM_PROMPT
  try {
    if (typeof llm.prepareCall === 'function') {
      const prepared = await llm.prepareCall(config, controller.signal, (controls, model) => {
        /* Prefer low, then the lightest supported level. */
        const requested = context !== null && typeof context === 'object' ? context.reasoningEffort : undefined
        const effort = resolveReasoningEffort(model, requested)
        return effort === undefined ? controls : Object.assign({}, controls, { reasoningEffort: effort })
      })
      if (prepared !== null && prepared !== undefined && typeof prepared.stream === 'function') {
        stream = prepared.stream(Object.assign({}, prepared.config, {
          messages,
          system: systemText,
          purpose: 'super-vibe-bot',
          sessionId: sessionIdOrFallback(context),
          signal: controller.signal,
        }))
      }
    }
  } catch (error) {
    recordPredictError(error instanceof Error ? error.message : String(error))
    stream = null
  }
  controller.signal.throwIfAborted()
  if (stream === null) {
    stream = llm.stream(Object.assign({}, config, {
      messages,
      system: systemText,
      sessionId: sessionIdOrFallback(context),
      signal: controller.signal,
    }))
  }
  /* 硬预算: 底层流即使不响应 abort 也不会把调用永久挂住 */
  const drain = (async () => {
    for await (const chunk of stream) {
      controller.signal.throwIfAborted()
      if (chunk === null || typeof chunk !== 'object') continue
      const type = typeof chunk.type === 'string' ? chunk.type : 'unknown'
      if (type === 'usage' && chunk.usage !== null && typeof chunk.usage === 'object') usage = chunk.usage
      if (type === 'finish') {
        /* DSH adapters report terminal outcomes as a finish chunk rather than
           throwing. Keep its kind/code so an empty text answer is diagnosable
           (max-tokens vs provider error) instead of looking like a blank slot. */
        const reason = chunk.reason !== null && typeof chunk.reason === 'object' ? chunk.reason : null
        const kind = reason !== null && typeof reason.kind === 'string'
          ? reason.kind
          : (typeof chunk.reason === 'string' ? chunk.reason : 'unknown')
        const failure = reason !== null && reason.failure !== null && typeof reason.failure === 'object' ? reason.failure : null
        finish = failure !== null && typeof failure.code === 'string' ? { kind, code: failure.code } : { kind }
      }
      counts[type] = (counts[type] || 0) + 1
      if (type === 'text-delta' && typeof chunk.text === 'string' && chunk.text !== '') {
        text += chunk.text
        if (text.length >= PREDICT_MAX_CHARS * 4) break
      }
    }
  })()
  await drain
  return { text, counts, usage, ms: Date.now() - startedAt, finish }
}

/* 设置页里选定的 provider/model 随请求发来; 先试它, 失败再回落到默认路由 */
/* opencode-go 等 provider 强制要求会话标识(x-opencode-session), 缺了直接 400。
   客户端会带真实 sessionId; 万一没带, 用进程内稳定的兜底 id 而不是空值。 */
const FALLBACK_SESSION_ID = 'super-vibe-bot-' + randomUUID()

export function sessionIdOrFallback(context) {
  const fromContext = sessionIdOf(context)
  return fromContext === undefined ? FALLBACK_SESSION_ID : fromContext
}
