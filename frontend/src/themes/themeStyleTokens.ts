export type ThemeStyleTree = {readonly [key:string]:string|ThemeStyleTree}
export type ThemeStyleBinding = {
  path:readonly string[];selector:string;property:string
  at:readonly {name:string;params:string}[]
}

export function themeStyleVariable(path:readonly string[]):string {
  return '--df-style-'+path.map(part=>part.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())).join('-')
}

export function themeStyleValue(styles:ThemeStyleTree,path:readonly string[]):string {
  let value:string|ThemeStyleTree=styles
  for(const key of path){
    if(typeof value==='string'||!Object.prototype.hasOwnProperty.call(value,key))throw new Error('主题样式缺少字段：styles.'+path.join('.'))
    value=value[key]
  }
  if(typeof value!=='string')throw new Error('主题样式必须是字符串：styles.'+path.join('.'))
  return value
}

function splitSelectors(selector:string):string[] {
  const parts:string[]=[]
  let depth=0,start=0,quote=''
  for(let i=0;i<selector.length;i++){
    const char=selector[i]
    if(quote){if(char===quote&&selector[i-1]!=='\\')quote='';continue}
    if(char==='"'||char==="'"){quote=char;continue}
    if(char==='('||char==='[')depth++
    else if(char===')'||char===']')depth--
    else if(char===','&&depth===0){parts.push(selector.slice(start,i).trim());start=i+1}
  }
  parts.push(selector.slice(start).trim())
  return parts
}

// Build-time only: variables bind on the same element/pseudo-element as the
// original declaration. Region and state aliases must resolve at that location.
export function renderThemeStyleCss(id:string,styles:ThemeStyleTree,bindings:readonly ThemeStyleBinding[]):string {
  if(!/^[a-z][a-z0-9-]*$/.test(id))throw new Error('主题标识无效：'+id)
  const gate=':where([data-theme-package="'+id+'"])'
  return bindings.map(binding=>{
    const selector=splitSelectors(binding.selector).map(value=>{
      if(value.startsWith(':root'))return value.replace(':root',':root'+gate)
      if(/^html(?=[\s.:#[\]]|$)/.test(value))return value.replace(/^html/,'html'+gate)
      return ':where(html[data-theme-package="'+id+'"]) '+value
    }).join(',')
    let css=selector+'{'+themeStyleVariable(binding.path)+':'+themeStyleValue(styles,binding.path)+';}'
    for(const at of [...binding.at].reverse())css='@'+at.name+' '+at.params+'{'+css+'}'
    return css
  }).join('\n')
}
