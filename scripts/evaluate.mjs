// Diagnostic harness. These are inputs, never fallback outputs.
// Set SVB_CHAT_URL and SVB_CHAT_MODEL to see a provider's real responses.
import { predictDraft,chatProvider } from '../adapters/predict.mjs'
import assert from 'node:assert/strict'
const url=process.env.SVB_CHAT_URL, name=process.env.SVB_CHAT_MODEL
if (!!url !== !!name) throw Error('Supply both SVB_CHAT_URL and SVB_CHAT_MODEL')
const live=url ? chatProvider({url,model:name,apiKey:process.env.SVB_CHAT_KEY}) : null
const examples=[
  {draft:''},
  {draft:'不知道想做什么'},
  {draft:'每次开会我都记不住最后谁说要做什么'},
  {draft:'能不能让那个声音像雨落到水面'},
  {draft:'先别写代码，我只是想知道'},
  {draft:'',rows:[{kind:'user',text:'我想知道今天有什么值得回忆的'},{kind:'assistant',text:'我做了一个按日期排列的列表。'},{kind:'user',text:'看起来像上班打卡，我想轻松一点'}]},
  {draft:'不喜欢，换一个',skipped:['再做个看板','改成日历']},
]
for(const entry of examples){
  let called=false
  const result=await predictDraft({...entry, timeout:20000, model:async request=>{
    called=true
    const ctx=JSON.parse(request.prompt)
    assert.equal(ctx.draft,entry.draft)
    assert.deepEqual(ctx.skipped,entry.skipped || [])
    assert.deepEqual(ctx.recent.map(row=>row.text),(entry.rows||[]).map(row=>row.text))
    return live ? live(request) : ''
  }})
  assert.ok(called)
  if(live){
    console.log(JSON.stringify({input:entry,...result}))
    if(result.source!=='model')process.exitCode=1
  }
}
console.log(live ? '请查看实际候选的相关性、可试性和自然程度。' : '7 组输入传递检查通过。未请求模型，不计为预测准确率。')
