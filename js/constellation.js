/* Stylized constellation/asterism line figures, not navigational sky charts.
   The filled region follows actual playback time, independent of the audio signal. */
'use strict';
const NocturneConstellation=(()=>{
 const skies=[
  {name:'カシオペヤ座',latin:'Cassiopeia',stars:[[14,20,2.2],[84,62,2.8],[160,27,3.0],[233,69,2.4],[346,24,2.0]],links:[[0,1],[1,2],[2,3],[3,4]]},
  {name:'北斗七星',latin:'Ursa Major · Big Dipper',stars:[[14,25,2.5],[76,18,2.3],[142,41,2.3],[207,41,2.2],[230,77,2.4],[340,75,2.4],[346,29,2.8]],links:[[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,3]]},
  {name:'オリオン座',latin:'Orion',stars:[[14,21,3],[31,81,2.6],[141,48,2.3],[178,51,2.5],[214,56,2.5],[346,18,3.1],[327,81,2.4]],links:[[0,2],[1,2],[2,3],[3,4],[4,5],[4,6]]},
  {name:'はくちょう座',latin:'Cygnus · Northern Cross',stars:[[14,48,3],[126,49,2.1],[179,47,2.6],[346,50,2.3],[170,8,2.1],[194,87,2.3]],links:[[0,1],[1,2],[2,3],[4,2],[2,5]]},
  {name:'こと座',latin:'Lyra',stars:[[14,20,3.4],[119,43,1.9],[155,72,2.0],[282,82,2.3],[346,36,2.2]],links:[[0,1],[1,2],[2,3],[3,4],[4,1]]},
  {name:'夏の大三角',latin:'Summer Triangle',stars:[[14,71,3.1],[167,13,3.3],[346,77,2.9]],links:[[0,1],[1,2],[2,0]]}
 ];
 const hash=s=>{let n=2166136261;for(let i=0;i<s.length;i++)n=Math.imul(n^s.charCodeAt(i),16777619);return n>>>0};
 const choose=t=>skies[t?hash([t.title,t.artist,t.filename].join('|'))%skies.length:0];
 const NS='http://www.w3.org/2000/svg';
 function el(name,attrs={}){const n=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n}
 function create(svg,name){
  let current=null,clipRect,cursor,progress=0;
  function draw(fraction=progress){
   progress=Math.max(0,Math.min(1,Number(fraction)||0));if(!clipRect)return;
   // The seek range maps over the entire chart; generous end padding allows stars' glow to complete.
   const x=360*progress;clipRect.setAttribute('width',x);cursor.setAttribute('cx',Math.min(356,Math.max(4,x)));cursor.setAttribute('opacity',progress===0||progress===1?'.0':'1');
   svg.dataset.progress=progress.toFixed(3);
  }
  function select(track){
   const sky=choose(track);if(sky===current)return;current=sky;svg.replaceChildren();svg.dataset.constellation=sky.latin;name.textContent=sky.name;name.title=sky.latin;
   const defs=el('defs'),clip=el('clipPath',{id:'celestialProgressClip'});clipRect=el('rect',{x:0,y:0,width:0,height:96});clip.append(clipRect);defs.append(clip);
   const glow=el('radialGradient',{id:'celestialStarGlow'});glow.append(el('stop',{offset:0,'stop-color':'#ead4a5','stop-opacity':'.62'}),el('stop',{offset:1,'stop-color':'#d1b17a','stop-opacity':'0'}));defs.append(glow);svg.append(defs);
   const backdrop=el('g',{opacity:'.56'});for(let i=0;i<30;i++){const x=8+hash(sky.latin+'x'+i)%344,y=5+hash(sky.latin+'y'+i)%86,r=(i%7===0?.85:.44);backdrop.append(el('circle',{cx:x,cy:y,r,fill:i%5===0?'#d7c39a':'#a5cdd5',opacity:.26+(i%4)*.14}))}
   svg.append(backdrop,el('path',{d:'M4 92 H356',stroke:'#62818b','stroke-width':'.65','stroke-opacity':'.46','stroke-dasharray':'1 4'}));
   function layer(active){const group=el('g',active?{'clip-path':'url(#celestialProgressClip)'}:{});for(const [a,b] of sky.links){const p=sky.stars[a],q=sky.stars[b];group.append(el('line',{x1:p[0],y1:p[1],x2:q[0],y2:q[1],stroke:active?'#dbbd81':'#547f8a','stroke-width':active?'1.55':'1.1','stroke-opacity':active?'1':'.84','stroke-linecap':'round','vector-effect':'non-scaling-stroke'}))}
    for(const [x,y,r] of sky.stars){if(active)group.append(el('circle',{cx:x,cy:y,r:r*3.7,fill:'url(#celestialStarGlow)'}));group.append(el('circle',{cx:x,cy:y,r:active?r:r*.84,fill:active?'#f5dfad':'#a4c8ce',opacity:active?'1':'.85'}));}
    return group;
   }
   svg.append(layer(false),layer(true));
   cursor=el('circle',{cx:4,cy:92,r:2.5,fill:'#e6c790',opacity:0});svg.append(cursor);draw();
  }
  select(null);return {select,draw};
 }
 return {create,choose,skies};
})();
