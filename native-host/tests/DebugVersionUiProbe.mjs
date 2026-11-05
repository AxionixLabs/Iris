const expectedVisible = String(process.argv[2] || '').toLowerCase() === 'visible'
const port = Number(process.argv[3] || 9337)
const screenshotPath = process.argv[4] || ''
const expectedVersion = process.argv[5] || '0.0.5'

let targets = []
for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    if (targets.some(item => item.type === 'page' && item.url.includes('deskflow.local'))) break
  } catch {}
  await new Promise(resolve => setTimeout(resolve, 250))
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

await evaluate(`(async()=>{
  const settings=[...document.querySelectorAll('.nav')].find(node=>node.textContent.includes('设置'));
  settings?.click();
  await new Promise(resolve=>setTimeout(resolve,180));
  const system=[...document.querySelectorAll('.settings-category-tabs button')].find(node=>node.textContent.includes('启动与记录'));
  system?.click();
  await new Promise(resolve=>setTimeout(resolve,220));
  return true;
})()`)
const metrics = await evaluate(`(()=>{
  const control=document.querySelector('.debug-version-control');
  const input=control?.querySelector('input');
  return {
    visible:!!control && getComputedStyle(control).display!=='none',
    environmentVisible:!!document.querySelector('.analysis-endpoint-row'),
    value:input?.value||'',
    version:document.querySelector('.about-version')?.textContent?.trim()||''
  };
})()`)
if (screenshotPath) {
  const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const { writeFile } = await import('node:fs/promises')
  await writeFile(screenshotPath, Buffer.from(capture.data, 'base64'))
}
socket.close()
console.log(JSON.stringify(metrics))
if (metrics.visible !== expectedVisible) process.exit(1)
if (metrics.environmentVisible !== expectedVisible) process.exit(1)
if (expectedVisible && (metrics.value !== expectedVersion || metrics.version !== `版本：${expectedVersion}`)) process.exit(1)
