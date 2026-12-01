'use strict';
/* Importador de PDFs AcroForm do Tormenta 20; sem dependências externas.
   Extrai campos reconhecidos, sem armazenar os bytes enviados. */
const zlib=require('zlib');
const MAX_PDF=10*1024*1024,MAX_STREAM=9*1024*1024,MAX_DECODED=45*1024*1024;
const SKILLS=['Acrobacia','Adestramento','Atletismo','Atuação','Cavalgar','Conhecimento','Cura','Diplomacia','Enganação','Fortitude','Furtividade','Guerra','Iniciativa','Intimidação','Intuição','Investigação','Jogatina','Ladinagem','Luta','Misticismo','Nobreza','Ofício (Escriba)','Ofício (Qualquer)','Percepção','Pilotagem','Pontaria','Reflexos','Religião','Sobrevivência','Vontade'];
function decodePdfString(v){
 if(!v)return '';
 let b;
 if(v[0]==='<')b=Buffer.from(v.slice(1,-1).replace(/\s/g,''),'hex');
 else if(v[0]==='('){const s=v.slice(1,-1),bytes=[];
  for(let i=0;i<s.length;i++){
   if(s[i]!=='\\'){bytes.push(s.charCodeAt(i)&255);continue;}
   const c=s[++i];if(c===undefined)break;
   if(/[0-7]/.test(c)){let oct=c;for(let j=0;j<2&&/[0-7]/.test(s[i+1]||'');j++)oct+=s[++i];bytes.push(parseInt(oct,8)&255);}
   else if(c==='n')bytes.push(10);else if(c==='r')bytes.push(13);else if(c==='t')bytes.push(9);else if(c==='b')bytes.push(8);else if(c==='f')bytes.push(12);
   else if(c==='\r'||c==='\n'){if(c==='\r'&&s[i+1]==='\n')i++;}
   else bytes.push(c.charCodeAt(0)&255);
  }b=Buffer.from(bytes);
 } else if(v[0]==='/')return v.slice(1).replace(/#([0-9a-fA-F]{2})/g,(_,h)=>String.fromCharCode(parseInt(h,16)));
 else return String(v);
 if(b.length>=2&&((b[0]===0xFE&&b[1]===0xFF)||(b[0]===0xFF&&b[1]===0xFE))){const be=b[0]===0xFE;let s='';for(let i=2;i+1<b.length;i+=2)s+=String.fromCharCode(be?(b[i]<<8|b[i+1]):(b[i+1]<<8|b[i]));return s;}
 // PDFs sem BOM usam PDFDocEncoding ou Latin-1; UTF-8 válido também é aceito.
 const latin=b.toString('latin1');if(!b.includes(0)&&b.some(x=>x>=128)){
  const utf=b.toString('utf8');if(!utf.includes('\uFFFD')&&utf.length<latin.length)return utf;
 }
 return latin;
}
const stringToken=String.raw`(?:\((?:\\[\s\S]|[^\\)])*\)|<[0-9a-fA-F\s]+>|\/[\w#.-]+)`;
const namePattern=new RegExp(String.raw`\/T\s*(${stringToken})`,'g');
const valuePattern=new RegExp(String.raw`\/V\s*(${stringToken})`);
function collectFields(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.length>MAX_PDF||buffer.length<100||buffer.subarray(0,8).toString('latin1').indexOf('%PDF-')!==0)throw Error('Arquivo PDF inválido ou maior que 10 MB.');
 const src=buffer.toString('latin1'),chunks=[src],obj=/\b\d+\s+\d+\s+obj\b/g;let match,decoded=0;
 while((match=obj.exec(src))){
  const start=match.index+match[0].length,end=src.indexOf('endobj',start);if(end<0)break;
  const part=src.slice(start,end);obj.lastIndex=end+6;
  if(!/\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(part.slice(0,2000)))continue;
  const marker=/\bstream\r?\n/.exec(part);if(!marker)continue;
  const from=marker.index+marker[0].length,to=part.indexOf('endstream',from);if(to<0)continue;
  let data=Buffer.from(part.slice(from,to),'latin1');while(data.length&&[10,13].includes(data[data.length-1]))data=data.subarray(0,-1);
  let text;try{text=zlib.inflateSync(data,{maxOutputLength:MAX_STREAM}).toString('latin1');}catch(_){continue;}
  decoded+=text.length;if(decoded>MAX_DECODED)throw Error('PDF possui conteúdo descompactado acima do limite.');chunks.push(text);
 }
 const fields={};for(const source of chunks){namePattern.lastIndex=0;const all=[];for(const m of source.matchAll(namePattern)){all.push(m);if(all.length>=5000)break;}
  for(let i=0;i<all.length;i++){
   const m=all[i];const key=decodePdfString(m[1]).trim();
   const next=all[i+1]?.index??source.length;
   const between=source.slice(m.index+m[0].length,Math.min(next,m.index+m[0].length+45000));
   const val=valuePattern.exec(between);if(!val)continue;
   const value=decodePdfString(val[1]);
   if(key.length>0&&key.length<90&&value.length<=18000)fields[key]=value;
  }
 }
 return fields;
}
function parseDescriptionList(text){
 const raw=String(text||'').replace(/\r/g,'').trim();if(!raw)return [];
 const re=/(?:^|\n)\s*-\s+([^\n:]{2,210}):\s*/g;
 const markers=[...raw.matchAll(re)];
 if(!markers.length)return [{title:'Anotações importadas',description:raw.slice(0,11000)}];
 const out=[];for(let i=0;i<markers.length;i++){
  const m=markers[i],next=markers[i+1];
  const description=raw.slice(m.index+m[0].length,next?next.index:raw.length).trim();
  out.push({title:m[1].trim().slice(0,180),description:description.slice(0,8500)});
 }
 return out.slice(0,120);
}
function fromFields(fields,filename='ficha.pdf'){
 const g=(...names)=>{for(const key of names){if(Object.prototype.hasOwnProperty.call(fields,key)){const v=String(fields[key]||'').trim();if(v)return v;}}return '';};
 if(!g('Nome')||!g('Classe','nivel','Raca','Origem'))throw Error('PDF sem campos de ficha reconhecidos. Utilize uma ficha Tormenta 20 preenchível (como a ficha de Ghart).');
 const num=(v,fallback=0)=>{const n=Number(String(v||'').replace(',','.'));return Number.isFinite(n)?n:fallback;};
 const pvMax=num(g('vidaMax')),pmMax=num(g('manaMax'));
 const attributes=['For','Des','Con','Int','Sab','Car'].map(k=>({key:k,value:g('mod'+k)||'0'}));
 const skills=SKILLS.map((name,i)=>{
  const attrField=g('modSelect'+i).replace(/^mod/i,'').toUpperCase();const attr=['FOR','DES','CON','INT','SAB','CAR'].includes(attrField)?attrField:'DES';
  return {name,attribute:attr,training:g('treino'+i)||'0',other:g('outros'+(i+1))||'0',trained:g('treinado'+(i+1)).toLowerCase()==='sim',total:g('total'+(i+1),i===22?'tota23':'')||'0'};
 });
 const attacks=Array.from({length:8},(_,i)=>i+1).filter(i=>g('ataque'+i)).map(i=>({name:g('ataque'+i),test:g('tAtak'+i)||'0',damage:g('dano'+i)||'',critical:g('critico'+i)||'',type:g('tipo'+i),range:g('alcance'+i)}));
 const armors=[1,2,3,4].filter(i=>g('armadura'+i)).map((i)=>({name:g('armadura'+i),defense:g('defesa'+i)||'',penalty:g('penalidade'+i)||''}));
 const doc={
  name:g('Nome').slice(0,60),race:g('Raca'),origin:g('Origem'),class:g('Classe'),level:g('nivel')||'1',deity:g('Divindade'),age:g('Idade'),
  attributes, pvMax,pmMax,pvCurrent:g('vidaAtual')?num(g('vidaAtual')):pvMax,pmCurrent:g('manaAtual')?num(g('manaAtual')):pmMax,
  defense:num(g('Texto13','defesaTotal'),10),speed:num(g('deslocamento'),6),size:g('modTamanho')||'Médio',armorPenalty:g('penalidadeDeArmadura')||'0',armorLimit:g('attLimit')||'0',
  proficiencies:g('caracteristicas').split(/\n|;/).map(x=>x.trim()).filter(Boolean),attacks,armors,
  defenseBreakdown:{base:'10',agilityApplied:'0',armor:g('defesa1')||'0',shield:g('defesa2')||'0'},skills,
  items:[g('item1'),g('item2')].filter(Boolean).join('\n').split(/\n/).map(x=>x.trim()).filter(Boolean),
  loadCurrent:g('cargaAtual')||'0',loadMax:g('cargaMaxima')||'0',lift:g('levantar')||'0',currency:g('T$')||'0',
  powers:parseDescriptionList(g('Historico')),spells:parseDescriptionList(g('Atualização')),
  sourceType:'pdf',sourceFileName:String(filename).slice(0,170),sourceImportedAt:Date.now(),category:'player',ownerId:null,grants:[]
 };
 return doc;
}
function parsePdfSheet(buffer,filename){return fromFields(collectFields(buffer),filename);}
module.exports={parsePdfSheet,collectFields,fromFields,parseDescriptionList};
