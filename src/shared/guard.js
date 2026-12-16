/** Best-effort guard, never a guarantee. Drop the request instead of sending a masked secret. */
export function sensitiveText(value) {
  const text = typeof value === 'string' ? value : ''
  return /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{12,}|(?:Bearer|Basic)\s+[\w.+/=-]{8,}|(?:api[_ -]?key|access[_ -]?token|password|passwd|secret|密钥|密码|令牌|authorization|cookie|token)["']?\s*[:=：]\s*\S|(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^/\s]+:[^/\s]+@/i.test(text)
}

export function containsSensitive(value) {
  const todo = [value]
  while (todo.length) {
    const item = todo.pop()
    if (sensitiveText(item)) return true
    if (item && typeof item === 'object') {
      for (const part of Object.values(item)) todo.push(part)
    }
  }
  return false
}

// Full key equality avoids hash collisions. Stored only in bounded, memory-only maps.
export function predictionKey(prefix, context) {
  return JSON.stringify([prefix, context])
}

export function reusableCandidate(value, draft) {
  const text = String(value ?? '').trim()
  if (!text || sensitiveText(text) || text.length > 320 || /^(?:作为AI|当然可以|我将为你|Sure[,!]|As an AI)/i.test(text)) return false
  return !draft.trimEnd().endsWith(text)
}
