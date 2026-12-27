/* Local audio metadata reader. Reads only bounded tag/atom headers and metadata.
   No network requests, no decoding or playback of audio. */
(function(root){
  "use strict";
  const MAX_TAG=24*1024*1024, MAX_ART=12*1024*1024, MAX_STRING=2*1024*1024, MAX_ATOMS=4096;
  const decoder=(name)=>{try{return new TextDecoder(name);}catch(_){return new TextDecoder();}};
  const utf8=decoder('utf-8'), latin=decoder('windows-1252'), le=decoder('utf-16le'), be=decoder('utf-16be');
  const chars=(a,o=0,n=a.length-o)=>{let s='';for(let i=o;i<o+n&&i<a.length;i++)s+=String.fromCharCode(a[i]);return s;};
  const u16=(a,o)=>a[o]*256+a[o+1];
  const u24=(a,o)=>a[o]*65536+a[o+1]*256+a[o+2];
  const u32=(a,o)=>a[o]*16777216+a[o+1]*65536+a[o+2]*256+a[o+3];
  const u32le=(a,o)=>a[o]+a[o+1]*256+a[o+2]*65536+a[o+3]*16777216;
  const syncsafe=(a,o)=>{if(o+4>a.length||a.slice(o,o+4).some(v=>v&128))return NaN;return a[o]*2097152+a[o+1]*16384+a[o+2]*128+a[o+3];};
  const strip=s=>String(s||'').replace(/^\uFEFF/,'').replace(/\0+$/,'');
  function decode(a,encoding,defaultEndian=1) {
    a=a.subarray(0,MAX_STRING);
    if(encoding===1){
      if(a.length>=2&&a[0]===255&&a[1]===254)return strip(le.decode(a.subarray(2)));
      if(a.length>=2&&a[0]===254&&a[1]===255)return strip(be.decode(a.subarray(2)));
      return strip((defaultEndian===2?be:le).decode(a));
    }
    return strip((encoding===2?be:encoding===3?utf8:latin).decode(a));
  }
  function terminated(a,start,encoding){
    const wide=encoding===1||encoding===2,step=wide?2:1;
    let i=start;
    for(;i+step<=a.length;i+=step)if(a[i]===0&&(!wide||a[i+1]===0))return {bytes:a.subarray(start,i),end:i+step,found:true};
    return {bytes:a.subarray(start),end:a.length,found:false};
  }
  const endianOf=(a)=>a[0]===254&&a[1]===255?2:1;
  const positiveInt=value=>{const m=String(value??'').match(/^\s*(\d+)/),n=m?Number(m[1]):0;return Number.isSafeInteger(n)&&n>0?n:null;};
  function setText(out,key,value){
    if(key==='trackNumber'||key==='discNumber'){const n=positiveInt(value);if(n&&!out[key])out[key]=n;return;}
    let s=strip(value);
    if(key==='lyrics'){if(s.trim()&&!out.lyrics)out.lyrics=s;return;}
    s=s.split('\0').map(v=>v.trim()).filter(Boolean).join(' / ');
    if(s&&!out[key])out[key]=s;
  }
  function imageMime(a){
    if(a.length<12||a.length>MAX_ART)return null;
    if(a[0]===0xff&&a[1]===0xd8&&a[2]===0xff)return 'image/jpeg';
    if(a.length>=24&&a[0]===137&&chars(a,1,3)==='PNG'&&a[4]===13&&a[5]===10&&a[6]===26&&a[7]===10&&chars(a,12,4)==='IHDR')return 'image/png';
    if(chars(a,0,6)==='GIF87a'||chars(a,0,6)==='GIF89a')return 'image/gif';
    if(chars(a,0,4)==='RIFF'&&chars(a,8,4)==='WEBP')return 'image/webp';
    if(a.length>=26&&chars(a,0,2)==='BM')return 'image/bmp';
    if(chars(a,4,4)==='ftyp'&&/^(avif|avis)$/.test(chars(a,8,4)))return 'image/avif';
    return null;
  }
  let BlobType=typeof Blob!=='undefined'?Blob:null;
  function setArt(out,a,pictureType=0){
    const mime=imageMime(a);
    if(!mime||!BlobType)return;
    if(out.art&&!(pictureType===3&&out._artType!==3))return;
    out.art=new BlobType([a],{type:mime});out._artType=pictureType;
  }
  async function read(blob,offset,length,cap=MAX_TAG){
    if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<0||offset>blob.size||length>cap)return new Uint8Array(0);
    return new Uint8Array(await blob.slice(offset,Math.min(blob.size,offset+length)).arrayBuffer());
  }
  function unsync(a){
    let size=0;const result=new Uint8Array(a.length);
    for(let i=0;i<a.length;i++){result[size++]=a[i];if(a[i]===255&&a[i+1]===0)i++;}
    return result.subarray(0,size);
  }
  const id3Text={TT2:'title',TIT2:'title',TP1:'artist',TPE1:'artist',TAL:'album',TALB:'album',TP2:'albumArtist',TPE2:'albumArtist',TRK:'trackNumber',TRCK:'trackNumber',TPA:'discNumber',TPOS:'discNumber'};
  function formatLrc(ms){
    const cs=Math.floor(ms/10),minutes=Math.floor(cs/6000),seconds=Math.floor(cs/100)%60,c=cs%100;
    return '['+String(minutes).padStart(2,'0')+':'+String(seconds).padStart(2,'0')+'.'+String(c).padStart(2,'0')+']';
  }
  function setTimedLyrics(out,value){
    if(value&&value.trim()&&!out._timedLyrics){out.lyrics=value;out._timedLyrics=true;}
  }
  function id3Frame(id,a,out,version){
    if(!a.length)return;
    const enc=a[0];
    if(id3Text[id]&&enc<=3){setText(out,id3Text[id],decode(a.subarray(1),enc));return;}
    if((id==='USLT'||id==='ULT')&&enc<=3&&a.length>=5){
      const description=terminated(a,4,enc);if(description.found)setText(out,'lyrics',decode(a.subarray(description.end),enc,endianOf(description.bytes)));return;
    }
    if((id==='SYLT'||id==='SLT')&&enc<=3&&a.length>=7){
      const format=a[4],content=a[5],description=terminated(a,6,enc);
      if(!description.found||(content!==1&&content!==0))return;
      const timed=[],plain=[];let pos=description.end,charsCount=0,endian=endianOf(description.bytes);
      for(let fragments=0;pos<a.length&&fragments<10000&&charsCount<MAX_STRING;fragments++){
        const text=terminated(a,pos,enc);if(!text.found||text.end+4>a.length)break;
        if(enc===1&&text.bytes.length>=2&&((text.bytes[0]===254&&text.bytes[1]===255)||(text.bytes[0]===255&&text.bytes[1]===254)))endian=endianOf(text.bytes);
        const t=decode(text.bytes,enc,endian),ms=u32(a,text.end);pos=text.end+4;charsCount+=t.length;
        if(!t)continue;plain.push(t);
        if(format===2)for(const line of t.split(/\r?\n/))if(line.trim())timed.push(formatLrc(ms)+line);
      }
      if(timed.length)setTimedLyrics(out,timed.join('\n'));else if(plain.length)setText(out,'lyrics',plain.join(''));
      return;
    }
    if((id==='APIC'||id==='PIC')&&enc<=3){
      let pos=1;
      if(id==='PIC'){if(a.length<6)return;pos=4;}
      else {const mt=terminated(a,pos,0);if(!mt.found)return;pos=mt.end;}
      if(pos>=a.length)return;const pictureType=a[pos++];
      const desc=terminated(a,pos,enc);if(!desc.found)return;setArt(out,a.subarray(desc.end),pictureType);
      return;
    }
    if((id==='TXXX'||id==='TXX')&&enc<=3){
      const desc=terminated(a,1,enc);if(!desc.found)return;
      const key=decode(desc.bytes,enc).toUpperCase().replace(/\s+/g,'');
      const value=decode(a.subarray(desc.end),enc,endianOf(desc.bytes));
      if(key==='LYRICS'||key==='UNSYNCEDLYRICS')setText(out,'lyrics',value);
      else if(key==='SYNCEDLYRICS'&&/\[\d+:\d{2}/.test(value))setTimedLyrics(out,value);
      else if(key==='ALBUMARTIST')setText(out,'albumArtist',value);
    }
  }
  async function parseID3(blob,offset,out,maxLength=MAX_TAG){
    const h=await read(blob,offset,10);
    if(h.length<10||chars(h,0,3)!=='ID3')return 0;
    const v=h[3],flags=h[5],size=syncsafe(h,6);
    if(![2,3,4].includes(v)||!Number.isFinite(size)||size<=0||size>maxLength||offset+10+size>blob.size)return 0;
    if(v===2&&(flags&0x40))return 0; // compressed ID3v2.2 unsupported
    let a=await read(blob,offset+10,Math.min(size,MAX_TAG));
    if(v<4&&(flags&0x80))a=unsync(a);
    let i=0;
    if(v>=3&&(flags&0x40)){
      if(a.length<4)return size+10;
      const ext=v===4?syncsafe(a,0):u32(a,0)+4;if(!Number.isSafeInteger(ext)||ext<4||ext>a.length)return size+10;i=ext;
    }
    const header=v===2?6:10,idLen=v===2?3:4;
    for(let frames=0;frames<MAX_ATOMS&&i+header<=a.length;frames++){
      const id=chars(a,i,idLen);if(!/^[A-Z0-9]+$/.test(id))break;
      const n=v===2?u24(a,i+3):v===3?u32(a,i+4):syncsafe(a,i+4);
      if(!Number.isSafeInteger(n)||n<=0||i+header+n>a.length)break;
      let frame=a.subarray(i+header,i+header+n);const f=v===2?0:a[i+9];i+=header+n;
      if(v===3){
        if(f&0xc0)continue; // compressed or encrypted
        if(f&0x20)frame=frame.subarray(1);
      }else if(v===4){
        if(f&0x0c)continue; // compressed or encrypted
        if((flags&0x80)||(f&0x02))frame=unsync(frame);
        if(f&0x40)frame=frame.subarray(1);
        if(f&0x01)frame=frame.subarray(4); // data-length indicator
      }
      id3Frame(id,frame,out,v);
    }
    return size+10+(v===4&&(flags&0x10)?10:0);
  }
  async function parseID3v1(blob,out){
    if(blob.size<128)return;
    const a=await read(blob,blob.size-128,128);if(a.length!==128||chars(a,0,3)!=='TAG')return;
    setText(out,'title',decode(a.subarray(3,33),0));setText(out,'artist',decode(a.subarray(33,63),0));setText(out,'album',decode(a.subarray(63,93),0));
    if(a[125]===0&&a[126]>0)setText(out,'trackNumber',a[126]);
  }
  const mp4Fields={['©nam']:'title',['©ART']:'artist',['©alb']:'album',aART:'albumArtist',trkn:'trackNumber',disk:'discNumber',['©lyr']:'lyrics',covr:'art'};
  async function atom(blob,pos,end){
    if(end-pos<8)return null;
    const a=await read(blob,pos,Math.min(16,end-pos),16);if(a.length<8)return null;
    let size=u32(a,0),header=8;
    if(size===1){if(a.length<16)return null;size=u32(a,8)*4294967296+u32(a,12);header=16;}
    else if(size===0)size=end-pos;
    if(!Number.isSafeInteger(size)||size<header||pos+size>end)return null;
    return {type:chars(a,4,4),start:pos+header,end:pos+size};
  }
  async function parseMP4(blob,out){
    let budget=MAX_ATOMS,metadataBudget=MAX_TAG,done=false;
    async function parseItem(item){
      let pos=item.start,freeName='',freeValue=null;
      const key=mp4Fields[item.type];
      if(!key&&item.type!=='----')return;
      while(pos<item.end&&budget-->0){
        const f=await atom(blob,pos,item.end);if(!f)break;pos=f.end;
        if(f.type==='name'&&item.type==='----'){
          if(f.end-f.start>=4&&f.end-f.start<=1024&&metadataBudget>=f.end-f.start-4){metadataBudget-=f.end-f.start-4;freeName=decode(await read(blob,f.start+4,f.end-f.start-4),3).toUpperCase();}
          continue;
        }
        if(f.type!=='data'||f.end-f.start<8)continue;
        const head=await read(blob,f.start,8,8);if(head.length!==8)continue;
        const kind=u32(head,0)&0xffffff,len=f.end-f.start-8;
        if(!Number.isSafeInteger(len)||len<1||len>(key==='art'?MAX_ART:MAX_STRING)||len>metadataBudget)continue;
        metadataBudget-=len;
        const a=await read(blob,f.start+8,len,key==='art'?MAX_ART:MAX_STRING);
        if(key==='art')setArt(out,a,3);
        else if(key==='trackNumber'||key==='discNumber'){if(a.length>=4)setText(out,key,u16(a,2));}
        else if(key)setText(out,key,decode(a,kind===2?2:3));
        else if(item.type==='----')freeValue=decode(a,kind===2?2:3);
      }
      if(item.type==='----'&&freeValue!==null){
        if(freeName==='LYRICS'||freeName==='UNSYNCEDLYRICS')setText(out,'lyrics',freeValue);
        else if(freeName==='SYNCEDLYRICS'&&/\[\d+:\d{2}/.test(freeValue))setTimedLyrics(out,freeValue);
        else if(freeName==='ALBUMARTIST'||freeName==='ALBUM ARTIST')setText(out,'albumArtist',freeValue);
      }
    }
    async function walk(start,end,depth){
      if(depth>5||budget<=0)return;
      for(let pos=start;pos<end&&budget-->0;){
        const f=await atom(blob,pos,end);if(!f)break;pos=f.end;
        if(f.type==='ilst'){
          for(let child=f.start;child<f.end&&budget-->0;){const item=await atom(blob,child,f.end);if(!item)break;child=item.end;await parseItem(item);}
          done=true;
        }else if(f.type==='moov'||f.type==='udta')await walk(f.start,f.end,depth+1);
        else if(f.type==='meta'&&f.end-f.start>=4)await walk(f.start+4,f.end,depth+1);
        if(depth===0&&done)break;
      }
    }
    await walk(0,blob.size,0);
  }
  function parseFlacPicture(a,out){
    if(a.length<32)return;let p=0;
    const getLen=()=>{if(p+4>a.length)return null;const n=u32(a,p);p+=4;return n;};
    const type=getLen(),mimeLength=getLen();
    if(mimeLength===null||mimeLength>a.length-p)return;p+=mimeLength;
    const descLen=getLen();if(descLen===null||descLen>a.length-p)return;p+=descLen;
    if(p+20>a.length)return;p+=16;const len=getLen();
    if(len===null||len>MAX_ART||len>a.length-p)return;
    setArt(out,a.subarray(p,p+len),type);
  }
  const vorbisFields={TITLE:'title',ARTIST:'artist',ALBUM:'album',ALBUMARTIST:'albumArtist','ALBUM ARTIST':'albumArtist',TRACKNUMBER:'trackNumber',TRACK:'trackNumber',DISCNUMBER:'discNumber',DISC:'discNumber',LYRICS:'lyrics',UNSYNCEDLYRICS:'lyrics','UNSYNCED LYRICS':'lyrics'};
  function base64Bytes(value){
    if(typeof atob!=='function'||value.length>Math.ceil((MAX_ART+1024)*4/3))return null;
    try{const b=atob(value),out=new Uint8Array(b.length);for(let i=0;i<b.length;i++)out[i]=b.charCodeAt(i);return out;}catch(_){return null;}
  }
  function parseVorbis(a,out){
    if(a.length<8)return;let p=0;const vendor=u32le(a,p);p+=4;
    if(vendor>a.length-p-4)return;p+=vendor;
    const count=u32le(a,p);p+=4;
    for(let i=0;i<Math.min(count,MAX_ATOMS);i++){
      if(p+4>a.length)break;const len=u32le(a,p);p+=4;
      if(len>a.length-p)break;const bytes=a.subarray(p,p+len);p+=len;
      const sep=bytes.indexOf(61);if(sep<1||sep>100)continue;
      const key=chars(bytes,0,sep).toUpperCase(),valueBytes=bytes.subarray(sep+1);
      if(key==='METADATA_BLOCK_PICTURE'||key==='COVERART'){
        if(valueBytes.length<=Math.ceil((MAX_ART+1024)*4/3)){const picture=base64Bytes(utf8.decode(valueBytes));if(picture){if(key==='METADATA_BLOCK_PICTURE')parseFlacPicture(picture,out);else setArt(out,picture,0);}}
      }else{
        if(valueBytes.length>MAX_STRING)continue;
        const value=decode(valueBytes,3);
        if(vorbisFields[key])setText(out,vorbisFields[key],value);
        else if(key==='SYNCEDLYRICS'||key==='SYNCED LYRICS'){if(/\[\d+:\d{2}/.test(value))setTimedLyrics(out,value);}
      }
    }
  }
  async function parseFLAC(blob,out){
    let p=4,readTotal=0;
    for(let i=0;i<MAX_ATOMS&&p+4<=blob.size;i++){
      const h=await read(blob,p,4,4);if(h.length!==4)break;p+=4;
      const last=!!(h[0]&128),type=h[0]&127,len=u24(h,1);
      if(len>blob.size-p)break;
      if((type===4||type===6)&&len<=MAX_TAG&&readTotal+len<=MAX_TAG){const a=await read(blob,p,len);readTotal+=len;if(type===4)parseVorbis(a,out);else parseFlacPicture(a,out);}
      p+=len;if(last)break;
    }
  }
  const infoFields={INAM:'title',IART:'artist',IPRD:'album',ITRK:'trackNumber',IPRT:'trackNumber',ILYR:'lyrics'};
  async function parseWAV(blob,out){
    let p=12,budget=MAX_ATOMS,metadataBudget=MAX_TAG;
    while(p+8<=blob.size&&budget-->0){
      const a=await read(blob,p,8,8);if(a.length!==8)break;const type=chars(a,0,4),len=u32le(a,4),start=p+8;
      if(len>blob.size-start)break;p=start+len+(len&1);
      if((type==='id3 '||type==='ID3 ')&&len>=10&&len<=metadataBudget){metadataBudget-=len;await parseID3(blob,start,out,Math.min(len-10,MAX_TAG));}
      else if(type==='LIST'&&len>=4){
        const h=await read(blob,start,4,4);if(chars(h)!=='INFO')continue;
        const end=start+len;
        for(let q=start+4;q+8<=end&&budget-->0;){
          const item=await read(blob,q,8,8);if(item.length!==8)break;
          const key=infoFields[chars(item,0,4)],n=u32le(item,4),pos=q+8;
          if(n>end-pos)break;q=pos+n+(n&1);
          if(!key||n>MAX_STRING||n>metadataBudget)continue;
          metadataBudget-=n;
          const valueBytes=await read(blob,pos,n,MAX_STRING);
          let value=utf8.decode(valueBytes);if(value.includes('\uFFFD'))value=latin.decode(valueBytes);
          setText(out,key,value);
        }
      }
    }
  }
  async function readAudioTags(blob){
    const out={};
    if(!blob||typeof blob.slice!=='function'||!Number.isFinite(blob.size)||blob.size<=0)return out;
    try{
      const head=await read(blob,0,12,12);
      if(chars(head,0,3)==='ID3'){await parseID3(blob,0,out);await parseID3v1(blob,out);}
      else if(chars(head,0,4)==='fLaC')await parseFLAC(blob,out);
      else if(chars(head,0,4)==='RIFF'&&chars(head,8,4)==='WAVE')await parseWAV(blob,out);
      else if(['ftyp','moov','free','wide','mdat','skip'].includes(chars(head,4,4)))await parseMP4(blob,out);
      else await parseID3v1(blob,out);
    }catch(_){/* Malformed, truncated, unreadable tags cannot block audio import. */}
    delete out._artType;delete out._timedLyrics;
    return out;
  }
  root.readAudioTags=readAudioTags;
})(typeof window!=='undefined'?window:globalThis);
