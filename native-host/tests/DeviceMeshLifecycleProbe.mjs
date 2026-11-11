const port = Number(process.argv[2] || 9337)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const targets = async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())

const connect = async target => {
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
  const evaluate = expression => new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve: value => resolve(value?.result?.value), reject })
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: {
      expression, returnByValue: true, awaitPromise: true
    }}))
  })
  return { socket, evaluate }
}

const deskFlowTarget = (await targets()).find(item => item.type === 'page' && item.url.includes('deskflow.local'))
if (!deskFlowTarget) throw new Error('DeskFlow WebView target not found')
const deskFlow = await connect(deskFlowTarget)
await deskFlow.evaluate(`(()=>{
  const button=[...document.querySelectorAll('button')].find(item=>item.textContent.trim()==='DeviceMesh')
  if(!button) throw new Error('DeviceMesh navigation button not found')
  button.click()
})()`)
await wait(1800)
const opened = (await targets()).some(item => item.type === 'page' && item.url.includes('192.168.2.85'))

await deskFlow.evaluate(`(()=>{
  const button=[...document.querySelectorAll('button')].find(item=>item.textContent.trim()==='设置')
  if(!button) throw new Error('Settings navigation button not found')
  button.click()
})()`)
await wait(31500)
const disposed = !(await targets()).some(item => item.type === 'page' && item.url.includes('192.168.2.85'))

await deskFlow.evaluate(`(()=>{
  const button=[...document.querySelectorAll('button')].find(item=>item.textContent.trim()==='DeviceMesh')
  if(!button) throw new Error('DeviceMesh navigation button not found after rebuild')
  button.click()
})()`)
await wait(1800)
const rebuilt = (await targets()).some(item => item.type === 'page' && item.url.includes('192.168.2.85'))
deskFlow.socket.close()
if (!opened || !disposed || !rebuilt) {
  console.error(JSON.stringify({ opened, disposed, rebuilt }))
  process.exit(1)
}
console.log(JSON.stringify({ opened, disposed, rebuilt }))
