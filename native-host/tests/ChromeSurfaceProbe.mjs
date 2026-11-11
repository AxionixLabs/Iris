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
const metrics = await evaluate(`(()=>{
  const names=['.topbar','.sidebar','footer']
  const values=names.map(selector=>{
    const node=document.querySelector(selector)
    const style=node?getComputedStyle(node):null
    return {selector,background:style?.backgroundColor||'',filter:style?.backdropFilter||style?.webkitBackdropFilter||''}
  })
  return {theme:document.querySelector('.app-shell')?.className||'',values}
})()`)
socket.close()
const backgrounds = metrics.values.map(item => item.background)
if (new Set(backgrounds).size !== 1) {
  console.error(JSON.stringify(metrics, null, 2))
  process.exit(1)
}
console.log(JSON.stringify(metrics, null, 2))
