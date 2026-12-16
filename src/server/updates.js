import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readFile, access, lstat } from 'node:fs/promises'
import { PKG_DIR } from './constants.js'
import { installFiles } from './update-files.js'

const repo = 'cyc-uxt/super-vibe-bot'
const stable = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/
const base = 'https://github.com/' + repo + '/releases/'
const maxZip = 24 * 1024 * 1024
const installedDir = join(homedir(),'.dsh','plugins','super-vibe-bot')

export function newerVersion(current, latest) {
  if (!stable.test(current) || !stable.test(latest)) return false
  const a = current.split('.').map(Number)
  const b = latest.split('.').map(Number)
  for (let i=0;i<3;i++) if (a[i]!==b[i]) return b[i]>a[i]
  return false
}

async function getBytes(url, limit, ms) {
  const response = await fetch(url, {headers:{'User-Agent':'super-vibe-bot-dsh'},signal:AbortSignal.timeout(ms)})
  if (!response.ok || Number(response.headers.get('content-length'))>limit) throw Error('Release not available')
  const chunks = []
  let size = 0
  for await (const part of response.body) {
    size += part.length
    if (size > limit) throw Error('Response too large')
    chunks.push(part)
  }
  return Buffer.concat(chunks)
}

export function updater({root=PKG_DIR, download=getBytes, apply=installFiles, allowedDir=installedDir}={}) {
  const tickets = new Map()
  let installing = false
  async function check(allowInstall) {
    const current = JSON.parse(await readFile(join(root,'package.json'),'utf8')).version
    const data = JSON.parse(await download('https://api.github.com/repos/'+repo+'/releases/latest',1024*1024,12000))
    const tag = data.tag_name
    if (data.draft || data.prerelease || typeof tag !== 'string' || !/^v/.test(tag) || !stable.test(tag.slice(1))) throw Error('Not a stable release')
    const latest = tag.slice(1)
    const result = {current,latest,available:newerVersion(current,latest),url:base+'tag/'+tag}
    if (!result.available || !allowInstall || root !== allowedDir) return result
    if (!(await lstat(root)).isDirectory()) return result
    try { await lstat(join(root,'.git')); return result } catch (e) { if (e.code!=='ENOENT') return result }
    const name = 'super-vibe-bot-dsh-'+latest+'.zip'
    const asset = data.assets?.find(item=>item.name===name)
    if (!asset || asset.state !== 'uploaded' || !/^sha256:[0-9a-f]{64}$/.test(asset.digest) ||
        !(asset.size>0 && asset.size<=maxZip)) return result
    try {
      await access(process.platform==='win32'?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/unzip')
    } catch { return result }
    const ticket = randomUUID()
    if (tickets.size >= 8) tickets.delete(tickets.keys().next().value)
    tickets.set(ticket,{current,latest,digest:asset.digest.slice(7),url:base+'download/'+tag+'/'+name,expires:Date.now()+600000})
    return {...result,ticket}
  }
  async function install({ticket,version}) {
    const item=tickets.get(ticket)
    if (installing || !item || item.latest!==version || Date.now()>=item.expires) throw Error('Check for updates again')
    tickets.clear()
    installing=true
    try {
      const archive=await download(item.url,maxZip,240000)
      await apply({root,current:item.current,version,archive,digest:item.digest,
        backupRoot:join(homedir(),'.dsh','backups','super-vibe-bot')})
      return {version}
    } finally {installing=false}
  }
  return {check,install}
}

const releases = updater()
export async function handleUpdate(req,res,action,readBody,sendJson) {
  const host = req.headers.host
  const origin = req.headers.origin
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)
  if (req.method!=='POST' || req.headers['x-svb-update']!=='settings' ||
      ![ 'http://'+host, 'https://'+host ].includes(origin) ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin')) {
    return sendJson(res,403,{ok:false})
  }
  try {
    if (action==='check') return sendJson(res,200,{ok:true,data:await releases.check(local)})
    if (action==='install' && local) {
      const request=JSON.parse(await readBody(req,1024))
      return sendJson(res,200,{ok:true,data:await releases.install(request)})
    }
    return sendJson(res,403,{ok:false})
  } catch { return sendJson(res,502,{ok:false}) }
}
