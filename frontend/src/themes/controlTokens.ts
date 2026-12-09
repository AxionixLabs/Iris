/** 主题控件视觉配置解析器与 CSS 变量映射/合法性校验工具。 */
import type {ThemeTone} from './types.ts'

export type ControlVisual = Record<'background'|'text'|'icon'|'border'|'shadow'|'opacity',string>
export type ButtonVariant = 'normal'|'confirm'|'cancel'|'delete'|'deleteConfirm'|'icon'|'iconQuiet'
export type ControlState = 'default'|'hover'|'pressed'|'focus'|'selected'|'disabled'|'loading'|'readOnly'|'error'|'expanded'
export type ControlRecipe = {
  base:ControlVisual
  states:Partial<Record<ControlState,Partial<ControlVisual>>>
}
export type ControlGeometry = {radius:string;borderWidth:string}
export type ThemeControls = {
  button:ControlRecipe & ControlGeometry & {
    gap:string;paddingInline:string;transitionDuration:string;transitionTiming:string
    variants:Record<ButtonVariant,{states:Partial<Record<ControlState,Partial<ControlVisual>>>}>
  }
  field:ControlRecipe & ControlGeometry
  dropdown:ControlRecipe & ControlGeometry & {popup:ControlVisual;option:ControlRecipe}
  listItem:ControlRecipe & ControlGeometry
  card:ControlRecipe & ControlGeometry
}

const kebab=(value:string)=>value.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase())
const states={button:['default','hover','pressed','focus','selected','disabled','loading'],field:['default','hover','focus','disabled','readOnly','error'],dropdown:['default','hover','focus','expanded','disabled','error'],listItem:['default','hover','selected','focus','disabled'],card:['default','hover','selected','focus','disabled']} as const

// 在主题准备阶段一次性完成状态继承展开；业务组件无需自行拼接调色板。
export function resolveControlVariables(controls:ThemeControls):Record<string,string> {
  const variables:Record<string,string>={}
  const visual=(prefix:string,value:ControlVisual)=>{
    for(const [key,item] of Object.entries(value))if(!(key==='background'&&item==='region'))variables[prefix+'-'+kebab(key)]=item
  }
  for(const category of Object.keys(states) as (keyof typeof states)[]){
    const recipe=controls[category]
    const prefix='--df-control-'+kebab(category)
    variables[prefix+'-radius']=recipe.radius
    variables[prefix+'-border-width']=recipe.borderWidth
    if(category==='button'){
      for(const [variant,override] of Object.entries(controls.button.variants)){
        for(const state of states.button)visual(prefix+'-'+kebab(variant)+'-'+state,{
          ...recipe.base,...recipe.states.default,...override.states.default,
          ...(state==='default'?{}:recipe.states[state]),...(state==='default'?{}:override.states[state]),
        })
      }
    }else for(const state of states[category])visual(prefix+'-'+kebab(state),{...recipe.base,...recipe.states.default,...recipe.states[state]})
  }
  visual('--df-control-dropdown-popup',controls.dropdown.popup)
  for(const state of states.listItem)visual('--df-control-dropdown-option-'+state,{...controls.dropdown.option.base,...controls.dropdown.option.states.default,...controls.dropdown.option.states[state]})
  for(const key of ['gap','paddingInline','transitionDuration','transitionTiming'] as const)variables['--df-control-button-'+kebab(key)]=controls.button[key]
  // 保留共享的布局尺寸，仅由主题控件独立覆写间距、圆角与内边距。
  variables['--df-button-gap']=controls.button.gap
  variables['--df-button-radius']=controls.button.radius
  variables['--df-button-padding-inline']=controls.button.paddingInline
  return variables
}

/** 在运行环境中校验控件视觉声明是否均为合法的 CSS 值（card 背景允许使用特殊值 region）。 */
export function validateControlCss(controls:Record<ThemeTone,ThemeControls>) {
  if(typeof CSS==='undefined')return
  const properties:Record<string,string>={background:'background',text:'color',icon:'color',border:'border-color',shadow:'box-shadow',opacity:'opacity',radius:'border-radius',borderWidth:'border-width',gap:'gap',paddingInline:'padding-inline',transitionDuration:'transition-duration',transitionTiming:'transition-timing-function'}
  function visit(value:object,path:string){
    for(const [key,item] of Object.entries(value)){
      if(item&&typeof item==='object')visit(item,path+'.'+key)
      else if(key==='background'&&item==='region'&&path.includes('.card'))continue
      else if(properties[key]&&(typeof item!=='string'||!CSS.supports(properties[key],item)))throw new Error('主题控件 CSS 无效：'+path+'.'+key)
    }
  }
  visit(controls,'controls')
}
