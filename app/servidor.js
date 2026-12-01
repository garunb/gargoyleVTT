'use strict';
// Servidor do gargoyleVTT: HTTP + WebSocket sem dependências externas (Node.js 18+).
// Duas portas, ambas só em 127.0.0.1:
//   porta do mestre    (GARU_ADMIN_PORT)  usada apenas pela janela do programa;
//   porta dos jogadores (GARU_PUBLIC_PORT) alcançada só pelo túnel da Cloudflare.
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {spawn}=require('child_process');
const {Worker}=require('worker_threads');
const ADMIN_PORT=Number(process.env.GARU_ADMIN_PORT||process.env.PORT||3000);
const PUBLIC_PORT=Number(process.env.GARU_PUBLIC_PORT||ADMIN_PORT+1);
const ROOT=__dirname;
const ADMIN_HOSTS=new Set(['127.0.0.1:'+ADMIN_PORT,'localhost:'+ADMIN_PORT]);
const ADMIN_ORIGINS=new Set(['http://127.0.0.1:'+ADMIN_PORT,'http://localhost:'+ADMIN_PORT]);
const LIMITS=Object.freeze({
  adminFrame:25e6,publicFrame:1024*1024,publicConnections:100,connectionsPerIp:8,idleUnjoinedMs:Number(process.env.GARU_TEST_IDLE_MS)||60000,maxQueuedBytes:16*1024*1024,
  guests:12,pending:10,joinAttemptsPerMinute:12,messagesPerSecond:30,messageBurst:90,
  pdfIntervalMs:5000,pingMs:30000,deadMs:90000
});
const rooms=new Map(),clients=new Set();
let shuttingDown=false;
const rules=require('./ficha-regras.js');
const diceStyle=require('./dados-estilo.js');
const catalogRules=require('./catalogo-regras.js');
const combatRules=require('./combate-regras.js');
const reliefEngine=require('./relevo-engine.js');
const pdfImporter=require('./importar-ficha-pdf.js');
const catalogData=require('./catalogo-t20-garu.json');
const catalogIndex=new Map(catalogData.map(x=>[catalogRules.id(x),x]));
const rid=(n=12)=>crypto.randomBytes(n).toString('hex');
class UserError extends Error{}
const bad=(msg)=>{throw new UserError(msg)};
const hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
function safeEqual(a,b){
  if(typeof a!=='string'||typeof b!=='string')return false;
  const x=Buffer.from(hash(a)),y=Buffer.from(hash(b));
  return crypto.timingSafeEqual(x,y);
}
function activeRoom(){for(const room of rooms.values())return room;return null;}
function findRoom(code){
  const id=String(code||'');if(!id||id.length>64)return null;
  for(const room of rooms.values())if(safeEqual(id,room.id)||safeEqual(id,room.invite))return room;
  return null;
}
function memberBySecret(room,secret){
  if(!room||typeof secret!=='string'||secret.length>100)return null;
  const h=hash(secret);
  for(const m of room.members.values())if(m.secretHash===h)return m;
  return null;
}
function cleanName(raw,fallback){
  let name=String(raw||'').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim().slice(0,40);
  return name||fallback;
}

// ---------- Túnel da Cloudflare (Quick Tunnel) ----------
const tunnel={proc:null,url:null,state:'desligado',tries:0};
function cloudflaredBin(){
  const fromEnv=process.env.GARU_CLOUDFLARED;
  if(fromEnv&&fs.existsSync(fromEnv))return fromEnv;
  const local=path.join(ROOT,process.platform==='win32'?'cloudflared.exe':'cloudflared');
  return fs.existsSync(local)?local:null;
}
function tunnelInfo(room=activeRoom()){
  return {state:tunnel.state,link:tunnel.url&&room?tunnel.url+'/?room='+room.invite:null};
}
function tunnelNotify(changed=false){const room=activeRoom();if(room?.host?.client)event(room.host.client,'room:tunnel',{...tunnelInfo(room),changed});}
function startTunnel(){
  if(tunnel.proc)return;
  const bin=cloudflaredBin();
  if(!bin){tunnel.state='indisponivel';tunnelNotify();return;}
  tunnel.state='conectando';tunnel.url=null;tunnelNotify();
  const proc=spawn(bin,['tunnel','--url','http://127.0.0.1:'+PUBLIC_PORT,'--no-autoupdate'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  tunnel.proc=proc;
  const onData=chunk=>{
    if(tunnel.proc!==proc||tunnel.url)return;
    const m=String(chunk).match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com(?![\w/.-])/);
    if(m){const changed=tunnel.lastUrl&&tunnel.lastUrl!==m[0];tunnel.url=m[0];tunnel.lastUrl=m[0];tunnel.state='ligado';tunnelNotify(changed);}
  };
  proc.stdout.on('data',onData);proc.stderr.on('data',onData);
  proc.on('error',()=>{});
  proc.on('exit',()=>{
    if(tunnel.proc!==proc)return;
    tunnel.proc=null;tunnel.url=null;closePublicClients();
    if(activeRoom()&&tunnel.tries<3){
      tunnel.tries++;tunnel.state='conectando';tunnelNotify();
      setTimeout(()=>{if(activeRoom()&&!tunnel.proc)startTunnel();},2000*tunnel.tries);
    }else{tunnel.state=activeRoom()?'falhou':'desligado';tunnelNotify();}
  });
}
function stopTunnel(){
  const p=tunnel.proc;tunnel.proc=null;tunnel.url=null;tunnel.lastUrl=null;tunnel.state='desligado';tunnel.tries=0;
  if(p){try{p.kill();}catch(_){}}
}
function publicHost(){try{return tunnel.url?new URL(tunnel.url).host:null;}catch(_){return null;}}
function closePublicClients(){for(const c of clients)if(!c.admin){try{c.socket.destroy();}catch(_){}}}

// ---------- HTTP ----------
const STATIC={'/':'index.html','/index.html':'index.html','/rede.js':'rede.js','/dados-estilo.js':'dados-estilo.js','/relevo-engine.js':'relevo-engine.js','/relevo-three.js':'relevo-three.js','/combate-regras.js':'combate-regras.js','/catalogo.js':'catalogo.js','/catalogo-t20-garu.json':'catalogo-t20-garu.json','/fichas.js':'fichas.js','/ficha-regras.js':'ficha-regras.js','/ficha-de-ghart.pdf':'ficha-de-ghart.pdf','/vendor/three.min.js':'vendor/three.min.js'};
const ADMIN_STATIC={'/inicio.html':'inicio.html','/icone.png':'icone.png'};
const LAUNCHER_POLICY=["default-src 'none'","style-src 'unsafe-inline' https://fonts.googleapis.com","font-src https://fonts.gstatic.com","img-src 'self'","base-uri 'none'","form-action 'none'","frame-ancestors 'none'"].join('; ');
const BASE_HEADERS={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin'};
function inlineScriptHashes(html){
  const out=[];const re=/<script>([\s\S]*?)<\/script>/g;let m;
  while((m=re.exec(html)))out.push("'sha256-"+crypto.createHash('sha256').update(m[1],'utf8').digest('base64')+"'");
  return out.join(' ');
}
function contentPolicy(html,wsOrigins){
  return ["default-src 'none'","script-src 'self' "+inlineScriptHashes(html),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com","font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:","media-src 'self' data: blob:","connect-src 'self' data: blob: "+wsOrigins.join(' '),
    "worker-src 'self' blob:","frame-src 'self'","object-src 'none'","base-uri 'none'","form-action 'none'","frame-ancestors 'none'"].join('; ');
}
function reply(res,status,body,type='text/plain; charset=utf-8',extra={}){
  res.writeHead(status,{...BASE_HEADERS,'Content-Type':type,...extra});res.end(body);
}
const pdfLast=new Map();
let pdfBusy=false;
function parsePdfInWorker(bytes,name){
  return new Promise((resolve,reject)=>{
    if(pdfBusy){const e=new Error('Outra ficha está sendo lida. Tente de novo.');e.busy=true;return reject(e);}
    pdfBusy=true;
    const worker=new Worker(path.join(ROOT,'importar-ficha-pdf-worker.js'),{workerData:{bytes,name},resourceLimits:{maxOldGenerationSizeMb:192,maxYoungGenerationSizeMb:32}});
    let done=false;
    const finish=(fn,arg)=>{if(done)return;done=true;pdfBusy=false;clearTimeout(timer);worker.terminate().catch(()=>{});fn(arg);};
    const timer=setTimeout(()=>finish(reject,new Error('O PDF demorou demais para ser lido.')),8000);
    worker.on('message',m=>m.ok?finish(resolve,m.sheet):finish(reject,new Error(m.error)));
    worker.on('error',()=>finish(reject,new Error('Não foi possível ler este PDF.')));
    worker.on('exit',()=>finish(reject,new Error('Não foi possível ler este PDF.')));
  });
}
function handleHTTP(req,res,admin){
  const host=String(req.headers.host||'');
  if(admin?!ADMIN_HOSTS.has(host):host!==publicHost())return reply(res,421,'Endereço não autorizado.');
  let pathname;try{pathname=new URL(req.url,'http://localhost').pathname;}catch(_){return reply(res,400,'');}
  if(pathname==='/api/sheet/parse'){
    if(req.method!=='POST')return reply(res,405,'Use POST');
    let member=null;
    if(!admin){
      member=memberBySecret(activeRoom(),String(req.headers['x-garu-member']||''));
      if(!member)return reply(res,403,JSON.stringify({error:'Entre na mesa antes de enviar uma ficha.'}),'application/json');
      const last=pdfLast.get(member.id)||0;
      if(Date.now()-last<LIMITS.pdfIntervalMs)return reply(res,429,JSON.stringify({error:'Aguarde alguns segundos.'}),'application/json');
      pdfLast.set(member.id,Date.now());
    }else if(req.headers.origin&&!ADMIN_ORIGINS.has(req.headers.origin))return reply(res,403,'');
    if(!/^application\/pdf(?:;|$)/i.test(req.headers['content-type']||''))return reply(res,415,JSON.stringify({error:'Envie um arquivo PDF.'}),'application/json');
    if(Number(req.headers['content-length']||0)>10*1024*1024)return reply(res,413,JSON.stringify({error:'O PDF deve ter até 10 MB.'}),'application/json');
    let count=0,parts=[],done=false;
    req.on('data',chunk=>{if(done)return;count+=chunk.length;if(count>10*1024*1024){done=true;parts=[];reply(res,413,JSON.stringify({error:'O PDF deve ter até 10 MB.'}),'application/json');req.destroy();return;}parts.push(chunk);});
    req.on('end',()=>{if(done)return;try{
        let name='ficha.pdf';try{name=decodeURIComponent(String(req.headers['x-sheet-filename']||'ficha.pdf'));}catch(_){}
        parsePdfInWorker(Buffer.concat(parts),name.replace(/[\u0000-\u001f]/g,'').slice(0,170)).then(
          doc=>reply(res,200,JSON.stringify({sheet:doc,fieldsImported:true}),'application/json; charset=utf-8'),
          err=>reply(res,err.busy?429:422,JSON.stringify({error:err.message}),'application/json; charset=utf-8'));}
      catch(err){reply(res,422,JSON.stringify({error:'Falha ao importar ficha.'}),'application/json; charset=utf-8');}});
    return;
  }
  if(pathname==='/api/network'){
    if(!admin)return reply(res,404,'Not found');
    const room=activeRoom();
    return reply(res,200,JSON.stringify({roomActive:!!room,players:room?[...room.members.values()].filter(m=>m.role!=='host'&&m.client).length:0,tunnel:tunnelInfo(room)}),'application/json');
  }
  if(req.method!=='GET'&&req.method!=='HEAD')return reply(res,405,'');
  const file=STATIC[pathname]||(admin&&ADMIN_STATIC[pathname]);if(!file)return reply(res,404,'Not found');
  fs.readFile(path.join(ROOT,file),(err,data)=>{
    if(err)return reply(res,500,'File unavailable');
    const type=file.endsWith('.png')?'image/png':file.endsWith('.pdf')?'application/pdf':file.endsWith('.js')?'application/javascript; charset=utf-8':file.endsWith('.json')?'application/json; charset=utf-8':'text/html; charset=utf-8';
    const extra={};
    if(file==='index.html'){
      const ws=admin?['ws://127.0.0.1:'+ADMIN_PORT,'ws://localhost:'+ADMIN_PORT]:['wss://'+publicHost()];
      extra['Content-Security-Policy']=contentPolicy(data.toString('utf8'),ws);
    }else if(file==='inicio.html')extra['Content-Security-Policy']=LAUNCHER_POLICY;
    reply(res,200,req.method==='HEAD'?undefined:data,type,extra);
  });
}
const adminServer=http.createServer((req,res)=>handleHTTP(req,res,true));
const publicServer=http.createServer((req,res)=>handleHTTP(req,res,false));
publicServer.headersTimeout=10000;publicServer.requestTimeout=30000;
function send(c,obj){if(!c||c.socket.destroyed)return;if(!c.admin&&c.socket.writableLength>LIMITS.maxQueuedBytes){c.socket.destroy();return;}const payload=Buffer.from(JSON.stringify(obj));if(payload.length>30e6)return;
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
function makeRoom(session,name,hostName,c){if(!session||!session.board||!Array.isArray(session.tokens))bad('Sessão inválida.');const room={id:rid(8),hostKey:rid(24),invite:rid(16),pending:new Map(),bans:new Set(),name:String(name||'Sessão').slice(0,70),members:new Map(),assets:new Map(),locks:new Map(),chat:[],combatUndo:[],combatRedo:[],host:null,state:null};
 const board=session.board,initial={width:board.width,height:board.height,gridColor:board.gridColor||'#ff055a',gridOpacity:board.gridOpacity,weatherType:board.weatherType||'clear',timeOfDay:board.timeOfDay||'day',imageId:asset(room,board.image?.dataURL),backgroundId:asset(room,board.backgroundImage?.dataURL),backgroundName:String(board.backgroundImage?.name||'').slice(0,180)};
 initial.relief=reliefEngine.validate(board.relief,board.width,board.height);if(initial.relief&&!initial.imageId)bad('Relevo sem imagem.');
 const tokens=session.tokens.map(t=>sanitizeToken(room,t));
 const sheets=(Array.isArray(session.sheets)?session.sheets:[]).slice(0,100).map(x=>{
   const doc=validSheet(x,null);doc.ownerId=typeof x.ownerId==='string'?x.ownerId:null;
   doc.grants=[];return doc;
 });
 room.state={id:room.id,name:room.name,revision:0,paused:false,board:initial,tokens,dice:[],sheets,combat:combatRules.empty()};
 const member={id:rid(),secretHash:null,name:cleanName(hostName,'Mestre'),role:'host',client:c};room.members.set(member.id,member);room.host=member;rooms.set(room.id,room);attach(c,room,member);systemEvent(room,member.name+' criou a mesa.');tunnel.tries=0;startTunnel();return response(room,member,true);
}
function attach(c,room,member){if(c.member&&c.member!==member)leave(c,false);if(member.client&&member.client!==c){event(member.client,'room:replaced',{});member.client.member=null;member.client.room=null;}
 member.client=c;c.member=member;c.room=room;room.state.paused=!room.host.client;roomNotify(room);}
function response(room,member,created=false,secret){const isHost=member.role==='host';return {roomId:room.id,memberId:member.id,role:member.role,hostKey:created?room.hostKey:undefined,memberSecret:secret,invite:isHost?room.invite:undefined,tunnel:isHost?tunnelInfo(room):undefined,state:snapshot(room,member),participants:participants(room),chat:room.chat.slice(-100)};}
const joinLog=new Map();
function joinAllowed(ip){
  const now=Date.now(),list=(joinLog.get(ip)||[]).filter(t=>now-t<60000);
  if(list.length>=LIMITS.joinAttemptsPerMinute){joinLog.set(ip,list);return false;}
  list.push(now);joinLog.set(ip,list);if(joinLog.size>5000)joinLog.clear();return true;
}
function onlineGuests(room){let n=0;for(const m of room.members.values())if(m.role==='guest'&&m.client)n++;return n;}
function notifyRequests(room){
  if(!room.host?.client)return;
  event(room.host.client,'room:requests',[...room.pending.values()].map(r=>({id:r.id,name:r.name,at:r.at})));
}
function dropPending(c){
  const room=c.pendingRoom;if(!room||!c.pendingId)return;
  room.pending.delete(c.pendingId);c.pendingId=null;c.pendingRoom=null;notifyRequests(room);
}
function closeRoom(room){
  roomBroadcast(room,'room:closed',{});
  for(const r of room.pending.values()){event(r.client,'room:join:denied',{reason:'A mesa foi encerrada.'});r.client.pendingId=null;r.client.pendingRoom=null;}
  room.pending.clear();
  for(const m of room.members.values())if(m.client){m.client.room=null;m.client.member=null;m.client=null;}
  rooms.delete(room.id);
  if(shuttingDown){stopTunnel();closePublicClients();return;}
  setTimeout(()=>{if(!activeRoom()){stopTunnel();closePublicClients();}},1000);
}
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
 if(op==='room:create'){
   if(!c.admin)bad('Somente o programa do mestre cria mesas.');
   if(c.room)bad('Saia da mesa atual antes.');
   if(activeRoom())bad('Já existe uma mesa aberta. Encerre-a antes.');
   return makeRoom(d.session,d.name,d.hostName,c);
 }
 if(op==='room:join'){
   if(c.admin){
     const room=findRoom(d.roomId);
     if(!room||!safeEqual(d.hostKey,room.hostKey))bad('Mesa não encontrada.');
     attach(c,room,room.host);notifyRequests(room);return response(room,room.host);
   }
   if(c.room)bad('Você já está na mesa.');
   const room=findRoom(d.roomId);
   const known=room&&!room.bans.has(c.ip)?memberBySecret(room,d.memberSecret):null;
   if(known&&known.role==='guest'){
     const wasOnline=!!known.client;known.ip=c.ip;attach(c,room,known);
     if(!wasOnline)systemEvent(room,known.name+' voltou.');
     return response(room,known);
   }
   if(!joinAllowed(c.ip))bad('Muitas tentativas. Aguarde um minuto.');
   if(!room)bad('Convite inválido ou expirado.');
   if(room.bans.has(c.ip))bad('Você não pode entrar nesta mesa.');
   if(!safeEqual(String(d.roomId||''),room.invite))bad('Convite inválido ou expirado.');
   if(c.pendingId)bad('Pedido já enviado. Aguarde o mestre.');
   if(room.pending.size>=LIMITS.pending)bad('Muitos pedidos na fila. Tente mais tarde.');
   if(onlineGuests(room)>=LIMITS.guests)bad('A mesa está cheia.');
   let name=cleanName(d.name,'Jogador');
   if(/^(mestre|anfitri[aã]o|gm|sistema)$/i.test(name)||name.toLowerCase()===room.host.name.toLowerCase())name=name.slice(0,30)+' (jogador)';
   const request={id:rid(8),name,ip:c.ip,client:c,at:Date.now()};
   room.pending.set(request.id,request);c.pendingId=request.id;c.pendingRoom=room;
   notifyRequests(room);
   return {pending:true};
 }
 const room=c.room,member=c.member;if(!room||!member)bad('Entre em uma sala.');const host=member.role==='host';
 if(op==='room:request:approve'||op==='room:request:deny'){
   if(!host)bad('Apenas o mestre decide quem entra.');
   const request=room.pending.get(String(d.requestId||''));if(!request)bad('Pedido não encontrado.');
   room.pending.delete(request.id);request.client.pendingId=null;request.client.pendingRoom=null;
   const online=!request.client.socket.destroyed;
   if(op==='room:request:deny'){
     if(online){event(request.client,'room:join:denied',{reason:'O mestre recusou o pedido.'});setTimeout(()=>request.client.socket.destroy(),500);}
     notifyRequests(room);return {};
   }
   if(!online){notifyRequests(room);bad('O jogador saiu antes da aprovação.');}
   if(onlineGuests(room)>=LIMITS.guests){notifyRequests(room);bad('A mesa está cheia.');}
   const secret=rid(24);
   const guest={id:rid(),secretHash:hash(secret),name:request.name,role:'guest',client:null,ip:request.ip};
   room.members.set(guest.id,guest);attach(request.client,room,guest);
   systemEvent(room,guest.name+' entrou.');
   event(request.client,'room:join:approved',response(room,guest,false,secret));
   notifyRequests(room);return {};
 }
 if(op==='room:member:kick'){
   if(!host)bad('Apenas o mestre remove jogadores.');
   const target=room.members.get(String(d.memberId||''));
   if(!target||target.role==='host')bad('Jogador não encontrado.');
   if(d.ban===true&&target.ip&&target.ip!=='sem-ip'){
     room.bans.add(target.ip);
     for(const r of [...room.pending.values()])if(r.ip===target.ip){room.pending.delete(r.id);r.client.pendingId=null;r.client.pendingRoom=null;try{r.client.socket.destroy();}catch(_){}}
     for(const other of clients)if(!other.admin&&other.ip===target.ip&&other!==target.client&&!other.member)try{other.socket.destroy();}catch(_){}
     notifyRequests(room);
   }
   room.members.delete(target.id);releaseLocks(room,target);
   const kicked=target.client;target.client=null;
   if(kicked){kicked.room=null;kicked.member=null;event(kicked,'room:kicked',{banned:d.ban===true});setTimeout(()=>kicked.socket.destroy(),500);}
   roomNotify(room);systemEvent(room,target.name+(d.ban===true?' foi bloqueado.':' foi removido da mesa.'));
   return {};
 }
 if(op==='room:invite:rotate'){
   if(!host)bad('Apenas o mestre gera convites.');
   room.invite=rid(16);
   for(const r of room.pending.values()){event(r.client,'room:join:denied',{reason:'Convite substituído. Peça o link novo.'});r.client.pendingId=null;r.client.pendingRoom=null;}
   room.pending.clear();notifyRequests(room);
   return {tunnel:tunnelInfo(room)};
 }
 if(op==='room:tunnel:restart'){
   if(!host)bad('Apenas o mestre controla o link.');
   stopTunnel();startTunnel();return {tunnel:tunnelInfo(room)};
 }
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

 if(op==='room:leave'){if(host){closeRoom(room);return {};}leave(c,true);return {};}
 if(op==='room:close'){if(!host)bad('Apenas o mestre pode encerrar.');closeRoom(room);return {};}
 if(op==='room:state:get')return {state:snapshot(room,member),participants:participants(room),chat:room.chat.slice(-100)};
 if(op==='room:asset:get'){if(!c.admin&&c.socket.writableLength>2*1024*1024)bad('Aguarde o download anterior.');const dataURL=room.assets.get(d.id);if(!dataURL)bad('Arquivo não encontrado.');return {asset:{dataURL}};}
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
 if(op==='room:dice:dismiss'){const ids=room.state.dice.filter(b=>host||b.ownerId===member.id).map(b=>b.id);room.state.dice=[];mutation(room,c,'dice:clear',{ids});return {ids};}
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
function allowMessage(c){
  const now=Date.now(),b=c.bucket;
  b.tokens=Math.min(LIMITS.messageBurst,b.tokens+(now-b.last)/1000*LIMITS.messagesPerSecond);b.last=now;
  if(b.tokens<1){b.tokens-=1;if(b.tokens<-LIMITS.messageBurst)c.socket.destroy();return false;}
  b.tokens-=1;return true;
}
function handleMessage(c,text){
  let msg;try{msg=JSON.parse(text);}catch(_){return;}
  if(!msg||typeof msg!=='object'||typeof msg.event!=='string'||msg.event.length>40||!Number.isInteger(msg.id))return;
  if(msg.data!==undefined&&msg.data!==null&&(typeof msg.data!=='object'||Array.isArray(msg.data))){send(c,{ack:msg.id,response:{ok:false,error:'Mensagem inválida.'}});return;}
  if(!allowMessage(c)){send(c,{ack:msg.id,response:{ok:false,error:'Muitas ações seguidas. Aguarde.'}});return;}
  let response;
  try{response={ok:true,...run(c,msg.event,msg.data)};}
  catch(err){
    const visible=err instanceof UserError||err.constructor===Error;
    if(!visible)console.error('[gargoyleVTT] erro interno em',msg.event,err);
    response={ok:false,error:visible?err.message:'Erro interno.'};
  }
  send(c,{ack:msg.id,response});
}
function parseFrames(c){let b=c.buffer;const limit=c.admin?LIMITS.adminFrame:LIMITS.publicFrame;
 while(b.length>=2){const first=b[0],opcode=first&15,masked=!!(b[1]&128),small=b[1]&127;let len=small,offset=2;
 if(small===126){if(b.length<4)break;len=b.readUInt16BE(2);offset=4;}else if(small===127){if(b.length<10)break;const n=b.readBigUInt64BE(2);if(n>BigInt(limit)){c.socket.destroy();return;}len=Number(n);offset=10;}
 if(!masked||len>limit){c.socket.destroy();return;}if(b.length<offset+4+len)break;const mask=b.subarray(offset,offset+4);offset+=4;const data=b.subarray(offset,offset+len);for(let i=0;i<len;i++)data[i]^=mask[i%4];b=b.subarray(offset+len);
 c.lastSeen=Date.now();
 if(opcode===8){c.socket.end();break;}if(opcode===9){c.socket.write(Buffer.from([0x8a,0]));continue;}if(opcode===10)continue;
 if(opcode===1&&(first&0x80))handleMessage(c,data.toString('utf8'));else if(opcode!==0&&opcode!==1){c.socket.destroy();return;}
 }c.buffer=b;}
function publicIp(req){const ip=String(req.headers['cf-connecting-ip']||'').trim();return /^[0-9a-f:.]{2,45}$/i.test(ip)?ip:'sem-ip';}
function upgrade(req,socket,head,admin){
  const refuse=(code,text)=>{try{socket.end('HTTP/1.1 '+code+' '+text+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');}catch(_){}socket.destroy();};
  let pathname='';try{pathname=new URL(req.url,'http://localhost').pathname;}catch(_){}
  const key=String(req.headers['sec-websocket-key']||'');
  if(pathname!=='/ws'||req.headers.upgrade?.toLowerCase()!=='websocket'||req.headers['sec-websocket-version']!=='13'||!/^[A-Za-z0-9+/]{22}==$/.test(key))return refuse(400,'Bad Request');
  const host=String(req.headers.host||''),origin=String(req.headers.origin||'');
  let ip='local';
  if(admin){if(!ADMIN_HOSTS.has(host)||!ADMIN_ORIGINS.has(origin))return refuse(403,'Forbidden');}
  else{
    const pub=publicHost();
    if(!pub||host!==pub||origin!=='https://'+pub)return refuse(403,'Forbidden');
    ip=publicIp(req);
    const room=activeRoom();
    if(!room)return refuse(403,'Forbidden');
    if(room.bans.has(ip))return refuse(403,'Forbidden');
    let total=0,same=0;for(const c of clients)if(!c.admin){total++;if(c.ip===ip)same++;}
    if(total>=LIMITS.publicConnections||same>=LIMITS.connectionsPerIp)return refuse(429,'Too Many Requests');
  }
  const accept=crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
  const c={socket,buffer:Buffer.alloc(0),room:null,member:null,admin,ip,lastSeen:Date.now(),bucket:{tokens:LIMITS.messageBurst,last:Date.now()},pendingId:null,pendingRoom:null};
  clients.add(c);
  const limit=admin?LIMITS.adminFrame:LIMITS.publicFrame;
  socket.on('data',data=>{c.buffer=Buffer.concat([c.buffer,data]);if(c.buffer.length>limit+16){socket.destroy();return;}try{parseFrames(c);}catch(e){socket.destroy();}});
  socket.on('close',()=>{clients.delete(c);dropPending(c);leave(c,false);});
  socket.on('end',()=>socket.destroy());
  if(!admin)setTimeout(()=>{if(!c.room&&!c.pendingId)socket.destroy();},LIMITS.idleUnjoinedMs).unref();
  socket.on('error',()=>{});
  if(head.length)socket.emit('data',head);
}
adminServer.on('upgrade',(req,socket,head)=>upgrade(req,socket,head,true));
publicServer.on('upgrade',(req,socket,head)=>upgrade(req,socket,head,false));
setInterval(()=>{const now=Date.now();for(const c of clients){
  if(now-c.lastSeen>LIMITS.deadMs){c.socket.destroy();continue;}
  try{c.socket.write(Buffer.from([0x89,0]));}catch(_){}
}},LIMITS.pingMs).unref();

function shutdown(){
  if(shuttingDown)return;shuttingDown=true;
  const room=activeRoom();if(room)closeRoom(room);
  stopTunnel();
  for(const c of clients){try{c.socket.destroy();}catch(_){}}
  adminServer.close();publicServer.close();
  setTimeout(()=>process.exit(0),200).unref();
}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);process.on('exit',()=>stopTunnel());
if(process.parentPort)process.parentPort.on('message',e=>{if(e?.data?.type==='shutdown')shutdown();});

adminServer.listen(ADMIN_PORT,'127.0.0.1',()=>{
  publicServer.listen(PUBLIC_PORT,'127.0.0.1',()=>{
    console.log('\ngargoyleVTT pronto: abra http://127.0.0.1:'+ADMIN_PORT);
    console.log('O link para os jogadores aparece na aba Mesa online depois de criar a mesa.\n');
    if(process.parentPort)process.parentPort.postMessage({type:'ready'});
  });
});
