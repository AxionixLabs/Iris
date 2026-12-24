import {useEffect,useRef} from 'react'
import type {ThemeSceneProps} from '../types'
import {arrangePets,anchorPeeker,groundBands,planRoutes,activityFrame,type PetRoute,type Rect,type PetPlacement,type PetSpace,type PetEdge} from './decorations'
import {drawPets,createBackdrop} from './renderer'
import {petPalettes} from './palette'
const petUrls=import.meta.glob<string>('./assets/*.webp',{eager:true,query:'?url',import:'default'})
// Stable for this window session; no observers or global handlers run at module import.
const seed=Math.floor(Math.random()*0x7fffffff)
const styles=`
.app-shell>.pets-scene{position:absolute;inset:0;z-index:2;width:100%;height:100%;pointer-events:none;contain:strict}
.app-shell>.pets-scene[hidden]{display:none}
@media (forced-colors:active),(prefers-contrast:more){.app-shell>.pets-scene{display:none}}
`
export function PetScene(props:ThemeSceneProps){
  const ref=useRef<HTMLCanvasElement>(null),refresh=useRef<()=>void>(()=>{}),measureNow=useRef<()=>void>(()=>{}),latest=useRef(props),prevResizing=useRef(Boolean(props.resizing))
  latest.current=props
  useEffect(()=>{
    const canvas=ref.current,root=canvas?.closest<HTMLElement>('.app-shell'),context=canvas?.getContext('2d')
    if(!canvas||!root||!context||root.matches('.clipboard-popup,.dialog-shell'))return
    const images=new Map<string,HTMLImageElement>()
    let backdrop:HTMLCanvasElement|undefined,backdropKey='',routes:PetRoute[]=[],clock=0,lastTick=0,lastReport=0
    const reduced=matchMedia('(prefers-reduced-motion:reduce)'),contrast=matchMedia('(prefers-contrast:more)'),forced=matchMedia('(forced-colors:active)')
    let alive=true,pending=0,frame=0,last=0,ready=false,dirty=true,placements:PetPlacement[]=[],pointer:{x:number;y:number}|null=null,entryKey:number|undefined
    const allowed=()=>latest.current.visible&&document.visibilityState!=='hidden'&&!contrast.matches&&!forced.matches
    const motion=()=>allowed()&&!latest.current.resizing&&!reduced.matches&&!latest.current.videoActive
    const complete=()=>{const entrance=latest.current.entrance;if(entrance&&entryKey!==entrance.key){entryKey=entrance.key;entrance.complete()}}
    const paint=()=>{
      if(!alive||!ready||!allowed()||dirty||latest.current.resizing)return
      const frames=placements.map((p,i)=>activityFrame(p,routes[i],clock,motion()))
      drawPets(context,frames,images,petPalettes[latest.current.tone],clock,pointer,motion(),backdrop)
      if(clock-lastReport>200||!motion()||!canvas.dataset.frames){canvas.dataset.frames=JSON.stringify(frames);lastReport=clock}
    }
    const tick=(time:number)=>{frame=0;if(!alive)return;if(!motion()){updateMotion();return;}if(time-last>=1000/24){clock+=lastTick?Math.min(100,time-lastTick):0;last=time;lastTick=time;paint()}frame=requestAnimationFrame(tick)}
    const updateMotion=()=>{
      cancelAnimationFrame(frame);frame=0;lastTick=0
      if(latest.current.resizing){canvas.dataset.motion='paused';return}
      canvas.hidden=!allowed()||dirty;canvas.dataset.motion=allowed()?(motion()?'running':'static'):'paused'
      if(!allowed()){complete();return}
      paint();if(motion()&&ready)frame=requestAnimationFrame(tick)
    }
    const measure=()=>{
      pending=0;if(!alive||!ready||!allowed()||latest.current.resizing)return
      canvas.hidden=false
      const bounds=canvas.getBoundingClientRect();if(!bounds.width||!bounds.height)return
      const scaleX=canvas.clientWidth/bounds.width,scaleY=canvas.clientHeight/bounds.height
      const dpr=Math.min(2,window.devicePixelRatio||1)
      const width=Math.round(canvas.clientWidth*dpr),height=Math.round(canvas.clientHeight*dpr)
      if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
      const rect=(b:DOMRect):Rect=>({x:(b.left-bounds.left)*scaleX,y:(b.top-bounds.top)*scaleY,width:b.width*scaleX,height:b.height*scaleY})
      const shown=(element:Element,b:DOMRect)=>b.width>0&&b.height>0&&b.bottom>bounds.top&&b.top<bounds.bottom&&b.right>bounds.left&&b.left<bounds.right&&getComputedStyle(element).visibility!=='hidden'&&getComputedStyle(element).display!=='none'
      const spaces:PetSpace[]=Array.from(root.querySelectorAll<HTMLElement>('main,aside')).flatMap((e,i)=>{const b=e.getBoundingClientRect();return shown(e,b)?[{...rect(b),key:'space-'+i}]:[]})
      const guards:Rect[]=[],edges:PetEdge[]=[]
      // Only explicit edge panels may contain decoration; toolbar/media/chrome stay clear.
      const selector='[data-scene-region],[data-control]:not([data-control="card"]),button,input,select,textarea,a,[role="dialog"],[role="menu"],[role="listbox"],[data-scene-decoration="none"],img,video,iframe'
      for(const e of document.querySelectorAll<HTMLElement>(selector)){
        if(e===canvas||(!root.contains(e)&&!e.closest('[data-scene-region="overlay"],[role="dialog"],[role="menu"],[role="listbox"]')))continue
        const b=e.getBoundingClientRect()
        if(!shown(e,b))continue
        if(e.dataset.sceneRegion==='panel'&&e.dataset.sceneDecoration==='edge'){edges.push({...rect(b),key:e.dataset.sceneKey||'edge'});continue}
        guards.push(rect(b))
      }
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),range=document.createRange()
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        const parent=node.parentElement
        if(!parent||!node.textContent?.trim()||parent.closest('script,style,svg'))continue
        range.selectNodeContents(node)
        for(const b of range.getClientRects())if(shown(parent,b))guards.push(rect(b))
      }
      placements=arrangePets(spaces,guards,seed,placements.filter(p=>!p.pose))
      if(placements[0]?.kind!=='dog')placements=anchorPeeker(placements,edges,guards)
      // The unmarked sidebar floor also offers a safe small ledge when no panel has room.
      if(!placements.some(p=>p.pose==='peek')){const dog=placements.find(p=>p.kind==='dog');const sidebar=spaces.find(s=>s.key==='space-0');if(dog&&dog!==placements[0]&&sidebar&&dog.x+dog.width<sidebar.x+sidebar.width&&dog.width<170)dog.pose='peek'}
      routes=planRoutes(placements,spaces,guards,seed)
      canvas.dataset.routes=JSON.stringify(routes)
      const bands=groundBands(spaces,guards)
      const key=JSON.stringify([width,height,latest.current.tone,spaces,bands,guards,placements])
      if(key!==backdropKey){backdrop=createBackdrop(canvas.clientWidth,canvas.clientHeight,dpr,spaces,bands,guards,placements,petPalettes[latest.current.tone],seed);backdropKey=key}
      canvas.dataset.bands=JSON.stringify(bands)
      delete canvas.dataset.frames
      dirty=false;canvas.hidden=false;canvas.dataset.pets=JSON.stringify(placements);canvas.dataset.ready='true';canvas.dataset.measured=String(performance.now())
      paint();complete();updateMotion()
    }
    const schedule=()=>{
      if(latest.current.resizing)return
      dirty=true;canvas.hidden=true;delete canvas.dataset.ready;clearTimeout(pending)
      // Measure synchronously before the next paint: status ticks must not cause a 70ms blink.
      measure()
    }
    const resize=new ResizeObserver(schedule)
    const observe=()=>{
      resize.disconnect();resize.observe(root)
      root.querySelectorAll('main,aside,[data-scene-region]').forEach(e=>resize.observe(e))
      schedule()
    }
    const mutations=new MutationObserver(records=>{
      const changes=records.filter(r=>r.target!==canvas&&!(r.target instanceof Element&&r.target.closest('[data-pets-style]')))
      if(!changes.length)return
      if(changes.some(r=>r.type==='childList'))observe();else schedule()
    })
    mutations.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style','hidden','open','data-scene-region','data-scene-decoration']})
    const move=(event:PointerEvent)=>{const b=canvas.getBoundingClientRect();pointer={x:(event.clientX-b.left)*canvas.clientWidth/b.width,y:(event.clientY-b.top)*canvas.clientHeight/b.height}}
    const leave=()=>{pointer=null}
    const preferences=()=>{schedule();updateMotion()}
    // The manager publishes system preferences on html; react commits can precede media change events.
    const systemPreferences=new MutationObserver(preferences)
    systemPreferences.observe(document.documentElement,{attributes:true,attributeFilter:['data-reduced-motion','data-theme-contrast']})
    root.addEventListener('pointermove',move,{passive:true});root.addEventListener('pointerleave',leave)
    root.addEventListener('scroll',schedule,true)
    document.addEventListener('visibilitychange',preferences)
    for(const q of [reduced,contrast,forced])q.addEventListener('change',preferences)
    refresh.current=preferences;measureNow.current=()=>{dirty=true;measure()};observe();updateMotion()
    void Promise.all(Object.entries(petUrls).map(async([path,url])=>{
      const image=new Image();image.src=url
      try{await image.decode();if(alive)images.set(path.split('/').pop()!.replace('.webp',''),image)}catch{/* A missing decorative resource must not block the app. */}
    })).then(()=>{if(alive){ready=true;schedule();updateMotion()}})
    return()=>{
      alive=false;cancelAnimationFrame(frame);clearTimeout(pending);mutations.disconnect();resize.disconnect();systemPreferences.disconnect()
      root.removeEventListener('pointermove',move);root.removeEventListener('pointerleave',leave);root.removeEventListener('scroll',schedule,true)
      document.removeEventListener('visibilitychange',preferences)
      for(const q of [reduced,contrast,forced])q.removeEventListener('change',preferences)
      backdrop=undefined;images.clear();refresh.current=()=>{};measureNow.current=()=>{}
    }
  },[])
  useEffect(()=>{
    const resizing=Boolean(props.resizing)
    const was=prevResizing.current
    prevResizing.current=resizing
    if(resizing){refresh.current();return}
    if(was){measureNow.current();return}
    refresh.current()
  },[props.visible,props.resizing,props.videoActive,props.layoutKey,props.tone,props.entrance?.key])
  return <><style data-pets-style="true">{styles}</style><canvas ref={ref} className="pets-scene" aria-hidden="true" hidden/></>
}
