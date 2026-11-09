const port = Number(process.argv[2] || 9337)
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const target = targets.find(item => item.type === 'page' && item.url.includes('deskflow.local'))
if (!target) throw new Error('DeskFlow page not found')

const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, {once:true})
  socket.addEventListener('error', reject, {once:true})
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
const send = (method, params={}) => new Promise((resolve,reject) => {
  const id = ++sequence
  pending.set(id,{resolve,reject})
  socket.send(JSON.stringify({id,method,params}))
})
const evaluate = async expression => {
  const result = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text||'Evaluation failed')
  return result.result.value
}
const waitFor = async (expression,timeout=8000) => {
  const started = Date.now()
  while (Date.now()-started<timeout) {
    if (await evaluate(expression)) return
    await new Promise(resolve=>setTimeout(resolve,100))
  }
  throw new Error(`Timed out waiting for ${expression}`)
}

await waitFor(`!!document.querySelector('.app-shell')`)
if (await evaluate(`!!document.querySelector('.compact-mode-restore')`)) {
  await evaluate(`document.querySelector('.compact-mode-restore').click()`)
  await waitFor(`!document.querySelector('.app-shell')?.classList.contains('compact-mode') && !document.querySelector('.app-shell')?.classList.contains('compact-transition')`)
}
if (!await evaluate(`!!document.querySelector('.compact-mode-toggle')`)) {
  await evaluate(`Array.from(document.querySelectorAll('.sidebar-primary-nav button')).find(button=>button.textContent.includes('手机工具'))?.click()`)
}
await waitFor(`!!document.querySelector('.compact-mode-toggle')`)
const initial = await evaluate(`({width:innerWidth,height:innerHeight})`)
await evaluate(`document.querySelector('.compact-mode-toggle').click()`)
await waitFor(`document.querySelector('.app-shell')?.classList.contains('compact-mode') && !document.querySelector('.app-shell')?.classList.contains('compact-transition')`)
const compact = await evaluate(`(()=>{
  const shell=document.querySelector('.app-shell')
  const main=document.querySelector('.main')
  const screen=document.querySelector('.device-screen-panel')
  const sidebar=document.querySelector('.sidebar')
  const details=document.querySelector('.device-details-column')
  const footer=document.querySelector('.app-footer')
  const title=document.querySelector('.compact-device-title')
  const restore=document.querySelector('.compact-mode-restore')
  const fullscreen=document.querySelector('.compact-mode-fullscreen')
  const power=document.querySelector('.device-screen-power')
  const status=document.querySelector('.device-screen-status')
  if(!shell||!main||!screen||!sidebar||!details||!footer||!title||!restore||!fullscreen||!power||!status)return null
  const mainRect=main.getBoundingClientRect()
  const screenRect=screen.getBoundingClientRect()
  return {
    width:innerWidth,height:innerHeight,
    sidebarDisplay:getComputedStyle(sidebar).display,
    detailsDisplay:getComputedStyle(details).display,
    footerDisplay:getComputedStyle(footer).display,
    powerDisplay:getComputedStyle(power).display,
    statusDisplay:getComputedStyle(status).display,
    bodyMinWidth:getComputedStyle(document.body).minWidth,
    titleText:title.textContent.trim(),
    actionOrder:Array.from(shell.querySelectorAll('.topbar .window-actions>button')).map(button=>button.getAttribute('title')),
    fullscreenVisible:getComputedStyle(fullscreen).display!=='none',
    screenDelta:{
      left:Math.abs(screenRect.left-mainRect.left),
      top:Math.abs(screenRect.top-mainRect.top),
      right:Math.abs(screenRect.right-mainRect.right),
      bottom:Math.abs(screenRect.bottom-mainRect.bottom)
    },
    internalToolbarCount:document.querySelectorAll('.device-screen-native .floating-toolbar,.device-screen-native .compact-screen-toolbar').length
  }
})()`)
if (!compact) throw new Error('Compact layout elements unavailable')
const leaveCompact = process.argv.includes('--leave-compact')
const testFullscreen = process.argv.includes('--test-fullscreen')
let restored = null
let fullscreen = null
if (!leaveCompact && testFullscreen) {
  await evaluate(`document.querySelector('.compact-mode-fullscreen').click()`)
  await waitFor(`document.querySelector('.app-shell')?.classList.contains('window-fullscreen') && !document.querySelector('.app-shell')?.classList.contains('compact-mode') && !document.querySelector('.app-shell')?.classList.contains('compact-transition') && innerWidth>${initial.width+100}`)
  fullscreen = await evaluate(`({width:innerWidth,height:innerHeight,compact:document.querySelector('.app-shell').classList.contains('compact-mode')})`)
  await evaluate(`document.querySelector('.window-actions button[title="退出全屏"]').click()`)
  await waitFor(`!document.querySelector('.app-shell')?.classList.contains('window-fullscreen') && Math.abs(innerWidth-${initial.width})<=2 && Math.abs(innerHeight-${initial.height})<=2`)
} else if (!leaveCompact) {
  await evaluate(`document.querySelector('.compact-mode-restore').click()`)
  await waitFor(`!document.querySelector('.app-shell')?.classList.contains('compact-mode') && !document.querySelector('.app-shell')?.classList.contains('compact-transition')`)
}
if (!leaveCompact) {
  restored = await evaluate(`({
    width:innerWidth,height:innerHeight,
    sidebarDisplay:getComputedStyle(document.querySelector('.sidebar')).display,
    detailsDisplay:getComputedStyle(document.querySelector('.device-details-column')).display
  })`)
}
socket.close()

console.log(JSON.stringify({initial,compact,fullscreen,restored},null,2))
const delta = compact.screenDelta
if (compact.width >= initial.width || compact.sidebarDisplay !== 'none' || compact.detailsDisplay !== 'none' ||
    compact.footerDisplay !== 'none' || compact.powerDisplay !== 'none' || compact.statusDisplay !== 'none' ||
    compact.titleText.includes('在线') || compact.titleText.includes('USB') || !compact.fullscreenVisible ||
    compact.actionOrder.join('|')!=='返回主界面|最小化|全屏|关闭' ||
    compact.bodyMinWidth !== '0px' || compact.internalToolbarCount !== 0 ||
    Math.max(delta.left,delta.top,delta.right,delta.bottom) > 1 || (testFullscreen && fullscreen.compact) ||
    (!leaveCompact && (restored.sidebarDisplay === 'none' ||
    restored.detailsDisplay === 'none' || Math.abs(restored.width-initial.width)>2 || Math.abs(restored.height-initial.height)>2)))
  process.exit(1)
