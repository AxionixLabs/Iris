const port = Number(process.argv[2] || 9337)
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const target = targets.find(item => item.type === 'page' && item.url.includes('deskflow.local'))
if (!target) throw new Error('DeskFlow WebView target not found')

const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, {once:true})
  socket.addEventListener('error', reject, {once:true})
})

const expression = `(async()=>{
  const wait=delay=>new Promise(resolve=>setTimeout(resolve,delay));
  const settings=[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='设置');
  settings?.click();
  await wait(250);
  const row=[...document.querySelectorAll('.setting-row')].find(element=>element.textContent.includes('毛玻璃透明度'));
  const range=row?.querySelector('input[type=range]');
  if(!range) throw new Error('Glass opacity input not found');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(range,'0');
  range.dispatchEvent(new Event('input',{bubbles:true}));
  range.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(350);
  const opacity=()=>({
    shell:getComputedStyle(document.querySelector('.app-shell')).backgroundColor,
    content:getComputedStyle(document.querySelector('.main')).backgroundColor,
    panel:getComputedStyle(document.querySelector('.settings-group')).backgroundColor,
  });
  const switchTheme=async label=>{
    const button=[...document.querySelectorAll('.theme-option')].find(item=>item.textContent.trim()===label);
    if(!button) throw new Error('Theme button not found: '+label);
    button.click();
    await wait(950);
    return opacity();
  };
  const dark=await switchTheme('暗色');
  const light=await switchTheme('亮色');
  return {value:range.value,output:row.querySelector('output')?.textContent,dark,light};
})()`

socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}))
const response = await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('CDP response timed out')),6000)
  socket.addEventListener('message',event=>{
    const message=JSON.parse(event.data)
    if(message.id!==1)return
    clearTimeout(timer)
    resolve(message)
  })
})
socket.close()
if(response.result?.exceptionDetails) throw new Error(response.result.exceptionDetails.text||'Opacity probe failed')
const value=response.result?.result?.value
const alpha=color=>{
  const channels=color.match(/[\d.]+/g)||[]
  return channels.length===4?Number(channels[3]):1
}
for(const [theme,colors] of Object.entries({dark:value.dark,light:value.light})){
  if(Math.abs(alpha(colors.shell)-.6)>.001||Math.abs(alpha(colors.content)-.5)>.001||Math.abs(alpha(colors.panel)-0)>.001)
    throw new Error(`${theme} opacity mismatch: ${JSON.stringify(colors)}`)
}
if(value.value!=='0'||value.output?.trim()!=='0%') throw new Error(`Opacity control mismatch: ${JSON.stringify(value)}`)
console.log(JSON.stringify(value))
