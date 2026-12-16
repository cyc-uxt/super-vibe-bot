// Isolate this plugin from any older installation. Do not copy account credentials or global config.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = new URL('../',import.meta.url)
const home = fileURLToPath(new URL('.svb-preview/',root))
const dir = join(home,'config','opencode')
mkdirSync(dir,{recursive:true})
mkdirSync(join(home,'ideas'),{recursive:true})
const config = join(dir,'opencode.json')
const plugin = new URL('adapters/opencode',root).href
if (!existsSync(config)) {
  writeFileSync(config,JSON.stringify({plugins:[plugin]},null,2)+'\n',{flag:'wx'})
} else if (!JSON.parse(readFileSync(config,'utf8')).plugins?.includes(plugin)) {
  throw Error('Preview folder moved. Update the plugin path in '+config+' to '+plugin)
}
console.log('OpenCode preview configuration: '+config)
