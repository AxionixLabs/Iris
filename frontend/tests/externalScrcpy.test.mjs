import assert from 'node:assert/strict'
import {test} from 'node:test'
import {externalScrcpyFailureMessage} from '../src/domain/externalScrcpy.ts'

test('a failed first attempt followed by native recovery never reports an open failure',()=>{
  const retry = {ok:false,active:false,retrying:true,retry_attempt:1,error:'scrcpy 服务连接失败'}
  assert.equal(externalScrcpyFailureMessage(retry),'')
  assert.equal(externalScrcpyFailureMessage({...retry,active:true,ok:true}), '')
})

test('all three scheduled retries stay quiet; only exhausted retries report a final failure',()=>{
  const retry = {ok:false,retrying:true,error:'无法打开分离画面：scrcpy 服务连接失败'}
  assert.equal(externalScrcpyFailureMessage({...retry,retry_attempt:2}),'')
  assert.equal(externalScrcpyFailureMessage({...retry,retry_attempt:3}),'')
  const exhausted = {...retry,retrying:false,retry_exhausted:true,retry_attempt:3,
    message:'分离画面连接失败，已停止重试，请重新连接设备后再试'}
  assert.equal(externalScrcpyFailureMessage(exhausted),exhausted.message)
  assert.equal(externalScrcpyFailureMessage({ok:true,active:true,retrying:false}), '')
})

test('permanent startup and transport failures remain visible',()=>{
  assert.equal(externalScrcpyFailureMessage({ok:false,message:'未找到 scrcpy，请安装 scrcpy 并加入 PATH'}),
    '未找到 scrcpy，请安装 scrcpy 并加入 PATH')
  assert.equal(externalScrcpyFailureMessage({ok:false,error:'连接超时'}),'连接超时')
  assert.equal(externalScrcpyFailureMessage(null),'分离画面启动失败')
  assert.equal(externalScrcpyFailureMessage({ok:true,active:false}), '')
})
