import {hash,intersects,type PetPlacement,type PetSpace,type Rect,type PetFrame} from './decorations'
export type PetPalette={ground:string;ridge:string;glow:string;sparkle:string;paw:string;shadow:string}
function paw(ctx:CanvasRenderingContext2D,x:number,y:number,size:number,color:string,angle=0){
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(size,size);ctx.fillStyle=color
  for(const [dx,dy,rx,ry]of [[-5,-3,2,2.6],[0,-6,2,2.6],[5,-3,2,2.6],[0,3,4.5,3.5]]){
    ctx.beginPath();ctx.ellipse(dx,dy,rx,ry,0,0,Math.PI*2);ctx.fill()
  }
  ctx.restore()
}
// The backdrop is rasterized only when geometry/tone changes. Motion repaints cached pixels.
export function createBackdrop(width:number,height:number,dpr:number,spaces:PetSpace[],bands:PetSpace[],guards:Rect[],pets:PetPlacement[],palette:PetPalette,seed:number){
  const canvas=document.createElement('canvas');canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr)
  const ctx=canvas.getContext('2d');if(!ctx)return canvas
  ctx.scale(dpr,dpr)
  for(const space of spaces){
    ctx.save();ctx.beginPath();ctx.rect(space.x,space.y,space.width,space.height);ctx.clip()
    const random=(key:string)=>{let n=hash(seed+':'+space.key+':'+key);n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);return ((n^(n>>>16))>>>0)/0xffffffff}
    const count=Math.min(24,Math.floor(space.width*space.height/20000))
    for(let i=0;i<count;i++){
      const x=space.x+random('x'+i)*space.width,y=space.y+random('y'+i)*space.height,r=1+random('r'+i)*2.6
      if(guards.some(g=>intersects({x:x-r-3,y:y-r-3,width:r*2+6,height:r*2+6},g,10)))continue
      ctx.globalAlpha=.25+random('a'+i)*.28;ctx.fillStyle=palette.sparkle;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()
    }
    ctx.restore()
  }
  for(const band of bands){
    const {x,y,width:w,height:h}=band,bottom=y+h
    ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip()
    // Feathered distant bank, then a warm near bank. No hard ellipse under each pet.
    ctx.fillStyle=palette.ridge;ctx.globalAlpha=.20;ctx.filter='blur(8px)'
    ctx.beginPath();ctx.moveTo(x,bottom);ctx.lineTo(x,bottom-24)
    ctx.bezierCurveTo(x+w*.24,bottom-60,x+w*.57,bottom-3,x+w,bottom-49)
    ctx.lineTo(x+w,bottom+5);ctx.closePath();ctx.fill();ctx.filter='none';ctx.globalAlpha=1
    const floor=ctx.createLinearGradient(0,bottom-Math.min(h,58),0,bottom)
    floor.addColorStop(0,palette.ground);floor.addColorStop(1,palette.ground)
    ctx.fillStyle=floor;ctx.beginPath();ctx.moveTo(x,bottom+1);ctx.lineTo(x,bottom-12)
    ctx.bezierCurveTo(x+w*.20,bottom-39,x+w*.38,bottom-4,x+w*.58,bottom-18)
    ctx.bezierCurveTo(x+w*.76,bottom-33,x+w*.87,bottom-38,x+w,bottom-20)
    ctx.lineTo(x+w,bottom+1);ctx.closePath();ctx.fill()
    // A sparse trail spans the free floor and never passes under interactive content.
    ctx.globalAlpha=.32
    for(let i=0;i<5&&w>240;i++){
      const px=x+w*(.14+i*.08),py=bottom-14-4*Math.sin(i)
      if(pets.some(p=>intersects({x:px-9,y:py-9,width:18,height:18},p,4)))continue
      paw(ctx,px,py,.65,palette.paw,-.5)
    }
    ctx.restore()
  }
  // Defense in depth: remove protected regions even when rectangular clips overlap.
  ctx.save();ctx.globalCompositeOperation='destination-out'
  for(const g of guards)ctx.fillRect(g.x-8,g.y-8,g.width+16,g.height+16)
  ctx.restore();return canvas
}
function drawCatRig(ctx:CanvasRenderingContext2D,image:HTMLImageElement,sleep:HTMLImageElement|undefined,w:number,h:number,time:number,walking:boolean,resting:boolean){
  const sx=w/165, sy=h/158
  const sway=walking?Math.sin(time/260)*.16:Math.sin(time/1100)*.05
  const nod=walking?Math.sin(time/330)*.035:Math.sin(time/1500)*.018
  // Draw rear parts first so the head and chest keep a clean, plush silhouette.
  ctx.save(); ctx.translate(-w/2,-h); ctx.scale(sx,sy)
  ctx.save(); ctx.translate(145,103); ctx.rotate(sway); ctx.translate(-145,-103)
  ctx.drawImage(image,124,61,41,68,124,61,41,68)
  ctx.restore()
  ctx.drawImage(image,10,84,132,74,10,84,132,74)
  ctx.save(); ctx.translate(64,78); ctx.rotate(nod); ctx.translate(-64,-78)
  ctx.drawImage(resting&&sleep?sleep:image,0,0,128,108,0,0,128,108)
  ctx.restore()
  // A soft paw tap is a local deformation, rather than rotating the whole animal.
  if(walking){
    const tap=Math.max(0,Math.sin(time/180))*2.2
    ctx.globalAlpha=.22; ctx.drawImage(image,28,112,45,43,28,112+tap,45,43); ctx.globalAlpha=1
  }
  ctx.restore()
}
export function drawPets(context:CanvasRenderingContext2D,pets:PetFrame[],images:Map<string,HTMLImageElement>,palette:PetPalette,time:number,pointer:{x:number;y:number}|null,motion:boolean,backdrop?:HTMLCanvasElement){
  const canvas=context.canvas,dpr=canvas.width/Math.max(1,canvas.clientWidth)
  context.setTransform(dpr,0,0,dpr,0,0);context.clearRect(0,0,canvas.clientWidth,canvas.clientHeight)
  if(backdrop)context.drawImage(backdrop,0,0,canvas.clientWidth,canvas.clientHeight)
  for(const [i,pet]of pets.entries()){
    const peek=pet.pose==='peek',image=images.get(peek?'dog-peek':pet.kind)||images.get(pet.kind);if(!image)continue
    const {x,y,width,height}=pet,cx=x+width/2,base=y+height-12
    const near=pointer&&Math.hypot(pointer.x-cx,pointer.y-(y+height/2))<135
    const sleeping=pet.activity==='sleep',walking=pet.activity==='walk'||pet.activity==='ball'
    const bob=motion?(walking?Math.sin(time/180+i)*1.9:Math.sin(time/1250+i*1.8)*1.3):0
    context.save();context.beginPath();context.rect(pet.envelope.x,pet.envelope.y,pet.envelope.width,pet.envelope.height);context.clip()
    // Ground contact uses a narrow blurred shadow, preserving the fur's natural silhouette.
    context.globalAlpha=.16;context.fillStyle=palette.shadow;context.filter='blur(4px)'
    context.beginPath();context.ellipse(cx,base+1,width*.27,3,0,0,Math.PI*2);context.fill();context.filter='none';context.globalAlpha=1
    if(peek){
      context.fillStyle=palette.ground;context.beginPath();context.roundRect(x+5,base-3,width-10,10,5);context.fill()
      context.strokeStyle=palette.ridge;context.globalAlpha=.3;context.beginPath();context.moveTo(x+10,base-3);context.lineTo(x+width-10,base-3);context.stroke();context.globalAlpha=1
    }
    const h=height-(peek?16:28),w=width-(peek?20:24)
    context.save();context.translate(cx,base+bob-(near&&motion?2:0));context.rotate(near&&motion?Math.sin(time/480)*.018:0)
    context.scale(pet.flip?-1:1,1)
    if(sleeping){
      const settle=Math.min(1,pet.progress*10,(1-pet.progress)*10)
      context.scale(1,1-settle*.28);context.rotate(-.07*settle)
    }else if(walking)context.rotate(Math.sin(time/210+i)*.018)
    if(pet.kind==='cat')drawCatRig(context,image,images.get('cat-sleep'),w,h,time,walking,sleeping);else context.drawImage(image,-w/2,-h,w,h);context.restore()
    if(pet.ballX!==undefined&&pet.ballY!==undefined){
      const bx=pet.ballX,by=pet.ballY,r=8
      const ball=context.createRadialGradient(bx-3,by-3,1,bx,by,r)
      ball.addColorStop(0,palette.sparkle);ball.addColorStop(.35,palette.glow);ball.addColorStop(1,palette.paw)
      context.fillStyle=ball;context.beginPath();context.arc(bx,by,r,0,Math.PI*2);context.fill()
      context.strokeStyle=palette.ground;context.lineWidth=2;context.beginPath();context.arc(bx,by,r*.67,0,Math.PI*1.4);context.stroke()
    }
    if(sleeping){
      // Small crescent bubbles communicate a nap without inventing a fifth text category.
      context.strokeStyle=palette.glow;context.lineWidth=1.5;context.globalAlpha=.55
      for(let j=0;j<2;j++){const drift=motion?Math.sin(time/1500+j)*2:0;context.beginPath();context.arc(x+width-12-j*12,y+20-j*7+drift,3+j,Math.PI*.3,Math.PI*1.6);context.stroke()}
      context.globalAlpha=1
    }
    context.globalAlpha=.35;paw(context,x+8,base-3,.6,palette.paw,-.4)
    if(near&&motion){context.globalAlpha=.6;context.strokeStyle=palette.glow;context.lineWidth=1.2;context.beginPath();context.moveTo(x+width-8,y+height*.5-4);context.lineTo(x+width-8,y+height*.5+4);context.moveTo(x+width-12,y+height*.5);context.lineTo(x+width-4,y+height*.5);context.stroke()}
    context.restore()
  }
}
