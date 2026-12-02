import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {deflateRawSync,inflateRawSync} from 'node:zlib'
import {parseThemeJson} from './themeJson.ts'
import {validateCompiledTheme} from './theme-package-validator.mjs'
const contract=JSON.parse(readFileSync(new URL('./theme-bundle.contract.json',import.meta.url),'utf8'))

export const bundleFormat='deskflow-theme-bundle'
export const bundleSchemaVersion=1

function crc32(bytes){
  let crc=0xffffffff
  for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
  return (crc^0xffffffff)>>>0
}
function u16(value){const output=Buffer.alloc(2);output.writeUInt16LE(value&0xffff);return output}
function u32(value){const output=Buffer.alloc(4);output.writeUInt32LE(value>>>0);return output}
function safePath(value){
  return typeof value==='string'&&value.length>0&&value.length<=240&&!/[\\\x00-\x1f:]/.test(value)&&!value.startsWith('/')&&!value.split('/').some(part=>['..','.',''].includes(part)||/[. ]$/.test(part)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))
}
function assertSafePath(value){if(!safePath(value))throw new Error('主题包路径不安全：'+value)}
function digestEntries(entries){
  const hash=createHash('sha256')
  for(const entry of [...entries].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)){hash.update(entry.path);hash.update('\0');hash.update(entry.sha256);hash.update('\0');hash.update(String(entry.size));hash.update('\0')}
  return hash.digest('hex')
}
function zip(entries){
  const local=[],central=[];let offset=0
  for(const entry of [...entries].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)){
    const name=Buffer.from(entry.path,'utf8'),data=Buffer.from(entry.data),compressed=deflateRawSync(data,{level:9}),crc=crc32(data)
    const header=Buffer.concat([u32(0x04034b50),u16(20),u16(0x800),u16(8),u16(0),u16(0),u32(crc),u32(compressed.length),u32(data.length),u16(name.length),u16(0),name,compressed])
    local.push(header)
    const record=Buffer.concat([u32(0x02014b50),u16(20),u16(20),u16(0x800),u16(8),u16(0),u16(0),u32(crc),u32(compressed.length),u32(data.length),u16(name.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset),name])
    central.push(record);offset+=header.length
  }
  const centralData=Buffer.concat(central),localData=Buffer.concat(local)
  const end=Buffer.concat([u32(0x06054b50),u16(0),u16(0),u16(central.length),u16(central.length),u32(centralData.length),u32(localData.length),u16(0)])
  return Buffer.concat([localData,centralData,end])
}
function readZip(buffer){
  if(buffer.length>64*1024*1024||buffer.length<22)throw Error('主题包大小超限或文件不完整')
  const endSignature=0x06054b50;let end=-1
  for(let cursor=buffer.length-22;cursor>=0;cursor--)if(buffer.readUInt32LE(cursor)===endSignature){end=cursor;break}
  if(end<0)throw new Error('主题包缺少 ZIP 结束记录')
  const count=buffer.readUInt16LE(end+10),centralSize=buffer.readUInt32LE(end+12),centralOffset=buffer.readUInt32LE(end+16)
  if(count>1024||buffer.readUInt16LE(end+4)!==0||buffer.readUInt16LE(end+6)!==0||buffer.readUInt16LE(end+8)!==count||end+22+buffer.readUInt16LE(end+20)!==buffer.length||centralOffset+centralSize!==end)throw new Error('主题包 ZIP 中央目录越界或不兼容')
  const entries=new Map(),names=new Set();let cursor=centralOffset,total=0
  for(let index=0;index<count;index++){
    if(cursor+46>end||buffer.readUInt32LE(cursor)!==0x02014b50)throw new Error('主题包中央目录损坏')
    const flags=buffer.readUInt16LE(cursor+8),method=buffer.readUInt16LE(cursor+10),compressedSize=buffer.readUInt32LE(cursor+20),size=buffer.readUInt32LE(cursor+24),nameLength=buffer.readUInt16LE(cursor+28),extraLength=buffer.readUInt16LE(cursor+30),commentLength=buffer.readUInt16LE(cursor+32),localOffset=buffer.readUInt32LE(cursor+42)
    if(cursor+46+nameLength+extraLength+commentLength>end||localOffset+30>centralOffset)throw Error('主题包 ZIP 文件头越界')
    const name=buffer.subarray(cursor+46,cursor+46+nameLength).toString('utf8');assertSafePath(name)
    total+=size
    if(size>32*1024*1024||total>128*1024*1024||names.has(name.toLowerCase()))throw Error('主题包文件过大或路径重复：'+name)
    names.add(name.toLowerCase())
    if(flags&1||method!==8)throw new Error('主题包只支持未加密的 DEFLATE 文件：'+name)
    const localNameLength=buffer.readUInt16LE(localOffset+26),localExtraLength=buffer.readUInt16LE(localOffset+28),dataStart=localOffset+30+localNameLength+localExtraLength,dataEnd=dataStart+compressedSize
    if(buffer.readUInt32LE(localOffset)!==0x04034b50||dataEnd>centralOffset||buffer.subarray(localOffset+30,localOffset+30+localNameLength).toString('utf8')!==name||buffer.readUInt16LE(localOffset+8)!==method||((buffer.readUInt32LE(cursor+38)>>>16)&0xf000)===0xa000)throw new Error('主题包文件越界或路径不一致：'+name)
    const data=inflateRawSync(buffer.subarray(dataStart,dataEnd),{maxOutputLength:Math.max(1,size)})
    if(data.length!==size||crc32(data)!==buffer.readUInt32LE(cursor+16))throw new Error('主题包文件校验失败：'+name)
    if(entries.has(name))throw new Error('主题包存在重复文件：'+name)
    entries.set(name,data);cursor+=46+nameLength+extraLength+commentLength
  }
  if(cursor!==centralOffset+centralSize)throw Error('主题包目录长度不匹配')
  return entries
}
function walk(directory,prefix=''){
  const output=[]
  for(const entry of readdirSync(join(directory,prefix),{withFileTypes:true})){
    const path=prefix+entry.name,full=join(directory,path)
    if(entry.isSymbolicLink())throw Error('主题包不能包含符号链接：'+path)
    if(entry.isDirectory())output.push(...walk(directory,path+'/'))
    else output.push({path:path.replaceAll('\\','/'),full})
  }
  return output
}
function hash(data){return createHash('sha256').update(data).digest('hex')}
export function sourceBundleEntries(directory,compiledManifest){
  const entries=[]
  for(const file of directory?walk(directory):[]){
    assertSafePath(file.path)
    const data=readFileSync(file.full);entries.push({path:'source/'+file.path,data})
  }
  const compiled=Buffer.from(JSON.stringify(compiledManifest)+'\n');entries.push({path:'compiled/theme.json',data:compiled})
  return entries
}
export function createThemeBundle({directory,compiledManifest,runtime=[],styles=[],sdkVersion=1}){
  const payload=[...sourceBundleEntries(directory,compiledManifest),...runtime]
  const files=payload.map(entry=>({path:entry.path,size:entry.data.length,sha256:hash(entry.data)}))
  const manifest={format:bundleFormat,schemaVersion:bundleSchemaVersion,bundleKind:runtime.length?'runtime':'source',sdkVersion,theme:{schemaVersion:compiledManifest.schemaVersion,id:compiledManifest.id,name:compiledManifest.name,description:compiledManifest.description,version:compiledManifest.version,format:compiledManifest.format},payload:{manifest:'compiled/theme.json',sourceRoot:directory?'source':null,...(runtime.length?{entry:'runtime/index.js',styles}: {})},contentSha256:digestEntries(files),files}
  const manifestEntry={path:'manifest.json',data:Buffer.from(JSON.stringify(manifest,null,2)+'\n')}
  return {manifest,buffer:zip([...payload,manifestEntry])}
}
function fields(value,allowed,label){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==allowed.length||allowed.some(key=>!Object.hasOwn(value,key)))throw Error('主题包'+label+'字段不兼容')
}
export function verifyThemeBundle(buffer){
  const entries=readZip(buffer),raw=entries.get('manifest.json')
  if(!raw)throw new Error('主题包缺少 manifest.json')
  let manifest;try{manifest=parseThemeJson(raw.toString('utf8'),'manifest.json')}catch(error){throw new Error('主题包 manifest.json 不是有效 JSON：'+error.message)}
  fields(manifest,contract.rootFields,'清单');fields(manifest.theme,contract.themeFields,'身份')
  if(manifest.format!==bundleFormat||manifest.schemaVersion!==bundleSchemaVersion)throw new Error('主题包协议版本不兼容')
  if(!['source','runtime'].includes(manifest.bundleKind)||manifest.sdkVersion!==1)throw Error('主题包运行接口不兼容')
  fields(manifest.payload,manifest.bundleKind==='runtime'?contract.runtimePayloadFields:contract.sourcePayloadFields,'载荷')
  if(![null,'source'].includes(manifest.payload.sourceRoot))throw Error('主题包源码目录不兼容')
  if(!manifest.theme?.id||!/^[a-z][a-z0-9-]{0,63}$/.test(manifest.theme.id))throw new Error('主题包主题 ID 无效')
  if(!Array.isArray(manifest.files)||manifest.files.some(file=>!file||!safePath(file.path)||file.path==='manifest.json'||!(/^[a-f0-9]{64}$/).test(file.sha256)||!Number.isSafeInteger(file.size)||file.size<0))throw new Error('主题包文件清单无效')
  for(const file of manifest.files){fields(file,contract.fileFields,'文件');if(!file.path.startsWith('runtime/')&&!file.path.startsWith('source/')&&file.path!=='compiled/theme.json')throw Error('主题包包含未声明区域')}
  const seen=new Set(),actual=[]
  for(const file of manifest.files){if(seen.has(file.path))throw new Error('主题包文件清单重复：'+file.path);seen.add(file.path);const data=entries.get(file.path);if(!data)throw new Error('主题包缺少文件：'+file.path);if(data.length!==file.size||hash(data)!==file.sha256)throw new Error('主题包文件摘要不匹配：'+file.path);actual.push(file)}
  if([...entries.keys()].some(path=>path!=='manifest.json'&&!seen.has(path)))throw new Error('主题包存在未声明文件')
  if(digestEntries(actual)!==manifest.contentSha256)throw new Error('主题包内容摘要不匹配')
  const compiled=entries.get(manifest.payload?.manifest||'')
  if(!compiled)throw new Error('主题包缺少编译清单')
  let theme;try{theme=parseThemeJson(compiled.toString('utf8'),'compiled/theme.json')}catch(error){throw new Error('主题包编译清单无效：'+error.message)}
  if(contract.themeFields.some(key=>theme[key]!==manifest.theme[key])||theme.schemaVersion!==5||manifest.payload.manifest!=='compiled/theme.json')throw new Error('主题包编译清单身份不匹配')
  const errors=validateCompiledTheme(theme);if(errors.length)throw Error('主题包配置无效：'+errors.join('\n'))
  if(manifest.bundleKind==='runtime'&&(manifest.payload.entry!=='runtime/index.js'||!entries.has('runtime/index.js')||!Array.isArray(manifest.payload.styles)||manifest.payload.styles.some(path=>!safePath(path)||!path.startsWith('runtime/')||!path.endsWith('.css')||!entries.has(path))))throw Error('主题运行入口或样式缺失')
  return {manifest,entries,compiledManifest:theme}
}
export function extractThemeBundle(buffer,directory){
  const verified=verifyThemeBundle(buffer)
  if(existsSync(directory)&&readdirSync(directory).length)throw Error('解压目标目录不为空：'+directory)
  mkdirSync(directory,{recursive:true})
  for(const [path,data]of verified.entries){const target=join(directory,path);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,data,{flag:'wx'})}
  return verified
}
export function packageThemeDirectory(directory,outFile,compiledManifest){
  const result=createThemeBundle({directory,compiledManifest});mkdirSync(dirname(outFile),{recursive:true});writeFileSync(outFile,result.buffer);return {manifest:result.manifest,size:result.buffer.length,sha256:hash(result.buffer)}
}
export function readBundleFile(bundle,path){return verifyThemeBundle(bundle).entries.get(path)}
