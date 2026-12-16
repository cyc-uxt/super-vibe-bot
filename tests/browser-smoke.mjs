import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const app=new URL('../',import.meta.url)
const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:1360,height:960}})
const errors=[]
page.on('pageerror',e=>{console.log('error',e);errors.push(e)})
page.setDefaultTimeout(3600)
try{
 await page.setViewportSize({width:1200,height:800})
 await page.route('http://localhost:45631/',r=>r.fulfill({contentType:'text/html',body:'<body></body>'})); await page.goto('http://localhost:45631/')
 await page.setContent('<div data-chat-flow></div><div data-cm-context-bridge="A"></div><div data-composer-card style="width:880px;margin:150px 25px"><div data-composer-input contenteditable="true" style="border:1px solid gray;min-height:90px"></div></div>')
 await page.evaluate(()=>{
 window.__ModuleLoader__={load(entry){window.bundle=entry}}
 window.calls=[]
 window.fetch=async(url,opts)=>{
   calls.push({url,opts})
   const body=opts?.body ? JSON.parse(opts.body) : {}
   const skipped=body.context?.skipped || []
   const rows=body.context?.transcript || []
   const candidates=rows.length ? ['我只想听，不想再看文字。'] :
     body.prefix ? ['，我想直接试一试。'] : skipped.length>=2 ?
     ['把星星连成图案。','让我用手指在屏幕上拨动琴弦。'] :
     ['把星星连成图案。','能不能听到房间里的风声？']
   return {ok:true,json:async()=>({ok:true,data:{candidates}})}
 }
 })
 await page.addScriptTag({content:fs.readFileSync(new URL('src/client.js',app),'utf8')})
 await page.evaluate(()=>{
 const react={useRef:()=>({current:null}),useEffect:fn=>fn(),createElement:()=>({})}
 const slots={inject(k,f){f()},register(o,comp){if(o.id==='ghost-text')comp()}}
 bundle.factory(()=>react).apply({inject(keys,f){f({get:()=>slots,effect:fn=>fn()})}})
 })
 const ed=page.locator('[data-composer-input]')
 await ed.click()
 const ghost=page.locator('[data-ghost-tier="text"]:visible')
 await ghost.filter({hasText:'星星'}).waitFor()
 await page.keyboard.press('Shift+Tab')
 await ghost.filter({hasText:'风声'}).waitFor()
 await page.keyboard.press('Shift+Tab')
 await ghost.filter({hasText:'琴弦'}).waitFor()
 assert.equal((await ed.innerText()).trim(),'')
 await page.keyboard.press('Tab')
 assert.match(await ed.innerText(),/琴弦/)
 await ghost.filter({hasText:'直接试'}).waitFor()
 await page.keyboard.press('Tab')
 assert.match(await ed.innerText(),/直接试/)
 await ed.fill('还是太复杂')
 await ghost.filter({hasText:'直接试'}).waitFor()
 await page.keyboard.press('Escape')
 await page.waitForTimeout(600)
 assert.equal(await ghost.count(),0)
 await page.evaluate(()=>document.querySelector('[data-chat-flow]').innerHTML='<div data-chat-flow-kind="user">换个感觉</div><div data-chat-flow-kind="assistant">做了一个文字版。</div>')
 await ed.fill('')
 await ghost.filter({hasText:'不想再看文字'}).waitFor()
 await page.keyboard.press('Tab')
 assert.match(await ed.innerText(),/不想再看文字/)
 await page.evaluate(()=>document.querySelector('[data-cm-context-bridge]').setAttribute('data-cm-context-bridge','B'))
 await ed.fill('这个主意')
 await ghost.filter({hasText:'不想再看文字'}).waitFor()
 assert.deepEqual(await page.evaluate(()=>JSON.parse(calls.filter(c=>c.url.endsWith('/predict')).at(-1).opts.body).context.skipped),[])
 await ed.fill('API_KEY=DEMO_PRIVATE_ONLY')
 await page.evaluate(()=>window.calls=[])
 await page.waitForTimeout(880)
 assert.equal(await page.evaluate(()=>calls.length),0)
 await page.evaluate(()=>{document.querySelector('[data-chat-flow]').innerHTML='';window.fetch=async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>({ok:true,data:{candidates:[]}})}}})
 await ed.fill('用户的请求暂时需要核对')
 await page.waitForTimeout(900)
 assert.ok(await page.evaluate(()=>calls.some(c=>c.url.endsWith('/predict'))))
 assert.equal(await page.locator('[data-ghost-tier="pending"]:visible').count(),0)
 assert.equal(errors.length,0)
 console.log('DSH BUNDLE PASS')
}finally{await browser.close()}
