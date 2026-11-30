// JSON.parse accepts duplicate keys. Author files reject them before composition.
export function parseThemeJson(text:string,file='JSON'):unknown{
 const value:unknown=JSON.parse(text),stack:(Set<string>|null)[]=[]
 for(const match of text.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]]/g)){
  const token=match[0]
  if(token==='{')stack.push(new Set())
  else if(token==='[')stack.push(null)
  else if(token==='}'||token===']')stack.pop()
  else if(/^\s*:/.test(text.slice((match.index??0)+token.length))){
   const keys=stack[stack.length-1],key=JSON.parse(token) as string
   if(keys?.has(key))throw Error(`${file} 存在重复 JSON 键：${key}`)
   keys?.add(key)
  }
 }
 return value
}
