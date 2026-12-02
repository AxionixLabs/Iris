import { writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const port = Number(process.argv[2] || 9337)
const screenshotPath = process.argv[3] || ''

const targets = async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
const connect = async target => {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let sequence = 0
  const pending = new Map()
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data)
    const task = pending.get(message.id)
    if (!task) return
    pending.delete(message.id)
    if (message.error) task.reject(new Error(message.error.message))
    else task.resolve(message.result)
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Evaluation failed')
    return result.result.value
  }
  return { socket, send, evaluate }
}

const initialTargets = await targets()
const deskFlowTarget = initialTargets.find(item => item.type === 'page' && item.url.includes('deskflow.local'))
if (!deskFlowTarget) throw new Error('DeskFlow WebView target not found')
const deskFlow = await connect(deskFlowTarget)
await deskFlow.evaluate(`(async()=>{
  const button=[...document.querySelectorAll('button')].find(item=>item.textContent.trim()==='DeviceMesh');
  if(!button)throw new Error('DeviceMesh navigation button not found');
  button.click();
  await new Promise(resolve=>setTimeout(resolve,1800));
})()`)

const updatedTargets = await targets()
const deviceMeshTarget = updatedTargets.find(item => item.type === 'page' && item.url.includes('192.168.2.85'))
if (!deviceMeshTarget) throw new Error('DeviceMesh WebView target not found')
const deviceMesh = await connect(deviceMeshTarget)

const hostMetrics = await deskFlow.evaluate(`(()=>{
  const main=document.querySelector('.main')?.getBoundingClientRect();
  const shell=document.querySelector('.app-shell')?.getBoundingClientRect();
  const viewport=document.querySelector('.devicemesh-viewport');
  const content=viewport?.getBoundingClientRect();
  const margin=main&&content?{left:content.left-main.left,right:main.right-content.right,top:content.top-main.top,bottom:main.bottom-content.bottom}:null;
  return {innerWidth,innerHeight,devicePixelRatio,visualScale:visualViewport?.scale||1,main,shell,content,margin,cornerRadius:viewport?getComputedStyle(viewport).borderTopLeftRadius:null};
})()`)
assert(hostMetrics.margin&&Object.values(hostMetrics.margin).every(value=>value>0),'DeviceMesh must preserve page padding on all four edges')
assert(Math.abs(hostMetrics.margin.left-hostMetrics.margin.right)<1,'DeviceMesh horizontal margins must match')
assert(parseFloat(hostMetrics.cornerRadius)>0,'DeviceMesh viewport must inherit the theme card radius')
const contentMetrics = await deviceMesh.evaluate(`(()=>({
  url:location.href,title:document.title,readyState:document.readyState,
  innerWidth,innerHeight,devicePixelRatio,visualScale:visualViewport?.scale||1,
  scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,
  bodyWidth:document.body?.getBoundingClientRect().width||0,
  sidebarWidth:document.querySelector('.sidebar')?.getBoundingClientRect().width||0,
  mainWidth:document.querySelector('.main')?.getBoundingClientRect().width||0
}))()`)

if (screenshotPath) {
  const capture = await deviceMesh.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  await writeFile(screenshotPath, Buffer.from(capture.data, 'base64'))
}

deskFlow.socket.close()
deviceMesh.socket.close()
console.log(JSON.stringify({ hostMetrics, contentMetrics }, null, 2))
