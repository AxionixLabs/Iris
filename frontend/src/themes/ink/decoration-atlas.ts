/** 墨隐（Ink）主题水墨笔触与舟船图集加载器，并从透明松树笔触中采样碰撞轮廓点。 */
import type {InkPineSilhouettes} from './decorations'
// 本地笔触切片提取自参考水墨画，仅提供局部墨色与松针纹理，不直接作为整屏底图。
const urls=[
  new URL('./assets/mountain-brush.png',import.meta.url).href,
  new URL('./assets/rock-brush.png',import.meta.url).href,
  new URL('./assets/pine-brush.png',import.meta.url).href,
  new URL('./assets/boat-sail.svg',import.meta.url).href,
  new URL('./assets/boat-fishing.svg',import.meta.url).href,
  new URL('./assets/pine-upright-brush.png',import.meta.url).href,
  new URL('./assets/mountain-scenes.png',import.meta.url).href,
]
let pending:Promise<HTMLImageElement[]>|null=null
export function loadInkBrushes(){
  if(!pending)pending=Promise.all(urls.map(url=>new Promise<HTMLImageElement>((resolve,reject)=>{
    const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('水墨笔触资源加载失败'));image.src=url
  }))).catch(error=>{pending=null;throw error})
  return pending
}
export function sampleInkPineSilhouettes(images:HTMLImageElement[]):InkPineSilhouettes{
  const canvas=document.createElement('canvas');canvas.width=40;canvas.height=48
  const context=canvas.getContext('2d',{willReadFrequently:true})!
  const result:InkPineSilhouettes={leaning:[],upright:[]}
  for(const [kind,index]of [['leaning',2],['upright',5]] as const){
    context.clearRect(0,0,40,48);context.drawImage(images[index],0,0,40,48)
    const pixels=context.getImageData(0,0,40,48).data
    for(let y=0;y<48;y++)for(let x=0;x<40;x++){
      const alpha=pixels[(y*40+x)*4+3]
      if(alpha>24)result[kind].push({u:(x+.5)/40,v:(y+.5)/48,weight:alpha/255})
    }
  }
  return result
}
