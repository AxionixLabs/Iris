// The JSON shape is fixed by the same machine contract as the rest of a package.
export function validateControls(controls,schema,path,errors){
  const object=(value,required,optional,at)=>{
    if(!value||typeof value!=='object'||Array.isArray(value)){errors.push(`${at} 必须是对象`);return false}
    for(const key of required)if(!(key in value))errors.push(`${at}.${key} 缺少必填字段`)
    for(const key of Object.keys(value))if(!required.includes(key)&&!optional.includes(key))errors.push(`${at}.${key} 是未定义字段`)
    return true
  }
  const leaf=(value,key,at)=>{
    if(typeof value!=='string'||!value.trim()){errors.push(`${at} 必须是非空字符串`);return}
    if(value.length>4096)errors.push(`${at} 长度不能超过 4096`)
    if(/[;{}]|!important|url\s*\(/i.test(value))errors.push(`${at} 包含不允许的 CSS 内容`)
    if(value==='region'&&(key!=='background'||!at.includes('.card.')))errors.push(`${at} 只有 card 背景允许使用 region`)
    if(/--df-(?:palette-color\d+|metric-button6)\b/.test(value))errors.push(`${at} 不允许引用旧编号或耦合变量`)
    if(key==='opacity'&&(!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)))errors.push(`${at} 必须是 0 到 1 的数值字符串`)
    if(['radius','borderWidth','gap','paddingInline'].includes(key)&&! /^(?:0|\d+(?:\.\d+)?(?:px|rem))$/.test(value))errors.push(`${at} 必须是非负 px/rem 长度或 0`)
    if(key==='transitionDuration'&&! /^(?:0|\d+(?:\.\d+)?m?s)$/.test(value))errors.push(`${at} 必须是非负 s/ms 时长`)
    if(key==='transitionTiming'&&!/^(?:linear|ease(?:-in|-out|-in-out)?|cubic-bezier\(\s*[\d.,\s-]+\))$/.test(value))errors.push(`${at} 不是允许的缓动函数`)
    // References are deliberately limited to public semantic tokens. Authors do
    // not depend on page-local variables or create cycles between control leaves.
    for(const match of value.matchAll(/var\(\s*([^),\s]+)([^)]*)\)/g)){
      if(!schema.references.includes(match[1])||match[2].trim())errors.push(`${at} 引用了未声明变量 ${match[1]}`)
    }
    const residue=value.replace(/var\(\s*--[\w-]+\s*\)/g,'')
    if(/var\s*\(/.test(residue))errors.push(`${at} 存在无效变量引用`)
  }
  const visual=(value,at,partial=false)=>{
    if(!object(value,partial?[]:schema.visual,partial?schema.visual:[],at))return
    if(partial&&!Object.keys(value).length)errors.push(`${at} 不允许空覆盖`)
    for(const [key,item] of Object.entries(value))leaf(item,key,at+'.'+key)
  }
  const states=(value,allowed,at,required=[])=>{
    if(!object(value,required,allowed,at))return
    for(const [key,item] of Object.entries(value))visual(item,at+'.'+key,true)
  }
  if(!object(controls,['dark','light'],[],path))return
  for(const tone of ['dark','light']){
    const root=path+'.'+tone,values=controls[tone]
    if(!object(values,Object.keys(schema.categories),[],root))continue
    for(const [category,definition] of Object.entries(schema.categories)){
      const value=values[category],at=root+'.'+category
      const extra=category==='button'?['variants']:category==='dropdown'?['popup','option']:[]
      if(!object(value,['base','states',...definition.geometry,...extra],[],at))continue
      visual(value.base,at+'.base')
      states(value.states,definition.states,at+'.states',definition.states.filter(key=>key!=='default'))
      for(const key of definition.geometry)leaf(value[key],key,at+'.'+key)
      if(category==='button'&&object(value.variants,schema.buttonVariants,[],at+'.variants'))for(const name of schema.buttonVariants){
        const variant=value.variants[name],where=at+'.variants.'+name
        if(object(variant,['states'],[],where))states(variant.states,definition.states,where+'.states')
      }
      if(category==='dropdown'){
        visual(value.popup,at+'.popup')
        if(object(value.option,['base','states'],[],at+'.option')){
          visual(value.option.base,at+'.option.base')
          states(value.option.states,schema.categories.listItem.states,at+'.option.states',schema.categories.listItem.states.filter(key=>key!=='default'))
        }
      }
    }
  }
}

// Follow semantic aliases used by controls as well as direct references: a
// valid control leaf must not hide an undefined token or cycle in tones.
export function validateControlReferences(manifest,path,errors){
  const kebab=value=>value.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())
  const interaction={accent:'accent',foreground:'accent-foreground',hover:'accent-hover',pressed:'accent-pressed',soft:'accent-soft',border:'accent-border',background:'accent-bg',icon:'ui-accent-icon',hoverBackground:'ui-accent-hover-bg',disabledBackground:'disabled-background',disabledText:'disabled-text',focus:'focus'}
  const external=new Set(['--df-normal-panel','--df-native-shell-alpha','--df-native-panel-alpha','--df-screenshot-control-surface'])
  for(const tone of ['dark','light']){
    const definitions={}
    for(const [field,prefix]of Object.entries({tones:'color',regions:'region',typography:'text'})){
      const values=field==='typography'?manifest[field]:manifest[field]?.[tone]
      for(const [key,value]of Object.entries(values||{}))if(typeof value==='string')definitions['--df-'+prefix+'-'+kebab(key)]=value
    }
    for(const [key,alias]of Object.entries(interaction))definitions['--df-'+alias]=manifest.interaction?.[tone]?.[key]
    for(const [key,value]of Object.entries(manifest.scenePalettes?.[tone]||{}))definitions['--df-'+manifest.id+'-'+key]=value
    for(const key of ['text','body','strong','muted','border'])definitions['--df-ui-'+key]='var(--df-color-'+key+')'
    for(const key of ['control','inset','surface'])definitions['--df-ui-'+key]='var(--df-region-'+(key==='surface'?'panel':key)+')'
    const checked=new Set()
    function follow(token,stack,at){
      if(external.has(token)||checked.has(token))return
      if(stack.includes(token)){errors.push(`${at} 存在循环变量引用：${[...stack,token].join(' → ')}`);return}
      if(typeof definitions[token]!=='string'){errors.push(`${at} 引用了未声明变量 ${token}`);return}
      for(const match of definitions[token].matchAll(/var\(\s*(--[\w-]+)/g))follow(match[1],[...stack,token],at)
      checked.add(token)
    }
    function visit(value,at){
      if(typeof value==='string')for(const match of value.matchAll(/var\(\s*(--[\w-]+)/g))follow(match[1],[],at)
      else if(value&&typeof value==='object')for(const [key,item]of Object.entries(value))visit(item,at+'.'+key)
    }
    visit(manifest.controls?.[tone],path+'.controls.'+tone)
  }
}
