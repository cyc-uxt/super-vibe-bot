import test from 'node:test'
import assert from 'node:assert/strict'
import { bindLlm } from '../src/server/llm.js'
import { bestThree } from '../src/server/candidates.js'
import { runPredict } from '../src/server/predict.js'
import { runSuggest } from '../src/server/suggest.js'

const options = ['先换一个图标。','让我试听背景音乐。','在空白处加入插图。','显示今天的日历。','把按钮放大，方便单手操作。']
const context = {
  transcript: [{kind:'user',text:'单手按不到按钮'}, {kind:'assistant',text:'右上角的操作需要调整。'}],
  skipped:[options[1]],
  sessionId:'svb-unit'
}

test('DSH scores all five options before selecting three for either endpoint', async()=>{
  const calls=[]
  bindLlm({inject:(_,cb)=>cb({llm:{
    listModels:async()=>['mock'],
    async *stream(params) {
      calls.push(params)
      yield {type:'text-delta',text:options.join('\n')}
    }
  }})})
  const pred = await runPredict('我想试试',context)
  const turn = await runSuggest(context)
  for (const list of [pred.data.candidates,turn.data.suggestions]) {
    assert.equal(list.length,3)
    assert.equal(list[0],options[4])
    assert.ok(!list.includes(options[1]))
  }
  assert.equal(pred.data.text,pred.data.candidates[0])
  assert.equal(calls.length,2)
  for (const call of calls) assert.match(call.system,/输出 5 行/)
})

test('a short or redundant response is never padded and ignored answers stay excluded',()=>{
  assert.deepEqual(bestThree('试一试。\n试一试！\n好的，我来处理','',{}),['试一试。'])
  assert.deepEqual(bestThree('试一试。','',{skipped:['试一试！']}),[])
  assert.deepEqual(bestThree('','',null),[])
})
