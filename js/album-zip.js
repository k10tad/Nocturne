'use strict';
// Standard ZIP (stored entries, UTF-8 names). Audio files are already compressed.
// Archive creation works with Blob slices, rather than loading the whole album into memory.
const AlbumZip=(()=>{
 const LIMIT=0xfffffffe, MAX_ITEMS=10000, MAX_DIR=16*1024*1024;
 const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true}),table=new Uint32Array(256);
 for(let i=0;i<256;i++){let n=i;for(let j=0;j<8;j++)n=n&1?0xedb88320^(n>>>1):n>>>1;table[i]=n>>>0}
 const check=(ok,why='ZIPファイルが正しくない。')=>{if(!ok)throw new Error(why)};
 const arr=n=>new Uint8Array(n),view=a=>new DataView(a.buffer,a.byteOffset,a.byteLength);
 const u16=(a,o)=>view(a).getUint16(o,true),u32=(a,o)=>view(a).getUint32(o,true);
 const w16=(a,o,v)=>view(a).setUint16(o,v,true),w32=(a,o,v)=>view(a).setUint32(o,v,true);
 const safePath=p=>typeof p==='string'&&p.length>0&&p.length<=1024&&!p.startsWith('/')&&!p.includes('\\')&&!p.includes('\0')&&p.split('/').every(x=>x&&x!=='.'&&x!=='..');
 async function checksum(blob){
  let c=0xffffffff;
  for(let p=0;p<blob.size;p+=1048576){const block=new Uint8Array(await blob.slice(p,p+1048576).arrayBuffer());for(const b of block)c=table[(c^b)&255]^(c>>>8)}
  return(c^0xffffffff)>>>0
 }
 const read=async(blob,offset,length)=>{check(Number.isSafeInteger(offset)&&Number.isSafeInteger(length)&&offset>=0&&length>=0&&offset+length<=blob.size);return new Uint8Array(await blob.slice(offset,offset+length).arrayBuffer())};
 function dosDate(){const d=new Date();return [(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1),((Math.max(1980,Math.min(2107,d.getFullYear()))-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate()]}
 async function create(entries,progress=()=>{}){
  check(Array.isArray(entries)&&entries.length>0&&entries.length<=MAX_ITEMS,'アルバムのファイル数が多すぎる。');
  const names=new Set(),parts=[],central=[];let pos=0,dirSize=0;const [time,date]=dosDate();
  for(let i=0;i<entries.length;i++){
   const {name,blob}=entries[i];check(safePath(name)&&!names.has(name)&&blob instanceof Blob,'ZIPに含めるファイル名かデータが正しくない。');names.add(name);
   const n=enc.encode(name);check(n.length<65535&&blob.size<=LIMIT&&pos+30+n.length+blob.size<=LIMIT,'アルバムZIPは4GB未満にしてくれ。');
   progress(i+1,entries.length,name);const crc=await checksum(blob),local=arr(30),header=arr(46);
   w32(local,0,0x04034b50);w16(local,4,20);w16(local,6,0x800);w16(local,8,0);w16(local,10,time);w16(local,12,date);w32(local,14,crc);w32(local,18,blob.size);w32(local,22,blob.size);w16(local,26,n.length);
   w32(header,0,0x02014b50);w16(header,4,20);w16(header,6,20);w16(header,8,0x800);w16(header,10,0);w16(header,12,time);w16(header,14,date);w32(header,16,crc);w32(header,20,blob.size);w32(header,24,blob.size);w16(header,28,n.length);w32(header,42,pos);
   parts.push(local,n,blob);central.push(header,n);pos+=30+n.length+blob.size;dirSize+=46+n.length
  }
  check(dirSize<=MAX_DIR&&pos+dirSize+22<=LIMIT,'アルバムZIPは4GB未満にしてくれ。');
  const e=arr(22);w32(e,0,0x06054b50);w16(e,8,entries.length);w16(e,10,entries.length);w32(e,12,dirSize);w32(e,16,pos);
  return new Blob([...parts,...central,e],{type:'application/zip'})
 }
 async function inflate(stored,expected){
  check(expected<=512*1024*1024,'圧縮されたファイルが大きすぎる。Nocturneから書き出したZIPをそのまま選んでくれ。');
  let ds;try{ds=new DecompressionStream('deflate-raw')}catch{throw new Error('このブラウザでは再圧縮したZIPを読めない。Nocturneから書き出したZIPをそのまま選んでくれ。')}
  const reader=stored.stream().pipeThrough(ds).getReader(),chunks=[];let total=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;check(total<=expected,'ZIPの展開サイズが一致しない。');chunks.push(value)}}
  catch(e){await reader.cancel().catch(()=>{});throw e}
  check(total===expected,'ZIPの展開サイズが一致しない。');return new Blob(chunks)
 }
 async function open(file,progress=()=>{}){
  check(file instanceof Blob&&file.size>=22&&file.size<=LIMIT,'ZIPが空か、サイズが大きすぎる。');
  const tailSize=Math.min(file.size,65557),tail=await read(file,file.size-tailSize,tailSize);let e=-1;
  for(let i=tail.length-22;i>=0;i--)if(u32(tail,i)===0x06054b50&&i+22+u16(tail,i+20)===tail.length){e=i;break}
  check(e>=0,'ZIPの末尾が見つからない。');const endOffset=file.size-tailSize+e;
  check(u16(tail,e+4)===0&&u16(tail,e+6)===0&&u16(tail,e+8)===u16(tail,e+10),'分割ZIPには対応していない。');
  const count=u16(tail,e+10),dirBytes=u32(tail,e+12),dirOffset=u32(tail,e+16);
  check(count>0&&count<=MAX_ITEMS&&dirBytes<=MAX_DIR&&dirOffset+dirBytes===endOffset);
  const dir=await read(file,dirOffset,dirBytes),files=new Map(),ranges=[];let p=0,total=0;
  for(let i=0;i<count;i++){
   check(p+46<=dir.length&&u32(dir,p)===0x02014b50);
   const flags=u16(dir,p+8),method=u16(dir,p+10),crc=u32(dir,p+16),compressed=u32(dir,p+20),size=u32(dir,p+24),nl=u16(dir,p+28),xl=u16(dir,p+30),cl=u16(dir,p+32),disk=u16(dir,p+34),loc=u32(dir,p+42);
   check((flags&~0x80e)===0&&disk===0&&(method===0||method===8),'暗号化ZIPか、対応していない圧縮方式だ。');
   check(p+46+nl+xl+cl<=dir.length&&loc+30<=dirOffset&&size<=LIMIT&&compressed<=LIMIT);
   let name;try{name=dec.decode(dir.subarray(p+46,p+46+nl))}catch{throw new Error('ZIP内のファイル名を読み取れない。')}
   p+=46+nl+xl+cl;
   const directory=name.endsWith('/'),path=directory?name.slice(0,-1):name;
   check(safePath(path)&&!files.has(name),'ZIP内に正しくないファイル名か重複がある。');
   const lh=await read(file,loc,30);check(u32(lh,0)===0x04034b50&&u16(lh,6)===flags&&u16(lh,8)===method);
   const lnl=u16(lh,26),lxl=u16(lh,28),dataStart=loc+30+lnl+lxl,dataEnd=dataStart+compressed;
   check(dataStart<=dirOffset&&dataEnd<=dirOffset);let localName;try{localName=dec.decode(await read(file,loc+30,lnl))}catch{throw new Error('ZIP内のファイル名が破損している。')}
   check(name===localName,'ZIP内のファイル名が一致しない。');
   if(!(flags&8))check(u32(lh,14)===crc&&u32(lh,18)===compressed&&u32(lh,22)===size,'ZIPのファイル情報が一致しない。');
   if(method===0)check(compressed===size);
   if(directory)check(size===0);
   total+=size;check(total<=LIMIT,'ZIPの展開サイズが大きすぎる。');
   ranges.push([loc,dataEnd]);progress(i+1,count,name);
   let blob=file.slice(dataStart,dataEnd);if(method===8)blob=await inflate(blob,size);
   check(blob.size===size&&await checksum(blob)===crc,'ZIP内のファイルが破損している。');
   files.set(name,{blob,crc,size,directory})
  }
  check(p===dir.length);ranges.sort((a,b)=>a[0]-b[0]);for(let i=1;i<ranges.length;i++)check(ranges[i][0]>=ranges[i-1][1],'ZIP内のファイル位置が重複している。');
  return files
 }
 return {create,open,checksum};
})();
