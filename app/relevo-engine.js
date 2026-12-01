/* gargoyleVTT - motor de relevo v4. Coordenadas em quadrados, alturas em metros. */
(function(root){'use strict';
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const finite=(v,d)=>Number.isFinite(Number(v))?Number(v):d;
function contains(v,x,z){let a=-v.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a),dx=x-v.x,dz=z-v.z;return Math.abs(dx*c-dz*s)<=v.w/2&&Math.abs(dx*s+dz*c)<=v.d/2;}
function vertices(v){let a=v.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>[v.x+i*v.w/2*c-j*v.d/2*s,v.z+i*v.w/2*s+j*v.d/2*c]);}
function sample(source,w,h){const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(source,0,0,w,h);return g.getImageData(0,0,w,h).data;}
function naturalPixels(a,N=129,opts={}){const L=N*N,r=clamp(Math.round(finite(opts.smooth,6)),1,12),details=clamp(finite(opts.detail,.12));if(a.length!==L*4)throw Error('Imagem de relevo inválida');
function blur(a,r){let b=new Float32Array(L),c=new Float32Array(L);for(let y=0;y<N;y++)for(let x=0;x<N;x++){let sum=0;for(let j=-r;j<=r;j++)sum+=a[y*N+clamp(x+j,0,N-1)];b[y*N+x]=sum/(r*2+1)}for(let y=0;y<N;y++)for(let x=0;x<N;x++){let sum=0;for(let j=-r;j<=r;j++)sum+=b[clamp(y+j,0,N-1)*N+x];c[y*N+x]=sum/(r*2+1)}return c}
function percentile(a,p){let b=Array.from(a).sort((a,b)=>a-b);return b[Math.floor((b.length-1)*p)]}
let feature=new Float32Array(L);for(let i=0;i<L;i++){let R=a[i*4]/255,G=a[i*4+1]/255,B=a[i*4+2]/255,Y=.2126*R+.7152*G+.0722*B,s=Math.max(R,G,B)-Math.min(R,G,B);let water=clamp((B-R-.025)*5)*clamp((B-G+.07)*5),stone=clamp((.24-s)*4)*clamp((Y-.25)*2.2),foliage=clamp((G-R+.035)*3)*clamp((G-B+.02)*2);feature[i]=.40+stone*.44+foliage*.07-water*.52+(Y-.5)*.12}let broad=blur(blur(feature,r),Math.max(1,Math.round(r*.7))),fine=blur(feature,2),lo=percentile(broad,.05),hi=percentile(broad,.95),base=new Float32Array(L);for(let i=0;i<L;i++){let v=clamp((broad[i]-lo)/Math.max(.14,hi-lo));base[i]=clamp(broad[i]*.55+v*.45+details*(fine[i]-broad[i])*.6)}return blur(base,1);}
function natural(source,opts={}){return naturalPixels(sample(source,129,129),129,opts);}
// Rampas urbanas: retângulos manuais conectados compartilham um plano inclinado.
const bounds=v=>({l:v.x-v.w/2,r:v.x+v.w/2,t:v.z-v.d/2,b:v.z+v.d/2});
function connected(a,b){const A=bounds(a),B=bounds(b),x=Math.min(A.r,B.r)-Math.max(A.l,B.l),z=Math.min(A.b,B.b)-Math.max(A.t,B.t);return x>=-1e-6&&z>=-1e-6&&(x>1e-6||z>1e-6);}
function mergeRampRects(volumes){
 const list=volumes.map(v=>({...v}));let changed=true;
 while(changed){changed=false;outer:for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
 const a=list[i],b=list[j];if(a.type!=='ramp'||b.type!=='ramp'||!connected(a,b))continue;
 const A=bounds(a),B=bounds(b),l=Math.min(A.l,B.l),r=Math.max(A.r,B.r),t=Math.min(A.t,B.t),bt=Math.max(A.b,B.b);
 const overlap=Math.max(0,Math.min(A.r,B.r)-Math.max(A.l,B.l))*Math.max(0,Math.min(A.b,B.b)-Math.max(A.t,B.t));
 if(Math.abs((r-l)*(bt-t)-(a.w*a.d+b.w*b.d-overlap))>1e-6)continue;
 list[i]={...a,x:(l+r)/2,z:(t+bt)/2,w:r-l,d:bt-t,axis:(r-l>=bt-t?'x':'z')};list.splice(j,1);changed=true;break outer;
 }}return list;
}
const urbanRampCache=new WeakMap();
function urbanRampProfiles(scene){
 let cached=urbanRampCache.get(scene);if(cached)return cached;
 const ramps=scene.volumes.filter(v=>v.type==='ramp'),solids=scene.volumes.filter(v=>v.type!=='ramp'),map=new Map(),seen=new Set();
 const solidHeight=(x,z)=>{let h=0;for(const v of solids)if(contains(v,x,z))h=Math.max(h,v.heightMeters);return h;};
 for(const seed of ramps){if(seen.has(seed.id))continue;const group=[seed];seen.add(seed.id);
 for(let k=0;k<group.length;k++)for(const v of ramps)if(!seen.has(v.id)&&connected(group[k],v)){seen.add(v.id);group.push(v);}
 const bs=group.map(bounds),l=Math.min(...bs.map(b=>b.l)),r=Math.max(...bs.map(b=>b.r)),t=Math.min(...bs.map(b=>b.t)),b=Math.max(...bs.map(b=>b.b));
 // Só as extremidades exteriores do grupo ancoram a inclinação. As duas
 // amostras adjacentes permitem ligar o chão ao topo, inclusive quando encostam.
 function edgeHeight(axis,sign){let h=0;const edge=axis==='x'?(sign<0?l:r):(sign<0?t:b);
 for(const B of bs){const e=axis==='x'?(sign<0?B.l:B.r):(sign<0?B.t:B.b);if(Math.abs(e-edge)>1e-6)continue;
 const lo=axis==='x'?B.t:B.l,hi=axis==='x'?B.b:B.r,n=Math.max(2,Math.ceil((hi-lo)*12));
 for(let i=0;i<=n;i++){const cross=lo+(hi-lo)*(i+.1)/(n+.2);for(const offset of [-.12,-.025,0,.025,.12]){const u=edge+offset;h=Math.max(h,axis==='x'?solidHeight(u,cross):solidHeight(cross,u));}}}return h;
 }
 const x0=edgeHeight('x',-1),x1=edgeHeight('x',1),z0=edgeHeight('z',-1),z1=edgeHeight('z',1);
 const dx=Math.abs(x1-x0),dz=Math.abs(z1-z0);const axis=Math.abs(dx-dz)<1e-6?(r-l>b-t?'x':r-l<b-t?'z':seed.axis||'x'):(dx>dz?'x':'z');
 const profile={axis,start:axis==='x'?l:t,end:axis==='x'?r:b,low:axis==='x'?x0:z0,high:axis==='x'?x1:z1,ids:group.map(v=>v.id)};
 for(const v of group)map.set(v.id,profile);
 }urbanRampCache.set(scene,map);return map;
}
function urbanVolumeHeight(scene,v,x,z){if(v.type!=='ramp')return v.heightMeters;const p=urbanRampProfiles(scene).get(v.id);if(!p)return 0;const u=clamp(((p.axis==='x'?x:z)-p.start)/Math.max(.00001,p.end-p.start));return p.low+(p.high-p.low)*u;}
// Índice espacial por célula, construído uma vez para cada cena validada.
const spatial=new WeakMap();
function urbanHeight(scene,x,z){
 let index=spatial.get(scene);
 if(!index){index=new Map();for(const v of scene.volumes){const corners=vertices(v),xs=corners.map(p=>p[0]),zs=corners.map(p=>p[1]);const a=v.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a),item={v,c,s};for(let i=Math.floor(Math.min(...xs));i<=Math.floor(Math.max(...xs));i++)for(let j=Math.floor(Math.min(...zs));j<=Math.floor(Math.max(...zs));j++){const k=i+','+j;let cell=index.get(k);if(!cell){cell=[];index.set(k,cell)}cell.push(item);}}spatial.set(scene,index);}
 let height=0;for(const {v,c,s} of index.get(Math.floor(x)+','+Math.floor(z))||[]){const dx=x-v.x,dz=z-v.z;if(Math.abs(dx*c+dz*s)<=v.w/2&&Math.abs(-dx*s+dz*c)<=v.d/2)height=Math.max(height,urbanVolumeHeight(scene,v,x,z));}return height;
}
function continuousHeight(scene,x,z){if(!scene||!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>scene.gridCols/2||Math.abs(z)>scene.gridRows/2)return 0; if(scene.mode==='urban')return urbanHeight(scene,x,z);const n=scene.resolution,u=clamp(x/scene.gridCols+.5)*(n-1),v=clamp(z/scene.gridRows+.5)*(n-1),i=Math.floor(u),j=Math.floor(v),i1=Math.min(i+1,n-1),j1=Math.min(j+1,n-1),a=u-i,b=v-j,f=scene.heights;const h00=f[j*n+i],h10=f[j*n+i1],h01=f[j1*n+i],h11=f[j1*n+i1];return (a+b<=1?h00+(h10-h00)*a+(h01-h00)*b:h11+(h01-h11)*(1-a)+(h10-h11)*(1-b))*scene.maxHeightMeters;}
// Terreno tático: uma altura constante por quadrado, calculada a partir da imagem suavizada.
const tacticalCache=new WeakMap();
function tacticalHeights(scene){
 let cached=tacticalCache.get(scene);if(cached)return cached;
 const W=scene.gridCols,H=scene.gridRows,step=scene.stepMeters,values=new Float64Array(W*H);
 if(scene.cellLevels){values.set(scene.cellLevels);tacticalCache.set(scene,values);return values;}
 let min=Infinity;
 for(let j=0;j<H;j++)for(let i=0;i<W;i++){
   let sum=0;for(const dz of [.2,.5,.8])for(const dx of [.2,.5,.8])sum+=continuousHeight(scene,i-W/2+dx,j-H/2+dz);
   const h=sum/9;values[j*W+i]=h;min=Math.min(min,h);
 }
 const limit=Math.floor((scene.maxHeightMeters+1e-9)/step)*step;
 for(let i=0;i<values.length;i++)values[i]=Math.min(limit,Math.max(0,Math.round((values[i]-min)/step)*step));
 tacticalCache.set(scene,values);return values;
}
// Rampas determinísticas: um platô desce até o vizinho inferior, mantendo
// a outra extremidade conectada a um platô da mesma altura. Alturas em metros.
const rampCache=new WeakMap();
function tacticalRamps(scene){
 let cached=rampCache.get(scene);if(cached)return cached;
 const W=scene.gridCols,H=scene.gridRows,levels=tacticalHeights(scene),ramps=new Map(),reserved=new Set(),candidates=[];
 const density=scene.rampPercent||0,step=scene.stepMeters;
 const dirs=[[0,-1],[1,0],[0,1],[-1,0]];
 const hash=(i,k)=>{let h=Math.imul(i+1,0x9e3779b1)^Math.imul(k+1,0x85ebca6b);h=Math.imul(h^(h>>>16),0x7feb352d);return ((h^(h>>>15))>>>0)/4294967296;};
 const at=(i,j)=>i>=0&&j>=0&&i<W&&j<H?j*W+i:-1;
 if(density>0)for(let j=0;j<H;j++)for(let i=0;i<W;i++){
   const id=j*W+i,high=levels[id];
   for(let k=0;k<4;k++){
     const [dx,dz]=dirs[k],low=at(i+dx,j+dz),back=at(i-dx,j-dz);
     if(low<0||back<0||Math.abs(high-levels[low]-step)>1e-7||Math.abs(high-levels[back])>1e-7)continue;
     const rank=hash(id,k);if(rank*100>=density)continue;
     candidates.push({id,k,low,back,rank});
   }
 }
 candidates.sort((a,b)=>a.rank-b.rank||a.id-b.id||a.k-b.k);
 for(const c of candidates){if(reserved.has(c.id)||ramps.has(c.id)||ramps.has(c.low)||ramps.has(c.back))continue;
   const high=levels[c.id],corners=[high,high,high,high];corners[c.k]=corners[(c.k+1)%4]=levels[c.low];
   ramps.set(c.id,corners);reserved.add(c.low);reserved.add(c.back);
 }
 rampCache.set(scene,ramps);return ramps;
}
function tacticalCorners(scene,i,j){
 const W=scene.gridCols,H=scene.gridRows;if(i<0||j<0||i>=W||j>=H)return [0,0,0,0];
 const id=j*W+i,h=tacticalHeights(scene)[id];return tacticalRamps(scene).get(id)||[h,h,h,h];
}
function tacticalCellHeight(scene,i,j,u,v){const [a,b,c,d]=tacticalCorners(scene,i,j);return a+(b-a)*clamp(u)+(d-a)*clamp(v);}
function heightAt(scene,x,z){
 if(!scene||!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>scene.gridCols/2||Math.abs(z)>scene.gridRows/2)return 0;
 if(scene.mode==='standard'&&scene.style==='tactical'){
   const W=scene.gridCols,H=scene.gridRows,i=clamp(Math.floor(x+W/2),0,W-1),j=clamp(Math.floor(z+H/2),0,H-1);
   return tacticalCellHeight(scene,i,j,x+W/2-i,z+H/2-j);
 }
 return continuousHeight(scene,x,z);
}
function validate(scene,W,H){
 if(scene==null)return null;
 const fail=()=>{throw Error('Relevo inválido ou incompatível com o mapa.');};
 const num=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
 if(!scene||scene.version!==4||scene.gridCols!==W||scene.gridRows!==H||scene.metersPerSquare!==1.5||!Number.isInteger(W)||!Number.isInteger(H)||!num(W,1,80)||!num(H,1,80))fail();
 const base={version:4,mode:scene.mode,gridCols:W,gridRows:H,metersPerSquare:1.5};
 if(scene.mode==='standard'){
  const n=scene.resolution;if(n!==129||!Array.isArray(scene.heights)||scene.heights.length!==n*n||!scene.heights.every(x=>num(x,0,1))||!num(scene.maxHeightMeters,0,12))fail();
  if(scene.style!==undefined&&scene.style!=='tactical')fail();
  if(scene.style==='tactical'&&(!num(scene.stepMeters,.25,1.5)||Math.abs(scene.stepMeters*4-Math.round(scene.stepMeters*4))>1e-9))fail();
  if(scene.cellLevels!==undefined&&(scene.style!=='tactical'||!Array.isArray(scene.cellLevels)||scene.cellLevels.length!==W*H||!scene.cellLevels.every(x=>num(x,0,12))))fail();
  if(scene.rampPercent!==undefined&&(scene.style!=='tactical'||!num(scene.rampPercent,0,100)||!Number.isInteger(scene.rampPercent)))fail();
  return {...base,resolution:n,heights:scene.heights.map(x=>Math.round(x*10000)/10000),maxHeightMeters:scene.maxHeightMeters,...(scene.cellLevels?{cellLevels:scene.cellLevels.map(x=>Math.round(x*1000)/1000)}:{}),...(scene.style==='tactical'?{style:'tactical',stepMeters:scene.stepMeters,...(scene.rampPercent!==undefined?{rampPercent:scene.rampPercent}:{})}:{})};
 }
 if(scene.mode!=='urban'||!Array.isArray(scene.volumes)||scene.volumes.length>140)fail();
 const ids=new Set();const volumes=scene.volumes.map(v=>{
  if(!v||!Number.isInteger(v.id)||v.id<1||v.id>1000000||ids.has(v.id)||!['building','wall','object','vehicle','ramp'].includes(v.type)||!num(v.x,-W/2,W/2)||!num(v.z,-H/2,H/2)||!num(v.w,.05,Math.hypot(W,H))||!num(v.d,.05,Math.hypot(W,H))||!num(v.angle,-180,180)||!num(v.heightMeters,0,30)||!vertices(v).every(([x,z])=>Math.abs(x)<=W/2+.002&&Math.abs(z)<=H/2+.002))fail();
  if(v.type==='ramp'&&(v.angle!==0||!['x','z'].includes(v.axis)))fail();
  ids.add(v.id);return {id:v.id,type:v.type,...(v.type==='ramp'?{axis:v.axis}:{}),x:v.x,z:v.z,w:v.w,d:v.d,angle:v.angle,heightMeters:v.heightMeters,color:Array.isArray(v.color)&&v.color.length===3&&v.color.every(c=>num(c,0,255))?v.color.slice():[150,150,150],auto:v.auto===true};
 });return {...base,volumes};
}
function editTactical(scene,a,b,tool,value){
 const W=scene.gridCols,H=scene.gridRows;scene=validate(scene,W,H);if(scene?.style!=='tactical')throw Error('Terreno poligonal necessário.');
 if(!['raise','lower','level','flatten'].includes(tool)||!Number.isFinite(value)||value<0||value>12||![a.x,a.y,b.x,b.y].every(Number.isInteger))throw Error('Edição inválida.');
 const levels=Array.from(tacticalHeights(scene));
 for(let j=Math.max(0,Math.min(a.y,b.y));j<=Math.min(H-1,Math.max(a.y,b.y));j++)for(let i=Math.max(0,Math.min(a.x,b.x));i<=Math.min(W-1,Math.max(a.x,b.x));i++){const k=j*W+i;levels[k]=Math.round(clamp(tool==='raise'?levels[k]+value:tool==='lower'?levels[k]-value:tool==='level'?value:0,0,12)*1000)/1000;}
 return validate({...scene,cellLevels:levels},W,H);
}
const api=Object.freeze({editTactical,naturalPixels,natural,vertices,contains,heightAt,urbanVolumeHeight,urbanRampProfiles,mergeRampRects,tacticalHeights,tacticalRamps,tacticalCorners,tacticalCellHeight,validate});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GargoyleRelief=api;
})(typeof globalThis!=='undefined'?globalThis:this);
