'use strict';
const $=id=>document.getElementById(id);
const icons={music:'<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="18" cy="16" rx="3" ry="2.5"/>',album:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M5.5 10a6.5 6.5 0 0 1 4-4.5"/>',list:'<path d="M4 5h16M4 11h16M4 17h10M17 17h3v5l-3-1.5z"/>',heart:'<path d="M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="m10 2 4 0 1 3 3 1 3-1 2 4-2 2v2l2 2-2 4-3-1-3 1-1 3h-4l-1-3-3-1-3 1-2-4 2-2v-2L1 9l2-4 3 1 3-1z"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',play:'<path d="m7 4 14 8-14 8z" fill="currentColor"/>',pause:'<path d="M8 5v14M16 5v14" stroke-width="3.4"/>',next:'<path d="m5 5 12 7-12 7z" fill="currentColor"/><path d="M20 5v14"/>',prev:'<path d="m19 5-12 7 12 7z" fill="currentColor"/><path d="M4 5v14"/>',shuffle:'<path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 3-2 5-5m3-5c1-1 2-2 4-2h3m-4-4 4 4-4 4"/>',repeat:'<path d="M4 8h14l-3-3m3 3-3 3M20 16H6l3-3m-3 3 3 3M4 8v4m16 4v-4"/>',more:'<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>'};
function svg(name){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[name]||icons.music)+'</svg>'}
const labels={tracks:['LIBRARY','楽曲','music'],albums:['ALBUMS','アルバム','album'],playlists:['PLAYLISTS','プレイリスト','list'],favorites:['FAVOURITES','お気に入り','heart']};
const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function node(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function button(text,fn,cls='outline'){const e=node('button',cls,text);e.type='button';e.onclick=fn;return e}
function iconBtn(name,label,fn,on=false){const e=button('',fn,'icon'+(on?' on':''));e.innerHTML=svg(name);e.setAttribute('aria-label',label);return e}
function fmt(sec){if(!Number.isFinite(sec)||sec<0)return '—';const t=Math.floor(sec);return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')}
function bytes(n){return n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':Math.round(n/1024)+' KB'}
let toastTimer,blockSheetCancel=false;function toast(text){const target=$('sheet').open?$('sheet'):$('player').open?$('player'):document.body;target.append($('toast'));$('toast').textContent=text;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),4200)}
function error(e){console.error(e);const msg=e?.name==='QuotaExceededError'?'端末の空き容量が足りない。不要なファイルを整理してから、もう一度試してくれ。':e?.message||'処理を完了できなかった。もう一度試してくれ。';toast(msg)}
let db,tracks=[],collections=[],tab='tracks',detail=null,selectionMode=false,selectedTrackIds=new Set(),pendingDeleteIds=null,queue=[],qPos=-1,currentId=null,audioURL=null,repeatMode=0,shuffled=false,artCache=new Map(),busy=false;
const audio=$('audio');
const dbPath=new URL('./',location.href).pathname;
function openDB(){return NocturneMedia.open(dbPath)}
function getAll(store){return NocturneMedia.list(db,store)}
function txWrite(fn){return NocturneMedia.mutate(db,fn)}
let userProfile=null,profileFirst=false,profileSaving=false;
const possessive=()=>userProfile?.name?userProfile.name+'の':'自分の';
const byName=()=>userProfile?.name?userProfile.name+'が':'手動で';
function profileGreeting(text){return userProfile?.name?userProfile.name+'、'+text:text}
async function loadProfile(){const p=await NocturneMedia.get(db,NocturneMedia.META,'profile-v1');userProfile=p&&typeof p.name==='string'?p:null}
function showProfile(first=false){const d=$('profileDialog');if(d.open)return;profileFirst=first;$('profileTitle').textContent=first?'何と呼べばいい？':'呼び名を変えるか？';$('profileIntro').textContent=first?'名前を教えてくれ。これからはその名で呼ぶ。本名である必要はない、呼ばれたい名前でいい。':'呼ばれたい名前を入れてくれ。俺はその名で呼ぶ。';$('profileName').value=userProfile?.name||'';$('profileSave').textContent=first?'登録する':'変更を保存';$('profileSkip').textContent='名前なしで使う';$('profileError').hidden=true;$('profileCancel').hidden=first;d.showModal()}
function profileError(message){$('profileError').textContent=message;$('profileError').hidden=false}
async function commitProfile(skip=false){
 if(profileSaving)return;const name=skip?'':$('profileName').value.trim().normalize('NFC');
 if(!skip&&(!name||Array.from(name).length>24||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name))){profileError('1〜24文字の呼び名を入れてくれ。');return}
 profileSaving=true;$('profileSave').disabled=true;$('profileSkip').disabled=true;$('profileCancel').disabled=true;
 const p={key:'profile-v1',name};
 try{await NocturneMedia.write(db,[NocturneMedia.META],tx=>tx.objectStore(NocturneMedia.META).put(p));userProfile=p;$('profileDialog').close();render();if($('sheet').open&&$('sheetTitle').textContent==='Nocturne の設定')settings();toast(profileGreeting(name?'了解した。これからはその名で呼ぶ。':'了解した。名前は使わない。'))}
 catch{profileError('呼び名を保存できなかった。もう一度試してくれ。')}
 finally{profileSaving=false;$('profileSave').disabled=false;$('profileSkip').disabled=false;$('profileCancel').disabled=false}
}

async function reload(){[tracks,collections]=await Promise.all([getAll('tracks'),getAll('collections')]);const valid=new Set([...tracks.filter(x=>x.art).map(x=>'track-'+x.id),...collections.filter(x=>x.art).map(x=>'col-'+x.id)]);for(const [k,v] of artCache)if(!valid.has(k)){if(v.url)URL.revokeObjectURL(v.url);artCache.delete(k)}render();updatePlayer()}
function track(id){return tracks.find(t=>t.id===id)}
function collection(id){return collections.find(c=>c.id===id)}
const artIdentity=b=>b instanceof NocturneMedia.Handle?b.key:b;
function coverURL(blob,key){if(!blob)return null;const entry=artCache.get(key);if(entry?.identity===artIdentity(blob))return entry.url||null;return null}
function loadCover(blob,key){
 const identity=artIdentity(blob),existing=artCache.get(key);if(existing?.identity===identity)return existing.promise;
 if(existing?.url)URL.revokeObjectURL(existing.url);
 const entry={identity,url:null,promise:null};artCache.set(key,entry);
 entry.promise=NocturneMedia.blob(blob).then(b=>{
  if(artCache.get(key)!==entry)return null;entry.url=URL.createObjectURL(b);return entry.url;
 }).catch(()=>null);return entry.promise;
}
function artFor(t){if(!t)return null;if(t.art)return [t.art,'track-'+t.id];const c=collections.find(c=>c.kind==='albums'&&c.ids.includes(t.id)&&c.art);return c?[c.art,'col-'+c.id]:null}
function paintCover(el,t,c){const a=c?(c.art?[c.art,'col-'+c.id]:artFor(track(c.ids[0]))):artFor(t),icon=c?labels[c.kind][2]:'music';
 if(!a){el._artIdentity=null;el.replaceChildren();el.innerHTML=svg(icon);return}
 const [blob,key]=a,identity=artIdentity(blob);if(el._artIdentity===identity&&el.firstElementChild?.tagName==='IMG')return;
 el._artIdentity=identity;el.innerHTML=svg(icon);
 const paint=src=>{if(!src||el._artIdentity!==identity)return;const img=node('img');img.alt='';img.onerror=()=>{if(el._artIdentity===identity){el._artIdentity=null;el.innerHTML=svg(icon);const entry=artCache.get(key);if(entry?.url===src){URL.revokeObjectURL(src);artCache.delete(key)}}};img.src=src;el.replaceChildren(img);if(el.id==='playerArt'&&track(currentId)&&artFor(track(currentId))?.[1]===key)mediaMetadata()};
 const cached=coverURL(blob,key);if(cached)paint(cached);else loadCover(blob,key).then(paint);
}
function artwork(t){const a=artFor(t);return (a&&coverURL(...a))||new URL('icon-512.png?v=1.7.1-1',location.href).href}
async function saveTrack(t){await txWrite(s=>s.put(t));await reload()}
async function saveCollection(c){await txWrite((s,k)=>k.put(c));await reload()}
function sortTracks(list){const sort=$('sort').value;return [...list].sort((a,b)=>sort==='title'?a.title.localeCompare(b.title,'ja'):sort==='artist'?(a.artist||'').localeCompare(b.artist||'','ja')||a.title.localeCompare(b.title,'ja'):(b.added||0)-(a.added||0))}
function currentViewTracks(){const q=$('search').value.trim().toLowerCase();let list=detail?collection(detail)?.ids.map(track).filter(Boolean)||[]:sortTracks(tracks.filter(t=>tab!=='favorites'||t.favorite));return list.filter(t=>(t.title+' '+(t.artist||'')).toLowerCase().includes(q))}
function empty(icon,title,desc,label,fn){const e=node('div','empty'),i=node('span','empty-icon');i.innerHTML=svg(icon);e.append(i,node('h3',null,title),node('p',null,desc));if(fn)e.append(button(label,fn,'gold'));return e}
function setTab(which){selectionMode=false;selectedTrackIds.clear();pendingDeleteIds=null;tab=which;detail=null;$('search').value='';render();window.scrollTo({top:0,behavior:'instant'})}
function setDetail(id){selectionMode=false;selectedTrackIds.clear();pendingDeleteIds=null;detail=id;$('search').value='';render();$('heading').scrollIntoView({block:'nearest'})}
function render(){
 const c=detail&&collection(detail);if(detail&&!c)detail=null;
 const info=labels[tab];$('heading').textContent=c?c.name:info[1];$('eyebrow').textContent=c?(c.kind==='albums'?'ALBUM':'PLAYLIST'):info[0];$('newButton').textContent=c?'編集':tab==='albums'||tab==='playlists'?'＋ 新規':'＋ 楽曲';$('newButton').onclick=()=>c?editCollection(c):tab==='albums'||tab==='playlists'?editCollection(null,tab):$('audioInput').click();const canSelect=!c&&tab==='tracks'&&tracks.length>0;if(!canSelect){selectionMode=false;selectedTrackIds.clear();pendingDeleteIds=null}$('selectButton').hidden=!canSelect;$('selectButton').textContent=selectionMode?'完了':'選択';$('selectButton').onclick=toggleSelection;$('newButton').hidden=selectionMode;$('selectionBar').hidden=true;$('search').placeholder=c||tab==='tracks'||tab==='favorites'?'曲名・アーティストを検索':'名前を検索';$('sort').hidden=!!c||tab==='albums'||tab==='playlists';document.querySelectorAll('nav [data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 const host=$('content');host.replaceChildren();const actions=$('collectionActions');actions.replaceChildren();actions.hidden=!c;
 if(c){actions.append(button('一覧に戻る',()=>setTab(c.kind)),button('すべて再生',()=>playList(currentViewTracks())),button('編集・曲順',()=>editCollection(c)));if(c.kind==='playlists')actions.append(button('共有ファイル',()=>sharePlaylist(c)));else if(c.kind==='albums')actions.append(button('ZIPを書き出す',()=>exportAlbumZip(c)));if(c.art||c.artist){const d=node('div','muted',c.artist||'');d.style.width='100%';actions.append(d)}}
 if(!c&&(tab==='albums'||tab==='playlists')){
  const q=$('search').value.trim().toLowerCase(),list=collections.filter(x=>x.kind===tab&&((x.name+' '+(x.artist||'')).toLowerCase().includes(q))).sort((a,b)=>b.added-a.added);
  $('count').textContent=list.length+' 件';if(tab==='playlists'){actions.hidden=false;actions.append(button('共有ファイルを取り込む',()=>$('restoreInput').click()))}else if(tab==='albums'){actions.hidden=false;actions.append(button('アルバムZIPを取り込む',()=>$('albumZipInput').click()))}
  if(!list.length){if(selectionMode){host.append(empty(info[2],'表示する曲がない','検索条件を変えてみろ。',null,null));return}host.append(empty(info[2],q?'見つからない':info[1]+'はまだない',q?'検索条件を変えてみろ。':'好きな曲をまとめておけ。曲順もジャケットも、'+(userProfile?.name?possessive()+'好きに':'好きに')+'決めていい。',q?'':'作成する',q?null:()=>editCollection(null,tab)));return}
  const grid=node('div','collection-grid');for(const k of list){const b=button('',()=>setDetail(k.id),'collection-card'),a=node('span','cover');paintCover(a,null,k);b.append(a,node('strong',null,k.name),node('small',null,(k.artist?k.artist+' · ':'')+k.ids.length+' 曲'));grid.append(b)}host.append(grid);return
 }
 const list=currentViewTracks();$('count').textContent=list.length+' 曲'+ (c?' · '+fmt(list.reduce((n,t)=>n+(t.duration||0),0)):'');
 if(selectionMode&&!c&&tab==='tracks')renderSelectionToolbar(list);
 if(!list.length){if(selectionMode){host.append(empty(info[2],'表示する曲がない','検索条件を変えてみろ。',null,null));return}host.append(empty(info[2],$('search').value?'見つからない':c?'まだ曲がない':tab==='favorites'?'お気に入りはまだない':'ライブラリはまだ空だ',c?'編集画面から曲を選べ。':tab==='favorites'?'気に入った曲にはハートを付けておけ。ここからいつでも聴ける。':'好きな曲を入れてくれ。ここが'+possessive()+'音楽を置く場所だ。',c?'曲を選択':tab==='favorites'?'楽曲へ':'ファイルを選択',c?()=>editCollection(c):tab==='favorites'?()=>setTab('tracks'):()=>$('audioInput').click()));return}
 if(!c&&!selectionMode){const row=node('div','collection-actions');row.append(button('すべて再生',()=>playList(list)),button('シャッフル再生',()=>playList(list,true)));host.append(row)}
 for(const t of list){if(selectionMode&&!c&&tab==='tracks'){host.append(selectionRow(t));continue}const r=node('div','track'+(t.id===currentId?' current':''));const b=button('',()=>t.audio?playList(list,false,t.id):editTrack(t),'track-main');const a=node('span','cover');paintCover(a,t);const txt=node('span');txt.append(node('strong',null,t.title),node('small',null,(t.artist||'アーティスト未設定')+(!t.audio?(t.audioUnavailable?' · 音源要復旧':' · 音源未登録'):(t.artUnavailable?' · 画像要復旧':''))));b.append(a,txt);r.append(b,node('span','time',fmt(t.duration)),iconBtn('heart',t.favorite?'お気に入りを解除':'お気に入りに追加',()=>toggleFavorite(t.id),t.favorite),iconBtn('more','曲のメニュー',()=>trackMenu(t)));host.append(r)}
}
function setSheet(title){$('sheetTitle').textContent=title;$('sheetBody').replaceChildren();if(!$('sheet').open)$('sheet').showModal();return $('sheetBody')}
function closeSheet(){$('sheet').close()}
function confirmAction(message,{title='確認',accept='実行',danger=true}={}){
 const d=$('confirmDialog');if(d.open)return Promise.resolve(false);const yes=$('confirmAccept'),no=$('confirmCancel');
 $('confirmTitle').textContent=title;$('confirmMessage').textContent=message;yes.textContent=accept;yes.className=danger?'outline danger':'gold';
 return new Promise(resolve=>{
  let accepted=false;
  const finish=()=>{yes.onclick=null;no.onclick=null;d.removeEventListener('cancel',cancel);resolve(accepted)};
  const cancel=e=>{e.preventDefault();accepted=false;d.close()};
  d.addEventListener('close',finish,{once:true});d.addEventListener('cancel',cancel);
  yes.onclick=()=>{accepted=true;d.close()};no.onclick=()=>{accepted=false;d.close()};
  try{d.showModal();no.focus({preventScroll:true})}catch(e){d.removeEventListener('close',finish);d.removeEventListener('cancel',cancel);yes.onclick=null;no.onclick=null;error(e);resolve(false)}
 });
}
function lockProgressSheet(title,text){const h=setSheet(title),status=node('p','hint',text);h.append(status);blockSheetCancel=true;$('sheet').querySelector('.close').disabled=true;return status}
function unlockProgressSheet(){blockSheetCancel=false;$('sheet').querySelector('.close').disabled=false;closeSheet()}
function field(form,label,name,value='',kind='text',accept){const w=node('div','field'),id='f'+uid(),l=node('label',null,label);l.htmlFor=id;const inp=node(kind==='textarea'?'textarea':'input');inp.id=id;inp.name=name;if(kind!=='textarea')inp.type=kind;if(kind!=='file')inp.value=value;else if(accept)inp.accept=accept;w.append(l,inp);form.append(w);return inp}
function formFor(){const f=node('form');f.onsubmit=e=>e.preventDefault();return f}
function validAudio(file){return !!file&&file.size>0&&(file.type.startsWith('audio/')||/\.(mp3|m4a|aac|wav|flac|ogg|opus|aiff|aif|mp4)$/i.test(file.name))}
function audioBlob(file){const ext=file.name.split('.').pop().toLowerCase();const type=file.type.startsWith('audio/')?file.type:({mp3:'audio/mpeg',m4a:'audio/mp4',mp4:'audio/mp4',aac:'audio/aac',wav:'audio/wav',flac:'audio/flac',ogg:'audio/ogg',opus:'audio/ogg',aiff:'audio/aiff',aif:'audio/aiff'}[ext]||'audio/mpeg');return file.slice(0,file.size,type)}
async function durationOf(blob){return new Promise(resolve=>{const a=new Audio(),u=URL.createObjectURL(blob);let done=false;function finish(v){if(done)return;done=true;clearTimeout(timer);a.removeAttribute('src');a.load();URL.revokeObjectURL(u);resolve(v)}const timer=setTimeout(()=>finish(null),3500);a.preload='metadata';a.onloadedmetadata=()=>finish(Number.isFinite(a.duration)?a.duration:null);a.onerror=()=>finish(null);a.src=u})}
async function imageBlob(file){if(!file||!file.type.startsWith('image/')||file.type==='image/svg+xml')throw new Error('JPEG、PNG、WebPなどの画像を選んでくれ。');const u=URL.createObjectURL(file);try{const im=new Image();im.src=u;await im.decode();const ratio=Math.min(1,1000/Math.max(im.naturalWidth,im.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(im.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(im.naturalHeight*ratio));canvas.getContext('2d').drawImage(im,0,0,canvas.width,canvas.height);return await new Promise((res,rej)=>canvas.toBlob(b=>b?res(b):rej(new Error('画像を保存できなかった。別の画像で試してくれ。')),'image/jpeg',.87))}finally{URL.revokeObjectURL(u)}}
const stripExtension=name=>String(name||'').replace(/\.[^.]+$/,'');
const metaString=value=>typeof value==='string'?value.replace(/\0/g,'').trim().slice(0,5000):'';
const tagNumber=value=>{const n=parseInt(value,10);return Number.isSafeInteger(n)&&n>0&&n<100000?n:null};
async function getTagData(blob){try{return await readAudioTags(blob)||{}}catch(e){console.warn('Audio tag read skipped',e);return {}}}
async function mergeTags(t,tags){
 const v={...t},title=metaString(tags.title),artist=metaString(tags.artist),album=metaString(tags.album),albumArtist=metaString(tags.albumArtist);
 if(title&&(!v.title||v.manualTitle===false&&v.title===stripExtension(v.filename)))v.title=title;
 if(artist&&!v.artist)v.artist=artist;
 if(album&&!v.album)v.album=album;
 if(albumArtist&&!v.albumArtist)v.albumArtist=albumArtist;
 if(!v.trackNumber&&tagNumber(tags.trackNumber))v.trackNumber=tagNumber(tags.trackNumber);
 if(!v.discNumber&&tagNumber(tags.discNumber))v.discNumber=tagNumber(tags.discNumber);
 if(!v.lyrics&&typeof tags.lyrics==='string'&&tags.lyrics.trim())v.lyrics=tags.lyrics.slice(0,5000000);
 if(!v.art&&(v.manualArt===false||v.artUnavailable)&&tags.art instanceof Blob){try{v.art=await imageBlob(tags.art)}catch(e){console.warn('Embedded artwork skipped',e)}}
 return v;
}
const albumKey=(name,artist)=>String(name||'').trim().normalize('NFC').toLocaleLowerCase()+'\n'+String(artist||'').trim().normalize('NFC').toLocaleLowerCase();
function albumForTag(t,all,cols){
 if(!t.album||cols.some(c=>c.kind==='albums'&&c.ids.includes(t.id)))return null;
 const artist=t.albumArtist||t.artist||'',key=albumKey(t.album,artist);
 let c=cols.find(c=>c.kind==='albums'&&albumKey(c.name,c.artist)===key);
 c=c?{...c,ids:[...c.ids,t.id],art:c.art||t.art||null}:{id:uid(),kind:'albums',name:t.album,artist,art:t.art||null,ids:[t.id],added:Date.now(),autoOrder:true};
 if(c.autoOrder){const get=id=>all.find(x=>x.id===id);c.ids.sort((a,b)=>{const x=get(a),y=get(b);return (x?.discNumber||1)-(y?.discNumber||1)||(x?.trackNumber||999999)-(y?.trackNumber||999999)||(x?.added||0)-(y?.added||0)})}
 return c;
}
function replaceLocal(list,value){const i=list.findIndex(x=>x.id===value.id);if(i<0)list.push(value);else list[i]=value}
const lyricStem=name=>stripExtension(name).trim().normalize('NFC').toLocaleLowerCase();
async function importAudio(files){
 if(busy)return;busy=true;let n=0,bad=0,tagged=0,lyricCount=0,firstError=null;
 const audioFiles=files.filter(validAudio),lyricFiles=files.filter(f=>/\.(lrc|txt)$/i.test(f.name)&&!validAudio(f)),usedLyrics=new Set(),all=[...tracks],cols=[...collections];
 bad=files.length-audioFiles.length-lyricFiles.length;const status=lockProgressSheet('楽曲を取り込み中','俺が音源とタグを確認しておく。少し待ってくれ。');
 try{
  for(const file of audioFiles){status.textContent=(n+1)+' / '+audioFiles.length+' 曲・'+file.name;const blob=audioBlob(file),tags=await getTagData(blob);let t={id:uid(),title:stripExtension(file.name),artist:'',lyrics:'',favorite:false,filename:file.name,added:Date.now()+n,audio:blob,art:null,manualTitle:false,manualArt:false,duration:await durationOf(blob)};
   const damaged=all.filter(x=>(x.audioUnavailable||x.artUnavailable)&&x.filename===file.name&&(!x.fileSize||x.fileSize===file.size));
   const restoring=damaged.length===1?damaged[0]:null;
   if(restoring)t={...restoring,audio:restoring.audio||blob,duration:restoring.duration??t.duration,fileSize:file.size,filename:file.name};
   t=await mergeTags(t,tags);if(Object.keys(tags).some(k=>tags[k]))tagged++;
   const pairs=lyricFiles.filter(f=>lyricStem(f.name)===lyricStem(file.name));if(pairs.length===1&&!t.lyrics){try{t.lyrics=await readLyricsFile(pairs[0]);usedLyrics.add(pairs[0]);lyricCount++}catch{bad++}}
   const candidates=[...all.filter(x=>x.id!==t.id),t],c=albumForTag(t,candidates,cols);await txWrite((s,k)=>{s.put(t);if(c)k.put(c)});replaceLocal(all,t);if(c)replaceLocal(cols,c);n++;
  }
  // A separately selected same-name lyric file can fill an existing song.
  for(const f of lyricFiles.filter(f=>!usedLyrics.has(f))){const matches=all.filter(t=>lyricStem(t.filename)===lyricStem(f.name));if(matches.length===1&&!matches[0].lyrics){try{const t={...matches[0],lyrics:await readLyricsFile(f)};await txWrite(s=>s.put(t));replaceLocal(all,t);lyricCount++}catch{bad++}}else bad++}
 }catch(e){firstError=e}finally{busy=false;await reload();unlockProgressSheet();setTab('tracks');toast(n+' 曲を追加'+(tagged?'・タグ '+tagged+' 曲':'')+(lyricCount?'・歌詞 '+lyricCount+' 件':'')+(bad?'・未取込 '+bad+' 件':'')+(firstError?'・'+(firstError.name==='QuotaExceededError'?'容量不足':firstError.message):''));requestPersistence()}
}
async function rescanTags(){
 if(busy)return;busy=true;const status=lockProgressSheet('タグを読み取り中','音源の情報を確認している。'+byName()+'入力した内容は上書きしない。');
 let done=0,found=0,scanError=null;const all=[...tracks],cols=[...collections];
 try{for(const original of [...tracks]){if(!original.audio)continue;status.textContent='タグ確認中 '+(++done)+' / '+tracks.filter(t=>t.audio).length;const tags=await getTagData(original.audio);const t=await mergeTags(original,tags);const changed=['title','artist','album','albumArtist','trackNumber','discNumber','lyrics','art'].some(k=>t[k]!==original[k]);replaceLocal(all,t);const c=albumForTag(t,all,cols);if(changed||c){await txWrite((s,k)=>{if(changed)s.put(t);if(c)k.put(c)});if(c)replaceLocal(cols,c);found++}}await reload()}catch(e){scanError=e;await reload()}finally{busy=false;unlockProgressSheet();if(scanError)error(scanError);else toast(found+' 曲のタグ情報を補った。')}
}
async function toggleFavorite(id){const t=track(id);if(!t)return;try{await saveTrack({...t,favorite:!t.favorite})}catch(e){error(e)}}
function toggleSelection(){
 if(busy)return;selectionMode=!selectionMode;selectedTrackIds.clear();pendingDeleteIds=null;render();
}
function selectionRow(t){
 const checked=selectedTrackIds.has(t.id),row=node('div','track selectable'+(checked?' selected':''));
 const check=node('input','track-check');check.type='checkbox';check.checked=checked;check.setAttribute('aria-label',t.title+' を選択');
 const label=node('label','track-main');const a=node('span','cover');paintCover(a,t);const txt=node('span');txt.append(node('strong',null,t.title),node('small',null,(t.artist||'アーティスト未設定')+(!t.audio?(t.audioUnavailable?' · 音源要復旧':' · 音源未登録'):(t.artUnavailable?' · 画像要復旧':''))));label.append(a,txt);
 const id='select-'+t.id;check.id=id;label.htmlFor=id;
 check.disabled=busy;check.onchange=()=>{pendingDeleteIds=null;if(check.checked)selectedTrackIds.add(t.id);else selectedTrackIds.delete(t.id);row.classList.toggle('selected',check.checked);renderSelectionToolbar(currentViewTracks())};
 row.append(check,label,node('span','time',fmt(t.duration)));return row;
}
function renderSelectionToolbar(visible){
 $('selectionBar').hidden=false;
 const shown=visible.filter(t=>selectedTrackIds.has(t.id)).length,hidden=selectedTrackIds.size-shown;
 $('selectionSummary').textContent=selectedTrackIds.size+' 曲を選択中'+(hidden?'（表示外 '+hidden+' 曲を含む）':'');
 const all=visible.length>0&&visible.every(t=>selectedTrackIds.has(t.id));
 $('selectVisible').textContent=all?'表示中を解除':'表示中をすべて選択';
 $('selectVisible').disabled=!visible.length||busy;$('clearSelection').disabled=!selectedTrackIds.size||busy;
 $('bulkRequest').textContent='削除 '+selectedTrackIds.size+' 曲';$('bulkRequest').disabled=!selectedTrackIds.size||busy;
 if(pendingDeleteIds&&(!pendingDeleteIds.length||!pendingDeleteIds.every(id=>selectedTrackIds.has(id)&&track(id))||pendingDeleteIds.length!==selectedTrackIds.size))pendingDeleteIds=null;
 const pending=pendingDeleteIds!==null;$('bulkConfirm').hidden=!pending;$('bulkRequest').setAttribute('aria-expanded',String(pending));
 if(pending){const names=pendingDeleteIds.slice(0,3).map(id=>'「'+track(id).title+'」').join('、')+(pendingDeleteIds.length>3?' ほか':'');const n=pendingDeleteIds.length;
 const visibleSet=new Set(visible.map(t=>t.id)),outside=pendingDeleteIds.filter(id=>!visibleSet.has(id)).length;
 $('bulkMessage').textContent=names+' の計 '+n+' 曲'+(outside?'（表示外 '+outside+' 曲を含む）':'')+'。\nアルバムとプレイリストからも外れる。端末の元ファイルは残しておく。';
 $('bulkExecute').textContent=busy?'削除中…':n+' 曲を削除する';$('bulkExecute').disabled=busy;$('bulkCancel').disabled=busy}
}
function requestBulkDelete(){
 if(busy||!selectionMode||!selectedTrackIds.size)return;
 pendingDeleteIds=[...selectedTrackIds].filter(id=>track(id));if(!pendingDeleteIds.length){pendingDeleteIds=null;return}
 renderSelectionToolbar(currentViewTracks());
}
function cancelBulkDelete(){if(busy)return;pendingDeleteIds=null;renderSelectionToolbar(currentViewTracks())}
function selectVisibleTracks(){if(busy)return;pendingDeleteIds=null;const visible=currentViewTracks();const all=visible.length&&visible.every(t=>selectedTrackIds.has(t.id));for(const t of visible){if(all)selectedTrackIds.delete(t.id);else selectedTrackIds.add(t.id)}render()}
function clearSelectedTracks(){if(busy)return;pendingDeleteIds=null;selectedTrackIds.clear();render()}
async function deleteTracks(ids){
 const set=new Set(ids);if(!set.size)return;
 // A single transaction changes both stores using their live records. A failed transaction changes neither.
 const liveCols=await getAll('collections');await txWrite((s,k)=>{for(const id of set)s.delete(id);for(const c of liveCols)if(c.ids.some(id=>set.has(id)))k.put({...c,ids:c.ids.filter(id=>!set.has(id))})});
 if(set.has(currentId))stopPlayer();else{
  const old=queue;const before=old.slice(0,Math.max(0,qPos)).filter(id=>!set.has(id)).length;
  queue=old.filter(id=>!set.has(id));originalQueue=originalQueue.filter(id=>!set.has(id));
  qPos=qPos>=0&&queue[before]===currentId?before:queue.indexOf(currentId);
 }
 for(const id of set)selectedTrackIds.delete(id);await reload();
}
async function bulkDelete(){
 if(busy||!selectionMode||!pendingDeleteIds?.length)return;
 const ids=[...pendingDeleteIds];
 if(ids.length!==selectedTrackIds.size||!ids.every(id=>selectedTrackIds.has(id)&&track(id))){cancelBulkDelete();toast('選択内容が変わった。もう一度確認してくれ。');return}
 busy=true;render();
 try{await deleteTracks(ids);selectionMode=false;selectedTrackIds.clear();pendingDeleteIds=null;render();toast(ids.length+' 曲を削除した。')}
 catch(e){error(e)}
 finally{busy=false;if(selectionMode)render()}
}
function trackMenu(t){const h=setSheet(t.title);const desc=node('p','muted',(t.artist||'アーティスト未設定')+' · '+(t.audio?bytes(t.audio.size):'音源未登録'));h.append(desc);const a=node('div','actions');a.append(button('楽曲情報を編集',()=>editTrack(t)),button('プレイリスト・アルバムへ',()=>addToCollections(t)),button('キューの最後に追加',()=>{if(!t.audio){toast('音源を登録してくれ。');return}if(!currentId){playList([t]);closeSheet();return}queue.push(t.id);originalQueue.push(t.id);toast('再生キューに加えた。');closeSheet()}));h.append(a);const del=button('ライブラリから削除',async()=>{if(!await confirmAction('「'+t.title+'」を削除するか？ アルバムとプレイリストからも外れる。端末の元ファイルは消さない。',{title:'楽曲を削除',accept:'削除'}))return;try{await deleteTracks([t.id]);closeSheet();toast('削除した。')}catch(e){error(e)}},'outline danger');h.append(del)}
function editTrack(t){const h=setSheet('楽曲情報を編集'),f=formFor();const title=field(f,'曲名','title',t.title),artist=field(f,'アーティスト','artist',t.artist),lyrics=field(f,'歌詞・メモ','lyrics',t.lyrics,'textarea'),lyricsFile=field(f,'歌詞ファイル（LRC / TXT）','lyricsFile','','file','.lrc,.txt,text/plain'),art=field(f,'ジャケット画像','art','','file','image/*'),replace=field(f,t.audio?'音源を差し替え（任意）':t.audioUnavailable?'音源を再登録（元の曲情報を維持）':'音源を登録','audio','','file','audio/*,.mp3,.m4a,.wav,.flac,.aac,.ogg,.opus');let titleTouched=false;title.addEventListener('input',()=>{titleTouched=true});lyrics.placeholder='歌詞を入力';lyricsFile.onchange=async()=>{try{if(lyricsFile.files[0])lyrics.value=await readLyricsFile(lyricsFile.files[0])}catch(e){error(e)}};const removeArt=node('label','list-option');const chk=node('input');chk.type='checkbox';removeArt.append(chk,node('span',null,'ジャケットを削除'));if(t.art)f.append(removeArt);if(t.album)f.append(node('p','hint','音源タグ：'+t.album+(t.trackNumber?' · Track '+t.trackNumber:'')+(t.discNumber?' · Disc '+t.discNumber:'')));const a=node('div','actions');const save=button('保存',async()=>{if(!title.value.trim()){toast('曲名を入れてくれ。');return}save.disabled=true;try{const v={...track(t.id),title:title.value.trim(),artist:artist.value.trim(),lyrics:lyrics.value,art:chk.checked?null:t.art};if(titleTouched||v.title!==t.title)v.manualTitle=true;if(chk.checked||art.files[0]){v.manualArt=true;delete v.artUnavailable;}if(lyricsFile.files[0]&&lyrics.value===t.lyrics)v.lyrics=await readLyricsFile(lyricsFile.files[0]);if(art.files[0])v.art=await imageBlob(art.files[0]);if(replace.files[0]){if(!validAudio(replace.files[0]))throw new Error('対応する形式の音源を選んでくれ。');v.audio=audioBlob(replace.files[0]);v.filename=replace.files[0].name;v.duration=await durationOf(v.audio);const newTags=await getTagData(v.audio),merged=await mergeTags(v,newTags);Object.assign(v,merged);if(currentId===t.id)stopPlayer()}await saveTrack(v);closeSheet();toast('保存した。')}catch(e){error(e)}finally{save.disabled=false}},'gold');a.append(save,button('キャンセル',closeSheet));f.append(a);h.append(f)}
function addToCollections(t){const h=setSheet('コレクションに追加');if(!collections.length)h.append(node('p','hint','まだアルバムもプレイリストもない。必要なら新しく作っておけ。'));const checks=[];for(const c of collections){const row=node('label','list-option'),k=node('input');k.type='checkbox';k.checked=c.ids.includes(t.id);checks.push([c,k]);row.append(k,node('span','label-text',c.name+' · '+labels[c.kind][1]));h.append(row)}const a=node('div','actions');a.append(button('新規アルバム',()=>editCollection(null,'albums',[t.id])),button('新規プレイリスト',()=>editCollection(null,'playlists',[t.id])));if(checks.length)a.append(button('保存',async()=>{try{await txWrite((s,k)=>{for(const [c,ck] of checks){const has=c.ids.includes(t.id);if(ck.checked!==has)k.put({...c,ids:ck.checked?[...c.ids,t.id]:c.ids.filter(x=>x!==t.id)})}});await reload();closeSheet();toast('保存した。')}catch(e){error(e)}},'gold'));h.append(a)}
function editCollection(c,kind=c?.kind||'albums',initial=[]){const h=setSheet((c?'編集':'新規')+'・'+labels[kind][1]),f=formFor();const title=field(f,'名前','name',c?.name||''),artist=kind==='albums'?field(f,'アーティスト','artist',c?.artist||''):null,art=field(f,'ジャケット画像','cover','','file','image/*');const rm=node('label','list-option'),clear=node('input');clear.type='checkbox';rm.append(clear,node('span',null,'ジャケットを削除'));if(c?.art)f.append(rm);let ids=[...(c?.ids||initial)].filter(id=>track(id));f.append(node('h3',null,'収録曲・曲順'),node('p','hint','曲を追加して、上／下のボタンで順番を決めろ。'));const selected=node('div'),options=node('div'),filter=node('input');filter.type='search';filter.placeholder='追加する曲を検索';filter.style.cssText='width:100%;border:1px solid #3d5863;border-radius:9px;background:#0e1c28;color:inherit;padding:10px;margin:12px 0';f.append(selected,filter,options);function draw(){selected.replaceChildren();options.replaceChildren();if(!ids.length)selected.append(node('p','hint','まだ曲が選ばれていない。'));ids.forEach((id,i)=>{const row=node('div','list-option');row.append(node('span','label-text',(i+1)+'. '+track(id)?.title));const u=button('上',()=>{[ids[i-1],ids[i]]=[ids[i],ids[i-1]];draw()}),d=button('下',()=>{[ids[i],ids[i+1]]=[ids[i+1],ids[i]];draw()});u.disabled=i===0;d.disabled=i===ids.length-1;row.append(u,d,button('外す',()=>{ids.splice(i,1);draw()}));selected.append(row)});const q=filter.value.toLowerCase();for(const t of sortTracks(tracks.filter(t=>!ids.includes(t.id)&&((t.title+' '+t.artist).toLowerCase().includes(q))))){const row=node('div','list-option');row.append(node('span','label-text',t.title+' · '+(t.artist||'未設定')),button('追加',()=>{ids.push(t.id);draw()}));options.append(row)}}filter.oninput=draw;draw();const a=node('div','actions'),save=button('保存',async()=>{if(!title.value.trim()){toast('名前を入れてくれ。');return}save.disabled=true;try{let cover=clear.checked?null:c?.art||null;if(art.files[0])cover=await imageBlob(art.files[0]);const v={id:c?.id||uid(),kind,name:title.value.trim(),artist:artist?.value.trim()||'',art:cover,ids:[...ids],added:c?.added||Date.now(),autoOrder:false};await saveCollection(v);tab=kind;detail=v.id;$('search').value='';render();closeSheet();toast('保存した。')}catch(e){error(e)}finally{save.disabled=false}},'gold');a.append(save,button('キャンセル',closeSheet));f.append(a);if(c)f.append(button('この'+labels[kind][1]+'を削除',async()=>{if(!await confirmAction('「'+c.name+'」だけを削除するか？ 楽曲そのものは残しておく。',{title:'コレクションを削除',accept:'削除'}))return;try{await txWrite((s,k)=>k.delete(c.id));detail=null;await reload();closeSheet();toast('削除した。')}catch(e){error(e)}},'outline danger'));h.append(f)}
function shuffleArray(arr){const v=[...arr];for(let i=v.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[v[i],v[j]]=[v[j],v[i]]}return v}
let originalQueue=[];
function playList(list,random=false,start=null){let ids=list.filter(t=>t.audio).map(t=>t.id);if(!ids.length){toast('再生できる音源がない。先に曲を登録してくれ。');return}originalQueue=[...ids];if(random||shuffled){shuffled=true;ids=shuffleArray(ids);if(start&&ids.includes(start))ids=[start,...ids.filter(x=>x!==start)]}queue=ids;qPos=start&&queue.includes(start)?queue.indexOf(start):0;startTrack(queue[qPos]);}
let mediaLoadToken=0,loadingAudio=false,attemptedFallback=false;
function releaseAudioURL(){if(audioURL?.startsWith('blob:'))URL.revokeObjectURL(audioURL);audioURL=null}
function setAudioSrc(url){releaseAudioURL();audioURL=url;audio.src=url;audio.loop=repeatMode===2;try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}}
function requestPlay(){audio.play().catch(e=>{if(e.name!=='AbortError'&&e.name!=='NotAllowedError')toast('再生できない。音源を再登録してみてくれ。');else if(e.name==='NotAllowedError')toast('もう一度、再生ボタンを押してくれ。')})}
async function loadLocalAudio(t,token,position=0){loadingAudio=true;try{const b=await NocturneMedia.blob(t.audio);if(token!==mediaLoadToken)return;setAudioSrc(URL.createObjectURL(b));if(position>0)audio.addEventListener('loadedmetadata',()=>{if(token===mediaLoadToken&&Number.isFinite(audio.duration))audio.currentTime=Math.min(position,audio.duration)},{once:true});requestPlay()}catch(e){if(token===mediaLoadToken)toast('音源の実データを読み取れない。元ファイルを再登録してくれ。')}finally{if(token===mediaLoadToken){loadingAudio=false;updatePlayer()}}}
function startTrack(id){const t=track(id);if(!t?.audio){toast('音源を再登録してくれ。');return}const token=++mediaLoadToken;audio.pause();audio.removeAttribute('src');audio.load();releaseAudioURL();currentId=id;attemptedFallback=false;loadingAudio=false;
 const route=NocturneMedia.mediaURL(t.audio,location.href);if(route){setAudioSrc(route);requestPlay()}else{attemptedFallback=true;loadLocalAudio(t,token)}
 render();updatePlayer();mediaMetadata()}
function stopPlayer(){++mediaLoadToken;loadingAudio=false;audio.pause();audio.removeAttribute('src');audio.load();releaseAudioURL();currentId=null;queue=[];originalQueue=[];qPos=-1;updatePlayer();try{navigator.mediaSession.metadata=null}catch{}}
function togglePlay(){if(loadingAudio)return;if(!currentId){playList(currentViewTracks());return}if(audio.paused){try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{};audio.play().catch(e=>{if(e.name!=='AbortError')toast('再生できなかった。もう一度試してくれ。')})}else audio.pause()}
function moveNext(automatic=false){if(!queue.length)return;if(automatic&&repeatMode===2){audio.currentTime=0;audio.play().catch(()=>{});return}if(qPos+1<queue.length){qPos++;startTrack(queue[qPos]);return}if(repeatMode===1){qPos=0;startTrack(queue[0]);return}if(automatic){audio.pause();updatePlayer();return}toast('これが最後の曲だ。')}
function movePrev(){if(audio.currentTime>3){audio.currentTime=0;return}if(qPos>0){qPos--;startTrack(queue[qPos])}else if(repeatMode===1&&queue.length){qPos=queue.length-1;startTrack(queue[qPos])}else if(currentId)audio.currentTime=0}
function toggleShuffle(){shuffled=!shuffled;if(queue.length&&qPos>=0){const head=queue.slice(0,qPos+1),tail=queue.slice(qPos+1);queue=head.concat(shuffled?shuffleArray(tail):tail.sort((a,b)=>originalQueue.indexOf(a)-originalQueue.indexOf(b)))}updatePlayer();toast(shuffled?'シャッフル ON':'シャッフル OFF')}
function toggleRepeat(){repeatMode=(repeatMode+1)%3;audio.loop=repeatMode===2;updatePlayer();toast(['リピート OFF','全曲リピート','1曲リピート'][repeatMode])}
function mediaMetadata(){if(!('mediaSession'in navigator))return;const t=track(currentId);if(!t)return;try{const c=collections.find(c=>c.kind==='albums'&&c.ids.includes(t.id));navigator.mediaSession.metadata=new MediaMetadata({title:t.title,artist:t.artist||'',album:c?.name||'',artwork:[{src:artwork(t)}]});navigator.mediaSession.playbackState=audio.paused?'paused':'playing'}catch{}}
function mediaPosition(){if(!('mediaSession'in navigator))return;try{if(Number.isFinite(audio.duration)&&audio.duration>0){navigator.mediaSession.setPositionState({duration:audio.duration,playbackRate:audio.playbackRate,position:Math.max(0,Math.min(audio.currentTime,audio.duration))})}else navigator.mediaSession.setPositionState()}catch{}}
const constellation=NocturneConstellation.create($('constellationArt'),$('constellationName'));
function updateConstellation(){if(!$('player').open)return;const t=track(currentId);constellation.select(t);constellation.draw(Number($('seek').value)/1000);}
function updateProgress(){const dur=Number.isFinite(audio.duration)?audio.duration:track(currentId)?.duration||0;const cur=audio.currentTime||0;$('seek').value=dur?Math.round(1000*cur/dur):0;$('elapsed').textContent=fmt(cur);$('duration').textContent=fmt(dur);$('miniProgress').style.width=(dur?Math.min(100,cur/dur*100):0)+'%';$('seek').disabled=!(Number.isFinite(audio.duration)&&audio.duration>0);$('seek').setAttribute('aria-valuetext',fmt(cur)+' / '+fmt(dur));updateConstellation();mediaPosition()}
function updatePlayer(){const t=track(currentId),playing=!!t&&!audio.paused;$('mini').hidden=!t;$('miniTitle').textContent=t?.title||'';$('miniArtist').textContent=t?.artist||'アーティスト未設定';$('nowTitle').textContent=t?.title||'聴きたい曲を選べ';$('nowArtist').textContent=t?.artist||'';paintCover($('miniArt'),t);paintCover($('playerArt'),t);refreshJacket(t);$('jacket').classList.toggle('is-playing',playing&&$('player').open);$('celestialFrame').classList.toggle('is-playing',playing&&$('player').open);for(const id of ['miniPlay','play']){$(id).innerHTML=svg(playing?'pause':'play');$(id).setAttribute('aria-label',playing?'一時停止':'再生')}$('nowFav').innerHTML=svg('heart');$('nowFav').classList.toggle('on',!!t?.favorite);$('nowFav').setAttribute('aria-pressed',String(!!t?.favorite));$('shuffle').classList.toggle('on',shuffled);$('shuffle').setAttribute('aria-pressed',String(shuffled));$('repeat').classList.toggle('on',repeatMode!==0);$('repeat').innerHTML=svg('repeat')+(repeatMode===2?'<small style="position:absolute;font-size:9px">1</small>':'');$('repeat').setAttribute('aria-label',['リピート OFF','全曲リピート','1曲リピート'][repeatMode]);$('repeat').setAttribute('aria-pressed',String(!!repeatMode));updateProgress();mediaMetadata();if($('playerExtra').dataset.mode==='queue')showQueue();}
function showQueue(){const h=$('playerExtra');h.dataset.mode='queue';h.replaceChildren(node('h3',null,'再生キュー'));queue.forEach((id,i)=>{const t=track(id);if(!t)return;const row=node('div','list-option');const b=button((i===qPos?'再生中 · ':'')+t.title,()=>{qPos=i;startTrack(id)},'label-text');b.style.textAlign='left';row.append(b);if(i>qPos)row.append(button('外す',()=>{queue.splice(i,1);showQueue()}));h.append(row)})}
let jacketFlipped=false,jacketTrackId=null,jacketText=null;
function refreshJacket(t){
 const raw=lyricsForDisplay(t?.lyrics||'');
 const changed=t?.id!==jacketTrackId||raw!==jacketText;
 if(changed){jacketTrackId=t?.id;jacketText=raw;const lyrics=$('jacketLyrics');lyrics.textContent=raw||'まだ歌詞が入っていない。楽曲情報の編集から追加しておけ。';lyrics.classList.toggle('empty-lyrics',!raw);lyrics.scrollTop=0}
 if(!t&&jacketFlipped)setJacket(false);
}
function setJacket(flipped,focus=false){
 jacketFlipped=!!flipped;$('jacket').classList.toggle('flipped',jacketFlipped);
 $('jacketFront').inert=jacketFlipped;$('jacketFront').setAttribute('aria-hidden',String(jacketFlipped));
 $('jacketBack').inert=!jacketFlipped;$('jacketBack').setAttribute('aria-hidden',String(!jacketFlipped));
 $('jacketHint').textContent=jacketFlipped?'ジャケットの表に戻す':'ジャケットをタップすれば歌詞を読める';
 $('jacketHint').setAttribute('aria-pressed',String(jacketFlipped));
 if(focus)(jacketFlipped?$('jacketReturn'):$('jacketFront')).focus({preventScroll:true});
}
function openPlayer(){if(!$('player').open){setJacket(false);$('player').showModal()}updatePlayer()}
audio.addEventListener('ended',()=>moveNext(true));audio.addEventListener('timeupdate',updateProgress);audio.addEventListener('loadedmetadata',updateProgress);audio.addEventListener('play',updatePlayer);audio.addEventListener('pause',updatePlayer);audio.addEventListener('error',()=>{if(!currentId||!audio.error||loadingAudio)return;const t=track(currentId);if(t?.audio&&!attemptedFallback&&audioURL?.includes('__nocturne_media__')){attemptedFallback=true;loadLocalAudio(t,mediaLoadToken,audio.currentTime||0)}else toast('この音源は再生できなかった。元ファイルを再登録してみてくれ。')});
if('mediaSession'in navigator){const acts={play:()=>{if(audio.paused)togglePlay()},pause:()=>audio.pause(),nexttrack:()=>moveNext(),previoustrack:movePrev,seekto:e=>{if(Number.isFinite(e.seekTime)&&Number.isFinite(audio.duration))audio.currentTime=Math.max(0,Math.min(e.seekTime,audio.duration))},seekforward:e=>{if(Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,audio.currentTime+(e.seekOffset||10))},seekbackward:e=>{audio.currentTime=Math.max(0,audio.currentTime-(e.seekOffset||10))},stop:()=>audio.pause()};for(const [k,v] of Object.entries(acts))try{navigator.mediaSession.setActionHandler(k,v)}catch{}}
try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}
const MAGIC=new TextEncoder().encode('NOCTURN1'), MAX_HEADER=16*1024*1024, crcTable=new Uint32Array(256);
for(let i=0;i<256;i++){let n=i;for(let j=0;j<8;j++)n=n&1?0xedb88320^(n>>>1):n>>>1;crcTable[i]=n>>>0}
async function crc32(blob){let crc=0xffffffff;for(let offset=0;offset<blob.size;offset+=1048576){const arr=new Uint8Array(await blob.slice(offset,offset+1048576).arrayBuffer());for(const b of arr)crc=crcTable[(crc^b)&255]^(crc>>>8)}return (crc^0xffffffff)>>>0}
async function pack(kind,sourceTracks,sourceCollections,includeMedia){let blobs=[];const desc=[];async function append(b){if(!b)return null;b=await NocturneMedia.blob(b);const i=blobs.length;blobs.push(b);desc.push({size:b.size,type:b.type,crc:await crc32(b)});return i}const ts=[],cs=[];for(const t of sourceTracks){const x={id:t.id,title:t.title,artist:t.artist||'',filename:t.filename||'',fileSize:t.audio?.size||t.fileSize||0,duration:t.duration??null,added:kind==='backup'?(t.added||0):0,favorite:kind==='backup'?!!t.favorite:false,lyrics:includeMedia?t.lyrics||'':'',album:t.album||'',albumArtist:t.albumArtist||'',trackNumber:t.trackNumber??null,discNumber:t.discNumber??null,manualTitle:t.manualTitle!==false,manualArt:t.manualArt!==false,audio:includeMedia?await append(t.audio):null,art:includeMedia?await append(t.art):null,audioUnavailable:kind==='backup'&&!!t.audioUnavailable,artUnavailable:kind==='backup'&&!!t.artUnavailable};ts.push(x)}for(const c of sourceCollections)cs.push({id:c.id,kind:c.kind,name:c.name,artist:c.artist||'',added:kind==='backup'?(c.added||0):0,ids:[...c.ids],autoOrder:!!c.autoOrder,art:includeMedia?await append(c.art):null,artUnavailable:kind==='backup'&&!!c.artUnavailable});const header=new TextEncoder().encode(JSON.stringify({version:1,kind,tracks:ts,collections:cs,blobs:desc}));if(header.length>MAX_HEADER)throw new Error('ライブラリ情報が大きすぎる。');const length=new Uint8Array(4);new DataView(length.buffer).setUint32(0,header.length,true);return new Blob([MAGIC,length,header,...blobs],{type:'application/octet-stream'})}
function requireData(ok,msg='ファイルの内容が正しくない。'){if(!ok)throw new Error(msg)}
const str=(x,max=100000)=>typeof x==='string'&&x.length<=max;
function validDescriptor(d){return d&&Number.isSafeInteger(d.size)&&d.size>0&&Number.isInteger(d.crc)&&d.crc>=0&&d.crc<=0xffffffff&&str(d.type,100)}
async function unpack(file){requireData(file.size>=12,'ファイルが短すぎる。元のファイルを確認してくれ。');const lead=new Uint8Array(await file.slice(0,12).arrayBuffer());requireData(MAGIC.every((b,i)=>lead[i]===b),'Nocturneの共有・バックアップファイルではない。正しいファイルを選べ。');const size=new DataView(lead.buffer).getUint32(8,true);requireData(size>0&&size<=MAX_HEADER&&12+size<=file.size);let m;try{m=JSON.parse(await file.slice(12,12+size).text())}catch{throw new Error('ファイルの情報を読み取れない。')}requireData(m&&m.version===1&&['backup','playlist'].includes(m.kind)&&Array.isArray(m.tracks)&&Array.isArray(m.collections)&&Array.isArray(m.blobs));requireData(m.tracks.length<=100000&&m.collections.length<=10000&&m.blobs.length<=210000);let offset=12+size;const blobs=[];for(const d of m.blobs){requireData(validDescriptor(d)&&offset+d.size<=file.size);const b=file.slice(offset,offset+d.size,d.type);requireData(await crc32(b)===d.crc,'音源か画像のデータが破損している。元のデータには手を加えていない。');blobs.push(b);offset+=d.size}requireData(offset===file.size,'ファイルのサイズが一致しない。');function getBlob(index,kind){if(index===null)return null;requireData(Number.isInteger(index)&&index>=0&&index<blobs.length);const b=blobs[index];requireData(kind==='audio'?b.type.startsWith('audio/'):['image/jpeg','image/png','image/webp','image/gif'].includes(b.type));return b}const ids=new Set(),ts=[];for(const t of m.tracks){requireData(t&&str(t.id,200)&&t.id.length&&str(t.title,5000)&&t.title.trim()&&str(t.artist,5000)&&str(t.filename,5000)&&str(t.lyrics,5000000)&&typeof t.favorite==='boolean'&&Number.isFinite(t.added)&&Number.isSafeInteger(t.fileSize)&&t.fileSize>=0&&(t.duration===null||Number.isFinite(t.duration)&&t.duration>=0)&&!ids.has(t.id));requireData((t.album===undefined||str(t.album,5000))&&(t.albumArtist===undefined||str(t.albumArtist,5000))&&[t.trackNumber,t.discNumber].every(n=>n===undefined||n===null||Number.isSafeInteger(n)&&n>0&&n<100000));ids.add(t.id);const a=getBlob(t.audio,'audio');requireData(!a||a.size===t.fileSize);ts.push({id:t.id,title:t.title,artist:t.artist,filename:t.filename,fileSize:t.fileSize,lyrics:t.lyrics,favorite:t.favorite,added:t.added,duration:t.duration,album:t.album||'',albumArtist:t.albumArtist||'',trackNumber:t.trackNumber??null,discNumber:t.discNumber??null,manualTitle:t.manualTitle!==false,manualArt:t.manualArt===true||(t.manualArt===undefined&&!(m.kind==='playlist'&&t.audio===null)),audio:a,art:getBlob(t.art,'art'),audioUnavailable:!a&&t.audioUnavailable===true,artUnavailable:t.art===null&&t.artUnavailable===true})}const cs=[],cids=new Set();for(const c of m.collections){requireData(c&&str(c.id,200)&&c.id.length&&!cids.has(c.id)&&['albums','playlists'].includes(c.kind)&&str(c.name,5000)&&c.name.trim()&&str(c.artist,5000)&&Number.isFinite(c.added)&&Array.isArray(c.ids)&&c.ids.every(x=>ids.has(x))&&new Set(c.ids).size===c.ids.length);cids.add(c.id);cs.push({id:c.id,kind:c.kind,name:c.name,artist:c.artist,added:c.added,ids:[...c.ids],autoOrder:c.autoOrder===true,art:getBlob(c.art,'art'),artUnavailable:c.art===null&&c.artUnavailable===true})}if(m.kind==='playlist')requireData(cs.length===1&&cs[0].kind==='playlists');return {kind:m.kind,tracks:ts,collections:cs}}
let activeExportURL=null;
function retireExportURL(){if(!activeExportURL)return;const url=activeExportURL;activeExportURL=null;setTimeout(()=>URL.revokeObjectURL(url),60000)}
function exportReady(blob,name,title){const h=setSheet(title);h.append(node('p','muted',name+' · '+bytes(blob.size)),node('p','hint','「ファイルに保存」で手元に残せる。「共有」ならAirDropやメッセージで渡せる。'));const row=node('div','actions');retireExportURL();activeExportURL=URL.createObjectURL(blob);const save=node('a','gold file-download','ファイルに保存');save.href=activeExportURL;save.download=name;row.append(save);let f;try{f=new File([blob],name,{type:blob.type||'application/octet-stream'});if(navigator.canShare?.({files:[f]}))row.append(button('共有',async()=>{try{await navigator.share({files:[f],title})}catch(e){if(e.name!=='AbortError')error(e)}}))}catch{}h.append(row,button('閉じる',closeSheet))}
function safeName(name){return name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,80)||'Nocturne'}
async function exportBackup(){if(busy)return;const missing=tracks.filter(t=>t.audioUnavailable||t.artUnavailable).length+collections.filter(c=>c.artUnavailable).length;if(missing&&!await confirmAction('読み出せない音源・画像が '+missing+' 件ある。今読み出せる曲名、歌詞、曲順などだけを別のバックアップに残す。以前の完全なバックアップは消すな。',{title:'一部データ未復旧',accept:'別ファイルに保存',danger:false}))return;busy=true;const h=setSheet('バックアップ作成中');h.append(node('p','hint','俺が音源と画像の整合性を確認しておく。曲が多ければ少し時間がかかる。待っていてくれ。'));try{const [t,c]=await Promise.all([getAll('tracks'),getAll('collections')]);const blob=await pack('backup',t,c,true);exportReady(blob,'Nocturne_'+new Date().toISOString().slice(0,10)+(missing?'_partial':'')+'.nocturne','バックアップ完成')}catch(e){closeSheet();error(e)}finally{busy=false}}
function sharePlaylist(c){const h=setSheet('プレイリストを共有');h.append(node('p','muted',c.name+' · '+c.ids.length+' 曲'));const a=node('div','settings-block');a.append(node('h3',null,'曲順だけを共有'),node('p','hint','曲名、アーティスト、ファイル名、曲順を渡せる。相手の端末に同じ音源がなければ、後から登録すればいい。'),button('曲順ファイルを作成',()=>exportPlaylist(c,false),'gold'));const b=node('div','settings-block');b.append(node('h3',null,'音源も一緒に共有'),node('p','hint','共有する権利のある音源、画像、歌詞だけを含めろ。受け取った相手はそのまま再生できる。'),button('音源付きファイルを作成',async()=>{if(await confirmAction('この音源、画像、歌詞を共有する権利はあるか？ 確認してから進め。',{title:'共有する権利の確認',accept:'ファイルを作成',danger:false}))exportPlaylist(c,true)}));h.append(a,b)}
async function exportPlaylist(c,media){if(busy)return;busy=true;const h=setSheet('共有ファイル作成中');h.append(node('p','hint','ファイルをまとめている。少し待ってくれ。'));try{const k=collection(c.id);const list=k.ids.map(track).filter(Boolean);const b=await pack('playlist',list,[{...k,ids:list.map(t=>t.id)}],media);exportReady(b,safeName(k.name)+(media?'_audio':'')+'.nocturne-playlist','プレイリスト共有')}catch(e){closeSheet();error(e)}finally{busy=false}}
// Album interchange is independent of the existing complete backup/playlist formats.
const ALBUM_ZIP_FORMAT='nocturne-album';
function zipLabel(name){return Array.from(String(name||'').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/[. ]+$/,'')).slice(0,70).join('')||'Track'}
function audioExt(t){const ext=String(t.filename||'').split('.').pop().toLowerCase();if(/^[a-z0-9]{1,8}$/.test(ext)&&String(t.filename).includes('.'))return ext;const mime=t.audio?.type||'';return ({'audio/mpeg':'mp3','audio/mp4':'m4a','audio/wav':'wav','audio/aac':'aac','audio/flac':'flac','audio/ogg':'ogg','audio/aiff':'aiff','audio/opus':'opus'}[mime]||'audio')}
function artExt(type){return ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'}[type]||'jpg')}
async function buildAlbumZip(c,sourceTracks,progress=()=>{}){
 requireData(c?.kind==='albums'&&str(c.name,5000)&&c.name.trim(),'アルバムが見つからない。選び直してくれ。');
 requireData(c.ids.length<=2500,'1つのアルバムに書き出せるのは2500曲までだ。');
 const entries=[],records=[],ts=new Map(sourceTracks.map(t=>[t.id,t]));
 const add=async(name,blob)=>{blob=await NocturneMedia.blob(blob);entries.push({name,blob});return {path:name,type:blob.type,size:blob.size}};
 const cover=c.art?await add('album-cover.'+artExt(c.art.type),c.art):null;
 for(let i=0;i<c.ids.length;i++){
  const t=ts.get(c.ids[i]);requireData(t,'アルバム内に見つからない楽曲がある。');
  const stem=String(i+1).padStart(3,'0')+' - '+zipLabel(t.title);
  records.push({title:t.title,artist:t.artist||'',filename:t.filename||'',duration:t.duration??null,fileSize:t.audio?.size||t.fileSize||0,album:t.album||'',albumArtist:t.albumArtist||'',trackNumber:t.trackNumber??null,discNumber:t.discNumber??null,manualTitle:t.manualTitle!==false,manualArt:t.manualArt!==false,
   audio:t.audio?await add('tracks/'+stem+'.'+audioExt(t),t.audio):null,
   art:t.art?await add('artwork/'+stem+'.'+artExt(t.art.type),t.art):null,
   lyrics:t.lyrics?await add('lyrics/'+stem+'.txt',new Blob([t.lyrics],{type:'text/plain;charset=utf-8'})):null});
 }
 const manifest={format:ALBUM_ZIP_FORMAT,version:1,name:c.name,artist:c.artist||'',cover,tracks:records};
 const data=new Blob([JSON.stringify(manifest,null,2)],{type:'application/json'});requireData(data.size<=16*1024*1024,'アルバム情報が大きすぎる。');
 entries.unshift({name:'album.json',blob:data});
 return AlbumZip.create(entries,progress);
}
const allowedArt=new Set(['image/jpeg','image/png','image/webp','image/gif']);
async function readAlbumZipData(file,progress=()=>{}){
 const entries=await AlbumZip.open(file,progress),mi=entries.get('album.json');
 requireData(mi&&!mi.directory&&mi.size>0&&mi.size<=16*1024*1024,'Nocturneから書き出したアルバムZIPを選んでくれ。');
 let m;try{m=JSON.parse(await mi.blob.text())}catch{throw new Error('アルバム情報を読み取れない。')}
 requireData(m&&m.format===ALBUM_ZIP_FORMAT&&m.version===1&&str(m.name,5000)&&m.name.trim()&&str(m.artist,5000)&&Array.isArray(m.tracks)&&m.tracks.length<=2500,'NocturneのアルバムZIPではない。');
 const usedPaths=new Set(['album.json']);
 function asset(ref,kind){
  if(ref===null)return null;
  requireData(ref&&str(ref.path,1024)&&str(ref.type,100)&&Number.isSafeInteger(ref.size)&&ref.size>=0&&!usedPaths.has(ref.path),'アルバム内のファイル情報が正しくない。');
  const e=entries.get(ref.path);requireData(e&&!e.directory&&e.size===ref.size,'アルバム内のファイルが不足している。');
  requireData(kind==='audio'?ref.type.startsWith('audio/')&&ref.size>0:kind==='art'?allowedArt.has(ref.type)&&ref.size>0:ref.type.startsWith('text/plain')&&ref.size<=20*1024*1024,'アルバム内に対応していないファイルがある。');
  usedPaths.add(ref.path);return {blob:e.blob.slice(0,e.size,ref.type),crc:e.crc};
 }
 const cover=asset(m.cover,'art'),songs=[];
 for(const t of m.tracks){
  requireData(t&&str(t.title,5000)&&t.title.trim()&&str(t.artist,5000)&&str(t.filename,5000)&&str(t.album,5000)&&str(t.albumArtist,5000)&&Number.isSafeInteger(t.fileSize)&&t.fileSize>=0&&(t.duration===null||Number.isFinite(t.duration)&&t.duration>=0)&&[t.trackNumber,t.discNumber].every(n=>n===null||Number.isSafeInteger(n)&&n>0&&n<100000),'楽曲情報が正しくない。');
  const a=asset(t.audio,'audio'),art=asset(t.art,'art'),l=asset(t.lyrics,'lyrics');requireData(!a||a.blob.size===t.fileSize,'音源のサイズが一致しない。');
  let lyrics='';if(l){try{lyrics=new TextDecoder('utf-8',{fatal:true}).decode(await l.blob.arrayBuffer())}catch{throw new Error('歌詞ファイルを読み取れない。')}requireData(lyrics.length<=5000000,'歌詞データが大きすぎる。')}
  songs.push({title:t.title,artist:t.artist,filename:t.filename,duration:t.duration,fileSize:t.fileSize,album:t.album,albumArtist:t.albumArtist,trackNumber:t.trackNumber,discNumber:t.discNumber,manualTitle:t.manualTitle!==false,manualArt:t.manualArt!==false,lyrics,audio:a?.blob||null,art:art?.blob||null,audioCrc:a?.crc??null});
 }
 return {name:m.name,artist:m.artist,art:cover?.blob||null,songs};
}
async function exportAlbumZip(c){
 if(busy)return;busy=true;const h=setSheet('アルバムZIPを作成中'),status=node('p','hint','音源、歌詞、ジャケットを確認している。少し待ってくれ。');h.append(status);
 try{
  const current=collection(c.id);requireData(current&&current.kind==='albums','アルバムが見つからない。選び直してくれ。');
  const zip=await buildAlbumZip(current,tracks,(n,total)=>{status.textContent='アルバムをまとめている '+n+' / '+total});
  exportReady(zip,zipLabel(current.name)+'.zip','アルバムZIP完成');
  $('sheetBody').append(node('p','hint','このアルバムだけのZIPだ。誰かに渡すなら、共有する権利のある音源・画像・歌詞だけにしておけ。'));
 }catch(e){closeSheet();error(e)}finally{busy=false}
}
async function importAlbumZip(file){
 if(busy)return;busy=true;const status=lockProgressSheet('アルバムZIPを取り込み中','ファイルの整合性を確認している。');let result=null,problem=null;
 try{
  const m=await readAlbumZipData(file,(n,total)=>{status.textContent='ZIPを確認中 '+n+' / '+total});
  const existing=await getAll('tracks'),oldCols=await getAll('collections'),used=new Set(),writes=new Map(),ids=[],localCrc=new Map();let fresh=0,reused=0,missing=0;
  for(const t of m.songs){
   status.textContent='楽曲を確認中 '+(ids.length+1)+' / '+m.songs.length;
   const candidates=existing.filter(x=>!used.has(x.id)&&x.title===t.title&&x.artist===t.artist&&x.filename===t.filename&&(!t.fileSize||!(x.audio?.size||x.fileSize)||(x.audio?.size||x.fileSize)===t.fileSize));
   let match=null;
   for(const c of candidates){
    if(c.audio&&t.audio){if(c.audio.size!==t.audio.size)continue;let crc=localCrc.get(c.id);if(crc===undefined){crc=await AlbumZip.checksum(c.audio);localCrc.set(c.id,crc)}if(crc!==t.audioCrc)continue}
    if(!match||(!match.audio&&c.audio))match=c;
   }
   let v;
   if(match){v={...match};for(const k of ['artist','album','albumArtist','trackNumber','discNumber','lyrics','art'])if(!v[k]&&t[k]&&(k!=='art'||v.manualArt===false||v.artUnavailable))v[k]=t[k];if(!v.audio&&t.audio){v.audio=t.audio;v.filename=t.filename;v.fileSize=t.fileSize;v.duration=t.duration;fresh++}else reused++;
    if(Object.keys(v).some(k=>v[k]!==match[k]))writes.set(v.id,v);
   }else{const {audioCrc,...record}=t;v={...record,id:uid(),favorite:false,added:Date.now()+ids.length};writes.set(v.id,v);if(v.audio)fresh++}
   used.add(v.id);ids.push(v.id);if(!v.audio)missing++;
  }
  const same=oldCols.find(c=>c.kind==='albums'&&c.name===m.name&&c.artist===m.artist&&c.ids.length===ids.length&&c.ids.every((id,i)=>id===ids[i]));
  const c=same?{...same,art:same.art||m.art||null}:{id:uid(),kind:'albums',name:m.name,artist:m.artist,ids,art:m.art,added:Date.now(),autoOrder:false};
  await txWrite((s,k)=>{for(const t of writes.values())s.put(t);k.put(c)});
  await reload();tab='albums';detail=c.id;$('search').value='';render();result=(same?'既存のアルバムを開いた':'アルバムを取り込んだ')+'（'+m.songs.length+' 曲・新規音源 '+fresh+' 曲'+(reused?'・既存 '+reused+' 曲を再利用':'')+(missing?'・音源未登録 '+missing+' 曲':'')+'）';requestPersistence();
 }catch(e){problem=e}
 finally{busy=false;unlockProgressSheet();if(problem)error(problem);else if(result)toast(result)}
}
async function sameAudio(a,b){
 if(!a||!b||a.size!==b.size)return false;
 const block=1024*1024;
 for(let start=0;start<a.size;start+=block){
  const end=Math.min(a.size,start+block),[x,y]=await Promise.all([a.slice(start,end).arrayBuffer(),b.slice(start,end).arrayBuffer()]);const u=new Uint8Array(x),v=new Uint8Array(y);
  if(u.length!==end-start||v.length!==u.length)return false;
  for(let i=0;i<u.length;i++)if(u[i]!==v[i])return false;
 }
 return true;
}
async function matchTrack(t,all,used=new Set()){
 const size=t.audio?.size||t.fileSize||0,candidates=all.filter(x=>!used.has(x.id)&&x.title===t.title&&x.artist===t.artist&&x.filename===t.filename&&(!size||!(x.audio?.size||x.fileSize)||(x.audio?.size||x.fileSize)===size));
 if(!t.audio)return candidates.length===1?candidates[0]:null;
 for(const x of candidates){if(x.audio){try{if(await sameAudio(x.audio,t.audio))return x}catch(e){console.warn('Existing audio could not be compared',e)}}}
 // An unambiguous metadata-only placeholder can still receive the shared audio.
 const missing=candidates.filter(x=>!x.audio);return missing.length===1?missing[0]:null;
}
async function restoreFile(file){if(busy)return;busy=true;const h=setSheet('ファイルを確認中');h.append(node('p','hint','音源、画像、曲順を確認している。少し待っていてくれ。'));try{const m=await unpack(file);if(m.kind==='backup'){if(!await confirmAction('バックアップにある '+m.tracks.length+' 曲・'+m.collections.length+' コレクションで今のライブラリ全体を置き換えるか？ 音源も曲順もバックアップの内容に変わる。残しておきたいものがあるなら、先に今のバックアップを取っておけ。',{title:'バックアップを復元',accept:'置き換えて復元'})){closeSheet();return}await txWrite((s,k)=>{s.clear();k.clear();m.tracks.forEach(t=>s.put(t));m.collections.forEach(c=>k.put(c))});stopPlayer();detail=null;await reload();setTab('tracks');closeSheet();toast('バックアップの復元が終わった。')}else{const all=await getAll('tracks'),write=[],map=new Map(),used=new Set();let missing=0,added=0;for(const t of m.tracks){const existing=await matchTrack(t,all,used);let v;if(existing?.audio){v=existing}else if(existing&&t.audio){v={...existing,audio:t.audio,filename:t.filename,duration:t.duration,fileSize:t.fileSize,art:existing.art||(existing.manualArt===false||existing.artUnavailable?t.art:null),lyrics:existing.lyrics||t.lyrics};write.push(v);all.splice(all.indexOf(existing),1,v);added++}else if(existing){v=existing}else{v={...t,id:uid(),added:Date.now(),favorite:false};write.push(v);all.push(v);if(v.audio)added++}if(!v.audio)missing++;used.add(v.id);map.set(t.id,v.id)}const c=m.collections[0],v={...c,id:uid(),ids:c.ids.map(id=>map.get(id)),added:Date.now()};await txWrite((s,k)=>{write.forEach(t=>s.put(t));k.put(v)});await reload();tab='playlists';detail=v.id;$('search').value='';render();closeSheet();toast('プレイリストを取り込んだ（新規音源 '+added+' 曲'+(missing?'・未登録 '+missing+' 曲':'')+'）')}requestPersistence()}catch(e){closeSheet();error(e)}finally{busy=false}}
async function requestPersistence(){try{if(navigator.storage?.persist&&!await navigator.storage.persisted())await navigator.storage.persist()}catch{}}
async function retryLegacyData(){if(busy)return;busy=true;const status=lockProgressSheet('以前の保存データを確認中','以前のデータは消さない。読み出せる音源と画像だけを復旧する。');try{const n=await NocturneMedia.retryLegacy(db,(i,total)=>{status.textContent='確認中 '+i+' / '+total});await reload();unlockProgressSheet();toast(n?n+' 件のファイルを復旧した。':'読み出せる旧ファイルが見つからなかった。バックアップか元ファイルを再登録してくれ。')}catch(e){unlockProgressSheet();error(e)}finally{busy=false}}
async function settings(){const h=setSheet('Nocturne の設定');h.append(node('p','hint','ここに置いた音源と記録は、'+(userProfile?.name?possessive()+'端末':'この端末')+'の中にある。サーバーには送らない。'));const profileBlock=node('div','settings-block');profileBlock.append(node('h3',null,'呼び名'),node('p','muted',userProfile?.name||'名前なし'),node('p','hint','呼ばれたい名前を決めておけ。共有ファイルやバックアップにはこの名前を含めない。'),button('呼び名を変更',()=>showProfile(false)));const storage=node('div','settings-block');storage.append(node('h3',null,'ストレージ'),node('p','muted',tracks.length+' 曲 / 音源 '+bytes(tracks.reduce((n,t)=>n+(t.audio?.size||0),0))));const status=node('p','hint','端末の空き容量を確認している。');const unavailable=tracks.filter(t=>t.audioUnavailable||t.artUnavailable).length+collections.filter(c=>c.artUnavailable).length;
 if(unavailable)storage.append(node('p','hint','読み出せない項目 '+unavailable+' 件。曲名、歌詞、曲順は残してある。旧データを再確認するか、元の音源かアルバムZIPを取り込み直してくれ。'),button('旧データを再確認',retryLegacyData,'gold'),button('元の音源を再登録',()=>$('audioInput').click()));
 storage.append(status,button('永続保存をリクエスト',async()=>{await requestPersistence();showStorage()}),button('中断された取り込みを整理',async()=>{if(busy)return;busy=true;try{const n=await NocturneMedia.recover(db);toast(n===null?'安全な書き込みロックが使えないため、整理は見送った。':n?'参照されていない保存データ '+n+' 件を整理した。':'整理が必要な中断データはない。');showStorage()}catch(e){error(e)}finally{busy=false}}));async function showStorage(){try{const e=await navigator.storage.estimate(),persist=await navigator.storage.persisted();status.textContent='使用量 '+bytes(e.usage||0)+' / 推定上限 '+bytes(e.quota||0)+' · '+(persist?'永続保存許可済み':'ブラウザの保存領域（バックアップ推奨）')}catch{status.textContent='ブラウザから容量情報を取得できない。'}}showStorage();const tags=node('div','settings-block');tags.append(node('h3',null,'楽曲タグ・歌詞'),node('p','hint','音源に含まれる曲名、アーティスト、アルバム、ジャケット、歌詞は自動で読み取る。登録済みの曲は空欄だけを補う。'+(userProfile?.name?userProfile.name+'が':'自分で')+'付けた名前も記録も、そのままだ。'),button('登録済み楽曲のタグを読み取る',rescanTags),node('p','hint','再生中、ジャケットをタップして裏返せば歌詞を読める。LRCの時刻は表示しない。'));const backup=node('div','settings-block');backup.append(node('h3',null,'バックアップ・共有'),node('p','hint','楽曲、歌詞、ジャケット、プレイリストはまとめて保管しておける。ブラウザやホーム画面のアプリを削除すれば、データまで失うことがある。大事なものだろう。バックアップは取っておけ。'));const row=node('div','actions');row.append(button('バックアップを書き出す',exportBackup,'gold'),button('ファイルを取り込む',()=>$('restoreInput').click()));backup.append(row);const help=node('div','settings-block');help.append(node('h3',null,'iPhoneでの使い方'),node('p','hint','Safariで開き、共有メニューからホーム画面に追加しておけ。ロック画面やコントロールセンターからも再生を操作できる。iOSがアプリを止めれば、曲送りや連続再生が止まることもある。最初の読み込みが済めば、オフラインでも使える。'));h.append(profileBlock,storage,tags,backup,help,node('p','hint','Nocturne · v1.7.1'))}
for(const [id,icon] of Object.entries({settings:'settings',searchIcon:'search',miniNext:'next',miniPlay:'play',play:'play',prev:'prev',next:'next',shuffle:'shuffle',repeat:'repeat',nowFav:'heart'}))$(id).innerHTML=svg(icon);
document.querySelectorAll('nav [data-tab]').forEach(b=>{b.querySelector('span').innerHTML=svg(labels[b.dataset.tab][2]);b.onclick=()=>setTab(b.dataset.tab)});
$('player').addEventListener('close',()=>{setJacket(false);$('jacket').classList.remove('is-playing');$('celestialFrame').classList.remove('is-playing');});$('sheet').addEventListener('cancel',e=>{if(blockSheetCancel)e.preventDefault()});$('sheet').addEventListener('close',retireExportURL);
document.querySelectorAll('dialog .close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('profileForm').onsubmit=e=>{e.preventDefault();commitProfile(false)};$('profileSave').onclick=()=>commitProfile(false);$('profileName').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();commitProfile(false)}});$('profileSkip').onclick=()=>commitProfile(true);$('profileCancel').onclick=()=>{if(!profileSaving&&!profileFirst)$('profileDialog').close()};$('profileDialog').addEventListener('cancel',e=>{if(profileFirst||profileSaving)e.preventDefault()});
$('search').oninput=()=>{pendingDeleteIds=null;render()};$('sort').onchange=()=>{pendingDeleteIds=null;render()};$('settings').onclick=settings;
$('selectVisible').onclick=selectVisibleTracks;$('clearSelection').onclick=clearSelectedTracks;$('bulkRequest').onclick=requestBulkDelete;$('bulkCancel').onclick=cancelBulkDelete;$('bulkExecute').onclick=bulkDelete;
$('audioInput').onchange=e=>{const f=[...e.target.files];e.target.value='';if(f.length)importAudio(f).catch(error)};
$('albumZipInput').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)importAlbumZip(f)};
$('restoreInput').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)restoreFile(f)};
$('miniOpen').onclick=openPlayer;$('miniPlay').onclick=togglePlay;$('miniNext').onclick=()=>moveNext();$('play').onclick=togglePlay;$('next').onclick=()=>moveNext();$('prev').onclick=movePrev;$('shuffle').onclick=toggleShuffle;$('repeat').onclick=toggleRepeat;$('nowFav').onclick=()=>toggleFavorite(currentId);$('queueBtn').onclick=showQueue;$('jacketFront').onclick=()=>setJacket(true,true);$('jacketReturn').onclick=()=>setJacket(false,true);$('jacketHint').onclick=()=>setJacket(!jacketFlipped,true);$('seek').oninput=e=>{if(Number.isFinite(audio.duration)&&audio.duration>0)audio.currentTime=Number(e.target.value)/1000*audio.duration;updateProgress()};
(async()=>{try{db=await openDB();$('content').replaceChildren(node('p','hint','保存データを確認している。データは消さない。'));if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js?v=1.7.1-1',{updateViaCache:'none'}).catch(e=>console.warn(e));await NocturneMedia.migrate(db,(i,total)=>{$('content').textContent='保存データを確認中 '+i+' / '+total+'（以前のデータは残す）'});try{await NocturneMedia.recover(db)}catch(e){console.warn('Interrupted media cleanup deferred',e)}await loadProfile();await reload();if(!userProfile)showProfile(true);const missing=tracks.filter(t=>t.audioUnavailable||t.artUnavailable).length;if(missing)toast('読み出せないファイルがある。設定から旧データを確認してくれ。');}catch(e){$('content').append(empty('music','ライブラリを開けない','Safariの設定と端末の空き容量を確認してくれ。アプリやデータは消さなくていい。','再読み込み',()=>location.reload()));error(e)}})();
