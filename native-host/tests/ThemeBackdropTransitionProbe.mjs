const theme = String(process.argv[2] || '').toLowerCase()
if (!['dark', 'light'].includes(theme)) {
  console.error('Usage: node ThemeBackdropTransitionProbe.mjs <dark|light> [port]')
  process.exit(2)
}

const port = Number(process.argv[3] || 9337)
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const target = targets.find(item => item.type === 'page' && item.url.includes('deskflow.local'))
if (!target) throw new Error('DeskFlow WebView target not found')

const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

const label = theme === 'dark' ? '暗色' : '亮色'
const expression = `(async()=>{
  const settings=[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='设置');
  if(settings) settings.click();
  await new Promise(resolve=>setTimeout(resolve,250));
  const themeButton=[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='${label}');
  if(!themeButton) throw new Error('Theme button not found: ${label}');
  themeButton.click();
  await new Promise(resolve=>setTimeout(resolve,900));
  const shell=document.querySelector('.app-shell');
  return {className:shell&&shell.className,theme:getComputedStyle(shell).getPropertyValue('--df-accent')};
})()`

const id = 1
socket.send(JSON.stringify({
  id,
  method: 'Runtime.evaluate',
  params: { expression, awaitPromise: true, returnByValue: true }
}))

const response = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('CDP response timed out')), 5000)
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data)
    if (message.id !== id) return
    clearTimeout(timer)
    resolve(message)
  })
})
socket.close()

if (response.result?.exceptionDetails) {
  throw new Error(response.result.exceptionDetails.text || 'Theme transition failed')
}
console.log(JSON.stringify(response.result?.result?.value || null))
