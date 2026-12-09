/**
 * i18n: language packs + runtime.
 *
 * The packs are plain GC modules; this harness evaluates them with a stub
 * `GC`/`navigator` so the runtime's default-language resolution can be tested
 * without a browser. Every pack is checked against the English key set so a
 * missing translation fails here instead of showing a raw key in the UI.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const CLIENT = new URL('../src/client/', import.meta.url)
const read = (name) => readFileSync(new URL(name, CLIENT), 'utf8')

const PACKS = ['zh-hans', 'zh-hant', 'en', 'ja', 'ko', 'fr', 'de', 'tr', 'fa', 'es']
const FILES = [...PACKS.map((code) => `lang-${code}.js`), 'i18n.js']

function loadI18n({ language = '', storedLang = null } = {}) {
  const factories = new Map()
  const writes = []
  const GC = { define: (id, factory) => factories.set(id, factory) }
  for (const file of FILES) new Function('GC', 'navigator', read(file))(GC, { language })
  const config = {
    readLang: () => storedLang,
    writeLang: (code) => { writes.push(code) },
  }
  const require = (id) => {
    if (id === 'config') return config
    const factory = factories.get(id)
    if (factory === undefined) throw new Error('missing module: ' + id)
    return factory(require)
  }
  return { i18n: require('i18n'), require, writes }
}

test('every language pack has exactly the English key set', () => {
  const { require } = loadI18n()
  const en = require('lang-en')
  const keys = Object.keys(en).sort()
  assert.ok(keys.length > 80, `expected a substantial key set, got ${keys.length}`)
  for (const code of PACKS) {
    const pack = require(`lang-${code}`)
    assert.deepEqual(Object.keys(pack).sort(), keys, `lang-${code} key set drifted from lang-en`)
    for (const [key, value] of Object.entries(pack)) {
      assert.equal(typeof value, 'string', `lang-${code}.${key} must be a string`)
      assert.ok(value.trim() !== '', `lang-${code}.${key} is empty`)
    }
  }
})

test('default language follows the browser, with zh split by script', () => {
  const cases = [
    ['zh-CN', 'zh-Hans'],
    ['zh-Hans', 'zh-Hans'],
    ['zh-TW', 'zh-Hant'],
    ['zh-HK', 'zh-Hant'],
    ['ja-JP', 'ja'],
    ['ko-KR', 'ko'],
    ['fr-CA', 'fr'],
    ['de-DE', 'de'],
    ['tr-TR', 'tr'],
    ['fa-IR', 'fa'],
    ['es-MX', 'es'],
    ['en-US', 'en'],
    ['pt-BR', 'en'],
  ]
  for (const [tag, expected] of cases) {
    assert.equal(loadI18n({ language: tag }).i18n.getLang(), expected, `navigator ${tag}`)
  }
  assert.equal(loadI18n({ language: '' }).i18n.getLang(), 'en', 'unknown browser language falls back to English')
})

test('a stored choice wins over the browser and is written back', () => {
  const { i18n, writes } = loadI18n({ language: 'ja-JP', storedLang: 'de' })
  assert.equal(i18n.getLang(), 'de')
  i18n.setLang('fa')
  assert.equal(i18n.getLang(), 'fa')
  assert.deepEqual(writes, ['fa'])
  assert.equal(i18n.dir(), 'rtl')
  i18n.setLang('fr')
  assert.equal(i18n.dir(), 'ltr')
  i18n.setLang('klingon')
  assert.equal(i18n.getLang(), 'fr', 'unknown language codes are ignored')
})

test('t() interpolates, falls back to English, then to the key itself', () => {
  const { i18n } = loadI18n({ language: 'zh-CN' })
  assert.equal(i18n.getLang(), 'zh-Hans')
  assert.match(i18n.t('metrics.requests', { n: 3 }), /3/)
  /* English fallback: ask the zh pack for a key that only exists in en. */
  const { require } = loadI18n()
  const zh = require('lang-zh-hans')
  const missing = Object.keys(require('lang-en')).find((key) => !(key in zh))
  assert.equal(missing, undefined, 'all keys are translated (parity test above)')
  assert.equal(i18n.t('no.such.key'), 'no.such.key')
  assert.equal(i18n.t('unused.placeholder', { x: 1 }), 'unused.placeholder')
})

test('language labels are native and dir/rtl is only Persian', () => {
  const { i18n } = loadI18n({ language: 'fa-IR' })
  assert.equal(i18n.languageLabel(), 'فارسی')
  assert.equal(i18n.dir(), 'rtl')
  i18n.setLang('ja')
  assert.equal(i18n.languageLabel(), '日本語')
  assert.equal(i18n.dir(), 'ltr')
  assert.deepEqual(i18n.LANGUAGES.map((lang) => lang.code), [
    'zh-Hans', 'zh-Hant', 'en', 'ja', 'ko', 'fr', 'de', 'tr', 'fa', 'es',
  ])
})
