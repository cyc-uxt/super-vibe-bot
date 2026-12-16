import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rmdir, readFile, writeFile, lstat, copyFile, rename, unlink } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'

const exec = promisify(execFile)
const prefix = 'super-vibe-bot/'
const fixed = ['package.json','dsh.plugin.json','cordis.patch.yml','CHANGELOG.md','assets/builtin-dicts.json']
const code = /^(?:src\/(?:client|shared|server)\/[a-z0-9-]+\.js|src\/(?:client|index)\.js|locale\/[a-zA-Z-]+\.json)$/
const required = [...fixed,'src/index.js','src/client.js','src/server/http.js','src/server/constants.js']

// Read selected entries as data. Never unpack archive paths, follow links, or run installer scripts.
async function archiveFiles(archive, version) {
  const win = process.platform === 'win32'
  const program = win ? join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/unzip'
  const read = async member => {
    const args = member ? [win ? '-xOf' : '-p',archive,prefix+member] : [win ? '-tf' : '-Z1',archive]
    return (await exec(program,args,{encoding:'buffer',windowsHide:true,timeout:10000,maxBuffer:4*1024*1024})).stdout
  }
  const names = (await read()).toString().split(/\r?\n/).filter(s=>s.startsWith(prefix))
    .map(s=>s.slice(prefix.length)).filter(s=>fixed.includes(s) || code.test(s))
  if (names.length > 200 || new Set(names.map(s=>s.toLowerCase())).size !== names.length ||
      !required.every(s=>names.includes(s))) throw Error('Unexpected release files')
  const files = new Map()
  let size = 0
  for (const name of names) {
    const data = await read(name)
    size += data.length
    if (!data.length || size > 16*1024*1024) throw Error('Invalid package size')
    files.set(name,data)
  }
  const pkg = JSON.parse(files.get('package.json'))
  const plugin = JSON.parse(files.get('dsh.plugin.json'))
  if (pkg.name !== 'super-vibe-bot' || pkg.version !== version || plugin.version !== version ||
      plugin.id !== 'dsh-external/super-vibe-bot' || plugin.main !== './src/index.js') throw Error('Wrong package')
  return files
}

async function inspect(file) {
  try { return await lstat(file) } catch (e) { if (e.code !== 'ENOENT') throw e }
}

async function checkedPath(root, name) {
  let path = root
  const parts = name.split('/')
  for (const part of parts.slice(0,-1)) {
    path = join(path,part)
    if (!(await inspect(path))?.isDirectory()) throw Error('Not a local plugin directory')
  }
  const target = join(root,name)
  const stat = await inspect(target)
  if (stat && !stat.isFile()) throw Error('Non-regular target')
  return Boolean(stat)
}

export async function installFiles({root,backupRoot,current,version,archive,digest}) {
  if (createHash('sha256').update(archive).digest('hex') !== digest) throw Error('Release checksum mismatch')
  const tmp = await mkdtemp(join(tmpdir(),'svb-download-'))
  const zip = join(tmp,'release.zip')
  let files
  try {
    await writeFile(zip,archive,{flag:'wx'})
    files = await archiveFiles(zip,version)
  } finally {
    await unlink(zip).catch(()=>{})
    await rmdir(tmp).catch(()=>{})
  }
  if (!(await lstat(root)).isDirectory() || await inspect(join(root,'.git'))) throw Error('Manual update required')
  const installed = JSON.parse(await readFile(join(root,'package.json'),'utf8'))
  if (installed.name !== 'super-vibe-bot' || installed.version !== current) throw Error('Installed version changed')
  await mkdir(backupRoot,{recursive:true})
  const backup = await mkdtemp(join(backupRoot,current+'-'))
  const originals = new Set()
  // Backup everything to be replaced before the first write. Keep the manifest last.
  const names = [...files.keys()].filter(n=>n!=='package.json').concat('package.json')
  for (const name of names) {
    if (await checkedPath(root,name)) {
      await mkdir(dirname(join(backup,name)),{recursive:true})
      await copyFile(join(root,name),join(backup,name))
      originals.add(name)
    }
  }
  const changed = []
  try {
    for (const name of names) {
      const target = join(root,name)
      const temp = target + '.svb-' + process.pid
      await writeFile(temp,files.get(name),{flag:'wx'})
      try { await rename(temp,target) } catch (error) { await unlink(temp).catch(()=>{}); throw error }
      changed.push(name)
    }
  } catch (error) {
    for (const name of changed.reverse()) {
      const target = join(root,name)
      if (originals.has(name)) await copyFile(join(backup,name),target)
      else await unlink(target)
    }
    throw error
  }
  return backup
}
