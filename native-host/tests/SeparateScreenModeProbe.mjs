const port = Number(process.argv[2] || 9337)
const leaveSeparated = process.argv.includes('--leave-separated')
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const target = targets.find(item => item.type === 'page' && item.url.includes('deskflow.local'))
if (!target) throw new Error('DeskFlow page not found')

const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve,reject) => {
  socket.addEventListener('open',resolve,{once:true})
  socket.addEventListener('error',reject,{once:true})
})
let sequence = 0
const pending = new Map()
socket.addEventListener('message',event => {
  const message = JSON.parse(event.data)
  const task = pending.get(message.id)
  if (!task) return
  pending.delete(message.id)
  if (message.error) task.reject(new Error(message.error.message))
  else task.resolve(message.result)
})
const send = (method,params={}) => new Promise((resolve,reject) => {
  const id=++sequence
  pending.set(id,{resolve,reject})
  socket.send(JSON.stringify({id,method,params}))
})
const evaluate = async expression => {
  const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text||'Evaluation failed')
  return result.result.value
}
const waitFor = async (expression,timeout=8000) => {
  const started=Date.now()
  while (Date.now()-started<timeout) {
    const value=await evaluate(expression)
    if (value) return value
    await new Promise(resolve=>setTimeout(resolve,80))
  }
  throw new Error(`Timed out waiting for ${expression}`)
}

await waitFor(`!!document.querySelector('.app-shell')`)
await evaluate(`Array.from(document.querySelectorAll('.sidebar-primary-nav button')).find(button=>button.textContent.includes('设置'))?.click()`)
await waitFor(`!!document.querySelector('.separate-screen-setting-group input[type=checkbox]')`)
const checkbox = `.separate-screen-setting-group input[type=checkbox]`
if (await evaluate(`document.querySelector('${checkbox}').checked`)) {
  await evaluate(`document.querySelector('${checkbox}').click()`)
  await waitFor(`!document.querySelector('${checkbox}').checked && !document.querySelector('.app-shell').classList.contains('separate-screen-mode')`)
  await new Promise(resolve=>setTimeout(resolve,420))
}
const initial=await evaluate(`({width:innerWidth,height:innerHeight})`)
await evaluate(`document.querySelector('${checkbox}').click()`)
try {
  await waitFor(`document.querySelector('${checkbox}').checked && !document.querySelector('${checkbox}').disabled && document.querySelector('.app-shell').classList.contains('separate-screen-mode') && !document.querySelector('.device-screen-panel') && innerWidth<${initial.width}`)
} catch (error) {
  console.log(await evaluate(`({checked:document.querySelector('${checkbox}')?.checked,separate:document.querySelector('.app-shell')?.classList.contains('separate-screen-mode'),width:innerWidth,toast:document.querySelector('.toast')?.textContent||'',mode:window.deskflowNative.api.get_window_mode_state()})`))
  throw error
}
await evaluate(`Array.from(document.querySelectorAll('.sidebar-primary-nav button')).find(button=>button.textContent.includes('手机工具'))?.click()`)
await waitFor(`!!document.querySelector('.device-workspace')`)
const separated=await evaluate(`(async()=>({
  width:innerWidth,height:innerHeight,
  compactButton:!!document.querySelector('.compact-mode-toggle'),
  screenPanel:!!document.querySelector('.device-screen-panel'),
  columns:getComputedStyle(document.querySelector('.device-workspace')).gridTemplateColumns,
  config:await window.deskflowNative.api.get_config(),
  external:await window.deskflowNative.api.get_external_scrcpy_state()
}))()`)
let restored=null
if (!leaveSeparated) {
  await evaluate(`Array.from(document.querySelectorAll('.sidebar-primary-nav button')).find(button=>button.textContent.includes('设置'))?.click()`)
  await waitFor(`!!document.querySelector('${checkbox}')`)
  await waitFor(`!document.querySelector('${checkbox}').disabled`)
  await evaluate(`document.querySelector('${checkbox}').click()`)
  try {
    await waitFor(`!document.querySelector('${checkbox}').checked && !document.querySelector('${checkbox}').disabled && !document.querySelector('.app-shell').classList.contains('separate-screen-mode') && Math.abs(innerWidth-${initial.width})<=2`)
  } catch (error) {
    console.log(await evaluate(`({checked:document.querySelector('${checkbox}')?.checked,separate:document.querySelector('.app-shell')?.classList.contains('separate-screen-mode'),width:innerWidth,toast:document.querySelector('.toast')?.textContent||''})`))
    throw error
  }
  restored=await evaluate(`(async()=>({width:innerWidth,height:innerHeight,config:await window.deskflowNative.api.get_config(),external:await window.deskflowNative.api.get_external_scrcpy_state()}))()`)
}
socket.close()
console.log(JSON.stringify({initial,separated,restored},null,2))
if (separated.width>=initial.width || separated.compactButton || separated.screenPanel ||
    separated.config.separate_screen_mode!==true || (!leaveSeparated &&
    (restored.config.separate_screen_mode!==false || restored.external.active ||
    Math.abs(restored.width-initial.width)>2))) process.exit(1)
