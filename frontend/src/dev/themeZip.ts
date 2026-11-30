// ZIP STORE: no dependency, lossless text and binary package export.
export function themeZip(files:Record<string,Uint8Array>):Blob{
 const encoder=new TextEncoder(),chunks:Uint8Array[]=[],central:Uint8Array[]=[]
 let offset=0
 const crc=(bytes:Uint8Array)=>{let c=0xffffffff;for(const byte of bytes){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0}
 for(const [name,bytes]of Object.entries(files)){
  const path=encoder.encode(name),header=new Uint8Array(30+path.length),view=new DataView(header.buffer),checksum=crc(bytes)
  view.setUint32(0,0x04034b50,true);view.setUint16(4,20,true);view.setUint16(6,0x800,true);view.setUint32(14,checksum,true);view.setUint32(18,bytes.length,true);view.setUint32(22,bytes.length,true);view.setUint16(26,path.length,true);header.set(path,30)
  chunks.push(header,bytes)
  const entry=new Uint8Array(46+path.length),v=new DataView(entry.buffer)
  v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint32(16,checksum,true);v.setUint32(20,bytes.length,true);v.setUint32(24,bytes.length,true);v.setUint16(28,path.length,true);v.setUint32(42,offset,true);entry.set(path,46);central.push(entry);offset+=header.length+bytes.length
 }
 const size=central.reduce((sum,c)=>sum+c.length,0),end=new Uint8Array(22),v=new DataView(end.buffer)
 v.setUint32(0,0x06054b50,true);v.setUint16(8,central.length,true);v.setUint16(10,central.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true)
 return new Blob([...chunks,...central,end] as BlobPart[],{type:'application/zip'})
}
