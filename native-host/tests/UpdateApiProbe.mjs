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
  else task.resolve(message.result)
})
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++sequence
  pending.set(id, { resolve, reject })
  socket.send(JSON.stringify({ id, method, params }))
})
const result = await send('Runtime.evaluate', {
  expression: `(async()=>{
    const api=window.deskflowNative?.api;
    if(!api)throw new Error('Native API unavailable');
    const config=await api.get_config();
    const update=await api.get_update_state();
    return {config,update};
  })()`,
  awaitPromise: true,
  returnByValue: true,
})
socket.close()
if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Update API probe failed')
const value = result.result.value
console.log(JSON.stringify(value))
const expected = new URL('/deskflow/Version', value?.config?.analysis_endpoint).toString()
if (value?.update?.current_version !== '0.2.0' || value?.update?.update_endpoint !== expected) process.exit(1)
