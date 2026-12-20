import test from 'node:test'
import assert from 'node:assert/strict'
import { attemptPredict } from '../src/server/predict-attempt.js'
import { PREDICT_MAX_TOKENS } from '../src/server/constants.js'

function budgetedReasoningLlm({ reasoningChunks, text }) {
  const calls = []
  const model = { reasoning: { efforts: [{ id: 'high' }, { id: 'medium' }] } }
  return {
    calls,
    async prepareCall(config, signal, configure) {
      const controls = configure({ maxTokens: config.maxTokens }, model)
      calls.push(controls)
      const resolved = Object.assign({}, config, controls)
      return {
        config: resolved,
        stream: async function* () {
          let used = 0
          for (let i = 0; i < reasoningChunks; i++) {
            if (used >= resolved.maxTokens) {
              yield { type: 'finish', reason: { kind: 'max-tokens' } }
              return
            }
            used += 1
            yield { type: 'reasoning-delta', index: 0, text: '思' }
          }
          for (let i = 0; i < text.length; i += 8) {
            const part = text.slice(i, i + 8)
            if (used + part.length > resolved.maxTokens) {
              yield { type: 'finish', reason: { kind: 'max-tokens' } }
              return
            }
            used += part.length
            yield { type: 'text-delta', index: 1, text: part }
          }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
}

test('prediction budget leaves room for reasoning tokens and the answer', async () => {
  const text = [
    '先确认预测请求到底有没有返回内容',
    '再检查返回的候选有没有被过滤掉',
    '最后把这次请求的完整结果贴出来看看',
    '顺便告诉我还有哪些地方没有验证到',
    '如果还有问题就把错误信息也一起留下',
  ].join('\n')
  const llm = budgetedReasoningLlm({ reasoningChunks: 260, text })
  const result = await attemptPredict(llm, { provider: 'test', model: 'reasoning' }, [], {}, new AbortController(), 'system')
  assert.equal(llm.calls[0].maxTokens, PREDICT_MAX_TOKENS)
  assert.equal(result.text, text)
  assert.equal(result.finish?.kind, 'stop')
})

test('prediction picks the lowest supported reasoning effort regardless of listing order', async () => {
  const llm = budgetedReasoningLlm({ reasoningChunks: 0, text: '好' })
  const result = await attemptPredict(llm, { provider: 'test', model: 'reasoning' }, [], {}, new AbortController(), 'system')
  assert.equal(llm.calls[0].reasoningEffort, 'medium')
  assert.equal(result.text, '好')
})
