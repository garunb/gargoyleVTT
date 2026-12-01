/* gargoyleVTT — regras comuns de combate (cliente e servidor). Sem dependências. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.GargoyleCombatRules=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  // Diagonais custam duas células; em empates, prefira menos segmentos.
  const dirs=[[1,-1],[1,1],[-1,1],[-1,-1],[0,-1],[1,0],[0,1],[-1,0]];
  function facing(dx,dy){return (Math.round(Math.atan2(dx,dy)*180/Math.PI)+360)%360;}
  function routeFacing(origin,cells){const end=cells[cells.length-1],prev=cells[cells.length-2]||origin;return facing(end.x-prev.x,end.y-prev.y);}
  const clean=(x)=>String(x??'').trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  function initiativeBonus(sheet){
    if(!sheet)return 0;
    const s=(sheet.skills||[]).find(x=>clean(x.name)==='iniciativa');
    if(s){
      const attr=(sheet.attributes||[]).find(a=>clean(a.key)===clean(s.attribute));
      if(attr&&Number.isFinite(Number(attr.value))&&Number.isFinite(Number(s.training))&&Number.isFinite(Number(s.other)))
        return Math.floor(Number(sheet.level||0)/2)+Number(attr.value)+Number(s.training)+Number(s.other);
      const total=Number(s.total);if(Number.isFinite(total))return total;
      return 0;
    }
    const dex=(sheet.attributes||[]).find(a=>clean(a.key)==='des');
    return Math.floor(Number(sheet.level||0)/2)+(Number(dex?.value)||0);
  }
  function steps(token){return Math.max(0,Math.min(100,Math.floor((Number(token.moveMeters)||6)/1.5)));}
  function validCell(x,y,token,board){return Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x+(token.size||1)<=board.width&&y+(token.size||1)<=board.height;}
  function blocked(x,y,token,tokens){const size=token.size||1;
    return tokens.some(other=>other.id!==token.id&&!other.dead&&x<other.gridX+(other.size||1)&&x+size>other.gridX&&y<other.gridY+(other.size||1)&&y+size>other.gridY);
  }
  function reachable(token,tokens,board,maxSteps){
    if(!token||!board)return new Map();
    const limit=Math.max(0,Math.min(200,Math.floor(Number(maxSteps)||0)));
    const key=(x,y)=>x+','+y;
    const origin={x:token.gridX,y:token.gridY,dist:0,hops:0,prev:null};
    const found=new Map([[key(origin.x,origin.y),origin]]);
    const buckets=Array.from({length:limit+1},()=>[]);buckets[0].push(origin);
    const clear=(x,y)=>validCell(x,y,token,board)&&!blocked(x,y,token,tokens);
    // Dijkstra com custos inteiros 1/2; empates preferem diagonais quando livres.
    for(let cost=0;cost<limit;cost++)for(const node of buckets[cost]){
      if(found.get(key(node.x,node.y))!==node)continue;
      for(const [dx,dy] of dirs){
        const diagonal=dx!==0&&dy!==0,dist=cost+(diagonal?2:1);
        if(dist>limit)continue;
        const x=node.x+dx,y=node.y+dy,k=key(x,y),hops=node.hops+1;
        if(!clear(x,y))continue;
        // Não atravessar quinas ocupadas, inclusive para bases 2x2.
        if(diagonal&&(!clear(node.x+dx,node.y)||!clear(node.x,node.y+dy)))continue;
        const old=found.get(k);
        if(old&&(old.dist<dist||(old.dist===dist&&old.hops<=hops)))continue;
        const next={x,y,dist,hops,prev:key(node.x,node.y)};found.set(k,next);buckets[dist].push(next);
      }
    }
    return found;
  }
  function path(token,tokens,board,x,y,available){
    const map=reachable(token,tokens,board,available),last=map.get(x+','+y);
    if(!last)throw Error('Destino inacessível ou deslocamento esgotado.');
    if(!last.dist)throw Error('Escolha outra célula.');
    const result=[];let current=last;
    while(current&&current.prev){result.unshift({x:current.x,y:current.y});current=map.get(current.prev);}
    return {cost:last.dist,cells:result};
  }
  function turn(combat){return combat?.enabled?combat.order?.[combat.index]||null:null;}
  function empty(){return {enabled:false,order:[],index:0,round:1,used:{}};}
  function clone(x){return JSON.parse(JSON.stringify(x));}
  return Object.freeze({initiativeBonus,steps,validCell,blocked,reachable,path,routeFacing,facing,turn,empty,clone});
});
