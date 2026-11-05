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

const evaluate = async expression => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Evaluation failed')
  return result.result.value
}

const fixtureCreated = await evaluate(`(()=>{
  if(document.querySelector('.device-operation-latest'))return false;
  const list=document.querySelector('.device-operation-list');
  if(!list)return false;
  const item=document.createElement('div');
  item.className='device-operation-item device-operation-latest success';
  item.dataset.layoutProbe='true';
  item.innerHTML='<i class="device-operation-latest-status" aria-hidden="true"></i><div class="device-operation-latest-copy"><span class="device-operation-latest-head"><span><b>布局验证任务</b><em>最近</em></span><time>10:30</time></span><p>描述文本应从内容列开始，不占用状态点所在列。</p><small>C:\\DeskFlow\\logs\\layout-probe.log</small></div>';
  list.prepend(item);
  return true;
})()`)

const readLayout = `(()=>{
  const button=document.querySelector('.device-operation-heading-actions>button');
  const item=document.querySelector('.device-operation-latest');
  const dot=document.querySelector('.device-operation-latest-status');
  const title=document.querySelector('.device-operation-latest-head b');
  const description=document.querySelector('.device-operation-latest-copy>p');
  if(!button||!item||!dot||!title||!description)return null;
  const itemRect=item.getBoundingClientRect();
  const dotRect=dot.getBoundingClientRect();
  const titleRect=title.getBoundingClientRect();
  const descriptionRect=description.getBoundingClientRect();
  return {
    buttonOpacity:Number(getComputedStyle(button).opacity),
    buttonPointerEvents:getComputedStyle(button).pointerEvents,
    dotCenterY:dotRect.top+dotRect.height/2,
    itemCenterY:itemRect.top+itemRect.height/2,
    dotRight:dotRect.right,
    titleLeft:titleRect.left,
    descriptionLeft:descriptionRect.left
  };
})()`

const initial = await evaluate(readLayout)
if (!initial) throw new Error('Operation history latest item is not available')

await send('DOM.enable')
await send('CSS.enable')
const documentNode = await send('DOM.getDocument', { depth: 1 })
const heading = await send('DOM.querySelector', {
  nodeId: documentNode.root.nodeId,
  selector: '.device-operation-heading'
})
await send('CSS.forcePseudoState', { nodeId: heading.nodeId, forcedPseudoClasses: ['hover'] })
await new Promise(resolve => setTimeout(resolve, 250))
const hovered = await evaluate(readLayout)
await send('CSS.forcePseudoState', { nodeId: heading.nodeId, forcedPseudoClasses: [] })
const screenshotPath=process.argv[3]
if(screenshotPath){
  const capture=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})
  const {writeFile}=await import('node:fs/promises')
  await writeFile(screenshotPath,Buffer.from(capture.data,'base64'))
}
if (fixtureCreated) await evaluate(`document.querySelector('[data-layout-probe="true"]')?.remove()`)
socket.close()

const verticalDelta = Math.abs(initial.dotCenterY - initial.itemCenterY)
const contentLeftDelta = Math.abs(initial.descriptionLeft - initial.titleLeft)
const output = { initial, hovered, verticalDelta, contentLeftDelta }
console.log(JSON.stringify(output))
if (initial.buttonOpacity !== 0 || initial.buttonPointerEvents !== 'none' ||
    hovered.buttonOpacity < 0.99 || hovered.buttonPointerEvents !== 'auto' ||
    verticalDelta > 1 || contentLeftDelta > 1 || initial.descriptionLeft <= initial.dotRight) {
  process.exit(1)
}
