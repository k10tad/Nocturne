'use strict';
// LRC timestamps are minutes:seconds[.fraction], or hours:minutes:seconds.
function parseCueTime(value){
 const s=String(value||'').trim().replace(',', '.');
 const m=s.match(/^(?:(\d+):)?(\d+):([0-5]?\d)(?:\.(\d{1,3}))?$/);
 if(!m)return null;
 const seconds=Number(m[1]||0)*3600+Number(m[2])*60+Number(m[3])+Number((m[4]||'').padEnd(3,'0'))/1000;
 return Number.isFinite(seconds)&&seconds<=359999.999?seconds:null;
}
function lyricsForDisplay(value){
 const raw=String(value||'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 const lines=raw.split('\n'),out=[];
 const timed=lines.some(line=>{const m=line.trimStart().match(/^\[([^\]]+)\]/);return m&&parseCueTime(m[1])!==null});
 if(!timed)return raw.trim();
 for(let line of lines){
  if(/^\s*\[(?:ar|al|ti|au|by|re|ve|length|offset)\s*:/i.test(line))continue;
  let rest=line.trimStart(),found=false;
  while(rest.startsWith('[')){const end=rest.indexOf(']');if(end<0||parseCueTime(rest.slice(1,end))===null)break;found=true;rest=rest.slice(end+1)}
  out.push(found?rest.trim():line);
 }
 return out.join('\n').trim();
}
async function readLyricsFile(file){if(!(file instanceof Blob)||file.size>2*1024*1024)throw new Error('歌詞ファイルは2MB以内にしてくれ。');const buf=new Uint8Array(await file.arrayBuffer());let dec='utf-8';if(buf[0]===255&&buf[1]===254)dec='utf-16le';else if(buf[0]===254&&buf[1]===255)dec='utf-16be';let str;try{str=new TextDecoder(dec,{fatal:true}).decode(buf)}catch{try{str=new TextDecoder('shift_jis',{fatal:true}).decode(buf)}catch{throw new Error('UTF-8、UTF-16、Shift_JIS形式の歌詞を選んでくれ。')}}return str.replace(/^\uFEFF/,'')}
