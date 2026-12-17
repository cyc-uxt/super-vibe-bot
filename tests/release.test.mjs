import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
test('release manifests, changelog and README badges agree', () => {
  const version = JSON.parse(read('package.json')).version
  for (const path of ['dsh.plugin.json','adapters/opencode/package.json','adapters/opencode/package-lock.json']) {
    assert.equal(JSON.parse(read(path)).version, version, path)
  }
  assert.equal(JSON.parse(read('adapters/opencode/package-lock.json')).packages[''].version, version)
  assert.equal(read('CHANGELOG.md').match(/^## \[([^\]]+)\]/m)?.[1],version)
  for(const name of readdirSync(root).filter(file=>/^README.*\.md$/.test(file))) {
    assert.ok(read(name).length<420 && !read(name).includes('<img'),name)
    assert.ok(read('docs/guide/'+name).includes('badge/version-'+version.replaceAll('-','--')+'-'),name)
  }
})
