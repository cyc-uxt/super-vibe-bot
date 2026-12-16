/** Local reranker. Scores order candidates; they are not probabilities. */
function intentTerms(text) {
  const lowered = String(text ?? '').toLowerCase().slice(-480)
  const terms = new Set(lowered.match(/[a-z][a-z0-9_+#-]{2,}/g) || [])
  for (const run of lowered.match(/[\u3400-\u9fff]+/g) || []) {
    for (let i = 1; i < run.length; i++) terms.add(run.slice(i-1,i+1))
  }
  return terms
}

function commonTerms(a,b) {
  let n=0
  for (const word of a) if (b.has(word)) n++
  return n
}

export function rankSuggestions(items, draft, rows = [], statOf = () => null) {
  const recent = rows.slice(-6)
  const terms = intentTerms(draft + ' ' + (recent.at(-1)?.text || ''))
  const userTerms = intentTerms(recent.filter(row => row.kind === 'user').map(row => row.text).join(' '))
  const previous = []
  const result = []
  for (const raw of new Set(items.slice(0, 12))) {
    if (typeof raw !== 'string') continue
    const text = raw.trim()
    if (!text || text === draft.trim() || recent.some(r => r.kind === 'assistant' && r.text.trim() === text)) continue
    if (/^(?:已为你|作为一个|作为 AI|我会帮你|下面是|好的[，,]|Here (is|are)|I can help)/i.test(text)) continue
    const words = intentTerms(text)
    if (words.size && previous.some(p => 2*commonTerms(p,words)/(p.size+words.size) > 0.87)) continue
    const stat = statOf(text)
    const count = Number(stat?.shown) || 0
    const accepted = Number(stat?.accepted) || 0
    if (count >= 8 && !accepted) continue
    const weight = (accepted + 1) / (Math.max(count,accepted) + 2)
    const score = 2*weight + Math.min(3,commonTerms(terms,words))*0.38 +
      Math.min(2,commonTerms(userTerms,words))*0.22 - result.length*0.08 - Math.max(0,text.length-70)/150
    previous.push(words)
    result.push({text,score})
  }
  return result.sort((a,b) => b.score-a.score).map(item => item.text)
}

/** Contextual recall only on strong similarity and an unambiguous human phrase. */
export function relatedDraft(draft, rows) {
  const prefix = draft.trimStart()
  if (prefix.length < 2 || !rows.length || rows.at(-1).kind !== 'assistant') return null
  const now = intentTerms(rows.at(-1).text)
  if (now.size < 4) return null
  const ranked = []
  for (let i=Math.max(1, rows.length-11); i<rows.length-1; i++) {
    const prev = rows[i-1], user = rows[i]
    if (prev.kind !== 'assistant' || user.kind !== 'user' || !user.text.startsWith(prefix)) continue
    const suffix = user.text.slice(prefix.length)
    if (!suffix.trim() || suffix.length > 90 || /发布|批准|删除|转账|扣款|授权|同意|deploy|delete|approve/i.test(user.text)) continue
    const old = intentTerms(prev.text)
    const similarity = 2*commonTerms(now,old)/(old.size+now.size)
    if (similarity >= 0.58) ranked.push({text:suffix,similarity})
  }
  ranked.sort((a,b) => b.similarity-a.similarity)
  if (!ranked.length || ranked.some(x => x.text !== ranked[0].text && x.similarity >= ranked[0].similarity-0.1)) return null
  return {type:'similar',text:ranked[0].text}
}

/** Retrieve a prior instruction only when the user's prefix is distinctive. */
export function recallDraft(draft, rows) {
  const prefix = draft.trimStart()
  if (prefix.length < 4 || prefix.length > 120 || /[。\n]$/.test(prefix)) return null
  const matches = new Map()
  for (const row of rows.slice(-12)) {
    if (row.kind !== 'user' || !row.text.startsWith(prefix)) continue
    const suffix = row.text.slice(prefix.length)
    if (!suffix.trim() || suffix.length > 90 || /发布|批准|删除|转账|扣款|授权|同意|deploy|delete|approve/i.test(row.text)) continue
    matches.set(suffix, (matches.get(suffix) || 0) + 1)
  }
  const sorted = [...matches].sort((a,b) => b[1]-a[1])
  if (!sorted.length || sorted[0][1] === sorted[1]?.[1]) return null
  if (prefix.length < 7 && sorted[0][1] < 2) return null
  return { text: sorted[0][0], type:'recall' }
}
// Per-composer rejection memory. Selections are distinct from accepted user facts.
export function freshChoices(items, skipped = []) {
  const key = text => String(text).toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'')
  const seen = new Set(skipped.map(key))
  return items.filter(item => {
    if (typeof item !== 'string') return false
    const norm = key(item)
    if (!norm || seen.has(norm)) return false
    seen.add(norm)
    return true
  })
}

export function createFeedback() {
  let rejected = []
  return {
    skip(text) {
      if (typeof text !== 'string' || !text.trim()) return
      rejected = rejected.filter(x => x !== text).concat(text.slice(0,120)).slice(-6)
    },
    snapshot: () => rejected.slice(),
    reset() { rejected = [] },
    filter(items) { return freshChoices(items,rejected) },
  }
}
