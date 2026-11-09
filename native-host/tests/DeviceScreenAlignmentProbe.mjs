const port = Number(process.argv[2] || 9337)
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const target = targets.find(item => item.type === 'page' && (item.url.includes('deskflow.local') || item.url.includes('127.0.0.1')))
if (!target) throw new Error('DeskFlow page not found')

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
  expression: `(()=>{
    const screen=document.querySelector('.device-screen-native');
    const selector=document.querySelector('.device-selector-bar');
    const deviceSelect=document.querySelector('.device-select');
    const operations=document.querySelector('.device-operation-panel');
    if(!screen||!selector||!deviceSelect||!operations)return null;
    const screenRect=screen.getBoundingClientRect();
    const selectorRect=selector.getBoundingClientRect();
    const deviceSelectRect=deviceSelect.getBoundingClientRect();
    const operationsRect=operations.getBoundingClientRect();
    return {
      screenTop:screenRect.top,
      selectorTop:selectorRect.top,
      screenBottom:screenRect.bottom,
      operationsBottom:operationsRect.bottom,
      topDelta:Math.abs(screenRect.top-selectorRect.top),
      bottomDelta:Math.abs(screenRect.bottom-operationsRect.bottom),
      removedInfoGrid:!document.querySelector('.device-info-grid'),
      identityIntegrated:!!document.querySelector('.device-selector-bar .device-selector-identity'),
      serialHiddenInIdentity:!document.querySelector('.device-selector-identity small'),
      duplicateStatusRemoved:!document.querySelector('.device-selector-identity>em'),
      selectorWidthRatio:deviceSelectRect.width/selectorRect.width,
      logRecordsIntegrated:!!document.querySelector('.device-operation-heading .device-operation-log-button')
    };
  })()`,
  returnByValue: true
})

socket.close()
if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Evaluation failed')
const layout = result.result.value
if (!layout) throw new Error('Device screen alignment elements are unavailable')
console.log(JSON.stringify(layout))
if (layout.topDelta > 1 || layout.bottomDelta > 1 || !layout.removedInfoGrid || !layout.identityIntegrated ||
    !layout.serialHiddenInIdentity || !layout.duplicateStatusRemoved || layout.selectorWidthRatio > .3 ||
    !layout.logRecordsIntegrated) process.exit(1)
