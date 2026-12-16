import test from 'node:test'
import assert from 'node:assert/strict'
import { recallDraft,createFeedback } from '../src/shared/rank.js'
import { parseCandidates } from '../src/server/candidates.js'
import { predictionKey, containsSensitive } from '../src/shared/guard.js'
import { relatedDraft, rankSuggestions } from '../src/shared/rank.js'
import { predictDraft, codexProvider, chatProvider } from '../adapters/predict.mjs'
import { beginPredict, endPredict, isPredictInFlight, abortInflight } from '../src/server/predict-lock.js'
import { attemptPredict } from '../src/server/predict-attempt.js'
import { runPredict } from '../src/server/predict.js'
import { runSuggest } from '../src/server/suggest.js'
const user = text => ({kind:'user',text})
const ai = text => ({kind:'assistant',text})
test('new ideas come from the host even without a draft, not from a catalog',async()=>{
  const result = await predictDraft({model:({prompt})=>{
    assert.equal(JSON.parse(prompt).draft,'')
    return '我想看看一段声音变成颜色是什么样子。\n能不能把今天的天气变成一段旋律？'
  }})
  assert.equal(result.source,'model')
  assert.deepEqual(result.items,['我想看看一段声音变成颜色是什么样子。','能不能把今天的天气变成一段旋律？'])
  assert.deepEqual((await predictDraft({draft:''})).items,[])
})
test('preserve questions without converting uncertainty into action',()=>{
  assert.deepEqual(parseCandidates('为什么我每次都找不到上次的文件？',''),['为什么我每次都找不到上次的文件？'])
})
test('a named project and a vague frustration both reach the model unchanged', async()=>{
  for(const draft of ['我想做一个宠物预约小程序','每到周五我都特别烦','能不能把晚风留住']){
    const res=await predictDraft({draft,model:({prompt})=>{
      assert.equal(JSON.parse(prompt).draft,draft)
      return '，先让我试试看有多大差别。'
    }})
    assert.equal(res.source,'model')
  }
})
test('skip feedback is bounded, per composer and survives model rephrasing punctuation',async()=>{
  const feedback=createFeedback()
  const other=createFeedback()
  for(let n=0;n<12;n++) feedback.skip('旧选项'+n)
  feedback.skip('试一个表格。')
  assert.equal(feedback.snapshot().length,6)
  assert.deepEqual(other.snapshot(),[])
  const rows=[user('不要表格了'),ai('我换了个思路')]
  const res=await predictDraft({rows,skipped:feedback.snapshot(),model:({prompt})=>{
    const ctx=JSON.parse(prompt)
    assert.equal(ctx.recent[0].text,rows[0].text)
    assert.equal(ctx.skipped.at(-1),'试一个表格。')
    return '试一个表格！\n让我听到名字就知道轮到谁。'
  }})
  assert.deepEqual(res.items,['让我听到名字就知道轮到谁。'])
  feedback.reset()
  assert.deepEqual(feedback.snapshot(),[])
})
test('private prompts never invoke a model',async()=>{
  for(const value of ['API_KEY=DEMO_ONLY','密码：测试样例','Bearer A234567890','-----BEGIN PRIVATE KEY-----']){
    assert.ok(containsSensitive([user(value)]))
    assert.equal((await runPredict(value,{})).error.code,'private-input')
    assert.equal((await runSuggest({transcript:[user(value)]})).error.code,'private-input')
    let calls=0
    assert.equal((await predictDraft({draft:'帮我检查',rows:[user(value)],model:()=>{calls++}})).source,'private')
    assert.equal(calls,0)
  }
})
test('cache separates equal lengths, sessions, models and roles',()=>{
  const key = (text='检查电路',sessionId='a',model='m',kind='user')=>predictionKey('帮我',{sessionId,model,transcript:[{kind,text}]})
  assert.equal(new Set([key(),key('修改代码'),key(undefined,'b'),key(undefined,'a','o'),key(undefined,'a','m','assistant')]).size,5)
})
test('a canceled request cannot free the successor or cancel another session',()=>{
  const [a,b,c]=[new AbortController(),new AbortController(),new AbortController()]
  beginPredict(a,'s');beginPredict(c,'other')
  abortInflight('s');beginPredict(b,'s');endPredict(a,'s')
  assert.ok(isPredictInFlight('s'));assert.ok(a.signal.aborted)
  assert.ok(!b.signal.aborted && !c.signal.aborted)
  endPredict(b,'s');endPredict(c,'other')
  assert.ok(!isPredictInFlight())
})
test('noncooperative stream stops waiting on cancel',async()=>{
  const ac=new AbortController()
  const job=attemptPredict({stream:async function*(){await new Promise(()=>{})}}, {},[],{},ac)
  ac.abort()
  await assert.rejects(job,{name:'AbortError'})
})
test('related context and frequency retrieval abstain on ambiguous input',()=>{
  const message=ai('串口连接失败，目标设备没有返回任何响应')
  assert.equal(relatedDraft('请先',[message,user('请先检查波特率'),message]).text,'检查波特率')
  assert.equal(relatedDraft('请先',[message,user('请先检查波特率'),ai('更换颜色')]),null)
  assert.equal(recallDraft('请帮我把测试报告',[user('请帮我把测试报告做成表格'),user('请帮我把测试报告翻译成中文')]),null)
  assert.equal(recallDraft('请帮我把测试报告',[user('请帮我把测试报告做成表格')]).type,'recall')
})
test('reranking uses prior acceptance, filters model voice and repeated misses',()=>{
  const items=['好的，我来处理','把页面调亮','先检查接线','核对串口波特率','核对串口波特率。']
  const stat = s=> s==='先检查接线'?{shown:9,accepted:0}:s==='核对串口波特率'?{shown:5,accepted:4}:null
  assert.deepEqual(rankSuggestions(items,'串口没有输出',[],stat),['核对串口波特率','把页面调亮'])
})
test('offline reuse has priority and provider timeout degrades to local',async()=>{
  let calls=0
  const model=()=>{calls++;return new Promise(()=>{})}
  assert.equal((await predictDraft({draft:'请帮我把测试报告',rows:[user('请帮我把测试报告合并')],model})).source,'recall')
  assert.equal(calls,0)
  assert.equal((await predictDraft({draft:'帮我检查一下',model,timeout:15})).source,'dictionary')
  assert.equal(calls,1)
})
test('Codex adapter uses the supplied loaded thread and discards stale results',async()=>{
  const model=codexProvider({threadId:'t',expectedTurnId:'r',rpc:async(method,params)=>{
    assert.equal(method,'thread/sample');assert.equal(params.threadId,'t')
    return {sourceTurnId:'older',text:'stale'}
  }})
  assert.equal(await model({prompt:'test'}),'')
})
test('compatible provider handles credentials only on an explicit endpoint',async()=>{
  assert.throws(()=>chatProvider({url:'http://example.com/api',model:'m'}))
  const model=chatProvider({url:'http://127.0.0.1:11434/v1/chat/completions',model:'m',fetchImpl:async(url,options)=>{
    assert.equal(options.redirect,'error')
    assert.equal(JSON.parse(options.body).model,'m')
    return {ok:true,json:async()=>({choices:[{message:{content:'先检查页面加载速度'}}]})}
  }})
  const result=await predictDraft({draft:'现在还有什么需要做的',model})
  assert.equal(result.source,'model')
  assert.match(result.items[0],/页面加载/)
})
test('cancel also covers a provider stuck preparing the call',async()=>{
  const ac=new AbortController()
  const job=attemptPredict({prepareCall:()=>new Promise(()=>{})}, {},[],{},ac)
  ac.abort()
  await assert.rejects(job,{name:'AbortError'})
})
