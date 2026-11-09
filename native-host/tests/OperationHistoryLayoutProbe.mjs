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

await evaluate(`(()=>{
  document.querySelector('.device-log-close')?.click();
  const dialogButton=[...document.querySelectorAll('.monitor-dialog-actions button')]
    .find(button=>/^(取消|关闭|否)$/.test(button.textContent.trim()));
  dialogButton?.click();
  return true;
})()`)
await new Promise(resolve => setTimeout(resolve, 120))

const fixture = await evaluate(`(()=>{
  const list=document.querySelector('.device-operation-list');
  if(!list)return null;
  let latestCreated=false;
  if(!document.querySelector('.device-operation-latest')){
    const item=document.createElement('div');
    item.className='device-operation-item device-operation-latest success';
    item.dataset.layoutProbe='true';
    item.innerHTML='<i class="device-operation-latest-status" aria-hidden="true"></i><div class="device-operation-latest-copy"><span class="device-operation-latest-head"><span><b>布局验证任务</b><em>最近任务</em><em class="operation-state success">已完成</em></span><time>10:30</time></span><p>描述文本应从内容列开始，不占用状态点所在列。</p><small>位置：C:\\DeskFlow\\logs\\layout-probe.log</small></div>';
    list.prepend(item);
    latestCreated=true;
  }
  const history=document.createElement('div');
  history.className='device-operation-item device-operation-history info';
  history.dataset.layoutProbe='true';
  history.innerHTML='<i aria-hidden="true"></i><div class="device-operation-history-copy"><b>手机监听</b><em>这是一段较长的次要任务描述，用于验证摘要会在时间之前自动省略。</em></div><span class="device-operation-history-tail"><time>10:29</time></span>';
  list.append(history);
  return {latestCreated};
})()`)
if (!fixture) throw new Error('Operation history list is not available')

await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
await new Promise(resolve => setTimeout(resolve, 120))

const readLayout = `(()=>{
  const button=document.querySelector('.device-operation-clear-button');
  const logButton=document.querySelector('.device-operation-log-button');
  const clearSlot=document.querySelector('.device-operation-clear-slot');
  const count=document.querySelector('.device-operation-clear-slot>small');
  const item=document.querySelector('.device-operation-latest');
  const dot=document.querySelector('.device-operation-latest-status');
  const title=document.querySelector('.device-operation-latest-head b');
  const description=document.querySelector('.device-operation-latest-copy>p');
  const historyDescription=document.querySelector('[data-layout-probe].device-operation-history .device-operation-history-copy>em');
  const historyTail=document.querySelector('[data-layout-probe].device-operation-history .device-operation-history-tail');
  if(!button||!logButton||!clearSlot||!count||!item||!dot||!title||!description||!historyDescription||!historyTail)return null;
  const clearSlotRect=clearSlot.getBoundingClientRect();
  const countRect=count.getBoundingClientRect();
  const itemRect=item.getBoundingClientRect();
  const dotRect=dot.getBoundingClientRect();
  const titleRect=title.getBoundingClientRect();
  const descriptionRect=description.getBoundingClientRect();
  const historyDescriptionRect=historyDescription.getBoundingClientRect();
  const historyTailRect=historyTail.getBoundingClientRect();
  return {
    buttonOpacity:Number(getComputedStyle(button).opacity),
    buttonPointerEvents:getComputedStyle(button).pointerEvents,
    buttonVisibility:getComputedStyle(button).visibility,
    logButtonBorderWidth:getComputedStyle(logButton).borderTopWidth,
    logButtonBackground:getComputedStyle(logButton).backgroundColor,
    countOpacity:Number(getComputedStyle(count).opacity),
    countCenterX:countRect.left+countRect.width/2,
    clearSlotCenterX:clearSlotRect.left+clearSlotRect.width/2,
    dotCenterY:dotRect.top+dotRect.height/2,
    itemCenterY:itemRect.top+itemRect.height/2,
    dotRight:dotRect.right,
    titleLeft:titleRect.left,
    descriptionLeft:descriptionRect.left,
    descriptionText:description.textContent.trim(),
    historyDescriptionRight:historyDescriptionRect.right,
    historyTailLeft:historyTailRect.left,
    historyTextOverflow:getComputedStyle(historyDescription).textOverflow
  };
})()`

const initial = await evaluate(readLayout)
if (!initial) throw new Error('Operation history latest item is not available')

await send('DOM.enable')
await send('CSS.enable')
const documentNode = await send('DOM.getDocument', { depth: 1 })
const heading = await send('DOM.querySelector', {
  nodeId: documentNode.root.nodeId,
  selector: '.device-operation-clear-slot'
})
await send('CSS.forcePseudoState', { nodeId: heading.nodeId, forcedPseudoClasses: ['hover'] })
await new Promise(resolve => setTimeout(resolve, 250))
const hovered = await evaluate(readLayout)
await send('CSS.forcePseudoState', { nodeId: heading.nodeId, forcedPseudoClasses: [] })
await evaluate(`(()=>{document.querySelector('.device-operation-clear-button').disabled=true;return true})()`)
await send('CSS.forcePseudoState', { nodeId: heading.nodeId, forcedPseudoClasses: ['hover'] })
await new Promise(resolve => setTimeout(resolve, 250))
const emptyHovered = await evaluate(readLayout)
await send('CSS.forcePseudoState', { nodeId: heading.nodeId, forcedPseudoClasses: [] })
await evaluate(`(()=>{document.querySelector('.device-operation-clear-button').disabled=false;return true})()`)
const screenshotPath=process.argv[3]
if(screenshotPath){
  const capture=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})
  const {writeFile}=await import('node:fs/promises')
  await writeFile(screenshotPath,Buffer.from(capture.data,'base64'))
}
await evaluate(`document.querySelectorAll('[data-layout-probe="true"]').forEach(item=>item.remove())`)
socket.close()

const verticalDelta = Math.abs(initial.dotCenterY - initial.itemCenterY)
const contentLeftDelta = Math.abs(initial.descriptionLeft - initial.titleLeft)
const historyGap = initial.historyTailLeft - initial.historyDescriptionRight
const countCenterDelta = Math.abs(initial.countCenterX - initial.clearSlotCenterX)
const output = { initial, hovered, emptyHovered, verticalDelta, contentLeftDelta, historyGap, countCenterDelta }
console.log(JSON.stringify(output))
if (initial.buttonOpacity !== 0 || initial.buttonPointerEvents !== 'none' || initial.countOpacity < .99 ||
    initial.logButtonBorderWidth !== '0px' || initial.logButtonBackground !== 'rgba(0, 0, 0, 0)' ||
    hovered.buttonOpacity < 0.99 || hovered.buttonPointerEvents !== 'auto' ||
    hovered.countOpacity > 0.01 || emptyHovered.buttonOpacity !== 0 || emptyHovered.buttonVisibility !== 'hidden' ||
    emptyHovered.countOpacity < .99 || countCenterDelta > .1 ||
    verticalDelta > 1 || contentLeftDelta > 1 || initial.descriptionLeft <= initial.dotRight ||
    historyGap < 0 || initial.historyTextOverflow !== 'ellipsis') {
  process.exit(1)
}
