'use strict';
/* gargoyleVTT alpha 0.3.6 — HTTP + WebSocket sem npm, apenas Node.js 18+. */
const http=require('http'),fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
const PORT=Number(process.env.PORT||3000),ROOT=__dirname;
const rooms=new Map(),clients=new Set();
const rules=require('./ficha-regras.js');
const diceStyle=require('./dados-estilo.js');
const catalogRules=require('./catalogo-regras.js');
const combatRules=require('./combate-regras.js');
const reliefEngine=require('./relevo-engine.js');
const pdfImporter=require('./importar-ficha-pdf.js');
const catalogData=require('./catalogo-t20-garu.json');
const catalogIndex=new Map(catalogData.map(x=>[catalogRules.id(x),x]));
const rid=(n=12)=>crypto.randomBytes(n).toString('hex');
const bad=(msg)=>{throw Error(msg)};
function addresses(){return [...new Set(Object.values(os.networkInterfaces()).flat().filter(i=>i&&i.family==='IPv4'&&!i.internal).map(i=>i.address))];}
function handleHTTP(req,res){let pathname;try{pathname=new URL(req.url,'http://localhost').pathname;}catch(_){res.writeHead(400);return res.end();}
  if(pathname==='/api/sheet/parse'){
    if(req.method!=='POST'){res.writeHead(405);return res.end('Use POST');}
    if(!/^application\/pdf(?:;|$)/i.test(req.headers['content-type']||'')){res.writeHead(415,{'Content-Type':'application/json'});return res.end(JSON.stringify({error:'Envie um arquivo PDF.'}));}
    if(Number(req.headers['content-length']||0)>10*1024*1024){res.writeHead(413);return res.end('Arquivo maior que 10 MB.');}
    let count=0,parts=[],done=false;
    req.on('data',chunk=>{if(done)return;count+=chunk.length;if(count>10*1024*1024){done=true;parts=[];res.writeHead(413,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'O PDF deve ter até 10 MB.'}));return;}parts.push(chunk);});
    req.on('end',()=>{if(done)return;try{const doc=pdfImporter.parsePdfSheet(Buffer.concat(parts),decodeURIComponent(String(req.headers['x-sheet-filename']||'ficha.pdf')).slice(0,170));res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({sheet:doc,fieldsImported:true}));}
      catch(err){res.writeHead(422,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify({error:err.message||'Falha ao importar ficha.'}));}});return;
  }
  if(pathname==='/api/network'){let publicUrl=null;try{const u=fs.readFileSync(path.join(ROOT,'.garu-public-url'),'utf8').trim();if(/^https:\/\/[a-z0-9.-]+$/i.test(u))publicUrl=u;}catch(_){}res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify({addresses:addresses(),port:PORT,publicUrl}));}
  const allowed={'/':'index.html','/index.html':'index.html','/rede.js':'rede.js','/dados-estilo.js':'dados-estilo.js','/relevo-engine.js':'relevo-engine.js','/relevo-three.js':'relevo-three.js','/combate-regras.js':'combate-regras.js','/catalogo.js':'catalogo.js','/catalogo-t20-garu.json':'catalogo-t20-garu.json','/fichas.js':'fichas.js','/ficha-regras.js':'ficha-regras.js','/ficha-de-ghart.pdf':'ficha-de-ghart.pdf'};
  const file=allowed[pathname];if(!file){res.writeHead(404);return res.end('Not found');}
  fs.readFile(path.join(ROOT,file),(err,data)=>{if(err){res.writeHead(500);return res.end('File unavailable');}res.writeHead(200,{'Content-Type':file.endsWith('.pdf')?'application/pdf':file.endsWith('.js')?'application/javascript; charset=utf-8':file.endsWith('.json')?'application/json; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data);});
}
const server=http.createServer(handleHTTP);
function send(c,obj){if(!c||c.socket.destroyed)return;const payload=Buffer.from(JSON.stringify(obj));if(payload.length>30e6)return;
 const h=payload.length<126?Buffer.from([129,payload.length]):payload.length<65536?Buffer.from([129,126,payload.length>>8,payload.length&255]):Buffer.alloc(10);
 if(payload.length>=65536){h[0]=129;h[1]=127;h.writeBigUInt64BE(BigInt(payload.length),2);}c.socket.write(Buffer.concat([h,payload]));}
function event(c,name,data){send(c,{event:name,data});}
function participants(room){return [...room.members.values()].map(m=>({id:m.id,name:m.name,role:m.role,connected:!!m.client}));}
function chatEvent(room,entry){
 const msg={id:rid(7),at:Date.now(),...entry};room.chat.push(msg);if(room.chat.length>100)room.chat.shift();roomBroadcast(room,'room:chat',msg);return msg;
}
function systemEvent(room,content){chatEvent(room,{kind:'system',text:content});}
function roomNotify(room){const p={participants:participants(room),paused:!room.host?.client};for(const m of room.members.values())if(m.client)event(m.client,'room:members',p);}
function roomBroadcast(room,name,data){for(const m of room.members.values())if(m.client)event(m.client,name,data);}
function canSeeSheet(member,sheet){return member.role==='host'||sheet.ownerId===member.id||sheet.grants?.includes(member.id);}
function snapshot(room,member){return {...room.state,tokens:[...room.state.tokens],dice:[...room.state.dice],
 sheets:room.state.sheets.filter(s=>canSeeSheet(member,s))};}
function sheetMutation(room,c,type,payload){
 room.state.revision++;const revision=room.state.revision;
 for(const m of room.members.values())if(m.client){const publicPayload={...payload};
   if(publicPayload.sheet&&!canSeeSheet(m,publicPayload.sheet))publicPayload.sheet=null;
   event(m.client,'room:mutation',{type,payload:publicPayload,revision,source:c.member.id});}
 return {revision};
}
function validSheet(raw,ownerId=null){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))bad('Ficha inválida.');
 const data=JSON.parse(JSON.stringify(raw));
 if(JSON.stringify(data).length>120000)bad('Ficha muito grande.');
 if(typeof data.id!=='string'||!data.id||data.id.length>90)bad('ID da ficha inválido.');
 data.name=String(data.name||'Personagem').slice(0,60);
 data.class=String(data.class||'').slice(0,80);
 data.category=['player','npc','enemy'].includes(data.category)?data.category:'player';
 data.ownerId=ownerId;
 data.grants=[];
 for(const f of ['pvMax','pmMax','pvCurrent','pmCurrent','defense','speed']){
   const n=Number(data[f]);if(!Number.isFinite(n)||Math.abs(n)>99999)bad('Valor inválido em '+f);data[f]=n;
 }
 if(!Array.isArray(data.attributes)||data.attributes.length!==6||!Array.isArray(data.skills)||data.skills.length>70||
    !Array.isArray(data.attacks)||data.attacks.length>50||!Array.isArray(data.powers)||data.powers.length>120||
    !Array.isArray(data.spells)||data.spells.length>120||!Array.isArray(data.items)||data.items.length>200)bad('Campos de ficha inválidos.');
 return data;
}
function linkedPatch(token,sheet){
 token.sheetId=sheet?.id||null;
 if(sheet){token.name=sheet.name.slice(0,44);token.title=sheet.class.slice(0,60);token.showName=true;
   if(sheet.ownerId)token.ownerId=sheet.ownerId;
   token.hpCurrent=sheet.pvCurrent;token.hpMax=sheet.pvMax;token.pmCurrent=sheet.pmCurrent;token.pmMax=sheet.pmMax;token.moveMeters=sheet.speed;}
 else{token.hpCurrent=null;token.hpMax=null;token.pmCurrent=null;token.pmMax=null;token.moveMeters=null;}
 return {id:token.id,sheetId:token.sheetId,name:token.name,title:token.title,showName:token.showName,ownerId:token.ownerId||null,
 hpCurrent:token.hpCurrent,hpMax:token.hpMax,pmCurrent:token.pmCurrent??null,pmMax:token.pmMax??null,moveMeters:token.moveMeters};
}
function patchesFor(room,sheet){return room.state.tokens.filter(t=>t.sheetId===sheet.id).map(t=>linkedPatch(t,sheet));}

function asset(room,dataURL){if(!dataURL)return null;if(typeof dataURL!=='string'||!/^data:image\/(png|jpeg|webp|gif);base64,/i.test(dataURL)||dataURL.length>15e6)bad('Imagem inválida ou maior que 11 MB.');let id=crypto.createHash('sha256').update(dataURL).digest('hex');room.assets.set(id,dataURL);return id;}
function sanitizeToken(room,input){if(!input||typeof input!=='object')bad('Miniatura inválida.');const t={...input};t.imageId=asset(room,t.image?.dataURL)||t.imageId||null;delete t.image;if(!t.id||!t.imageId||typeof t.id!=='string')bad('Miniatura sem imagem.');return t;}
function makeRoom(session,name,hostName,c){if(!session||!session.board||!Array.isArray(session.tokens))bad('Sessão inválida.');const room={id:rid(5),hostKey:rid(24),name:String(name||'Sessão').slice(0,70),members:new Map(),assets:new Map(),locks:new Map(),chat:[],combatUndo:[],combatRedo:[],host:null,state:null};
 const board=session.board,initial={width:board.width,height:board.height,gridColor:board.gridColor||'#ff055a',gridOpacity:board.gridOpacity,weatherType:board.weatherType||'clear',timeOfDay:board.timeOfDay||'day',imageId:asset(room,board.image?.dataURL),backgroundId:asset(room,board.backgroundImage?.dataURL),backgroundName:String(board.backgroundImage?.name||'').slice(0,180)};
 initial.relief=reliefEngine.validate(board.relief,board.width,board.height);if(initial.relief&&!initial.imageId)bad('Relevo sem imagem.');
 const tokens=session.tokens.map(t=>sanitizeToken(room,t));
 const sheets=(Array.isArray(session.sheets)?session.sheets:[]).slice(0,100).map(x=>{
   const doc=validSheet(x,null);doc.ownerId=typeof x.ownerId==='string'?x.ownerId:null;
   doc.grants=[];return doc;
 });
 room.state={id:room.id,name:room.name,revision:0,paused:false,board:initial,tokens,dice:[],sheets,combat:combatRules.empty()};
 const member={id:rid(),secret:rid(20),name:String(hostName||'Mestre').slice(0,40),role:'host',client:c};room.members.set(member.id,member);room.host=member;rooms.set(room.id,room);attach(c,room,member);systemEvent(room,member.name+' criou a sala.');return response(room,member,true);
}
function attach(c,room,member){if(c.member&&c.member!==member)leave(c,false);if(member.client&&member.client!==c){event(member.client,'room:replaced',{});member.client.member=null;member.client.room=null;}
 member.client=c;c.member=member;c.room=room;room.state.paused=!room.host.client;roomNotify(room);}
function response(room,member,created=false){return {roomId:room.id,memberId:member.id,role:member.role,hostKey:created?room.hostKey:undefined,memberSecret:member.secret,state:snapshot(room,member),participants:participants(room),chat:room.chat.slice(-100)};}
function releaseLocks(room,member){let changed=false;for(const [id,ownerId] of room.locks)if(ownerId===member.id){room.locks.delete(id);roomBroadcast(room,'room:lock',{id,ownerId,locked:false});changed=true;}if(changed)roomBroadcast(room,'room:locks:reset',{});}
function leave(c,remove=false){const room=c.room,member=c.member;if(!room||!member)return;c.room=null;c.member=null;if(member.client===c)member.client=null;releaseLocks(room,member);if(member.role!=='host'&&remove)room.members.delete(member.id);room.state.paused=!room.host.client;roomNotify(room);systemEvent(room,member.name+' saiu.');}
function mutation(room,c,type,payload){room.state.revision++;room.state.paused=!room.host.client;const msg={type,payload,revision:room.state.revision,source:c.member.id};roomBroadcast(room,'room:mutation',msg);return {revision:room.state.revision};}
function number(n,lo,hi){if(!Number.isFinite(n)||n<lo||n>hi)bad('Número fora dos limites.');return n;}
// Histórico de combate autoritativo: posições e turno não podem ser alterados apenas pelo cliente.
function combatSnapshot(room){return {combat:combatRules.clone(room.state.combat||combatRules.empty()),positions:room.state.tokens.map(t=>({id:t.id,x:t.gridX,y:t.gridY,rotation:t.rotation||0}))};}
function combatRestore(room,s){room.state.combat=combatRules.clone(s.combat);const byId=new Map(s.positions.map(p=>[p.id,p]));
 for(const t of room.state.tokens){const p=byId.get(t.id);if(p){t.gridX=p.x;t.gridY=p.y;t.rotation=p.rotation;}}}
function combatRecord(room){room.combatUndo.push(combatSnapshot(room));if(room.combatUndo.length>50)room.combatUndo.shift();room.combatRedo=[];}
function combatPublish(room,c,movement=null){const snapshot=combatSnapshot(room);if(movement)snapshot.movement=movement;return mutation(room,c,'combat:update',snapshot);}
function combatCurrent(room,t){const combat=room.state.combat,cur=combatRules.turn(combat);
 if(combat?.enabled&&(!cur||cur.tokenId!==t.id))bad('Aguarde o turno desta miniatura.');}
function combatStepAllowed(room,t,x,y){const combat=room.state.combat;if(!combat?.enabled)return null;
 combatCurrent(room,t);const used=combat.used[t.id]||0,max=combatRules.steps(t)*2;
 const result=combatRules.path(t,room.state.tokens,room.state.board,x,y,max-used);return result;}

function run(c,op,data){const d=data||{};
 if(op==='room:create'){if(c.room)bad('Saia da sala atual antes.');return makeRoom(d.session,d.name,d.hostName,c);}
 if(op==='room:join'){const room=rooms.get(String(d.roomId||''));if(!room)bad('Sala não encontrada neste servidor.');let member;
   if(d.hostKey&&d.hostKey===room.hostKey)member=room.host;
   else if(d.memberSecret)member=[...room.members.values()].find(m=>m.secret===d.memberSecret&&m.role!=='host');
   if(!member){member={id:rid(),secret:rid(20),name:String(d.name||'Jogador').slice(0,40),role:'guest',client:null};room.members.set(member.id,member);}
   member.name=String(d.name||member.name).slice(0,40);const wasOnline=!!member.client;attach(c,room,member);if(!wasOnline)systemEvent(room,member.name+' entrou.');return response(room,member);}
 const room=c.room,member=c.member;if(!room||!member)bad('Entre em uma sala.');const host=member.role==='host';
 if(op==='room:combat:start'){
   if(!host)bad('Apenas o mestre inicia o combate.');
   const candidates=room.state.tokens.filter(t=>!t.dead&&t.category!=='object'&&t.kind!=='object');
   if(!candidates.length)bad('Adicione miniaturas de jogadores, NPCs ou inimigos.');
   combatRecord(room);
   const order=candidates.map(t=>{const sheet=room.state.sheets.find(s=>s.id===t.sheetId);
     const bonus=combatRules.initiativeBonus(sheet),die=crypto.randomInt(1,21);
     return {tokenId:t.id,name:t.name,kind:t.category||'npc',die,bonus,total:die+bonus};
   }).sort((a,b)=>b.total-a.total||b.bonus-a.bonus||a.name.localeCompare(b.name,'pt-BR'));
   room.state.combat={enabled:true,order,index:0,round:1,used:{}};room.locks.clear();roomBroadcast(room,'room:locks:reset',{});
   systemEvent(room,member.name+' iniciou combate. Iniciativas: '+order.map(x=>x.name+' '+x.total+' ('+x.die+(x.bonus>=0?'+':'')+x.bonus+')').join(' · ')+'.');
   return {...combatPublish(room,c),combat:room.state.combat};
 }
 if(op==='room:combat:stop'){
   if(!host)bad('Apenas o mestre encerra o combate.');
   if(!room.state.combat.enabled)return {combat:room.state.combat};
   combatRecord(room);room.state.combat=combatRules.empty();room.locks.clear();roomBroadcast(room,'room:locks:reset',{});
   systemEvent(room,member.name+' encerrou o combate.');
   return {...combatPublish(room,c),combat:room.state.combat};
 }
 if(op==='room:combat:next'){
   if(!host)bad('Apenas o mestre passa o turno.');const combat=room.state.combat;
   if(!combat.enabled||!combat.order.length)bad('Nenhum turno ativo.');
   combatRecord(room);const next=combat.index+1;if(next>=combat.order.length){combat.index=0;combat.round++;}else combat.index=next;
   const active=combatRules.turn(combat);combat.used[active.tokenId]=0;room.locks.clear();roomBroadcast(room,'room:locks:reset',{});
   systemEvent(room,'Rodada '+combat.round+' · turno de '+active.name+'.');
   return {...combatPublish(room,c),combat};
 }
 if(op==='room:combat:remove'){
   if(!host)bad('Somente o mestre remove personagens da iniciativa.');const combat=room.state.combat;
   if(!combat.enabled)bad('Combate não iniciado.');const i=combat.order.findIndex(x=>x.tokenId===d.tokenId);
   if(i<0)bad('Miniatura ausente da iniciativa.');combatRecord(room);
   const [removed]=combat.order.splice(i,1);delete combat.used[removed.tokenId];
   if(!combat.order.length){combat.index=0;combat.enabled=false;}
   else if(i<combat.index)combat.index--;
   else if(i===combat.index&&combat.index>=combat.order.length)combat.index=0;
   systemEvent(room,removed.name+' foi removido da iniciativa.');
   return {...combatPublish(room,c),combat};
 }
 if(op==='room:combat:undo'||op==='room:combat:redo'){
   if(!host)bad('Somente o mestre pode desfazer ou refazer.');
   const undo=op.endsWith(':undo'),source=undo?room.combatUndo:room.combatRedo,target=undo?room.combatRedo:room.combatUndo;
   if(!source.length)bad('Não há ação para '+(undo?'desfazer.':'refazer.'));
   target.push(combatSnapshot(room));if(target.length>50)target.shift();combatRestore(room,source.pop());room.locks.clear();roomBroadcast(room,'room:locks:reset',{});
   systemEvent(room,member.name+(undo?' desfez':' refez')+' uma ação de combate.');
   return {...combatPublish(room,c),combat:room.state.combat};
 }

 if(op==='room:leave'){leave(c,true);return {};}
 if(op==='room:close'){if(!host)bad('Apenas o anfitrião pode encerrar.');roomBroadcast(room,'room:closed',{});for(const m of room.members.values())if(m.client){m.client.room=null;m.client.member=null;}rooms.delete(room.id);return {};}
 if(op==='room:state:get')return {state:snapshot(room,member),participants:participants(room),chat:room.chat.slice(-100)};
 if(op==='room:asset:get'){const dataURL=room.assets.get(d.id);if(!dataURL)bad('Arquivo não encontrado.');return {asset:{dataURL}};}
 if(op==='room:chat:send'){
   const text=String(d.text||'').trim();if(!text||text.length>600)bad('Mensagem inválida (máximo 600 caracteres).');
   if(member.lastChat&&Date.now()-member.lastChat<350)bad('Envie mensagens com um pequeno intervalo.');
   member.lastChat=Date.now();return {message:chatEvent(room,{kind:'message',authorId:member.id,author:member.name,text})};
 }
 if(room.state.paused)bad('Sala pausada. Aguardando o anfitrião.');
 if(op==='room:token:assign'){
   if(!host)bad('Somente o mestre atribui miniaturas.');
   const t=room.state.tokens.find(t=>t.id===String(d.id||''));if(!t)bad('Miniatura não encontrada.');
   const ownerId=d.ownerId===null?null:String(d.ownerId||'');
   if(ownerId&&!room.members.has(ownerId))bad('Jogador não encontrado.');
   t.ownerId=ownerId;room.locks.delete(t.id);
   roomBroadcast(room,'room:lock',{id:t.id,locked:false,ownerId:null});
   const owner=room.members.get(ownerId);
   systemEvent(room,t.name+' '+(owner?'atribuída a '+owner.name+'.':'sem jogador atribuído.'));
   return mutation(room,c,'token:assign',{id:t.id,ownerId});
 }
 function permitted(t){return host||!!t.ownerId&&t.ownerId===member.id;}
 
 if(op==='room:sheet:create'){
   if(room.state.sheets.length>=100)bad('Limite de 100 fichas por sala.');
   const doc=validSheet(d.sheet,host?null:member.id);
   if(room.state.sheets.some(x=>x.id===doc.id))bad('ID duplicado.');
   room.state.sheets.push(doc);systemEvent(room,member.name+' criou a ficha '+doc.name+'.');
   return sheetMutation(room,c,'sheet:create',{id:doc.id,sheet:doc,tokenPatches:[]});
 }
 if(op==='room:sheet:update'){
   const old=room.state.sheets.find(x=>x.id===d.sheet?.id);if(!old)bad('Ficha não encontrada.');
   if(!canSeeSheet(member,old))bad('Você não pode editar esta ficha.');
   const doc=validSheet(d.sheet,old.ownerId);doc.grants=old.grants||[];doc.category=host?doc.category:old.category;
   room.state.sheets[room.state.sheets.indexOf(old)]=doc;
   const tokenPatches=patchesFor(room,doc);
   systemEvent(room,member.name+' editou a ficha de '+doc.name+'.');
   return sheetMutation(room,c,'sheet:update',{id:doc.id,sheet:doc,tokenPatches});
 }
 if(op==='room:sheet:entry:update'){
   const old=room.state.sheets.find(x=>x.id===d.id);if(!old)bad('Ficha não encontrada.');
   if(!canSeeSheet(member,old))bad('Você não pode editar esta ficha.');
   const kind=d.kind,index=d.index;
   if(!['powers','spells'].includes(kind)||!Number.isInteger(index)||index<0||!old[kind]?.[index])bad('Registro inválido.');
   const entry=old[kind][index];
   if(typeof d.expectedTitle!=='string'||typeof d.expectedDescription!=='string'||String(entry.title??'')!==d.expectedTitle||String(entry.description??'')!==d.expectedDescription)bad('Este registro foi alterado. Abra a versão atual antes de editar novamente.');
   if(typeof d.title!=='string'||!d.title.trim()||d.title.length>250||typeof d.description!=='string'||d.description.length>10000)bad('Nome ou descrição inválida.');
   const updated=structuredClone(old);updated[kind][index]={...entry,title:d.title.trim(),description:d.description};
   const doc=validSheet(updated,old.ownerId);doc.grants=old.grants||[];doc.category=old.category;
   room.state.sheets[room.state.sheets.indexOf(old)]=doc;
   systemEvent(room,member.name+' editou '+(kind==='powers'?'o poder ':'a magia ')+doc[kind][index].title+' na ficha de '+doc.name+'.');
   return sheetMutation(room,c,'sheet:update',{id:doc.id,sheet:doc,tokenPatches:[]});
 }
 if(op==='room:sheet:replace'){
   const old=room.state.sheets.find(x=>x.id===d.id);if(!old)bad('Ficha não encontrada.');
   if(!canSeeSheet(member,old))bad('Sem permissão para substituir esta ficha.');
   if(d.sheet?.sourceType!=='pdf')bad('A substituição deve usar um PDF importado.');
   const doc=validSheet({...d.sheet,id:old.id},old.ownerId);
   doc.category=old.category;doc.grants=old.grants||[];
   room.state.sheets[room.state.sheets.indexOf(old)]=doc;
   systemEvent(room,member.name+' substituiu o PDF da ficha '+old.name+' por '+doc.name+'.');
   return sheetMutation(room,c,'sheet:replace',{id:doc.id,sheet:doc,tokenPatches:patchesFor(room,doc)});
 }
 if(op==='room:sheet:delete'){
   const old=room.state.sheets.find(x=>x.id===d.id);if(!old)bad('Ficha não encontrada.');
   if(!host&&old.ownerId!==member.id)bad('Somente o responsável ou o mestre pode excluir esta ficha.');
   room.state.sheets=room.state.sheets.filter(s=>s.id!==old.id);
   const tokenPatches=room.state.tokens.filter(t=>t.sheetId===old.id).map(t=>linkedPatch(t,null));
   systemEvent(room,member.name+' excluiu a ficha '+old.name+'.');
   return sheetMutation(room,c,'sheet:delete',{id:old.id,tokenPatches});
 }
 if(op==='room:sheet:catalog:apply'){
   const doc=room.state.sheets.find(x=>x.id===d.id);if(!doc||!canSeeSheet(member,doc))bad('Ficha não autorizada.');
   const mode=d.mode==='buy'?'buy':d.mode==='add'?'add':null;if(!mode)bad('Ação inválida.');
   // Nunca confiar no preço/requisitos do navegador para registros do catálogo distribuído.
   let rec=catalogIndex.get(String(d.recordKey||''));
   if(!rec)bad('Registro não encontrado na base atualizada.');
   const applied=catalogRules.apply(doc,rec,mode),updated=validSheet(applied.sheet,doc.ownerId);
   updated.grants=doc.grants||[];updated.category=doc.category;
   room.state.sheets[room.state.sheets.indexOf(doc)]=updated;
   systemEvent(room,member.name+(mode==='buy'?' comprou ':' adicionou ')+rec.name+' à ficha '+doc.name+(mode==='buy'?' por T$ '+applied.paid.toFixed(2):'')+'.');
   return sheetMutation(room,c,'sheet:catalog:apply',{id:updated.id,sheet:updated,tokenPatches:patchesFor(room,updated)});
 }
 if(op==='room:sheet:access'){
   if(!host)bad('Apenas o mestre pode liberar acesso.');
   const doc=room.state.sheets.find(x=>x.id===d.id);if(!doc)bad('Ficha não encontrada.');
   const ownerId=d.ownerId?String(d.ownerId):null,grantId=d.grantId?String(d.grantId):null;
   if(ownerId&&!room.members.has(ownerId))bad('Jogador inexistente.');
   if(grantId&&!room.members.has(grantId))bad('Jogador inexistente.');
   doc.ownerId=ownerId;doc.grants=grantId&&grantId!==ownerId?[grantId]:[];
   doc.category=['player','npc','enemy'].includes(d.category)?d.category:doc.category;
   systemEvent(room,member.name+' atualizou o acesso à ficha de '+doc.name+'.');
   return sheetMutation(room,c,'sheet:access',{id:doc.id,sheet:doc,tokenPatches:patchesFor(room,doc)});
 }
 if(op==='room:sheet:resource'){
   const doc=room.state.sheets.find(x=>x.id===d.id);if(!doc||!canSeeSheet(member,doc))bad('Ficha não autorizada.');
   const field=d.field==='pv'?'pvCurrent':d.field==='pm'?'pmCurrent':null;
   if(!field)bad('Recurso inválido.');const delta=number(d.delta,-100,100);
   if(!Number.isInteger(delta)||delta===0)bad('Ajuste inválido.');
   doc[field]=Math.max(-9999,Math.min(99999,doc[field]+delta));
   const tokenPatches=patchesFor(room,doc);
   systemEvent(room,member.name+' alterou '+(d.field==='pv'?'PV':'PM')+' de '+doc.name+' para '+doc[field]+'.');
   return sheetMutation(room,c,'sheet:resource',{id:doc.id,sheet:doc,tokenPatches});
 }
 if(op==='room:sheet:link'){
   if(!host)bad('Somente o mestre vincula fichas a miniaturas.');
   const token=room.state.tokens.find(t=>t.id===d.tokenId);if(!token)bad('Miniatura não encontrada.');
   const doc=d.sheetId?room.state.sheets.find(s=>s.id===d.sheetId):null;
   if(d.sheetId&&!doc)bad('Ficha não encontrada.');
   const patch=linkedPatch(token,doc);
   systemEvent(room,member.name+(doc?' vinculou '+doc.name+' à miniatura.':' removeu o vínculo da miniatura.'));
   return sheetMutation(room,c,'sheet:link',{id:doc?.id||null,tokenPatches:[patch]});
 }
 if(op==='room:sheet:roll'){
   const doc=room.state.sheets.find(x=>x.id===d.id);if(!doc||!canSeeSheet(member,doc))bad('Ficha não autorizada.');
   const spec=rules.rollSpec(doc,d.kind,d.index);
   const style=diceStyle.normalize(d.style,d.color);const dice=[];const rolls=spec.rolls;for(const r of rolls)for(let i=0;i<r.count;i++){
     const sides=Number(r.type.slice(1));dice.push({id:rid(6),type:r.type,face:crypto.randomInt(1,sides+1),color:style.color,x:(dice.length%5)*.65-1.3,z:Math.floor(dice.length/5)*.65-1,seed:crypto.randomInt(0,4294967295)});
   }
   const total=rules.totalRolls(rolls,dice.map(d=>d.face));
   const batch={id:rid(8),ownerId:member.id,ownerName:member.name,rolls,dice,total,style,label:spec.label,createdAt:Date.now()};
   const cleared=room.state.dice.map(b=>b.id);room.state.dice=[batch];
   mutation(room,c,'dice:roll',{batch,cleared});
   const faces=dice.map(d=>d.face).join(' + '),mods=rolls.reduce((n,r)=>n+r.modifier,0);
   const crit=spec.critical&&d.kind==='attack'&&dice[0].face>=spec.critical.threat?' · AMEAÇA DE CRÍTICO':'';
   chatEvent(room,{kind:'system',text:member.name+' · '+spec.label+': '+faces+' '+(mods<0?'− ':'+ ')+Math.abs(mods)+' = '+total+crit+'.'});
   return {batch,label:spec.label,total};
 }
 if(op==='room:token:lock'){const t=room.state.tokens.find(t=>t.id===d.id);if(!t||t.locked)bad('Miniatura indisponível.');if(!permitted(t))bad('Miniatura não atribuída a você.');combatCurrent(room,t);const owner=room.locks.get(d.id);if(owner&&owner!==member.id&&!host)bad('Miniatura em uso.');room.locks.set(d.id,member.id);roomBroadcast(room,'room:lock',{id:d.id,ownerId:member.id,locked:true});return {};}
 if(op==='room:token:unlock'){if(room.locks.get(d.id)===member.id||host){room.locks.delete(d.id);roomBroadcast(room,'room:lock',{id:d.id,ownerId:member.id,locked:false});}return {};}
 if(op==='room:token:move'){const t=room.state.tokens.find(t=>t.id===d.id);if(!t||t.locked)bad('Miniatura bloqueada.');if(!permitted(t))bad('Miniatura não atribuída a você.');if(!host&&room.locks.get(d.id)!==member.id)bad('Selecione a miniatura antes de mover.');number(d.gridX,0,room.state.board.width-1);number(d.gridY,0,room.state.board.height-1);const planned=combatStepAllowed(room,t,d.gridX,d.gridY);if(planned)combatRecord(room);const origin={x:t.gridX,y:t.gridY};const dx=d.gridX-t.gridX,dy=d.gridY-t.gridY;
   // A orientação transmitida é validada e persistida antes de notificar os demais.
   // Sem rotação explícita, use o deslocamento no plano.
   const facing=Math.abs(dx)+Math.abs(dy)<.01?(t.rotation||0):
     (Math.abs(dx)>Math.abs(dy)?(dx>0?90:270):(dy>0?0:180));
   const angle=planned?combatRules.routeFacing(origin,planned.cells):d.rotation==null?facing:number(d.rotation,0,360);
   t.gridX=d.gridX;t.gridY=d.gridY;t.rotation=((angle%360)+360)%360;
   if(planned){room.state.combat.used[t.id]=(room.state.combat.used[t.id]||0)+planned.cost;const movement={id:t.id,origin,cells:planned.cells,cost:planned.cost};const result=combatPublish(room,c,movement);return {...result,rotation:t.rotation,cost:planned.cost,combat:room.state.combat};}
   const result=mutation(room,c,'token:move',{id:t.id,gridX:t.gridX,gridY:t.gridY,rotation:t.rotation});
   return {...result,rotation:t.rotation};}
 if(op==='room:token:rotate'){const t=room.state.tokens.find(t=>t.id===d.id);if(!t||t.locked)bad('Miniatura bloqueada.');if(!permitted(t))bad('Miniatura não atribuída a você.');if(!host&&room.locks.get(d.id)!==member.id)bad('Miniatura não selecionada.');combatCurrent(room,t);number(d.delta,-360,360);if(room.state.combat.enabled)combatRecord(room);t.rotation=(((t.rotation||0)+d.delta)%360+360)%360;return room.state.combat.enabled?combatPublish(room,c):mutation(room,c,'token:rotate',{id:t.id,rotation:t.rotation});}
 if(op==='room:dice:roll'){const sides={d4:4,d6:6,d8:8,d10:10,d12:12,d20:20,d100:100};const rolls=d.rolls||[];if(!Array.isArray(rolls)||!rolls.length||rolls.length>7)bad('Rolagem inválida.');let count=0;for(const r of rolls){if(!sides[r.type])bad('Dado inválido.');number(r.count,1,30);number(r.modifier,-10000,10000);count+=r.count;}if(count>40)bad('Limite de 40 dados.');const style=diceStyle.normalize(d.style,d.color);const dice=[];let i=0;for(const r of rolls)for(let j=0;j<r.count;j++){const point=d.placements?.[i++]||{};dice.push({id:rid(6),type:r.type,face:crypto.randomInt(1,sides[r.type]+1),color:style.color,x:Number(point.x)||0,z:Number(point.z)||0,seed:crypto.randomInt(0,4294967295)});}
 const total=dice.reduce((n,item)=>n+item.face,0)+rolls.reduce((n,r)=>n+r.modifier,0),batch={id:rid(8),ownerId:member.id,ownerName:member.name,rolls,dice,total,style,createdAt:Date.now()};const cleared=room.state.dice.map(b=>b.id);room.state.dice=[batch];mutation(room,c,'dice:roll',{batch,cleared});return {batch,cleared};}
 if(op==='room:dice:dismiss'){const ids=room.state.dice.map(b=>b.id);room.state.dice=[];mutation(room,c,'dice:clear',{ids});return {ids};}
 if(op==='room:dice:clear'){let ids;if(d.batchId){const batch=room.state.dice.find(b=>b.id===d.batchId);if(!batch)bad('Rolagem ausente.');if(!host&&batch.ownerId!==member.id)bad('Sem permissão.');ids=[batch.id];}else if(host&&d.all)ids=room.state.dice.map(b=>b.id);else ids=room.state.dice.filter(b=>b.ownerId===member.id).map(b=>b.id);room.state.dice=room.state.dice.filter(b=>!ids.includes(b.id));mutation(room,c,'dice:clear',{ids});return {ids};}
 if(!host)bad('Apenas o anfitrião pode alterar o cenário.');
 if(op==='room:map:asset'){if(typeof d.dataURL!=='string'||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(d.dataURL))bad('Imagem inválida.');return {id:asset(room,d.dataURL)};}
 if(op==='room:map:load'){
   if(room.state.combat.enabled)bad('Encerre o combate antes de trocar de mapa.');
   const b=d.board;if(!b||!Number.isInteger(b.width)||!Number.isInteger(b.height)||b.width<1||b.width>80||b.height<1||b.height>80||!/^#[a-f0-9]{6}$/i.test(b.gridColor)||!Number.isFinite(b.gridOpacity)||b.gridOpacity<0||b.gridOpacity>1||!['clear','rain','thunder','fog'].includes(b.weatherType)||!['day','sunset','night'].includes(b.timeOfDay))bad('Mapa inválido.');
   for(const key of ['imageId','backgroundId'])if(b[key]!=null&&!room.assets.has(b[key]))bad('Imagem do mapa ausente.');
   const relief=reliefEngine.validate(b.relief,b.width,b.height);if(relief&&!b.imageId)bad('Relevo sem imagem.');
   if(!Array.isArray(d.tokens)||d.tokens.length>120||!Array.isArray(d.sheets)||d.sheets.length>120)bad('Registros demais.');
   const sheets=room.state.sheets.slice(),bySheet=new Map(sheets.map(s=>[s.id,s]));
   for(const raw of d.sheets){if(!bySheet.has(raw?.id)){const doc=validSheet(raw,null);sheets.push(doc);bySheet.set(doc.id,doc);}}
   if(sheets.length>120)bad('Limite de fichas atingido.');
   const cells=new Set(),ids=new Set();const tokens=d.tokens.map(t=>{
     if(!t||typeof t.id!=='string'||!t.id||t.id.length>90||ids.has(t.id)||!room.assets.has(t.imageId)||![1,2].includes(t.size)||!Number.isInteger(t.gridX)||!Number.isInteger(t.gridY)||t.gridX<0||t.gridY<0||t.gridX+t.size>b.width||t.gridY+t.size>b.height||typeof t.name!=='string'||!t.name.trim()||t.name.length>44||!/^#[a-f0-9]{6}$/i.test(t.baseColor)||!Number.isInteger(t.rotation)||t.rotation<0||t.rotation>=360||t.rotation%45)bad('Miniatura inválida.');
     ids.add(t.id);if(!t.dead)for(let y=t.gridY;y<t.gridY+t.size;y++)for(let x=t.gridX;x<t.gridX+t.size;x++){const k=y*b.width+x;if(cells.has(k))bad('Miniaturas sobrepostas.');cells.add(k);}
     const copy={...t,ownerId:room.members.has(t.ownerId)?t.ownerId:null};delete copy.image;
     if(copy.sheetId){const sheet=bySheet.get(copy.sheetId);if(sheet)linkedPatch(copy,sheet);else linkedPatch(copy,null);}
     return copy;
   });
   // Commit único, depois de validar o cenário inteiro. Fichas existentes não são sobrescritas.
   room.state.board={width:b.width,height:b.height,gridColor:b.gridColor,gridOpacity:b.gridOpacity,weatherType:b.weatherType,timeOfDay:b.timeOfDay,imageId:b.imageId||null,backgroundId:b.backgroundId||null,backgroundName:String(b.backgroundName||'').slice(0,180),relief};room.state.tokens=tokens;room.state.sheets=sheets;room.state.dice=[];room.state.combat=combatRules.empty();room.combatUndo=[];room.combatRedo=[];room.locks.clear();roomBroadcast(room,'room:locks:reset',{});systemEvent(room,member.name+' carregou um mapa.');return mutation(room,c,'map:load',{});
 }
 if(op==='room:token:create'){const t=sanitizeToken(room,d);if(room.state.tokens.some(x=>x.id===t.id))bad('ID duplicado.');room.state.tokens.push(t);return mutation(room,c,'token:create',{token:t});}
 if(op==='room:token:update'){const original=room.state.tokens.find(x=>x.id===d.id);if(room.state.combat.enabled&&original&&(d.gridX!==undefined&&d.gridX!==original.gridX||d.gridY!==undefined&&d.gridY!==original.gridY))bad('Em combate, mova pela ordem de iniciativa.');const index=room.state.tokens.findIndex(x=>x.id===d.id);if(index<0)bad('Miniatura não encontrada.');const existing=room.state.tokens[index];const t={...existing,...d,imageId:d.image?.dataURL?asset(room,d.image.dataURL):existing.imageId};delete t.image;room.state.tokens[index]=t;return mutation(room,c,'token:update',{token:t});}
 if(op==='room:token:remove'){room.state.tokens=room.state.tokens.filter(t=>t.id!==d.id);room.locks.delete(d.id);if(room.state.combat.enabled){const q=room.state.combat.order.findIndex(x=>x.tokenId===d.id);if(q>=0){room.state.combat.order.splice(q,1);if(q<room.state.combat.index)room.state.combat.index--;if(room.state.combat.index>=room.state.combat.order.length)room.state.combat.index=0;if(!room.state.combat.order.length)room.state.combat.enabled=false;}}const r=mutation(room,c,'token:remove',{id:d.id});if(room.state.combat.enabled)combatPublish(room,c);return r;}
 if(op==='room:grid:color'){room.state.board.gridColor=d.color;return mutation(room,c,'board:grid:color',{color:d.color});}
 if(op==='room:weather:set'){room.state.board.weatherType=d.weatherType;room.state.board.timeOfDay=d.timeOfDay;return mutation(room,c,'board:weather',{weatherType:d.weatherType,timeOfDay:d.timeOfDay});}
 if(op==='room:relief:set'){const b=room.state.board;const relief=reliefEngine.validate(d.relief,b.width,b.height);if(relief&&!b.imageId)bad('Relevo sem imagem.');b.relief=relief;return mutation(room,c,'board:relief',{relief});}
 if(op==='room:image:set'){const imageId=asset(room,d.dataURL);room.state.board.imageId=imageId;room.state.board.relief=null;return mutation(room,c,'board:image',{imageId});}
 if(op==='room:backdrop:set'){const backgroundId=asset(room,d.dataURL);room.state.board.backgroundId=backgroundId;room.state.board.backgroundName=backgroundId?String(d.name||'Fundo da sala').slice(0,180):'';return mutation(room,c,'board:backdrop',{backgroundId,name:room.state.board.backgroundName});}
 if(op==='room:board:set'){if(room.state.combat.enabled)bad('Encerre o combate para redimensionar ou reposicionar o mapa.');number(d.width,1,100);number(d.height,1,100);room.state.board.width=d.width;room.state.board.height=d.height;room.state.board.relief=null;const pos=d.positions||[];for(const entry of pos){const t=room.state.tokens.find(t=>t.id===entry.id);if(t){t.gridX=entry.gridX;t.gridY=entry.gridY;}}return mutation(room,c,'board:set',{width:d.width,height:d.height,gridColor:room.state.board.gridColor,weatherType:room.state.board.weatherType,timeOfDay:room.state.board.timeOfDay,positions:pos});}
 bad('Evento desconhecido: '+op);
}
function handleMessage(c,text){let msg;try{msg=JSON.parse(text);}catch(_){return;}if(!msg||typeof msg.event!=='string'||!Number.isInteger(msg.id))return;let response;try{response={ok:true,...run(c,msg.event,msg.data)};}catch(err){response={ok:false,error:err.message};}send(c,{ack:msg.id,response});}
function parseFrames(c){let b=c.buffer;while(b.length>=2){const first=b[0],opcode=first&15,masked=!!(b[1]&128),small=b[1]&127;let len=small,offset=2;
 if(small===126){if(b.length<4)break;len=b.readUInt16BE(2);offset=4;}else if(small===127){if(b.length<10)break;const n=b.readBigUInt64BE(2);if(n>BigInt(20e6)){c.socket.destroy();return;}len=Number(n);offset=10;}
 if(!masked||len>20e6){c.socket.destroy();return;}if(b.length<offset+4+len)break;const mask=b.subarray(offset,offset+4);offset+=4;const data=b.subarray(offset,offset+len);for(let i=0;i<len;i++)data[i]^=mask[i%4];b=b.subarray(offset+len);
 if(opcode===8){c.socket.end();break;}if(opcode===9){c.socket.write(Buffer.from([0x8a,0]));continue;}if(opcode===1&&(first&0x80))handleMessage(c,data.toString('utf8'));
 }c.buffer=b;}
server.on('upgrade',(req,socket,head)=>{if(new URL(req.url,'http://localhost').pathname!=='/ws'||req.headers.upgrade?.toLowerCase()!=='websocket'||!req.headers['sec-websocket-key']){socket.destroy();return;}
 const key=crypto.createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+key+'\r\n\r\n');const c={socket,buffer:Buffer.alloc(0),room:null,member:null};clients.add(c);
 socket.on('data',data=>{c.buffer=Buffer.concat([c.buffer,data]);if(c.buffer.length>22e6){socket.destroy();return;}try{parseFrames(c);}catch(e){socket.destroy();}});socket.on('close',()=>{clients.delete(c);leave(c,false);});socket.on('error',()=>{});if(head.length)socket.emit('data',head);
});
server.listen(PORT,'0.0.0.0',()=>{console.log('\ngargoyleVTT alpha 0.3.31 ONLINE — servidor iniciado');console.log('Neste PC: http://localhost:'+PORT);for(const addr of addresses())console.log('Na rede local: http://'+addr+':'+PORT);console.log('Mantenha esta janela aberta enquanto a mesa estiver online.\n');});
