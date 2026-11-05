const port = Number(process.argv[2] || 9341)
const screenshotPath = process.argv[3] || ''

let targets = []
for (let attempt = 0; attempt < 50; attempt += 1) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    if (targets.some(item => item.type === 'page' && item.url.includes('deskflow.local'))) break
  } catch {}
  await new Promise(resolve => setTimeout(resolve, 200))
}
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

const metrics = await evaluate(`(async()=>{
  const settings=[...document.querySelectorAll('.nav')].find(node=>node.textContent.includes('设置'));
  settings?.click();
  await new Promise(resolve=>setTimeout(resolve,180));
  const system=[...document.querySelectorAll('.settings-category-tabs button')].find(node=>node.textContent.includes('启动与记录'));
  system?.click();
  await new Promise(resolve=>setTimeout(resolve,180));
  const initiallyVisible=!!document.querySelector('.debug-version-control');
  const icon=document.querySelector('.about-debug-unlock');
  for(let index=0;index<5;index++) icon?.click();
  await new Promise(resolve=>setTimeout(resolve,400));
  const config=await window.deskflowNative.api.get_config();
  return {
    initiallyVisible,
    visible:!!document.querySelector('.debug-version-control'),
    environmentVisible:!!document.querySelector('.analysis-endpoint-row'),
    editable:config.debug_version_editable===true
  };
})()`)
if (screenshotPath) {
  const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const { writeFile } = await import('node:fs/promises')
  await writeFile(screenshotPath, Buffer.from(capture.data, 'base64'))
}
socket.close()
console.log(JSON.stringify(metrics))
if (metrics.initiallyVisible || !metrics.visible || !metrics.environmentVisible || !metrics.editable) process.exit(1)
