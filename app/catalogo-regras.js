/* gargoyleVTT — Regras compartilhadas de catálogo. Aplicadas no navegador e no servidor. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;root.GargCatalogRules=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const fold=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
const n=v=>{if(typeof v==='number')return v;if(v==null||v==='')return NaN;const t=String(v).replace(/T\$/gi,'').trim();if(!/^[-+]?\d+(?:[.,]\d{1,2})?$/.test(t))return NaN;return Number(t.replace(',','.'));};
const id=r=>r.type+'::'+fold(r.name)+(r.type==='power'&&r.group?'::'+fold(r.group):'');
const knownClasses=['arcanista','barbaro','bardo','bucaneiro','cacador','cavaleiro','clerigo','druida','guerreiro','inventor','ladino','lutador','nobre','paladino'];
function powerNames(s){return (s.powers||[]).map(p=>fold(typeof p==='string'?p:p.title));}
function checkAtom(sheet,raw){
 const text=fold(raw).replace(/[.!]$/,'');if(!text)return {ok:true};
 const levelMatch=text.match(/(\d{1,2})\s*(?:º|°|o)?\s*ni(?:vel|ver)\s*(?:de\s*)?(personagem|[a-z-]+)/);
 if(levelMatch){const req=Number(levelMatch[1]),type=levelMatch[2];const sc=fold(sheet.class).split(/[\s\d]/)[0];return {ok:Number(sheet.level)>=req&&(type==='personagem'||sc===type),problem:raw};}
 if(/^(for|des|con|int|sab|car)\s*\d+$/.test(text)){const [,att,limit]=text.match(/^(for|des|con|int|sab|car)\s*(\d+)$/);return {ok:Number((sheet.attributes||[]).find(a=>fold(a.key)===att)?.value)>=Number(limit),problem:raw};}
 if(/^devoto de /.test(text)){const deity=text.slice(10);if(deity==='um deus maior')return {ok:Boolean(sheet.deity&&String(sheet.deity).trim()),problem:raw};return {ok:fold(sheet.deity)===deity,problem:raw};}
 if(/^treinado(?:\s+na?|\s+em)\s+/.test(text)){
   const skill=text.replace(/^treinado(?:\s+na?|\s+em)\s+/,'');const own=(sheet.skills||[]).find(x=>fold(x.name)===skill||fold(x.name).startsWith(skill+' ('));
   return {ok:Boolean(own?.trained),problem:raw};
 }
 const skill=(sheet.skills||[]).find(x=>fold(x.name)===text||fold(x.name).startsWith(text+' ('));
 if(skill)return {ok:Boolean(skill.trained),problem:raw};
 if((sheet.proficiencies||[]).some(x=>fold(x)===text||fold(x).includes(text)))return {ok:true};
 if(powerNames(sheet).some(x=>x===text||x.startsWith(text+' (')))return {ok:true};
 // Caminhos, grupos e especializações não constituem uma permissão automática.
 if(knownClasses.includes(text))return {ok:fold(sheet.class).startsWith(text),problem:raw};
 return {ok:false,problem:'Não foi possível verificar: '+raw};
}
function checkRequirement(sheet,requirement){
 if(!requirement||!String(requirement).trim())return [];
 // Vírgulas e "e" = conjunto obrigatório; "ou" = uma alternativa suficiente.
 const andGroups=String(requirement).split(/\s*,\s*|\s+e\s+/i).map(s=>s.trim()).filter(Boolean);
 const missing=[];
 for(const andGroup of andGroups){const alternatives=andGroup.split(/\s+ou\s+/i).map(x=>x.trim()).filter(Boolean);
  const checks=alternatives.map(x=>checkAtom(sheet,x));if(!checks.some(x=>x.ok))missing.push(andGroup+(checks.every(x=>x.problem.startsWith('Não foi possível'))?' — verificação manual necessária':''));}
 return missing;
}
function requirements(sheet,record){
 const reasons=checkRequirement(sheet,record.prerequisite||record.requirement||record.requirements);
 if(record.type==='power'&&knownClasses.includes(fold(record.group))&&!fold(sheet.class).startsWith(fold(record.group)))reasons.push('Poder exclusivo de '+record.group);
 if(record.type==='spell'){
  const circle=Number(String(record.circle||'').match(/\d/)?.[0]);
  const classname=fold(sheet.class).split(/[\s\d]/)[0];
  const typ=fold(record.kind);
  if(circle>=1){
   if(['clerigo','arcanista'].includes(classname)){
    if(Number(sheet.level)<(circle-1)*4+1)reasons.push('Requer conjurador de nível '+((circle-1)*4+1)+' para o '+circle+'º círculo.');
    if(classname==='clerigo'&&typ==='arcana')reasons.push('Esta magia é arcana; a ficha é de clérigo.');
    if(classname==='arcanista'&&typ==='divina')reasons.push('Esta magia é divina; a ficha é de arcanista.');
   } else if(circle>1){reasons.push('Regra de acesso ao '+circle+'º círculo não disponível para '+(sheet.class||'esta classe')+'.');}
   else if(!['bardo','druida','paladino','inventor'].includes(classname))reasons.push('Conjuração não identificada nesta classe.');
  }
 }
 return reasons;
}
function duplicate(sheet,record){const nm=fold(record.name),type=record.type;
 const a=type==='spell'?sheet.spells:type==='power'?sheet.powers:type==='weapon'?sheet.attacks:type==='armor'?sheet.armors:sheet.items;
 return (a||[]).some(x=>{const t=fold(typeof x==='string'?x:(x.title||x.name));return t===nm||t.startsWith(nm+' (');});
}
function apply(sheet,record,mode){
 if(!record||!['spell','power','weapon','armor','item'].includes(record.type)||!record.name)throw Error('Registro inválido.');
 if(!['add','buy'].includes(mode))throw Error('Ação inválida.');
 if(duplicate(sheet,record))throw Error(record.name+' já está na ficha.');
 const reasons=requirements(sheet,record);if(reasons.length)throw Error('Pré-requisitos não atendidos: '+reasons.join('; '));
 const doc=JSON.parse(JSON.stringify(sheet));let paid=0;
 if(mode==='buy'){
  const p=n(record.price);if(!Number.isFinite(p)||p<0)throw Error('Este registro não possui preço válido para compra.');
  const balance=n(doc.currency);if(!Number.isFinite(balance)||balance<0)throw Error('Saldo de T$ inválido na ficha.');
  if(balance+1e-9<p)throw Error('Dinheiro insuficiente: T$ '+balance.toFixed(2)+' para T$ '+p.toFixed(2)+'.');
  paid=p;doc.currency=String(Math.round((balance-p)*100)/100);
 }
 const desc=String(record.description||'').slice(0,4500);
 const extra={source:record.source||'',description:desc,prerequisite:record.prerequisite||'',price:record.price??null};
 switch(record.type){
 case 'spell':doc.spells.push({title:record.name,...extra,circle:record.circle||'',school:record.school||'',kind:record.kind||''});break;
 case 'power':doc.powers.push({title:record.name,...extra,group:record.group||''});break;
 case 'weapon':doc.attacks.push({name:record.name,test:record.test||'',damage:record.damage||'',critical:record.critical||'20/x2',type:record.damageType||'',range:record.range||'',...extra});break;
 case 'armor':doc.armors.push({name:record.name,defense:record.defense||'0',penalty:record.penalty||'0',...extra});break;
 case 'item':doc.items.push(record.name+(record.weight?' ('+record.weight+' espaços)':''));break;
 }
 if(record.type==='item'){
   doc.itemDetails=Array.isArray(doc.itemDetails)?doc.itemDetails:[];
   doc.itemDetails.push({name:record.name,weight:record.weight||'',...extra});
 }
 return {sheet:doc,paid};
}
return Object.freeze({fold,id,n,requirements,duplicate,apply});
});
