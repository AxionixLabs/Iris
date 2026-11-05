const port = Number(process.argv[2] || 9338)
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const target = targets.find(item => item.type === 'page' &&
  (item.url.includes('deskflow.local') || item.url.includes('127.0.0.1')))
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

await new Promise(resolve => setTimeout(resolve, 800))
const result = await send('Runtime.evaluate', {
  expression: `(async()=>{
    const shell=document.querySelector('.app-shell');
    const refresh=document.querySelector('.device-refresh>svg');
    if(!shell||!refresh)return null;
    const loading=document.createElement('div');
    loading.className='device-screen-placeholder';
    loading.style.cssText='position:fixed;left:-100px;top:-100px;width:1px;height:1px';
    const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
    loading.appendChild(icon);
    const error=document.createElement('div');
    error.className='device-screen-placeholder error';
    error.style.cssText='position:fixed;left:-100px;top:-100px;width:1px;height:1px';
    const title=document.createElement('b');
    error.appendChild(title);
    shell.append(loading,error);
    const wasLight=shell.classList.contains('theme-light');
    const read=()=>{
      const probe=document.createElement('span');
      probe.style.color='var(--df-ui-accent-text)';
      shell.appendChild(probe);
      const value={
        icon:getComputedStyle(icon).color,
        title:getComputedStyle(title).color,
        refresh:getComputedStyle(refresh).color,
        accent:getComputedStyle(probe).color,
      };
      probe.remove();
      return value;
    };
    shell.classList.remove('theme-light');
    shell.classList.add('theme-dark');
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const dark=read();
    shell.classList.remove('theme-dark');
    shell.classList.add('theme-light');
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const light=read();
    shell.classList.toggle('theme-light',wasLight);
    shell.classList.toggle('theme-dark',!wasLight);
    loading.remove();
    error.remove();
    return {dark,light};
  })()`,
  awaitPromise: true,
  returnByValue: true,
})

socket.close()
if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Evaluation failed')
const colors = result.result.value
if (!colors) throw new Error('Screen error placeholder is unavailable')
console.log(JSON.stringify(colors))
for (const theme of ['dark', 'light']) {
  if (colors[theme].icon !== colors[theme].accent ||
      colors[theme].title !== colors[theme].accent ||
      colors[theme].refresh !== colors[theme].accent)
    process.exit(1)
}
