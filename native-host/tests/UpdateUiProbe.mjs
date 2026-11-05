const port = Number(process.argv[2] || 9337)
const screenshotPath = process.argv[3]
const verifyCheckFeedback = process.argv.includes('--check')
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

await evaluate(`(()=>{
  const settings=[...document.querySelectorAll('.nav')].find(node=>node.textContent.includes('设置'));
  settings?.click();
  return true;
})()`)
await new Promise(resolve => setTimeout(resolve, 200))
await evaluate(`(()=>{
  const system=[...document.querySelectorAll('.settings-category-tabs button')].find(node=>node.textContent.includes('启动与记录'));
  system?.click();
  return true;
})()`)
await new Promise(resolve => setTimeout(resolve, 250))
await evaluate(`document.querySelector('.about-card')?.scrollIntoView({block:'end'})`)
await new Promise(resolve => setTimeout(resolve, 120))
const metrics = await evaluate(`(()=>{
  const card=document.querySelector('.about-card');
  const button=card?.querySelector('.about-update-button');
  const rect=card?.getBoundingClientRect();
  return {
    visible:!!card && getComputedStyle(card).display!=='none' && rect.width>0 && rect.height>0,
    width:rect?.width||0,
    height:rect?.height||0,
    action:button?.textContent?.trim()||'',
    version:card?.querySelector('.about-version')?.textContent?.trim()||'',
    duplicateVersionPill:!!card?.querySelector('.version-pill'),
    frameworkTextPresent:card?.textContent?.includes('WinForms + WebView2 + React')||false,
    environmentLabel:[...document.querySelectorAll('.analysis-endpoint-row b')].map(node=>node.textContent?.trim()).find(Boolean)||'',
    environmentAddress:document.querySelector('.analysis-endpoint-control code')?.textContent?.trim()||'',
    standaloneUpdateCard:!!document.querySelector('.update-settings-group'),
    footerVersionPresent:!!document.querySelector('.app-footer-version')
  };
})()`)
let checkFeedback = null
if (verifyCheckFeedback) {
  await evaluate(`document.querySelector('.about-update-button')?.click()`)
  for (let attempt=0;attempt<40;attempt+=1) {
    await new Promise(resolve=>setTimeout(resolve,250))
    checkFeedback = await evaluate(`(()=>({
      toast:document.querySelector('.toast')?.textContent?.trim()||'',
      action:document.querySelector('.about-update-button')?.textContent?.trim()||'',
      title:document.querySelector('.about-update-button')?.getAttribute('title')||''
    }))()`)
    if (checkFeedback.toast) break
  }
}
if (screenshotPath) {
  const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const { writeFile } = await import('node:fs/promises')
  await writeFile(screenshotPath, Buffer.from(capture.data, 'base64'))
}
socket.close()
console.log(JSON.stringify(metrics))
if (!metrics.visible || metrics.action !== '检查更新' || metrics.version !== '版本：0.2.0' || metrics.duplicateVersionPill || metrics.frameworkTextPresent || metrics.environmentLabel !== '环境切换' || metrics.environmentAddress !== '127.0.0.1:8011' || metrics.standaloneUpdateCard || metrics.footerVersionPresent || (verifyCheckFeedback&&!checkFeedback?.toast)) process.exit(1)
if (checkFeedback) console.log(JSON.stringify({checkFeedback}))
