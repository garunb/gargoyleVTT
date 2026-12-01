/* Adaptador para Three.js já utilizado pelo gargoyleVTT. Não inicializa renderer nem altera estado. */
(function(root){'use strict';
function createGroup(THREE,scene,texture,engine){
 if(!engine)engine=root.GargoyleRelief;
 if(!engine||!THREE||!texture)throw Error('Motor, Three.js e textura são necessários.');
 const W=scene.gridCols,H=scene.gridRows,scale=scene.metersPerSquare;
 if(scene.version!==4||!['standard','urban'].includes(scene.mode)||!Number.isFinite(W)||!Number.isFinite(H)||W<=0||H<=0||scale!==1.5)throw Error('Cena de relevo inválida.');
 const group=new THREE.Group();group.name='GARGOYLE_RELIEF';
 const roofMat=new THREE.MeshLambertMaterial({map:texture,side:THREE.DoubleSide});
 const geometry=(points,uv,indices)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();return g};
 const uvAt=(x,z)=>[x/W+.5,.5-z/H];
 if(scene.mode==='standard'){
   const n=scene.resolution;if(!Number.isInteger(n)||n<2||n>257||scene.heights?.length!==n*n||!Number.isFinite(scene.maxHeightMeters)||scene.maxHeightMeters<0||scene.heights.some(v=>!Number.isFinite(v)||v<0||v>1))throw Error('Mapa de alturas inválido.');
   if(scene.style==='tactical'){
     // Platôs e rampas planas, com escarpas apenas nas diferenças reais das bordas.
     const top={p:[],uv:[],idx:[]},walls={p:[],uv:[],idx:[]};
     const quad=(out,pts,texcoords)=>{const k=out.p.length/3;out.p.push(...pts.flat());out.uv.push(...texcoords.flat());out.idx.push(k,k+2,k+1,k,k+3,k+2);};
     const at=(i,j)=>engine.tacticalCorners(scene,i,j).map(h=>h/scale);
     for(let j=0;j<H;j++)for(let i=0;i<W;i++){
       const x=i-W/2,z=j-H/2,ys=at(i,j),corners=[[x,z],[x+1,z],[x+1,z+1],[x,z+1]];
       quad(top,corners.map(([a,b],k)=>[a,ys[k],b]),corners.map(([a,b])=>uvAt(a,b)));
       const neighbors=[[i,j-1],[i+1,j],[i,j+1],[i-1,j]];
       for(let k=0;k<4;k++){
         const m=(k+1)%4,other=at(...neighbors[k]),loA=other[(k+3)%4],loB=other[(k+2)%4],hiA=ys[k],hiB=ys[m],da=hiA-loA,db=hiB-loB;
         if(da<=1e-8&&db<=1e-8)continue;
         // Se dois perfis se cruzam, divide a face na interseção.
         const u=da<0?da/(da-db):0,v=db<0?da/(da-db):1;
         const mix=(a,b,t)=>a+(b-a)*t,point=t=>corners[k].map((a,l)=>mix(a,corners[m][l],t));
         const a=point(u),b=point(v),ha=mix(hiA,hiB,u),hb=mix(hiA,hiB,v),la=mix(loA,loB,u),lb=mix(loA,loB,v),inset=.22;
         const inward=([u,v])=>uvAt(u+(x+.5-u)*inset,v+(z+.5-v)*inset);
         quad(walls,[[a[0],ha,a[1]],[b[0],hb,b[1]],[b[0],lb,b[1]],[a[0],la,a[1]]],[uvAt(...a),uvAt(...b),inward(b),inward(a)]);
       }
     }
     group.add(new THREE.Mesh(geometry(top.p,top.uv,top.idx),roofMat));
     if(walls.idx.length){const wallMat=new THREE.MeshLambertMaterial({map:texture,color:0xaaa398,side:THREE.DoubleSide,flatShading:true});group.add(new THREE.Mesh(geometry(walls.p,walls.uv,walls.idx),wallMat));}
   }else{
   const points=[],uv=[],indices=[];for(let j=0;j<n;j++)for(let i=0;i<n;i++){let x=(i/(n-1)-.5)*W,z=(j/(n-1)-.5)*H;points.push(x,scene.heights[j*n+i]*scene.maxHeightMeters/scale,z);uv.push(...uvAt(x,z));if(i<n-1&&j<n-1){let a=j*n+i;indices.push(a,a+n,a+1,a+1,a+n,a+n+1)}}
   group.add(new THREE.Mesh(geometry(points,uv,indices),roofMat));
   }
 }else{
   if(!Array.isArray(scene.volumes)||scene.volumes.length>1000)throw Error('Volumes inválidos.');
   const ground=new THREE.Mesh(new THREE.PlaneGeometry(W,H),roofMat);ground.rotation.x=-Math.PI/2;group.add(ground);
   for(const v of scene.volumes){if(!['building','wall','object','vehicle','ramp'].includes(v.type)||![v.x,v.z,v.w,v.d,v.angle,v.heightMeters].every(Number.isFinite)||v.w<=0||v.d<=0||v.heightMeters<0||v.heightMeters>30)throw Error('Volume inválido.');
     const corners=engine.vertices(v),ys=corners.map(([x,z])=>engine.urbanVolumeHeight(scene,v,x,z)/scale),points=[],uv=[];for(let i=0;i<4;i++){const [x,z]=corners[i];points.push(x,Math.max(.0005,ys[i]),z);uv.push(...uvAt(x,z))}
     const top=new THREE.Mesh(geometry(points,uv,[0,2,1,0,3,2]),roofMat);top.userData.reliefVolumeId=v.id;group.add(top);
     const color=Array.isArray(v.color)&&v.color.length===3?v.color:[150,150,150];const wallMat=new THREE.MeshLambertMaterial({color:new THREE.Color(`rgb(${color.map(c=>Math.max(0,Math.min(255,Math.round(Number(c)||0)))).join(',')})`),side:THREE.DoubleSide});
     const sidePoints=[],sideUV=[],sideIndices=[];for(let i=0;i<4;i++){let a=corners[i],b=corners[(i+1)%4],k=i*4;sidePoints.push(a[0],0,a[1],b[0],0,b[1],b[0],ys[(i+1)%4],b[1],a[0],ys[i],a[1]);sideUV.push(0,0,1,0,1,1,0,1);sideIndices.push(k,k+1,k+2,k,k+2,k+3)}
     const side=new THREE.Mesh(geometry(sidePoints,sideUV,sideIndices),wallMat);side.userData.reliefVolumeId=v.id;group.add(side);
   }
 }
 return group;
}
function disposeGroup(group){const materials=new Set();group.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material)materials.add(o.material)});for(const m of materials)m.dispose();/* textura pertence ao chamador */}
const api={createGroup,disposeGroup};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GargoyleReliefThree=api;
})(typeof globalThis!=='undefined'?globalThis:this);
