import assert from 'node:assert/strict'
import {test} from 'node:test'
import {requiresSubmissionConfirmation,submissionConfirmationErrors} from '../src/domain/submissions.ts'

const response=()=>({submissionId:'confirmation-test',status:'awaiting_confirmation',analysisRevision:1,
  analysis:{title:'缺陷标题',assignedTo:'tester',steps:['打开应用'],expectedResult:'正常显示',actualResult:'显示异常'}})
const draft=current=>({steps:current.analysis.steps||[],expectedResult:current.analysis.expectedResult||'',
  actualResult:current.analysis.actualResult||''})
const errors=current=>submissionConfirmationErrors(current,draft(current))

test('complete BUG content can be confirmed without optional analysis metadata',()=>{
  assert.deepEqual(errors(response()),[])
})

for(const [field,label] of Object.entries({title:'缺陷标题',assignedTo:'指派人',expectedResult:'预期结果',actualResult:'实际结果'})){
  test(`missing or blank ${field} blocks confirmation`,()=>{
    for(const value of [undefined,null,'',' \n\t ']){
      const current=response();current.analysis[field]=value
      assert.ok(errors(current).some(message=>message.includes(label)))
      assert.equal(requiresSubmissionConfirmation(current),true,'Incomplete content must still allow reanalysis')
    }
  })
}

test('steps must contain at least one nonempty item and no empty middle items',()=>{
  for(const steps of [undefined,null,[],[''],[' ','\n'],['打开应用','','点击按钮']]){
    const current=response();current.analysis.steps=steps
    assert.ok(errors(current).some(message=>message.includes('操作步骤')))
  }
  const current=response();current.analysis.steps=[' 打开应用 ','',' ']
  assert.deepEqual(errors(current),[],'Trailing newlines are allowed')
})

test('missing analysis, submission ID or valid revision blocks confirmation',()=>{
  const current=response();delete current.analysis
  assert.match(submissionConfirmationErrors(current,{steps:[],expectedResult:'',actualResult:''}).join('；'),/缺陷标题.*指派人.*操作步骤.*预期结果.*实际结果/)
  for(const submissionId of [undefined,'','   ','invalid/id'])assert.ok(errors({...response(),submissionId}).length)
  for(const analysisRevision of [undefined,null,0,-1,1.5,NaN,Infinity])assert.ok(errors({...response(),analysisRevision}).length)
})

test('current edited content can supply missing analysis fields without mutating the result',()=>{
  const current=response();current.analysis.steps=[];delete current.analysis.expectedResult;delete current.analysis.actualResult
  const edited={steps:[' 补填步骤 ',''],expectedResult:'补填预期结果',actualResult:'补填实际结果'}
  const before=JSON.stringify({current,edited})
  assert.deepEqual(submissionConfirmationErrors(current,edited),[])
  assert.equal(JSON.stringify({current,edited}),before)
  current.analysis.assignedTo=''
  assert.match(submissionConfirmationErrors(current,edited).join('；'),/指派人/)
})

test('existing content limits apply to the confirmation validation',()=>{
  const current=response()
  const atLimit={steps:Array(8).fill('步'.repeat(300)),expectedResult:'预'.repeat(800),actualResult:'实'.repeat(800)}
  assert.deepEqual(submissionConfirmationErrors(current,atLimit),[])
  for(const patch of [{steps:Array(9).fill('步骤')},{steps:['步'.repeat(301)]},
    {expectedResult:'预'.repeat(801)},{actualResult:'实'.repeat(801)}]){
    assert.ok(submissionConfirmationErrors(current,{...atLimit,...patch}).length)
  }
})
