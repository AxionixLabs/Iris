const port = Number(process.argv[2] || 9338)
const screenshotPath = process.argv[3]
const availableScreenshotPath = process.argv[4]
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const target = targets.find(item => item.type === 'page' && item.url.includes('127.0.0.1:4174'))
if (!target) throw new Error('DeskFlow browser target not found')

const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve,reject)=>{
  socket.addEventListener('open',resolve,{once:true})
  socket.addEventListener('error',reject,{once:true})
})
let sequence = 0
const pending = new Map()
socket.addEventListener('message',event=>{
  const message = JSON.parse(event.data)
  const task = pending.get(message.id)
  if (!task) return
  pending.delete(message.id)
  if (message.error) task.reject(new Error(message.error.message))
  else task.resolve(message.result)
})
const send = (method,params={}) => new Promise((resolve,reject)=>{
  const id = ++sequence
  pending.set(id,{resolve,reject})
  socket.send(JSON.stringify({id,method,params}))
})
const evaluate = async expression => {
  const result = await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text||'Evaluation failed')
  return result.result.value
}
const waitFor = async (expression,message,attempts=40) => {
  for (let attempt=0;attempt<attempts;attempt+=1) {
    const value = await evaluate(expression)
    if (value) return value
    await new Promise(resolve=>setTimeout(resolve,200))
  }
  throw new Error(message)
}

await waitFor(`!!document.querySelector('.app-shell')`,'React application did not mount')
await evaluate(`([...document.querySelectorAll('.nav')].find(node=>node.textContent.includes('设置')))?.click()`)
await waitFor(`!!document.querySelector('.settings-category-tabs')`,'Settings page did not open')
await evaluate(`([...document.querySelectorAll('.settings-category-tabs button')].find(node=>node.textContent.includes('启动与记录')))?.click()`)
await waitFor(`!!document.querySelector('.about-update-button')`,'System settings did not open')
await evaluate(`document.querySelector('.about-update-button')?.click()`)
await waitFor(`document.querySelector('.update-dialog h2')?.textContent==='发现新版本'`,'Available update dialog did not open')
const available = await evaluate(`(()=>({
  title:document.querySelector('.update-dialog h2')?.textContent?.trim()||'',
  version:document.querySelector('.update-version-flow strong')?.textContent?.trim()||'',
  size:document.querySelector('.update-version-flow em')?.textContent?.trim()||'',
  notes:[...document.querySelectorAll('.update-release-notes li')].map(node=>node.textContent?.trim()),
  actions:[...document.querySelectorAll('.update-dialog footer button')].map(node=>node.textContent?.trim())
}))()`)
if (availableScreenshotPath) {
  const capture = await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})
  const {writeFile} = await import('node:fs/promises')
  await writeFile(availableScreenshotPath,Buffer.from(capture.data,'base64'))
}
await evaluate(`([...document.querySelectorAll('.update-dialog footer button')].find(node=>node.textContent.trim()==='是'))?.click()`)
await waitFor(`!document.querySelector('.update-dialog')`,'Available update dialog did not close')
await waitFor(`document.querySelector('.update-dialog h2')?.textContent==='更新包已下载'`,'Verified update dialog did not open',60)
const ready = await evaluate(`(()=>({
  title:document.querySelector('.update-dialog h2')?.textContent?.trim()||'',
  verification:document.querySelector('.update-verification')?.textContent?.trim()||'',
  warning:document.querySelector('.update-restart-warning')?.textContent?.trim()||'',
  actions:[...document.querySelectorAll('.update-dialog footer button')].map(node=>node.textContent?.trim())
}))()`)
if (screenshotPath) {
  const capture = await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})
  const {writeFile} = await import('node:fs/promises')
  await writeFile(screenshotPath,Buffer.from(capture.data,'base64'))
}
await evaluate(`([...document.querySelectorAll('.update-dialog footer button')].find(node=>node.textContent.trim()==='等一会'))?.click()`)
const deferred = await waitFor(`(()=>{const toast=document.querySelector('.toast');return toast?.textContent?.includes('关闭并重新打开')?{toast:toast.textContent.trim(),action:document.querySelector('.about-update-button')?.textContent?.trim()||''}:null})()`,'Deferred update confirmation was not shown')
await evaluate(`([...document.querySelectorAll('.nav')].find(node=>node.textContent.includes('手机工具')))?.click()`)
await waitFor(`!document.querySelector('.settings-category-tabs')`,'Device page did not open')
await evaluate(`([...document.querySelectorAll('.nav')].find(node=>node.textContent.includes('设置')))?.click()`)
const reopenedSettingsSection = await waitFor(`document.querySelector('.settings-category-tabs button.active')?.textContent?.trim()||''`,'Settings page did not reopen')
socket.close()

const result = {available,ready,deferred,reopenedSettingsSection}
console.log(JSON.stringify(result))
if (available.title!=='发现新版本' || available.version!=='0.3.0' || available.size!=='18.0 MB' || available.actions.join('|')!=='否|是' || ready.title!=='更新包已下载' || !ready.warning.includes('立即更新会重启当前应用') || ready.actions.join('|')!=='等一会|立即更新' || deferred.action!=='检查更新' || reopenedSettingsSection!=='外观') process.exit(1)
