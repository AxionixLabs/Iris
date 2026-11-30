import {parse,walk,generate,lexer} from 'css-tree'
import {transformStyleAttribute} from 'lightningcss'

// Custom declarations still have a concrete use: validate their value against
// that CSS property rather than the permissive custom-property grammar.
export function stylePropertySyntax(property){
  if(!property.startsWith('--'))return property
  if(/^--df-color-/.test(property)||['--df-submission-warning','--df-accent-hover','--df-monitor-title-color','--df-line','--df-line-strong','--df-ui-hover-shadow','--df-screenshot-control-gloss'].includes(property))return 'color'
  if(/^--df-button-size-/.test(property))return 'min-height'
  if(/^--df-button-padding-/.test(property))return 'padding-inline'
  if(/^--df-button-(?:dialog-)?min-width$/.test(property))return 'min-width'
  if(['--df-elevated-shadow','--df-control-shadow'].includes(property))return 'box-shadow'
  throw Error('未声明 CSS 值类型：'+property)
}

// Only validation uses these probes. They are never emitted into theme CSS.
// Page-local aliases keep resolving on the real element at rendering time.
const externalProbe=token=>{
  if(['--df-native-panel-alpha','--df-native-shell-alpha'].includes(token))return '.5'
  if(token==='--df-button-padding-inline'||/^--df-theme-reveal-(?:radius|x|y)$/.test(token))return '1px'
  if(['--df-control-shadow','--df-elevated-shadow'].includes(token))return '0 0 1px #000'
  return '#000'
}
const cache=new Map()
export function validateCssValue(property,value,{leaves,allowed}){
  const syntax=stylePropertySyntax(property)
  function expand(text,stack=[]){
    const ast=parse(text,{context:'value',onParseError:error=>{throw error}})
    walk(ast,{visit:'Function',enter(node,item,list){
      if(node.name.toLowerCase()!=='var')return
      const children=[...node.children],first=children[0]
      if(first?.type!=='Identifier'||!first.name.startsWith('--')||(children.length>1&&(children[1].type!=='Operator'||children[1].value!==',')))throw Error('无效的 var() 引用')
      const token=first.name
      if(stack.includes(token))throw Error('循环变量引用：'+[...stack,token].join(' → '))
      if(stack.length>64)throw Error('变量引用链过长')
      const leaf=leaves.get(token)
      if(!leaf&&!allowed.has(token))throw Error('未声明变量 '+token)
      const replacement=expand(leaf?leaf.value:externalProbe(token),[...stack,token])
      list.replace(item,replacement.children)
      return walk.skip
    }})
    return ast
  }
  const ast=expand(value),resolved=generate(ast),key=syntax+'\0'+resolved
  if(cache.has(key))return cache.get(key)
  let error,hasMath=false
  // The main lexer treats calc() as a numeric placeholder. Check its contents
  // as well, so e.g. calc(red + 1px) cannot hide a bad literal.
  walk(ast,{visit:'Function',enter(node){
    if(['calc','min','max','clamp'].includes(node.name.toLowerCase())){
      hasMath=true
      const match=lexer.matchType(node.name.toLowerCase()+'()',node)
      if(match.error)error='数学表达式无效'
    }
  }})
  if(!error&&lexer.matchProperty(syntax,ast).error)error=`不符合 CSS ${syntax} 的值类型`
  if(!error&&hasMath){
    // Validate numeric dimensions too: the grammar alone accepts both lengths
    // and times inside calc(), even when their sum cannot be used as a margin.
    transformStyleAttribute({code:Buffer.from(syntax+':'+resolved),errorRecovery:false,visitor:{Declaration(declaration){
      if(declaration.property==='unparsed')error='数学表达式与属性值类型不匹配'
    }}})
  }
  if(cache.size>4096)cache.clear()
  cache.set(key,error)
  return error
}
