const port = Number(process.argv[2] || 9337)
const screenshotPath = process.argv[3]
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const target = targets.find(item => item.type === 'page' && item.url.includes('deskflow.local'))
if (!target) throw new Error('DeskFlow WebView target not found')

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
const waitFor = async (expression, message, timeout = 20000) => {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  throw new Error(message)
}

if (process.argv.includes('--inspect')) {
  console.log(JSON.stringify(await evaluate(`(()=>({
    dialog:document.querySelector('#monitor-dialog-title')?.textContent||'',
    timelineValue:document.querySelector('.monitor-timeline-field input')?.value||'',
    timelineOutput:document.querySelector('.monitor-timeline-field output')?.textContent||'',
    edited:!!document.querySelector('.monitor-preview-edited-frame'),
    editor:!!document.querySelector('.monitor-frame-editor-dialog')
  }))()`)))
  socket.close()
  process.exit(0)
}

await waitFor(`(()=>{const button=[...document.querySelectorAll('.device-monitor-panel button')].find(item=>item.textContent.includes('AI 一键提单'));return !!button&&!button.disabled})()`, 'Phone monitor is not ready')
await evaluate(`(()=>{[...document.querySelectorAll('.device-monitor-panel button')].find(item=>item.textContent.includes('AI 一键提单')).click();return true})()`)
await waitFor(`document.querySelector('#monitor-dialog-title')?.textContent.includes('本次监听是否发现')`, 'Monitor confirmation did not open')
await evaluate(`(()=>{[...document.querySelectorAll('.monitor-dialog-actions button')].find(item=>item.textContent.trim()==='是').click();return true})()`)
await waitFor(`(()=>{const video=document.querySelector('.monitor-preview-stage video');return !!document.querySelector('.monitor-dialog-report')&&!!video&&video.readyState>=2&&!video.seeking})()`, 'AI report video preview did not become ready', 30000)
await evaluate(`(()=>{document.querySelector('.monitor-preview-stage').click();return true})()`)
await waitFor(`(()=>{const canvas=document.querySelector('.monitor-frame-canvas-wrap canvas');return !!canvas&&canvas.width>0&&canvas.height>0})()`, 'Frame editor did not open')

const editorLayout = await evaluate(`(()=>{
  const dialog=document.querySelector('.monitor-frame-editor-dialog').getBoundingClientRect();
  const canvas=document.querySelector('.monitor-frame-canvas-wrap canvas').getBoundingClientRect();
  return {
    viewportWidth:window.innerWidth,
    viewportHeight:window.innerHeight,
    dialogLeft:dialog.left,
    dialogTop:dialog.top,
    dialogWidth:dialog.width,
    dialogHeight:dialog.height,
    canvasWidth:canvas.width,
    canvasHeight:canvas.height,
    horizontalChrome:dialog.width-canvas.width
  };
})()`)
if (Math.abs(editorLayout.viewportWidth-editorLayout.dialogWidth-36)>2 ||
    Math.abs(editorLayout.viewportHeight-editorLayout.dialogHeight-36)>2)
  throw new Error(`Frame editor does not follow the main window: ${JSON.stringify(editorLayout)}`)

await evaluate(`document.querySelector('[aria-label="放大当前帧"]').click()`)
await waitFor(`document.querySelector('.monitor-frame-canvas-wrap canvas').getBoundingClientRect().width>${editorLayout.canvasWidth*1.15}`, 'Frame zoom in did not resize the image')
const zoomedWidth=await evaluate(`document.querySelector('.monitor-frame-canvas-wrap canvas').getBoundingClientRect().width`)
await evaluate(`document.querySelector('[aria-label="重置缩放"]').click()`)
await waitFor(`Math.abs(document.querySelector('.monitor-frame-canvas-wrap canvas').getBoundingClientRect().width-${editorLayout.canvasWidth})<2`, 'Frame zoom reset failed')
editorLayout.zoomedWidth=zoomedWidth
const bounds = await evaluate(`(()=>{const rect=document.querySelector('.monitor-frame-canvas-wrap canvas').getBoundingClientRect();return {left:rect.left,top:rect.top,width:rect.width,height:rect.height}})()`)
const start = { x: bounds.left + bounds.width * .24, y: bounds.top + bounds.height * .34 }
const end = { x: bounds.left + bounds.width * .70, y: bounds.top + bounds.height * .58 }
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: start.x, y: start.y, button: 'left', clickCount: 1 })
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: end.x, y: end.y, button: 'left', buttons: 1 })
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: end.x, y: end.y, button: 'left', clickCount: 1 })
await waitFor(`!!document.querySelector('.monitor-frame-inline-text')`, 'Text input did not open after drawing')
await evaluate(`(()=>{const input=document.querySelector('.monitor-frame-inline-text');const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;setter.call(input,'缺陷位置');input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)

if (screenshotPath) {
  const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const { writeFile } = await import('node:fs/promises')
  await writeFile(screenshotPath, Buffer.from(capture.data, 'base64'))
}

await evaluate(`(()=>{document.querySelector('.monitor-frame-editor-dialog>footer .primary').click();return true})()`)
await waitFor(`!!document.querySelector('.monitor-preview-edited-frame')`, 'Annotated frame was not applied')
const originalSecond = await evaluate(`Number(document.querySelector('.monitor-timeline-field input').value)`)
const alternateSecond = Math.max(0, Number((originalSecond - .1).toFixed(1)))
await evaluate(`(()=>{const input=document.querySelector('.monitor-timeline-field input');const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,'${alternateSecond}');input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
await waitFor(`!document.querySelector('.monitor-preview-edited-frame')`, 'Annotated frame leaked into another time node')
await evaluate(`(()=>{const input=document.querySelector('.monitor-timeline-field input');const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,'${originalSecond}');input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
await waitFor(`!!document.querySelector('.monitor-preview-edited-frame')`, 'Annotated frame was not restored at its time node')
await evaluate(`(()=>{document.querySelector('.monitor-preview-stage').click();return true})()`)
await waitFor(`!!document.querySelector('.monitor-frame-editor-dialog')`, 'Annotated frame could not be reopened')
await evaluate(`(()=>{document.querySelector('.monitor-frame-clear').click();document.querySelector('.monitor-frame-editor-dialog>footer .primary').click();return true})()`)
await waitFor(`!document.querySelector('.monitor-preview-edited-frame')`, 'Frame annotation could not be cleared')

const output = await evaluate(`(()=>({
  reportOpen:!!document.querySelector('.monitor-dialog-report'),
  editorClosed:!document.querySelector('.monitor-frame-editor-dialog'),
  annotatedFrameCleared:!document.querySelector('.monitor-preview-edited-frame'),
  previewSecond:Number(document.querySelector('.monitor-timeline-field input')?.value||0)
}))()`)
output.editorLayout=editorLayout
await evaluate(`(()=>{[...document.querySelectorAll('.monitor-dialog-actions button')].find(item=>/^(取消|关闭)$/.test(item.textContent.trim()))?.click();return true})()`)
await waitFor(`!document.querySelector('.monitor-dialog')`, 'AI report did not close', 15000)
socket.close()
console.log(JSON.stringify(output))
if (!output.reportOpen || !output.editorClosed || !output.annotatedFrameCleared) process.exit(1)
