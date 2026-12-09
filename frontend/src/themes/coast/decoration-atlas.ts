/** 海岛（Coast）主题装饰精灵图集生成器：在离屏 Canvas 预先绘制帆船、椰树与飞鸟序列帧。 */
import type {CoastalPalette} from './palette'

export function createDecorationAtlas(palette:CoastalPalette){
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=384
  const context=canvas.getContext('2d')
  if(!context)throw new Error('Decoration atlas unavailable')
  context.scale(2,2)
  const tile=(index:number,paint:(ctx:CanvasRenderingContext2D)=>void)=>{
    context.save();context.translate(index%4*96,Math.floor(index/4)*96);paint(context);context.restore()
  }
  tile(0,ctx=>{
    // 预先将船体、船帆与尾迹烘焙到图集格子中，运行时整艘帆船作为单个四边形漂移绘制。
    ctx.fillStyle=palette.decorationShadow;ctx.beginPath();ctx.ellipse(48,59,15,29,0,0,Math.PI*2);ctx.fill()
    ctx.strokeStyle=palette.foam;ctx.lineWidth=1.2;ctx.globalAlpha=.32
    for(const offset of [-1,1]){ctx.beginPath();ctx.moveTo(48+offset*13,48);ctx.quadraticCurveTo(48+offset*16,69,48+offset*22,85);ctx.stroke()}
    ctx.globalAlpha=1;ctx.fillStyle=palette.hull
    ctx.beginPath();ctx.moveTo(48,17);ctx.bezierCurveTo(66,40,64,72,48,83);ctx.bezierCurveTo(32,72,30,40,48,17);ctx.fill()
    ctx.fillStyle=palette.sail;ctx.beginPath();ctx.moveTo(47,22);ctx.lineTo(24,58);ctx.quadraticCurveTo(34,64,47,61);ctx.closePath();ctx.fill()
    ctx.fillStyle=palette.sailShade;ctx.beginPath();ctx.moveTo(51,26);ctx.lineTo(69,55);ctx.lineTo(51,60);ctx.closePath();ctx.fill()
    ctx.strokeStyle=palette.trunk;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(49,20);ctx.lineTo(49,68);ctx.stroke()
  })
  tile(1,ctx=>{
    ctx.fillStyle=palette.decorationShadow;ctx.beginPath();ctx.ellipse(49,83,26,7,-.2,0,Math.PI*2);ctx.fill()
    ctx.strokeStyle=palette.trunk;ctx.lineWidth=5;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(45,82);ctx.quadraticCurveTo(57,62,50,32);ctx.stroke()
    for(let leaf=0;leaf<7;leaf++){
      const angle=-2.9+leaf*.86,length=leaf%2?33:38
      ctx.save();ctx.translate(50,32);ctx.rotate(angle)
      ctx.fillStyle=leaf%2?palette.leaf:palette.leafLight
      ctx.beginPath();ctx.moveTo(0,0);ctx.bezierCurveTo(10,-12,length-9,-12,length,4);ctx.bezierCurveTo(length-11,-1,12,5,0,0);ctx.fill()
      ctx.strokeStyle=palette.leaf;ctx.lineWidth=.8;ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(18,-7,length,4);ctx.stroke();ctx.restore()
    }
    ctx.fillStyle=palette.trunk;ctx.beginPath();ctx.arc(50,33,3,0,Math.PI*2);ctx.fill()
  })
  for(let frame=0;frame<6;frame++)tile(frame+2,ctx=>{
    const wing=-17+frame*6.5
    ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=palette.decorationShadow;ctx.lineWidth=7
    const wings=()=>{ctx.beginPath();ctx.moveTo(13,48+wing);ctx.quadraticCurveTo(33,29+wing*.4,48,50);ctx.quadraticCurveTo(63,29+wing*.4,83,48+wing);ctx.stroke()}
    ctx.save();ctx.translate(0,3);wings();ctx.restore()
    ctx.strokeStyle=palette.bird;ctx.lineWidth=5;wings()
    ctx.fillStyle=palette.bird;ctx.beginPath();ctx.ellipse(48,48,3,8,0,0,Math.PI*2);ctx.fill()
  })
  return canvas
}

