const variable=path=>'--df-style-'+path.map(key=>key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())).join('-')

export function validateParameterKeys(value,path,errors){
  if(!value||typeof value!=='object'||Array.isArray(value))return
  for(const [key,item]of Object.entries(value)){
    if(/\d/.test(key))errors.push(`${path}.${key} 不允许使用含数字的配置键，请按用途命名`)
    else if(!/^[A-Za-z][A-Za-z-]*$/.test(key))errors.push(`${path}.${key} 必须使用有含义的字母或连字符参数名`)
    validateParameterKeys(item,path+'.'+key,errors)
  }
}

export function validateStyleTokens(styles,schema,path,errors){
  const leaves=new Map()
  function visit(value,shape,keys){
    const at=path+(keys.length?'.'+keys.join('.'):'')
    if(shape==='string'){
      if(typeof value!=='string'||!value.trim()){errors.push(`${at} 必须是非空字符串`);return}
      if(value.length>4096||/[;{}]|@import|!important/i.test(value))errors.push(`${at} 包含不允许的 CSS 内容或长度超限`)
      if(/--df-(?:palette|metric|effect)-/.test(value))errors.push(`${at} 不允许引用旧主题变量`)
      leaves.set(variable(keys),{value,path:at})
      return
    }
    if(!value||typeof value!=='object'||Array.isArray(value)){errors.push(`${at} 必须是对象`);return}
    for(const key of Object.keys(shape))if(!Object.hasOwn(value,key))errors.push(`${at}.${key} 缺少必填字段`)
    for(const key of Object.keys(value))if(!Object.hasOwn(shape,key))errors.push(`${at}.${key} 是未定义字段`)
    for(const key of Object.keys(shape))if(Object.hasOwn(value,key))visit(value[key],shape[key],[...keys,key])
  }
  visit(styles,schema.tree,[])
  const allowed=new Set(schema.references),complete=new Set()
  function follow(key,stack){
    if(complete.has(key))return
    const leaf=leaves.get(key)
    if(!leaf)return
    if(stack.includes(key)){errors.push(`${leaf.path} 存在循环变量引用：${[...stack,key].join(' → ')}`);return}
    for(const match of leaf.value.matchAll(/var\(\s*(--[\w-]+)/g)){
      if(leaves.has(match[1]))follow(match[1],[...stack,key])
      else if(!allowed.has(match[1]))errors.push(`${leaf.path} 引用了未声明变量 ${match[1]}`)
    }
    complete.add(key)
  }
  for(const key of leaves.keys())follow(key,[])
  for(const binding of schema.bindings){
    const leaf=leaves.get(variable(binding.path))
    if(!leaf||leaf.value.length>4096||/[;{}]|@import|!important/i.test(leaf.value))continue
    try{
      const error=validateCssValue(binding.property,leaf.value,{leaves,allowed})
      if(error)errors.push(`${leaf.path} CSS ${binding.property} 值无效：${error}（${leaf.value}）`)
    }catch(error){errors.push(`${leaf.path} CSS 属性值无效（${binding.property}）：${error.message}`)}
  }
}
import {validateCssValue} from './css-value-validator.mjs'

