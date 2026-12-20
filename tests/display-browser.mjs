// Optional live DOM test with Edge, playwright-core, react@18 and react-dom@18.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
const require=createRequire(import.meta.url)
const app=new URL('../',import.meta.url)
const current=JSON.parse(fs.readFileSync(new URL('package.json',app))).version
const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:940,height:860}})
const errors=[]
page.on('pageerror',e=>{console.log(e);errors.push(e)})
page.setDefaultTimeout(4000)
try {
  await page.route('http://localhost:45631/',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}))
  await page.goto('http://localhost:45631/')
  await page.setContent(`<style>
    body{margin:0;background:#161617;color:#f2f2f2;font-family:system-ui;color-scheme:dark;--dsw-alias-bg-surface:#202022;--dsw-alias-fg-muted:#bbc5d4}
    [data-composer-card]{margin:110px 14px 40px;padding:14px;background:#2c2c2f;border-radius:20px}
    [data-composer-input]{white-space:pre-wrap;overflow-wrap:anywhere;outline:none;line-height:1.5;font-size:20px}
    #settings{padding:20px;overflow:hidden}
  </style><div data-chat-flow></div><div data-cm-context-bridge="A"></div>
    <div data-composer-card><div data-composer-input contenteditable="true"></div></div><div id="plugin"></div><div id="settings"></div>`)
  for (const name of ['react','react-dom']) {
    await page.addScriptTag({path:path.join(path.dirname(require.resolve(name+'/package.json')),'umd',name+'.production.min.js')})
  }
  await page.evaluate(version=>{
    window.__ModuleLoader__={load(entry){window.bundle=entry}}
    localStorage.setItem('super-vibe-bot.lang.v1','zh-Hans')
    window.updates=[]
    window.occupied = ['F2']
    window.testShortcuts = {describeBinding({code,modifiers}){
      const id=[...modifiers,code].join('+')
      return {conflicts:window.occupied.includes(id)?['host.'+id]:[],issue:null}
    }}
    window.fetch=async(url,opts)=>{
      const prefix=opts?.body && JSON.parse(opts.body || '{}').prefix || ''
      const candidates=prefix.startsWith('只看') ? ['，调整颜色。','，加点声音。','，试试其他方案。'] :
        ['，让灯光慢慢亮起，再慢慢暗下去。','，设置一个可以调节亮度的滑块。','，加一个开关来切换灯光效果。']
      if(url.includes('/update/')) {
        updates.push([url,JSON.parse(opts.body || '{}'),opts.method])
        if(window.offline)return {ok:false,status:502,json:async()=>({ok:false,code:'timeout'})}
        if(window.legacy)return {ok:false,status:404,json:async()=>({})}
      }
      if(url.startsWith('https://api.github.com/'))return {ok:true,json:async()=>({tag_name:'v1.2.3'})}
      const data=url.endsWith('/update/check')?{current:version,latest:'1.0.0',available:true,ticket:'confirm'}:{candidates}
      return {ok:true,json:async()=>({ok:true,data})}
    }
  },current)
  await page.addScriptTag({content:fs.readFileSync(new URL('src/client.js',app),'utf8')})
  await page.evaluate(()=>{
    const slots={inject(k,f){f()},register(o,C){
      const target=document.querySelector(o.id==='ghost-text'?'#plugin':'#settings')
      ReactDOM.createRoot(target).render(React.createElement(C))
    }}
    bundle.factory(()=>React).apply({inject(keys,f){f({shortcuts:window.testShortcuts,get:()=>slots,effect:fn=>fn()})}})
  })
  const ed=page.locator('[data-composer-input]')
  const preview=page.locator('.svb-preview:visible')
  const status=page.locator('[data-svb-status]:visible')
  const ghost=page.locator('[data-ghost-tier=text]:visible')
  const mode=name=>page.locator('[data-svb-mode="'+name+'"]')
  const shot=async(name,height=250)=>{
    if(process.env.SVB_PREVIEW)await page.screenshot({path:path.join(process.env.SVB_PREVIEW,name+'.png'),clip:{x:0,y:0,width:page.viewportSize().width,height}})
  }
  const checkLayout=async()=>{
    await page.waitForTimeout(250)
    await status.locator('.svb-counter').filter({hasText:/1\/[1-3]/}).waitFor()
    assert.ok(await status.evaluate(b=>b.scrollWidth<=b.clientWidth+1 && b.getBoundingClientRect().right<=innerWidth+1 && b.getBoundingClientRect().left>=0))
    assert.ok(await ed.evaluate(e=>{
      const g=document.querySelector('[data-ghost-inline]')
      if(!g.offsetWidth)return true
      const box=g.getBoundingClientRect()
      const range=document.createRange()
      range.selectNodeContents(e)
      return Array.from(range.getClientRects()).every(r=>!r.width || r.bottom<=box.top || r.top>=box.bottom || r.right<=box.left || r.left>=box.right)
    }),'inline ghost overlaps text')
  }
  assert.equal(await mode('inline').getAttribute('aria-pressed'),'true')
  await ed.fill('帮我设计一个 STM32 呼吸灯')
  await ghost.filter({hasText:'，'}).waitFor()
  await checkLayout()
  assert.equal(await preview.count(),0)
  await shot('dsh-inline',190)
  await mode('bar').click()
  await ed.fill('只看上面')
  await preview.filter({hasText:'，'}).waitFor()
  assert.equal(await ghost.count(),0)
  assert.equal(await ed.getAttribute('data-svb-wrap'),null)
  const first=await preview.textContent()
  await page.keyboard.press('Shift+Escape')
  await status.locator('.svb-counter').filter({hasText:'2/3'}).waitFor()
  const second=await preview.textContent()
  assert.notEqual(first,second)
  await page.keyboard.press('Tab')
  assert.equal(await ed.innerText(),'只看上面'+second)
  await mode('both').click()
  await ed.fill('上下都看')
  await preview.filter({hasText:'，'}).waitFor()
  await ghost.filter({hasText:'，'}).waitFor()
  for(const width of [230,320,470,800,1250]){
    await page.setViewportSize({width,height:860})
    await checkLayout()
    assert.equal(await preview.count(),1)
    if(width===320)await shot('dsh-both',195)
  }
  await mode('inline').click()
  await ed.evaluate(e=>e.style.fontSize='28px')
  const draft='帮我设计一个 STM32 呼吸灯，简单一点能跑起来就行'
  await ed.fill(draft)
  const w=await ed.evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return Math.ceil(r.getBoundingClientRect().width)+75})
  for(const width of [w,Math.ceil((w-75)/2)+80,Math.ceil((w-75)/3)+80]){
    await page.setViewportSize({width,height:860})
    await checkLayout()
    assert.equal(await preview.count(),0)
    if(width===w){
      assert.match(await ed.getAttribute('data-svb-wrap'),/，/)
      assert.ok(await ed.evaluate(e=>e.clientHeight>=2*parseFloat(getComputedStyle(e).lineHeight)))
      await shot('dsh-wrap',230)
    }
    assert.equal(await ed.textContent(),draft)
  }
  await page.setViewportSize({width:w,height:860})
  await checkLayout()
  await page.keyboard.press('Tab')
  assert.ok((await ed.innerText()).length>draft.length)
  await ed.evaluate(e=>{ e.style.maxHeight='42px'; e.style.overflow='auto' })
  await ed.fill(draft)
  await page.locator('[data-svb-extra]').filter({hasText:'，'}).waitFor()
  await checkLayout()
  assert.equal(await preview.count(),0)
  assert.equal(await ed.textContent(),draft)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('[data-svb-extra]').count(),1)
  await ed.blur()
  await page.locator('[data-svb-extra]').waitFor({state:'detached'})
  assert.deepEqual(await page.evaluate(()=>updates),[])
  await page.setViewportSize({width:620,height:860})
  const check=page.locator('[data-svb-check]')
  if(process.env.SVB_PREVIEW)await page.locator('[data-svb-preferences]').screenshot({path:path.join(process.env.SVB_PREVIEW,'dsh-prefs.png')})
  const keysPanel=page.locator('[data-svb-panel=shortcuts] > button')
  assert.equal(await keysPanel.getAttribute('aria-expanded'),'false')
  await keysPanel.click()
  const accept=page.locator('[data-svb-key=accept] select')
  const next=page.locator('[data-svb-key=next] select')
  assert.equal(await page.locator('[data-svb-key]').count(),2)
  assert.ok(await next.locator('option[value=Tab]').isDisabled())
  assert.ok(await accept.locator('option[value=F2]').isDisabled())
  await page.evaluate(()=>window.occupied.push('shift+Escape'))
  await next.focus()
  await page.getByText('被占用: host.shift+Escape',{exact:true}).first().waitFor()
  await next.selectOption('Alt+ArrowDown')
  await accept.selectOption('F8')
  assert.ok(await next.locator('option[value=F8]').isDisabled())
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('super-vibe-bot.keys.v1'))),{accept:'F8',next:'Alt+ArrowDown'})
  await page.evaluate(()=>{window.occupied=[]})
  await ed.evaluate(e=>e.removeAttribute('style'))
  await ed.fill('只看按键')
  await status.locator('.svb-counter').filter({hasText:'1/'}).waitFor()
  assert.deepEqual(await status.locator('kbd').allTextContents(),['F8','Alt+ArrowDown'])
  await page.keyboard.press('Shift+Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ArrowRight')
  assert.equal(await ed.textContent(),'只看按键')
  assert.match(await status.locator('.svb-counter').textContent(),/^1\//)
  await page.keyboard.press('Alt+ArrowDown')
  assert.match(await status.locator('.svb-counter').textContent(),/^2\//)
  await page.evaluate(()=>window.occupied.push('F8'))
  await page.keyboard.press('F8')
  assert.equal(await ed.textContent(),'只看按键')
  await page.evaluate(()=>{window.occupied=[]})
  await page.keyboard.press('F8')
  assert.ok((await ed.textContent()).length>4)
  await ed.blur()
  await check.click()
  await page.locator('[data-svb-install]').waitFor()
  await page.getByText('暂不更新',{exact:true}).click()
  assert.equal(await page.evaluate(()=>updates.length),1)
  assert.equal(await page.evaluate(()=>updates[0][2]),'GET')
  await page.evaluate(()=>window.offline=true)
  await check.click()
  await page.getByText('连接 GitHub 超时，请检查网络后再试。').waitFor()
  await page.evaluate(()=>{window.offline=false;window.legacy=true})
  await check.click()
  await page.getByText('v'+current+' → v1.2.3').waitFor()
  assert.equal(await page.locator('[data-svb-install]').count(),0)
  await page.evaluate(()=>window.legacy=false)
  await check.click()
  await page.locator('[data-svb-install]').click()
  await page.getByText('更新已安装，请重启 DSH。').waitFor()
  assert.deepEqual(await page.evaluate(()=>updates.at(-1)[1]),{ticket:'confirm',version:'1.0.0'})
  assert.equal(await page.evaluate(()=>localStorage.getItem('super-vibe-bot.display.v1')),'inline')
  assert.deepEqual(errors,[])
  console.log('DISPLAY-BROWSER-OK')
} finally { await browser.close() }
