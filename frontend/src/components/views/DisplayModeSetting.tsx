import { Leaf, Sparkles } from 'lucide-react'

export function DisplayModeSetting({mode, onChange}:{mode:string; onChange:(mode:string)=>void}) {
  const liquidGlass = mode === 'liquid-glass'
  return <div className="setting-row display-mode-setting">
    <div><b>显示模式</b><span>{liquidGlass ? '保留液态玻璃、模糊和动态效果，资源占用较高' : '关闭玻璃渲染、流光和过渡动画，节省资源'}</span></div>
    <div className="theme-switch" role="group" aria-label="显示模式">
      <button type="button" className={!liquidGlass ? 'theme-option active' : 'theme-option'} aria-pressed={!liquidGlass} onClick={()=>onChange('normal')}><Leaf size={14}/>普通模式</button>
      <button type="button" className={liquidGlass ? 'theme-option active' : 'theme-option'} aria-pressed={liquidGlass} onClick={()=>onChange('liquid-glass')}><Sparkles size={14}/>液态玻璃</button>
    </div>
  </div>
}
