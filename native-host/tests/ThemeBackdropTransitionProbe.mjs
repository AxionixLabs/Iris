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
  const initialShell=document.querySelector('.app-shell');
  if(initialShell?.classList.contains('theme-${theme}')){
    const oppositeButton=[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='${theme === 'dark' ? '亮色' : '暗色'}');
    if(!oppositeButton) throw new Error('Opposite theme button not found');
    oppositeButton.click();
    await new Promise(resolve=>setTimeout(resolve,1200));
  }
  const themeButton=[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='${label}');
  if(!themeButton) throw new Error('Theme button not found: ${label}');
  themeButton.click();
  await new Promise(resolve=>setTimeout(resolve,40));
  const transitionDirection=document.documentElement.dataset.themeTransition||'';
  const transitionLayer=document.querySelector('.theme-transition-layer');
  const transitionStyle=transitionLayer?getComputedStyle(transitionLayer):null;
  const animationName=transitionStyle?.animationName||'';
  const animationDuration=transitionStyle?.animationDuration||'';
  const featheredMask=transitionStyle?.webkitMaskImage||transitionStyle?.maskImage||'';
  const mirrorTheme=transitionLayer?.firstElementChild?.className||'';
  const liveThemeAtStart=document.querySelector('.app-shell')?.className||'';
  await new Promise(resolve=>setTimeout(resolve,1450));
  const shell=document.querySelector('.app-shell');
  return {
    className:shell&&shell.className,
    theme:getComputedStyle(shell).getPropertyValue('--df-accent'),
    transitionDirection,
    animationName,
    animationDuration,
    featheredMask,
    mirrorTheme,
    liveThemeAtStart,
    transitionFinished:!document.documentElement.dataset.themeTransition,
  };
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
const value = response.result?.result?.value || null
const expectedDirection = theme === 'light' ? 'dark-to-light' : 'light-to-dark'
if (!value?.className?.includes(`theme-${theme}`)) throw new Error(`Theme class was not applied: ${JSON.stringify(value)}`)
if (value.transitionDirection !== expectedDirection) throw new Error(`Unexpected reveal direction: ${JSON.stringify(value)}`)
if (value.animationName !== 'deskflow-theme-reveal' || value.animationDuration !== '0.7s')
  throw new Error(`Theme reveal animation is invalid: ${JSON.stringify(value)}`)
if (!value.featheredMask?.includes('radial-gradient') || !value.featheredMask?.includes('0.58'))
  throw new Error(`Theme reveal edge is not feathered: ${JSON.stringify(value)}`)
const previousTheme = theme === 'light' ? 'dark' : 'light'
if (!value.mirrorTheme?.includes(`theme-${previousTheme}`)) throw new Error(`Old theme mirror is invalid: ${JSON.stringify(value)}`)
if (!value.liveThemeAtStart?.includes(`theme-${theme}`)) throw new Error(`Live theme was not switched before reveal: ${JSON.stringify(value)}`)
if (!value.transitionFinished) throw new Error(`Theme transition did not finish: ${JSON.stringify(value)}`)
console.log(JSON.stringify(value))
