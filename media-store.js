/* Local binary storage: plain ArrayBuffer chunks, separate from track metadata.
   Legacy Blob records are retained in their original stores for recovery. */
'use strict';
const NocturneMedia=(()=>{
 const CHUNK=1024*1024,VERSION=3,TRACKS='tracks2',COLLECTIONS='collections2',INFO='mediaInfo',PARTS='mediaParts',META='mediaMeta';
 const dbName=path=>'nocturne-library:'+path;
 const request=req=>new Promise((res,rej)=>{req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error||new Error('保存データを読み取れない。'))});
 function open(path){return new Promise((res,rej)=>{const r=indexedDB.open(dbName(path),VERSION);r.onupgradeneeded=()=>{const d=r.result;for(const n of ['tracks','collections',TRACKS,COLLECTIONS,INFO,META])if(!d.objectStoreNames.contains(n))d.createObjectStore(n,{keyPath:n===INFO||n===META?'key':'id'});if(!d.objectStoreNames.contains(PARTS))d.createObjectStore(PARTS,{keyPath:['key','index']})};r.onsuccess=()=>{const d=r.result;d.onversionchange=()=>d.close();res(d)};r.onerror=()=>rej(r.error);r.onblocked=()=>rej(new Error('Nocturneを開いている他のタブを閉じてから、もう一度開いてくれ。'))})}
 function write(db,names,fn){return new Promise((res,rej)=>{const tx=db.transaction(names,'readwrite');tx.oncomplete=()=>res();tx.onabort=()=>rej(tx.error||new Error('保存を中止した。'));tx.onerror=()=>{};try{fn(tx)}catch(e){tx.abort();rej(e)}})}
 const all=(db,name)=>request(db.transaction(name).objectStore(name).getAll());
 const get=(db,name,key)=>request(db.transaction(name).objectStore(name).get(key));
 const keys=(db,name)=>request(db.transaction(name).objectStore(name).getAllKeys());
 // Version 3 fences older writers. Browsers without cross-context Web Locks
 // retain unused bytes instead of risking removal during concurrent staging.
 function exclusive(db,fn){
  const locks=globalThis.navigator?.locks;
  return locks&&typeof locks.request==='function'?locks.request('nocturne-media:'+db.name,{mode:'exclusive'},()=>fn(true)):fn(false);
 }
 async function protectedKeys(db){
  const out=new Set();
  for(const records of await Promise.all([all(db,TRACKS),all(db,COLLECTIONS),all(db,'tracks'),all(db,'collections')]))
   for(const r of records)for(const f of ['audio','art']){const v=r[f];if(v?.kind==='nocturne-bytes-v1'&&typeof v.key==='string')out.add(v.key)}
  return out;
 }
 async function recover(db){
  return exclusive(db,async locked=>{
   if(!locked)return null;
   const live=await protectedKeys(db),ids=await keys(db,INFO),parts=await keys(db,PARTS),orphans=new Set();
   const validKey=k=>typeof k==='string'&&/^[a-zA-Z0-9-]{5,100}$/.test(k);
   const info=ids.filter(k=>validKey(k)&&!live.has(k));
   const chunks=parts.filter(k=>Array.isArray(k)&&k.length===2&&validKey(k[0])&&Number.isInteger(k[1])&&k[1]>=0&&!live.has(k[0]));
   for(const k of info)orphans.add(k);for(const k of chunks)orphans.add(k[0]);
   if(orphans.size)await write(db,[INFO,PARTS],tx=>{const i=tx.objectStore(INFO),p=tx.objectStore(PARTS);for(const k of info)i.delete(k);for(const k of chunks)p.delete(k)});
   return orphans.size;
  });
 }
 const isRef=x=>!!x&&x.kind==='nocturne-bytes-v1'&&typeof x.key==='string'&&Number.isSafeInteger(x.size)&&x.size>0&&typeof x.type==='string';
 function normalize(i,size){const n=Number(i);return Number.isNaN(n)?0:n<0?Math.max(0,size+Math.trunc(n)):Math.min(size,Math.trunc(n))}
 class Handle{
  constructor(db,ref){this.db=db;this.ref=ref;this.size=ref.size;this.type=ref.type;this.key=ref.key}
  slice(start=0,end=this.size,type=''){const a=normalize(start,this.size),b=Math.max(a,normalize(end,this.size));return {size:b-a,type,arrayBuffer:()=>readRange(this.db,this.ref,a,b)}}
  arrayBuffer(){return readRange(this.db,this.ref,0,this.size)}
 }
 async function readRange(db,ref,start,end){
  if(!isRef(ref)||start<0||end>ref.size||end<start)throw new Error('読み取り範囲が正しくない。');
  const out=new Uint8Array(end-start);
  for(let i=Math.floor(start/CHUNK);i*CHUNK<end;i++){
   const part=await get(db,PARTS,[ref.key,i]),expected=Math.min(CHUNK,ref.size-i*CHUNK);
   if(!part||!(part.bytes instanceof ArrayBuffer)||part.bytes.byteLength!==expected)throw new Error('音源かジャケットの実データが見つからない。');
   const a=Math.max(start,i*CHUNK),b=Math.min(end,(i+1)*CHUNK);out.set(new Uint8Array(part.bytes,a-i*CHUNK,b-a),a-start);
  }
  return out.buffer;
 }
 async function blob(x){
  if(!x)return null;
  if(x instanceof Blob)return x;
  if(!(x instanceof Handle))throw new Error('保存ファイルの形式が正しくない。');
  const parts=[];for(let i=0;i<x.size;i+=CHUNK)parts.push(await x.slice(i,Math.min(x.size,i+CHUNK)).arrayBuffer());return new Blob(parts,{type:x.type});
 }
 async function remove(db,ref){if(!isRef(ref))return;await write(db,[INFO,PARTS],tx=>{tx.objectStore(INFO).delete(ref.key);for(let i=0;i*CHUNK<ref.size;i++)tx.objectStore(PARTS).delete([ref.key,i])})}
 async function save(db,source){
  if(source instanceof Handle||isRef(source)){
   const ref=source instanceof Handle?source.ref:source,stored=await get(db,INFO,ref.key);
   if(!isRef(stored)||stored.size!==ref.size||stored.type!==ref.type)throw new Error('保存データが更新された。再読み込みしてから試してくれ。');
   return ref;
  }
  if(!source||typeof source.slice!=='function'||!Number.isSafeInteger(source.size)||source.size<=0)throw new Error('音源か画像を読み取れない。');
  const ref={kind:'nocturne-bytes-v1',key:crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2),size:source.size,type:source.type||'application/octet-stream'};
  try{
   for(let offset=0,index=0;offset<ref.size;offset+=CHUNK,index++){
    const end=Math.min(ref.size,offset+CHUNK),bytes=await source.slice(offset,end).arrayBuffer();if(bytes.byteLength!==end-offset)throw new Error('保存ファイルのサイズが一致しない。');
    await write(db,[PARTS],tx=>tx.objectStore(PARTS).put({key:ref.key,index,bytes}));
   }
   await write(db,[INFO],tx=>tx.objectStore(INFO).put(ref));return ref;
  }catch(e){await remove(db,ref).catch(()=>{});throw e}
 }
 function hydrate(db,r){const out={...r};for(const f of ['audio','art'])if(isRef(out[f]))out[f]=new Handle(db,out[f]);return out}
 async function persist(db,r,created,legacy=false){
  const out={...r};for(const f of ['audio','art'])if(Object.hasOwn(out,f)){
   const value=out[f];if(!value){out[f]=null;continue}
   try{const ref=await save(db,value);if(!(value instanceof Handle)&&!isRef(value))created.push(ref);out[f]=ref;delete out[f+'Unavailable'];if(f==='audio')out.fileSize=ref.size}
   catch(e){if(!legacy)throw e;out[f]=null;out[f+'Unavailable']=true;if(f==='audio')out.fileSize=value.size||out.fileSize||0}
  }
  return out
 }
 // Migration preserves the entire original database; it never clears or changes legacy stores.
 async function migrate(db,progress=()=>{}){return exclusive(db,()=>migrateInner(db,progress))}
 async function migrateInner(db,progress){
  if(await get(db,META,'migration-v2'))return;
  const existingT=new Set((await all(db,TRACKS)).map(t=>t.id)),existingC=new Set((await all(db,COLLECTIONS)).map(c=>c.id));
  for(const [old,target,existing] of [['tracks',TRACKS,existingT],['collections',COLLECTIONS,existingC]]){
   const records=await all(db,old);let n=0;for(const record of records){progress(++n,records.length);if(existing.has(record.id))continue;
    const created=[];let value;try{value=await persist(db,record,created,true);await write(db,[target],tx=>tx.objectStore(target).put(value))}
    catch(e){for(const ref of created)await remove(db,ref).catch(()=>{});throw e}
   }
  }
  await write(db,[META],tx=>tx.objectStore(META).put({key:'migration-v2',done:true}));
 }
 async function retryLegacy(db,progress=()=>{}){return exclusive(db,()=>retryLegacyInner(db,progress))}
 async function retryLegacyInner(db,progress){
  let restored=0;for(const [old,target] of [['tracks',TRACKS],['collections',COLLECTIONS]]){
   const records=await all(db,target),prior=new Map((await all(db,old)).map(r=>[r.id,r]));let n=0;
   for(const r of records){progress(++n,records.length);let changed=false;const created=[],v={...r};const original=prior.get(r.id);if(!original)continue;
    for(const f of ['audio','art'])if(v[f+'Unavailable']&&!v[f]&&original[f]){try{const ref=await save(db,original[f]);created.push(ref);v[f]=ref;delete v[f+'Unavailable'];changed=true;restored++}catch{}}
    if(changed)try{await write(db,[target],tx=>tx.objectStore(target).put(v))}catch(e){for(const ref of created)await remove(db,ref).catch(()=>{});throw e}
   }
  }return restored;
 }
 const rawName=name=>name==='tracks'?TRACKS:COLLECTIONS;
 async function list(db,name){return (await all(db,rawName(name))).map(r=>hydrate(db,r))}
 let chain=Promise.resolve();
 // Stage media first; only when all parts are durable, atomically update metadata.
 function mutate(db,fn){
  const task=()=>exclusive(db,async locked=>{
   const ops=[],created=[],prepared=[];let committed=false;const wrap=name=>({put:value=>ops.push({name,op:'put',value}),delete:id=>ops.push({name,op:'delete',id}),clear:()=>ops.push({name,op:'clear'})});
   fn(wrap(TRACKS),wrap(COLLECTIONS));
   try{for(const op of ops){if(op.op==='put')prepared.push({...op,value:await persist(db,op.value,created)});else prepared.push(op)}
    const oldRefs=new Map();const snapshots=await Promise.all([all(db,TRACKS),all(db,COLLECTIONS)]);for(const records of snapshots)for(const r of records)for(const f of ['audio','art'])if(isRef(r[f]))oldRefs.set(r[f].key,r[f]);
    await write(db,[TRACKS,COLLECTIONS],tx=>{for(const o of prepared){const s=tx.objectStore(o.name);if(o.op==='put')s.put(o.value);else if(o.op==='delete')s.delete(o.id);else s.clear()}});committed=true;
    // Only delete bytes formerly referenced by this library and no longer used.
    if(locked){const live=await protectedKeys(db);for(const ref of oldRefs.values())if(!live.has(ref.key))await remove(db,ref).catch(()=>{});}
   }catch(e){if(committed){console.warn('Unused media cleanup skipped',e);return}for(const ref of created)await remove(db,ref).catch(()=>{});throw e}
  });const result=chain.then(task);chain=result.catch(()=>{});return result;
 }
 function mediaURL(handle,base){
  if(!(handle instanceof Handle))return null;
  const controller=globalThis.navigator?.serviceWorker?.controller;
  if(!controller||!controller.scriptURL.includes('v=1.7.1'))return null;
  return new URL('__nocturne_media__/'+encodeURIComponent(handle.key),base).href;
 }
 async function serve(req,scope){
  const path=new URL(scope).pathname,prefix=path+'__nocturne_media__/',url=new URL(req.url),key=decodeURIComponent(url.pathname.slice(prefix.length));
  if(!/^[a-zA-Z0-9-]{5,100}$/.test(key))return new Response(null,{status:400});
  const db=await open(path);try{
   const ref=await get(db,INFO,key);if(!isRef(ref))return new Response(null,{status:404});
   let start=0,end=ref.size-1,status=200;const range=req.headers.get('range');
   if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+ref.size}});
    if(!m[1]){start=Math.max(0,ref.size-Number(m[2]));}else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=ref.size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+ref.size}});status=206;
   }
   const headers={'Content-Type':ref.type,'Accept-Ranges':'bytes','Content-Length':String(end-start+1),'Cache-Control':'no-store'};if(status===206)headers['Content-Range']='bytes '+start+'-'+end+'/'+ref.size;
   if(req.method==='HEAD')return new Response(null,{status,headers});
   // A Blob-backed response avoids holding an entire library in JS memory.
   const arrays=[];for(let offset=start;offset<=end;offset+=CHUNK)arrays.push(await readRange(db,ref,offset,Math.min(end+1,offset+CHUNK)));
   return new Response(new Blob(arrays,{type:ref.type}),{status,headers});
  }finally{db.close()}
 }
 return {open,all,get,write,migrate,retryLegacy,recover,list,mutate,blob,mediaURL,serve,Handle,TRACKS,COLLECTIONS,INFO,PARTS,META,isRef};
})();
