const port = Number(process.argv[2] || 9337)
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
  else task.resolve(message.result?.result?.value)
})
const evaluate = expression => new Promise((resolve, reject) => {
  const id = ++sequence
  pending.set(id, { resolve, reject })
  socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: {
    expression, returnByValue: true, awaitPromise: true
  }}))
})
const before = await evaluate(`(()=>{
  const shell=document.querySelector('.app-shell')
  const topbar=document.querySelector('.topbar')
  const style=getComputedStyle(topbar)
  const flow=getComputedStyle(shell,'::before')
  return {animation:flow.animationName,filter:style.backdropFilter||style.webkitBackdropFilter||''}
})()`)
const moving = await evaluate(`(()=>{
  document.documentElement.classList.add('native-window-moving')
  const shell=document.querySelector('.app-shell')
  const topbar=document.querySelector('.topbar')
  const style=getComputedStyle(topbar)
  const flow=getComputedStyle(shell,'::before')
  return {animation:flow.animationName,filter:style.backdropFilter||style.webkitBackdropFilter||''}
})()`)
const restored = await evaluate(`(()=>{
  document.documentElement.classList.remove('native-window-moving')
  const shell=document.querySelector('.app-shell')
  const topbar=document.querySelector('.topbar')
  const style=getComputedStyle(topbar)
  const flow=getComputedStyle(shell,'::before')
  return {animation:flow.animationName,filter:style.backdropFilter||style.webkitBackdropFilter||''}
})()`)
socket.close()
const movingDisabled = moving.animation === 'none' && (!moving.filter || moving.filter === 'none')
const restoredEnabled = restored.animation !== 'none' && restored.filter !== 'none'
if (!movingDisabled || !restoredEnabled) {
  console.error(JSON.stringify({ before, moving, restored }, null, 2))
  process.exit(1)
}
console.log(JSON.stringify({ before, moving, restored }, null, 2))
