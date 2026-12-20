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
 localStorage.setItem('super-vibe-bot.lang.v1','zh-Hans')
 localStorage.setItem('super-vibe-bot.display.v1','both')
 localStorage.setItem('super-vibe-bot.keys.v1', JSON.stringify({dismiss:'Shift+Escape'}))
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
 assert.deepEqual(await page.evaluate(()=>{
   const {maxTokens,reasoningEffort}=JSON.parse(calls.filter(c=>c.url.endsWith('/predict')).at(-1).opts.body).context
   return [maxTokens,reasoningEffort]
 }),[500,'auto'])
 await page.keyboard.press('Shift+Escape')
 await ghost.filter({hasText:'风声'}).waitFor()
 await page.keyboard.press('Shift+Escape')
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
 assert.equal(await ghost.count(),1)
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
 // No selectionchange, typing or mouse activity while the request is outstanding.
 await page.evaluate(()=>{
   window.fetch=async(url,opts)=>{
     if(!url.endsWith('/predict'))return {ok:true,json:async()=>({ok:true,data:{}})}
     calls.push({url,opts})
     await new Promise(resolve=>{window.finishPrediction=resolve})
     const candidates=['换一套颜色试试看。','先做一个能点的版本。','给我看看不同排版。']
     return {ok:true,json:async()=>({ok:true,data:{candidates}})}
   }
 })
 await ed.fill('我不太喜欢现在的页面，想让它')
 const pending=page.locator('[data-ghost-tier="pending"]:visible')
 const bar=page.locator('[data-svb-status]:visible')
 const count=bar.locator('.svb-counter')
 await pending.waitFor()
 assert.equal(await pending.textContent(),'···')
 assert.equal(await pending.evaluate(el=>getComputedStyle(el).animationName),'svb-breathe')
 assert.match(await bar.innerText(),/思考中/)
 await page.evaluate(()=>finishPrediction())
 await count.filter({hasText:'1/3'}).waitFor()
 assert.equal(await pending.count(),0)
 assert.match(await bar.innerText(),/Shift\+Esc/)
 assert.doesNotMatch(await bar.innerText(),/Shift\+Tab/)
 const barBox=await bar.boundingBox(), cardBox=await page.locator('[data-composer-card]').boundingBox()
 assert.ok(barBox.y+barBox.height <= cardBox.y)
 assert.equal(await ed.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}))),true)
 assert.equal(await count.innerText(),'1/3')
 await page.keyboard.press('Shift+Escape')
 assert.equal(await count.innerText(),'2/3')
 await page.keyboard.press('Shift+Escape')
 assert.equal(await count.innerText(),'3/3')
 const chosen=await ghost.innerText()
 assert.equal(await bar.locator('.svb-preview').innerText(),chosen)
 await page.keyboard.press('Tab')
 assert.ok((await ed.innerText()).includes(chosen))
 await pending.waitFor()
 await page.keyboard.press('Escape')
 assert.equal(await pending.count(),1)
 await ed.blur()
 await page.evaluate(()=>finishPrediction())
 await page.waitForTimeout(200)
 assert.equal(await bar.count(),0)
 assert.equal(await pending.count(),0)
 await ed.fill('要切到另一个对话')
 await pending.waitFor()
 await page.evaluate(()=>{
   document.querySelector('[data-cm-context-bridge]').setAttribute('data-cm-context-bridge','C')
   finishPrediction()
 })
 await page.waitForTimeout(180)
 assert.equal(await bar.count(),0)
 // The separate post-turn /suggest path also needs a timer and its own numbering.
 // User preferences must affect real requests, not just the settings page.
 await page.reload()
 await page.setContent('<div data-chat-flow></div><div data-cm-context-bridge="tuning"></div><div data-composer-card style="width:360px;margin:100px 20px"><div data-composer-input contenteditable="true" style="min-height:60px"></div></div>')
 await page.evaluate(()=>{
   for(const [k,v] of Object.entries({blank:0,delay:800,prefix:6,history:2,count:2}))localStorage.setItem('super-vibe-bot.tuning.'+k,String(v))
   window.__ModuleLoader__={load(entry){window.bundle=entry}}
   window.calls=[]
   window.fetch=async(url,opts)=>{
     if(url.endsWith('/predict'))calls.push(JSON.parse(opts.body))
     return {ok:true,json:async()=>({ok:true,data:{candidates:['一起试试。','也可以换个思路。','看看结果。']}})}
   }
 })
 await page.addScriptTag({content:fs.readFileSync(new URL('src/client.js',app),'utf8')})
 await page.evaluate(()=>{
   const react={useRef:()=>({current:null}),useEffect:fn=>fn(),createElement:()=>({})}
   const slots={inject(k,f){f()},register(o,comp){if(o.id==='ghost-text')comp()}}
   bundle.factory(()=>react).apply({inject(keys,f){f({get:()=>slots,effect:fn=>fn()})}})
 })
 await ed.click()
 await page.waitForTimeout(1050)
 assert.equal(await page.evaluate(()=>calls.length),0)
 await ed.fill('试试看')
 await page.waitForTimeout(1050)
 assert.equal(await page.evaluate(()=>calls.length),0)
 await page.evaluate(()=>document.querySelector('[data-chat-flow]').innerHTML=
   ['第一句','第二句','第三句','第四句'].map((s,i)=>'<div data-chat-flow-kind="'+(i%2?'assistant':'user')+'">'+s+'</div>').join(''))
 await ed.fill('试试看现在可以了')
 await page.waitForTimeout(500)
 assert.equal(await page.evaluate(()=>calls.length),0)
 await count.filter({hasText:'1/2'}).waitFor()
 assert.equal(await page.evaluate(()=>calls.at(-1).context.transcript.length),2)
 await page.evaluate(()=>{for(const k of ['blank','delay','prefix','history','count'])localStorage.removeItem('super-vibe-bot.tuning.'+k)})
 await page.reload()
 await page.setContent('<div data-chat-flow><div data-chat-flow-kind="user">试试看</div><div data-chat-flow-kind="assistant">已经完成。</div></div><div data-cm-context-bridge="new"></div><div data-composer-card style="width:340px;margin:100px 20px"><div data-composer-input contenteditable="true" style="min-height:60px"></div></div>')
 await page.evaluate(()=>{
   localStorage.setItem('super-vibe-bot.layers.v1',JSON.stringify({suggest:true}))
   window.__ModuleLoader__={load(entry){window.bundle=entry}}
   localStorage.setItem('super-vibe-bot.maxTokens.v1','768')
   localStorage.setItem('super-vibe-bot.effort.v1','high')
   window.fetch=async (url,opts)=>{
     if(!url.endsWith('/suggest'))return {ok:true,json:async()=>({ok:true,data:{}})}
     window.turnContext=JSON.parse(opts.body).context
     await new Promise(resolve=>{window.finishTurn=resolve})
     return {ok:true,json:async()=>({ok:true,data:{suggestions:['换一种颜色。','保留第一版。','让我听听效果。']}})}
   }
 })
 await page.addScriptTag({content:fs.readFileSync(new URL('src/client.js',app),'utf8')})
 await page.evaluate(()=>{
   const react={useRef:()=>({current:null}),useEffect:fn=>fn(),createElement:()=>({})}
   const slots={inject(k,f){f()},register(o,comp){if(o.id==='ghost-text')comp()}}
   bundle.factory(()=>react).apply({inject(keys,f){f({get:()=>slots,effect:fn=>fn()})}})
 })
 await ed.click()
 await pending.waitFor({timeout:5600})
 await page.evaluate(()=>finishTurn())
 assert.deepEqual(await page.evaluate(()=>[turnContext.maxTokens,turnContext.reasoningEffort]),[768,'high'])
 await count.filter({hasText:'1/3'}).waitFor()
 assert.ok(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth))
 await page.keyboard.press('Shift+Escape')
 assert.equal(await count.innerText(),'2/3')
 await page.keyboard.press('Tab')
 assert.equal((await ed.innerText()).trim(),'保留第一版。')
 await bar.waitFor({state:'hidden'})
 assert.deepEqual(errors,[])
 console.log('DSH BUNDLE PASS')
}finally{await browser.close()}
