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

test('a requested reasoning effort is honored only when the model supports it', async () => {
  const high = budgetedReasoningLlm({ reasoningChunks: 0, text: '好' })
  await attemptPredict(high, { provider: 'test', model: 'reasoning' }, [], { reasoningEffort: 'high' }, new AbortController(), 'system')
  assert.equal(high.calls[0].reasoningEffort, 'high')

  const unsupported = budgetedReasoningLlm({ reasoningChunks: 0, text: '好' })
  await attemptPredict(unsupported, { provider: 'test', model: 'reasoning' }, [], { reasoningEffort: 'xhigh' }, new AbortController(), 'system')
  assert.equal(unsupported.calls[0].reasoningEffort, 'medium')
})

test('host default leaves reasoning effort to the host; non-reasoning models ignore the setting', async () => {
  const host = budgetedReasoningLlm({ reasoningChunks: 0, text: '好' })
  await attemptPredict(host, { provider: 'test', model: 'reasoning' }, [], { reasoningEffort: 'host' }, new AbortController(), 'system')
  assert.equal('reasoningEffort' in host.calls[0], false)

  const llm = {
    async prepareCall(config, signal, configure) {
      const controls = configure({ maxTokens: config.maxTokens }, { id: 'plain' })
      return {
        config: Object.assign({}, config, controls),
        stream: async function* () {
          yield { type: 'text-delta', index: 0, text: '好' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const result = await attemptPredict(llm, { provider: 'test', model: 'plain' }, [], { reasoningEffort: 'high' }, new AbortController(), 'system')
  assert.equal(result.text, '好')
})

test('500 by default, low preferred over off, and explicit budgets reach legacy DSH dispatch', async () => {
  const sent = []
  const llm = {
    async resolveModelInfo() { return { reasoning: { efforts: ['high','off','low'].map(id => ({ id })) } } },
    async prepareCall(config) {
      return { config, async *stream(options) { sent.push([options.maxTokens, options.reasoningEffort]) } }
    },
  }
  const run = context => attemptPredict(llm, { provider:'test', model:'m' }, [], context, new AbortController(), 'test')
  await run({})
  await run({ maxTokens: 768, reasoningEffort:'high' })
  await run({ maxTokens: 10 })
  await run({ maxTokens: 20000 })
  await run({ maxTokens: 80.2, reasoningEffort: 'host' })
  delete llm.prepareCall
  llm.stream = async function* (options) { sent.push([options.maxTokens, options.reasoningEffort]) }
  await run({ maxTokens: 1024, reasoningEffort:'off' })
  assert.deepEqual(sent, [[500,'low'],[768,'high'],[64,'low'],[8192,'low'],[500,undefined],[1024,'off']])
})

test('a custom ceiling changes where the simulated reasoning stream stops', async () => {
  const run = maxTokens => attemptPredict(budgetedReasoningLlm({ reasoningChunks:260, text:'可以继续' }),
    { provider:'test', model:'m' }, [], { maxTokens }, new AbortController(), 'test')
  assert.equal((await run(128)).finish.kind, 'max-tokens')
  assert.equal((await run(500)).text, '可以继续')
})
