/**
 * Personal frequent-term document: one JSON file under the user's DSH data dir.
 *
 * The document is written atomically (tmp + rename) and sanitized on both read
 * and write, so a hand-edited or truncated file can never take the settings
 * card down. The data never leaves the machine; /api/frequent is loopback-only
 * by the same trust fence as every other route.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const FREQUENT_VERSION = 1
export const FREQUENT_MAX_TERMS = 2000
export const FREQUENT_MAX_BYTES = 512 * 1024

export function frequentDataDir() {
  const override = process.env.DSH_SVB_DATA_DIR
  if (typeof override === 'string' && override !== '') return override
  return path.join(os.homedir(), '.dsh', 'plugin-data', 'super-vibe-bot')
}

export function frequentFilePath() {
  return path.join(frequentDataDir(), 'frequent.json')
}

export function emptyFrequentDoc() {
  return { version: FREQUENT_VERSION, updatedAt: null, terms: [] }
}

function num(value) {
  return Number.isFinite(value) ? Math.floor(value) : null
}

function sanitizeVariant(item) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) return null
  const text = typeof item.text === 'string' ? item.text.trim() : ''
  if (text === '' || text.length > 80) return null
  return { text, count: Math.max(0, num(item.count) ?? 0), last: num(item.last) }
}

/** Coerce arbitrary JSON into the document shape (null when it is not an object). */
export function sanitizeFrequentDoc(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const terms = []
  const seen = new Set()
  const list = Array.isArray(value.terms) ? value.terms : []
  for (const item of list) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
    const text = typeof item.text === 'string' ? item.text.trim() : ''
    if (text === '' || text.length > 80) continue
    const id = typeof item.id === 'string' && item.id !== '' ? item.id.slice(0, 120) : text
    if (seen.has(id)) continue
    seen.add(id)
    const count = Math.max(0, num(item.count) ?? 0)
    if (count === 0) continue
    const variants = []
    const variantSeen = new Set()
    for (const variant of Array.isArray(item.variants) ? item.variants : []) {
      const clean = sanitizeVariant(variant)
      if (clean === null || clean.count === 0) continue
      const key = clean.text.toLowerCase()
      if (variantSeen.has(key)) continue
      variantSeen.add(key)
      variants.push(clean)
      if (variants.length >= 20) break
    }
    terms.push({
      id,
      text: text.slice(0, 80),
      count,
      first: num(item.first),
      last: num(item.last),
      base: item.base === true,
      variants,
    })
  }
  terms.sort((a, b) => b.count - a.count || (b.last ?? 0) - (a.last ?? 0))
  return {
    version: FREQUENT_VERSION,
    updatedAt: num(value.updatedAt) ?? Date.now(),
    terms: terms.slice(0, FREQUENT_MAX_TERMS),
  }
}

export function readFrequentDoc() {
  const file = frequentFilePath()
  try {
    if (!existsSync(file)) return { path: file, doc: emptyFrequentDoc(), error: null }
    const raw = readFileSync(file, 'utf8')
    if (Buffer.byteLength(raw) > FREQUENT_MAX_BYTES) return { path: file, doc: emptyFrequentDoc(), error: 'too-large' }
    const parsed = JSON.parse(raw)
    return { path: file, doc: sanitizeFrequentDoc(parsed) ?? emptyFrequentDoc(), error: null }
  } catch (error) {
    return { path: file, doc: emptyFrequentDoc(), error: error instanceof Error ? error.message : String(error) }
  }
}

export function writeFrequentDoc(input) {
  const doc = sanitizeFrequentDoc(input)
  if (doc === null) throw new Error('invalid frequent document')
  doc.updatedAt = Date.now()
  const text = JSON.stringify(doc, null, 2)
  if (Buffer.byteLength(text) > FREQUENT_MAX_BYTES) throw new Error('frequent document too large')
  mkdirSync(frequentDataDir(), { recursive: true })
  const file = frequentFilePath()
  const tmp = file + '.tmp-' + process.pid
  writeFileSync(tmp, text, 'utf8')
  renameSync(tmp, file)
  return { path: file, doc }
}

export function clearFrequentDoc() {
  const doc = emptyFrequentDoc()
  doc.updatedAt = Date.now()
  mkdirSync(frequentDataDir(), { recursive: true })
  const file = frequentFilePath()
  const tmp = file + '.tmp-' + process.pid
  writeFileSync(tmp, JSON.stringify(doc, null, 2), 'utf8')
  renameSync(tmp, file)
  return { path: file, doc }
}
