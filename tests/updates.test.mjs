import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,writeFile,unlink,rmdir,access} from 'node:fs/promises'
import {newerVersion,updater,handleUpdate} from '../src/server/updates.js'
import {installFiles} from '../src/server/update-files.js'

test('compare stable versions numerically and never offer a downgrade',()=>{
  assert.ok(newerVersion('0.9.12','0.10.0'))
  for(const v of ['0.8.99','0.9.12','0.10.0-beta','1','v1.0.0']) assert.equal(newerVersion('0.9.12',v),false)
})

async function setup(t) {
  const root=await mkdtemp(join(tmpdir(),'svb-release-test-'))
  const file=join(root,'package.json')
  await writeFile(file,JSON.stringify({version:'0.16.1',name:'super-vibe-bot'}))
  t.after(async()=>{await unlink(file);await rmdir(root)})
  const asset={name:'super-vibe-bot-dsh-0.17.0.zip',state:'uploaded',size:200,digest:'sha256:'+'f'.repeat(64)}
  const calls=[]
  const release={tag_name:'v0.17.0',assets:[asset]}
  const download=async url=>{
    calls.push(url)
    return url.endsWith('.zip')?Buffer.from('zip'):JSON.stringify(release)
  }
  return {root,allowedDir:root,asset,calls,release,download}
}
test('a check only reads release metadata, and a confirmation is bound to one version and one install', async t=>{
  const options=await setup(t)
  const archiveTool=process.platform==='win32'?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/unzip'
  try {await access(archiveTool)} catch {return t.skip('no ZIP reader installed')}
  const applied=[]
  const api=updater({...options,apply:async data=>applied.push(data)})
  assert.equal(options.calls.length,0)
  const {ticket,latest}=await api.check(true)
  assert.ok(ticket)
  assert.equal(options.calls.length,1)
  await assert.rejects(api.install({ticket,version:'0.19.0'}))
  assert.equal(applied.length,0)
  await api.install({ticket,version:latest})
  assert.equal(applied.length,1)
  assert.equal(applied[0].digest,'f'.repeat(64))
  assert.equal(applied[0].current,'0.16.1')
  assert.equal(options.calls.length,2)
  await assert.rejects(api.install({ticket,version:latest}))
})
test('offer manual download only for remote, source, or unverified installations',async t=>{
  const options=await setup(t)
  const api=updater(options)
  assert.equal((await api.check(false)).ticket,undefined)
  assert.equal((await updater({...options,allowedDir:'another-dir'}).check(true)).ticket,undefined)
  const marker=join(options.root,'.git')
  await writeFile(marker,'')
  try { assert.equal((await api.check(true)).ticket,undefined) } finally { await unlink(marker) }
  delete options.asset.digest
  const check=await api.check(true)
  assert.ok(check.available && check.url.endsWith('/tag/v0.17.0'))
  assert.equal(check.ticket,undefined)
  options.release.prerelease=true
  await assert.rejects(api.check(true))
})
test('reject a damaged archive before any filesystem operation',async()=>{
  await assert.rejects(installFiles({archive:Buffer.from('bad bytes'),digest:'f'.repeat(64)}),/checksum/)
})
test('when GitHub API fails only offer verified release-page links without tickets',async t=>{
  const options=await setup(t)
  const api=updater({...options,download:async()=>{throw Error('offline')},fallback:async()=>({tag_name:'v0.20.0'})})
  const result=await api.check(true)
  assert.equal(result.latest,'0.20.0')
  assert.ok(result.available && !result.ticket)
})
test('update routes require explicit same-origin settings requests',async()=>{
  const host='localhost:1234'
  const headers={host,origin:'http://'+host,'x-svb-update':'settings'}
  for(const req of [{method:'DELETE',headers},{method:'GET',headers:{host,'x-svb-update':'settings'}},{method:'POST',headers:{host}},{method:'POST',headers:{...headers,origin:'https://example.org'}}]){
    const code=await handleUpdate(req,{},'check',null,(_,code)=>code)
    assert.equal(code,403)
  }
})
