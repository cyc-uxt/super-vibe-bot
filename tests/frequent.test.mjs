/**
 * Frequent-term pipeline: extraction, filtering, merging, summarising, formats.
 * The module is a GC module; this harness supplies the `constants` stub it
 * requires and then exercises the exported pure functions.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../src/client/frequent.js', import.meta.url), 'utf8')
const factories = new Map()
const GC = { define: (id, factory) => factories.set(id, factory) }
const constants = { API_BASE: '/super-vibe-bot/api', NS: 'super-vibe-bot' }
new Function('GC', source)(GC)
const require = (id) => {
  if (id === 'constants') return constants
  const factory = factories.get(id)
  if (factory === undefined) throw new Error('missing module: ' + id)
  return factory(require)
}
const f = require('frequent')

const baseSet = new Set(['串口调试', '波特率', 'ota升级', 'lvgl'])

test('noise filter rejects greetings, onomatopoeia and fillers', () => {
  for (const text of ['你好', '谢谢', '哈哈', '哈哈哈', '233', '嗯', '好的', 'OK']) {
    assert.equal(f.isNoise(f.keyOf(text)), true, text)
  }
  assert.equal(f.isNoise(f.keyOf('串口调试')), false)
})

test('candidates around professional terms are extracted, chit-chat is not', () => {
  const message = '把串口调试的波特率改成 115200，串口调试工具也要同步更新，谢谢！'
  const candidates = f.extractCandidates(message, baseSet)
  const texts = candidates.map((item) => item.text)
  assert.ok(texts.some((text) => text.includes('串口调试')), JSON.stringify(texts))
  assert.ok(texts.some((text) => text.includes('波特率')), JSON.stringify(texts))
  const chat = f.extractCandidates('你好呀，今天天气不错，哈哈哈', baseSet)
  assert.equal(chat.length, 0)
})

test('similarity merges variants of the same term but not unrelated phrases', () => {
  assert.equal(f.similar('串口调试', '串口调试工具'), true)
  assert.equal(f.similar('串口调试', '波特率配置'), false)
  assert.equal(f.similar('OTA升级', 'OTA 升级'), true)
})

test('observer merges repeated variants into one term with a summed count', () => {
  const doc = f.ensureDocShape({ terms: [] })
  const bases = new Set(['串口调试'])
  f.mergeCandidate(doc, '串口调试', '串口调试', 1000, bases)
  f.mergeCandidate(doc, '串口调试工具', '串口调试工具', 2000, bases)
  f.mergeCandidate(doc, '串口调试', '串口调试', 3000, bases)
  assert.equal(doc.terms.length, 1)
  assert.equal(doc.terms[0].count, 3)
  assert.equal(doc.terms[0].base, true)
})

test('only terms seen at least five times are promoted', () => {
  const doc = f.ensureDocShape({
    updatedAt: 5000,
    terms: [
      { text: '串口调试', count: 5, last: 3000, base: true },
      { text: '波特率配置', count: 4, last: 2000 },
      { text: 'LVGL 刷新', count: 9, last: 4000 },
    ],
  })
  const summary = f.summarizeDoc(doc, { topN: 20 })
  assert.deepEqual(summary.terms.map((term) => term.text), ['LVGL 刷新', '串口调试'])
  assert.equal(summary.stats.terms, 2)
  assert.equal(summary.stats.count, 14)
  assert.equal(summary.stats.base, 1)
  assert.equal(summary.stats.fresh, 1)
  assert.equal(summary.stats.updatedAt, 5000)
})

test('filters split base-dictionary terms from new ones', () => {
  const doc = f.ensureDocShape({ terms: [
    { text: '串口调试', count: 6, base: true },
    { text: '自定义总线', count: 7 },
  ] })
  assert.equal(f.summarizeDoc(doc, { filter: 'new' }).terms.length, 1)
  assert.equal(f.summarizeDoc(doc, { filter: 'base' }).terms.length, 1)
  assert.equal(f.summarizeDoc(doc, { filter: 'base' }).terms[0].text, '串口调试')
})

test('exports cover JSON, CSV, Markdown and TXT', () => {
  const doc = f.ensureDocShape({ terms: [
    { text: '串口调试', count: 6, last: 1700000000000, base: true },
    { text: 'A,"B"', count: 5, last: 1700000000000 },
  ] })
  const json = JSON.parse(f.formatDoc(doc, 'json').content)
  assert.equal(json.schemaVersion, 1)
  assert.equal(json.terms.length, 2)
  const csv = f.formatDoc(doc, 'csv').content
  assert.ok(csv.startsWith('\uFEFFtext,count,last,base'))
  assert.ok(csv.includes('"A,""B"""'))
  assert.ok(f.formatDoc(doc, 'md').content.includes('| Term | Count |'))
  assert.ok(f.formatDoc(doc, 'txt').content.includes('串口调试\t6'))
})

test('contribution only includes new terms and points at GitHub', () => {
  const doc = f.ensureDocShape({ terms: [
    { text: '串口调试', count: 6, base: true },
    { text: '自定义总线', count: 7 },
  ] })
  const contribution = f.contributionDoc(doc, 100)
  assert.deepEqual(contribution.terms.map((term) => term.text), ['自定义总线'])
  assert.equal(contribution.payload.terms.length, 1)
  assert.ok(contribution.issueUrl.startsWith('https://github.com/cyc-uxt/super-vibe-bot/issues/new?'))
})

test('malformed documents are sanitised instead of throwing', () => {
  const doc = f.ensureDocShape({ terms: [null, 'x', { text: '', count: 1 }, { text: '串口调试', count: '5' }] })
  assert.equal(doc.terms.length, 1)
  assert.equal(doc.terms[0].count, 5)
})
