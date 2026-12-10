/**
 * Personal frequent-term file store: path resolution, atomic write, sanitising
 * and recovery from a broken file. A temp data dir keeps the user's real file
 * untouched.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const dir = mkdtempSync(path.join(tmpdir(), 'svb-frequent-'))
process.env.DSH_SVB_DATA_DIR = dir
const store = await import('../src/server/frequent-store.js')

test('round-trips a document and reports its absolute path', () => {
  const written = store.writeFrequentDoc({
    terms: [
      { text: '串口调试', count: 6, first: 1, last: 2, base: true },
      { text: '自定义总线', count: 7, first: 3, last: 4 },
    ],
  })
  assert.ok(path.isAbsolute(written.path))
  assert.ok(existsSync(written.path))
  const read = store.readFrequentDoc()
  assert.equal(read.error, null)
  assert.equal(read.path, written.path)
  assert.equal(read.doc.terms.length, 2)
  assert.equal(read.doc.terms[0].text, '自定义总线')
})

test('malformed files fall back to an empty document instead of throwing', () => {
  writeFileSync(store.frequentFilePath(), '{not json', 'utf8')
  const read = store.readFrequentDoc()
  assert.notEqual(read.error, null)
  assert.equal(read.doc.terms.length, 0)
})

test('invalid documents are rejected and caps are enforced', () => {
  assert.throws(() => store.writeFrequentDoc(null))
  const doc = { terms: [] }
  for (let index = 0; index < 2100; index += 1) doc.terms.push({ text: 'term-' + index, count: index + 1 })
  const written = store.writeFrequentDoc(doc)
  assert.equal(written.doc.terms.length, store.FREQUENT_MAX_TERMS)
})

test('clear writes an empty document', () => {
  const cleared = store.clearFrequentDoc()
  assert.equal(cleared.doc.terms.length, 0)
  assert.equal(store.readFrequentDoc().doc.terms.length, 0)
})

test('cleanup', () => {
  rmSync(dir, { recursive: true, force: true })
})
