/* gargoyleVTT — Fichas jogáveis (0.2.0). O modelo de dados aceita futuros catálogos de Tormenta 20. */
(function(){
'use strict';
const root=document.getElementById('garu-vtt');
if(!root||document.documentElement.classList.contains('garu-display-mode'))return;
const bridge=window.GargoyleVTTBridge,rules=window.GargSheetRules,catalog=window.GargoyleCatalog,catRules=window.GargCatalogRules;
if(!bridge||!rules){console.error('Módulo de fichas: dependências ausentes.');return;}
const $=(q)=>root.querySelector(q),esc=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DEMO={"name":"Ghart","race":"Humano","origin":"Acólito","class":"Clérigo 5","level":"5","deity":"Khalmyr","age":"21 anos","attributes":[{"key":"For","value":"2"},{"key":"Des","value":"2"},{"key":"Con","value":"1"},{"key":"Int","value":"3"},{"key":"Sab","value":"4"},{"key":"Car","value":"3"}],"pvMax":"37","pmMax":"29","defense":"16","speed":"6","size":"Médio","armorPenalty":"-3","armorLimit":"0","proficiencies":["Armas Simples","Armaduras Leves","Armaduras Pesadas","Escudos"],"attacks":[{"name":"Florete","test":"-1","damage":"1d6+2","critical":"18","type":"Perfuração","range":"—"},{"name":"Pique","test":"+4","damage":"1d8+2","critical":"x2","type":"Perf.","range":"-"}],"armors":[{"name":"Brunea","defense":"+5","penalty":"-2"},{"name":"Escudo Leve","defense":"+1","penalty":"-1"}],"defenseBreakdown":{"base":"10","agilityApplied":"0","armor":"+5","shield":"+1"},"skills":[{"name":"Acrobacia","total":"1","attribute":"DES","training":"0","other":"-3","trained":false},{"name":"Adestramento","total":"5","attribute":"CAR","training":"0","other":"0","trained":false},{"name":"Atletismo","total":"4","attribute":"FOR","training":"0","other":"0","trained":false},{"name":"Atuação","total":"5","attribute":"CAR","training":"0","other":"0","trained":false},{"name":"Cavalgar","total":"4","attribute":"DES","training":"0","other":"0","trained":false},{"name":"Conhecimento","total":"7","attribute":"INT","training":"2","other":"0","trained":false},{"name":"Cura","total":"8","attribute":"SAB","training":"2","other":"0","trained":true},{"name":"Diplomacia","total":"5","attribute":"CAR","training":"0","other":"0","trained":true},{"name":"Enganação","total":"5","attribute":"CAR","training":"0","other":"0","trained":false},{"name":"Fortitude","total":"6","attribute":"CON","training":"2","other":"1","trained":false},{"name":"Furtividade","total":"1","attribute":"DES","training":"0","other":"-3","trained":true},{"name":"Guerra","total":"7","attribute":"INT","training":"2","other":"0","trained":false},{"name":"Iniciativa","total":"6","attribute":"DES","training":"2","other":"0","trained":true},{"name":"Intimidação","total":"5","attribute":"CAR","training":"0","other":"0","trained":true},{"name":"Intuição","total":"6","attribute":"SAB","training":"0","other":"0","trained":false},{"name":"Investigação","total":"5","attribute":"INT","training":"0","other":"0","trained":false},{"name":"Jogatina","total":"5","attribute":"CAR","training":"0","other":"0","trained":false},{"name":"Ladinagem","total":"1","attribute":"DES","training":"0","other":"-3","trained":false},{"name":"Luta","total":"4","attribute":"FOR","training":"0","other":"0","trained":false},{"name":"Misticismo","total":"5","attribute":"INT","training":"0","other":"0","trained":false},{"name":"Nobreza","total":"5","attribute":"INT","training":"0","other":"0","trained":false},{"name":"Ofício (Escriba)","total":"7","attribute":"INT","training":"2","other":"0","trained":false},{"name":"Ofício (Qualquer)","total":"7","attribute":"INT","training":"2","other":"0","trained":true},{"name":"Percepção","total":"6","attribute":"SAB","training":"0","other":"0","trained":true},{"name":"Pilotagem","total":"4","attribute":"DES","training":"0","other":"0","trained":false},{"name":"Pontaria","total":"4","attribute":"DES","training":"0","other":"0","trained":false},{"name":"Reflexos","total":"5","attribute":"DES","training":"0","other":"1","trained":false},{"name":"Religião","total":"8","attribute":"SAB","training":"2","other":"0","trained":false},{"name":"Sobrevivência","total":"8","attribute":"SAB","training":"2","other":"0","trained":true},{"name":"Vontade","total":"9","attribute":"SAB","training":"2","other":"1","trained":true}],"items":["Símbolo sagrado (0 espaços)","Traje de Sacerdote (1 espaços)","Traje de viajante (0 espaços)","Florete (1 espaços)","Pique (2 espaços)","Brunea (5 espaços)","Escudo Leve (1 espaços)"],"loadCurrent":"11","loadMax":"14","lift":"28","currency":"1975","powers":[{"title":"Andarilho Urbano","description":"Nas tavernas mais sujas e nos becos mais escuros... você está em casa. Se estiver em uma cidade, você recebe +2 na Defesa, em Enganação e em Investigação."},{"title":"Coragem Total","description":"Você é imune a efeitos de medo, mágicos ou não. Este poder não elimina fobias raciais (como o medo de altura dos minotauros)."},{"title":"Devoto Fiel","description":"Você se torna devoto de um deus maior. Veja as regras de devotos na página 96. Ao contrário de devotos normais, você recebe dois poderes concedidos por se tornar devoto, em vez de apenas um. Como alternativa, você pode cultuar o Panteão como um todo. Não recebe nenhum Poder Concedido, mas sua única obrigação e restrição é não usar armas cortantes ou perfurantes (porque derramam sangue, algo que clérigos do Panteão consideram proibido). Sua arma preferida é a maça e você pode canalizar energia positiva ou negativa a sua escolha (uma vez feita, essa escolha não pode ser mudada). Cultuar o Panteão conta como sua devoção."},{"title":"Magia Sagrada/Profana","description":"Quando lança uma magia divina que causa dano, você pode gastar +1 PM. Se fizer isso, muda o tipo de dano da magia para luz (se sua divindade canaliza energia positiva) ou trevas (se canaliza energia negativa)."},{"title":"Magias","description":"Você pode lançar magias divinas de 1º círculo. A cada quatro níveis, pode lançar magias de um círculo maior (2º círculo no 5º nível, 3º círculo no 9º nível e assim por diante). Você começa com três magias de 1º círculo. A cada nível, aprende uma magia de qualquer círculo que possa lançar. Seu atributo-chave para lançar magias é Sabedoria e você soma sua Sabedoria no seu total de PM. Veja o Capítulo 4 para as regras de magia."},{"title":"Medicina","description":"Você pode gastar uma ação completa para fazer um teste de Cura (CD 15) em uma criatura. Se você passar, ela recupera 1d6 PV, mais 1d6 para cada 5 pontos pelos quais o resultado do teste exceder a CD (2d6 com um resultado 20, 3d6 com um resultado 25 e assim por diante). Você só pode usar este poder uma vez por dia numa mesma criatura."},{"title":"Quebrar Encanto","description":"Você recebe +2 em testes de ataque para quebrar. Quando usa essa manobra, você pode gastar 2 PM. Se você acertar o ataque, o item e seu portador sofrem o efeito de Dissipar Magia, usando o resultado do teste de quebrar como teste de Misticismo e CD para resistir."},{"title":"Símbolo Sagrado Energizado","description":"Você pode gastar uma ação de movimento e 1 PM para fazer uma prece e energizar seu símbolo sagrado até o fim da cena. Um símbolo sagrado energizado emite uma luz dourada ou prateada (se sua divindade canaliza energia positiva) ou púrpura ou avermelhada (se canaliza energia negativa) que ilumina como uma tocha. Enquanto você estiver empunhando um símbolo sagrado energizado, o custo em PM para lançar suas magias divinas diminui em 1."},{"title":"Surto Heroico","description":"Uma vez por rodada, você pode gastar 5 PM para realizar uma ação padrão ou de movimento adicional."},{"title":"Versátil","description":"Você se torna treinado em duas perícias a sua escolha (não precisam ser da sua classe). Você pode trocar uma dessas perícias por um poder geral a sua escolha."}],"spells":[{"title":"Arma Espiritual (1º, Conv, Padrão, Pessoal, Cena, 1PM)","description":"Você invoca a arma preferida de sua divindade (caso sua divindade possua uma), que surge flutuando a seu lado. Uma vez por rodada, quando você sofre um ataque corpo a corpo, pode usar uma reação para que a arma cause automaticamente 2d6 pontos de dano do tipo da arma - por exemplo, uma espada longa causa dano de corte - no oponente que fez o ataque. Esta magia se dissipa se você morrer."},{"title":"Bênção (1º, Encan, Padrão, Curto, Cena, 1PM)","description":"Abençoa seus aliados, que recebem +1 em testes de ataque e rolagens de dano. Bênção anula Perdição."},{"title":"Bofetada de Nimb (1º, Evoc, Padrão, Curto, Instantânea, 1PM)","description":"Uma mão mágica surge diante do alvo e o esbofeteia na face, ou em outra parte vulnerável, desaparecendo em seguida. O golpe não causa dano, mas é bastante humilhante. Se o alvo falhar na resistência, fica desprevenido por 1 rodada e vulnerável; se passar, fica apenas vulnerável por 1 rodada."},{"title":"Controlar Plantas (1º, Trans, Padrão, Curto, Cena, 1PM)","description":"Esta magia só pode ser lançada em uma área com vegetação. As plantas se enroscam nas criaturas da área. Aquelas que falharem na resistência ficam enredadas. Uma vítima pode se libertar com uma ação padrão e um teste de Acrobacia ou Atletismo. Além disso, a área é considerada terreno difícil. No início de seus turnos, a vegetação tenta enredar novamente qualquer criatura na área, exigindo um novo teste de Reflexos."},{"title":"Euforia de Valkaria (1º, Encan, Padrão, Pessoal, Cena, 1PM)","description":"Esta magia enche o alvo de disposição, apagando o medo (e bom senso) em seu coração e impedindo-o de ser intimidado por desafios árduos. O alvo se torna imune a medo e recebe +1 em testes de ataque quando luta em desvantagem (um encontro contra o dobro de inimigos que seu grupo, ou com ND maior que o do grupo)."},{"title":"Flecha de Luz (1º, Evoc, Padrão, Médio, Instantânea, 1PM)","description":"Esta magia lança uma flecha luminosa contra o alvo, que sofre 2d8+2 pontos de dano de luz e fica ofuscado por 1 rodada. Passar no teste de resistência reduz o dano à metade e evita a condição."},{"title":"Fúria dos Antepassados (1º, Evoc, Padrão, Curto, Instantânea, 1PM)","description":"Para aqueles devotados a Lin-Wu, respeito aos ancestrais é algo levado muito a sério - pois no além-vida, eles podem julgar suas ações e trazer fortuna ou desgraça. Esta magia invoca a alma de um antepassado da vítima para acusá-la de erros passados e trazer punição. O alvo sofre 1d6 pontos de dano psíquico e 1d6 pontos de dano de luz e fica pasmo por 1 rodada (apenas na primeira vez que é alvo desta magia na cena). Se passar no teste de resistência, sofre apenas metade do dano e evita a condição."}]};
DEMO.id='ghart-demo';DEMO.category='player';DEMO.ownerId=null;DEMO.grants=[];
DEMO.pvCurrent=Number(DEMO.pvMax);DEMO.pmCurrent=Number(DEMO.pmMax);
let sheets=[structuredClone(DEMO)];
let currentId=DEMO.id,filter='all',editMode=false,editingId=null,selectedToken=null;
let sheetWidth=360;
let entryDraft=null;
const viewer=$('#garg-sheet-viewer'),scroller=$('#garg-sheet-scroll'),resizer=$('#garg-sheet-resizer');
const tabs=['overview','combat','skills','powers','spells','equipment','catalog'];
const labels={player:'Jogador',npc:'NPC',enemy:'Inimigo'};
const role=()=>bridge.network().role;
const online=()=>Boolean(bridge.network().roomId);
const master=()=>!online()||role()==='host';
function meCanEdit(sheet){if(!sheet)return false;const n=bridge.network();return !n.roomId||n.role==='host'||n.memberId===sheet.ownerId||sheet.grants?.includes(n.memberId);}
function meCanDelete(sheet){if(!sheet)return false;const n=bridge.network();return !n.roomId||n.role==='host'||(Boolean(sheet.ownerId)&&n.memberId===sheet.ownerId);}
function current(){return sheets.find(s=>s.id===currentId)||sheets[0]||null;}
function upsert(sheet){if(!sheet)return;const i=sheets.findIndex(s=>s.id===sheet.id);if(i<0)sheets.push(structuredClone(sheet));else sheets[i]=structuredClone(sheet);}
function persist(){bridge.markChanged();}
function notify(message){bridge.notify(message);}
function htmlButton(label,kind,index,disabled=false,title=''){
 return `<button type="button" class="garg-sheet-roll" data-sheet-roll="${esc(kind)}" data-index="${index}" ${disabled?'disabled':''} title="${esc(title||'Rolar dados')}">${esc(label)}</button>`;
}
function statBlock(sheet){return `<div class="garg-sheet-stats">${sheet.attributes.map((a,i)=>`<div class="garg-sheet-attr"><button type="button" data-sheet-roll="attribute" data-index="${i}" aria-label="Rolar ${esc(a.key)}"><span>${esc(a.key)}</span><strong>${esc(a.value)}</strong><small style="display:block;color:#ab9aaa;font:10px Arial,sans-serif">1d20 ${esc(rules.bonus(rules.num(a.value)))}</small></button></div>`).join('')}</div>`;}
const metric=(label,value,detail='')=>`<div class="garg-sheet-metric"><span>${esc(label)}</span><strong>${esc(value??'—')}</strong>${detail?`<em>${esc(detail)}</em>`:''}</div>`;
const info=(entries)=>`<div class="garg-sheet-info">${entries.map(([name,value])=>`<div><span>${esc(name)}</span><strong>${esc(value??'—')}</strong></div>`).join('')}</div>`;
const panel=(title,body)=>`<section class="garg-sheet-panel"><h3 class="garg-sheet-sectionhead" style="margin-top:0">${esc(title)}</h3>${body}</section>`;
const table=(heads,rows)=>`<div class="garg-sheet-table-scroll"><table class="garg-sheet-table"><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((v,j)=>`<td data-label="${esc(heads[j])}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
function vital(sheet,key){const max=rules.num(sheet[key+'Max']),current=rules.num(sheet[key+'Current']);return `<div class="garg-sheet-vital"><span>${key==='pv'?'Pontos de vida':'Pontos de mana'}</span><div class="garg-sheet-counter"><button data-resource="${key}" data-delta="-1" aria-label="Reduzir ${key.toUpperCase()}">−</button><strong>${current}<small> / ${max}</small></strong><button data-resource="${key}" data-delta="1" aria-label="Aumentar ${key.toUpperCase()}">+</button></div>${current>max?'<small style="color:var(--vtt-pink)">Valor temporário acima do máximo</small>':''}</div>`;}
function renderDetails(sheet){
 const hp=()=>`<div class="garg-sheet-vitals">${vital(sheet,'pv')}${vital(sheet,'pm')}</div>`;
 const overview=$('#garg-sheet-page-overview');overview.innerHTML=`<h2 class="garg-sheet-h2">Visão geral</h2>${statBlock(sheet)}${hp()}<div class="garg-sheet-metrics">${metric('Defesa',sheet.defense)}${metric('Deslocamento',sheet.speed+' m')}${metric('Nível',sheet.level)}${metric('Divindade',sheet.deity)}</div><div class="garg-sheet-grid2">${panel('Personagem',info([['Nome',sheet.name],['Raça',sheet.race],['Origem',sheet.origin],['Classe',sheet.class],['Idade',sheet.age],['Tamanho',sheet.size]]))}${panel('Resumo',info([['Poderes',sheet.powers.length],['Magias',sheet.spells.length],['Proficiências',sheet.proficiencies.join(', ')],['Penalidade da armadura',sheet.armorPenalty]]))}</div>`;
 $('#garg-sheet-page-combat').innerHTML=`<h2 class="garg-sheet-h2">Combate</h2>${hp()}<h3 class="garg-sheet-sectionhead">Ataques</h3>${table(['Arma','Teste / acerto','Dano','Crítico','Tipo'],sheet.attacks.map((a,i)=>[
 `<strong>${esc(a.name)}</strong>`,htmlButton(a.test?'1d20 '+rules.bonus(rules.num(a.test)):'Definir acerto','attack',i,!a.test,'Rolar acerto'),
 htmlButton(a.damage||'Definir dano','damage',i,!a.damage,'Rolar dano')+' '+htmlButton('Crítico','critical',i,!a.damage,'Rolar dano crítico'),esc(a.critical),esc(a.type)]))}
 <h3 class="garg-sheet-sectionhead">Defesa e equipamentos</h3>${table(['Peça','Defesa','Penalidade'],sheet.armors.map(a=>[esc(a.name),esc(a.defense),esc(a.penalty)]))}
 <div class="garg-sheet-metrics">${metric('Defesa',sheet.defense)}${metric('Penalidade',sheet.armorPenalty)}</div><div class="garg-sheet-boxlist">${sheet.proficiencies.map(p=>`<div>${esc(p)}</div>`).join('')}</div>`;
 $('#garg-sheet-page-skills').innerHTML=`<h2 class="garg-sheet-h2">Perícias</h2><p class="garg-sheet-lede">Cálculo: metade do nível + atributo + treino + outros. Perícias que exigem treinamento ficam bloqueadas quando não treinadas.</p>${table(['Perícia','Teste','Detalhes'],sheet.skills.map((s,i)=>{
 const only=rules.trainedOnly.has(s.name),notTrained=only&&!s.trained,half=Math.floor(rules.num(sheet.level)/2),total=rules.skillTotal(sheet,s);
 return [`<strong>${esc(s.name)}</strong>${s.trained?' <span class="garg-sheet-skill-badge">● treinada</span>':''}${only?' <small style="color:#ba9caa">(apenas treinada)</small>':''}`,
 htmlButton(notTrained?'Não treinada':'1d20 '+rules.bonus(total),'skill',i,notTrained,notTrained?'Requer treinamento':'Rolar perícia'),
 `<span>${half} + ${esc(s.attribute)} (${esc(sheet.attributes.find(a=>a.key.toUpperCase()===String(s.attribute).toUpperCase())?.value||'0')}) + ${esc(s.training)} + ${esc(s.other)}</span>`];}))}`;
 const entries=kind=>`<div class="garg-sheet-stacks">${sheet[kind].map((x,i)=>{
  const draft=entryDraft?.sheetId===sheet.id&&entryDraft.kind===kind&&entryDraft.index===i?entryDraft:null;
  const editable=meCanEdit(sheet);
  return `<article class="garg-sheet-entry"><div class="garg-entry-head"><span class="garg-sheet-entry-index">${i+1} / ${sheet[kind].length}</span>${editable&&!draft?`<button type="button" class="garg-sheet-action garg-entry-edit" data-entry-edit="${kind}" data-index="${i}" aria-label="Editar ${esc(x.title)}">Editar</button>`:''}</div><h3>${esc(x.title)}</h3>${draft&&editable?`<form class="garg-entry-form" data-entry-form><label>Nome<input name="title" maxlength="250" required value="${esc(draft.title)}" ${draft.saving?'disabled':''}></label><label>Descrição<textarea name="description" rows="7" maxlength="10000" placeholder="Cole ou escreva a descrição aqui" ${draft.saving?'disabled':''}>${esc(draft.description)}</textarea></label><div class="garg-entry-buttons"><button type="button" class="garg-sheet-action" data-entry-cancel ${draft.saving?'disabled':''}>Cancelar</button><button type="submit" class="garg-sheet-action garg-entry-save" ${draft.saving?'disabled':''}>${draft.saving?'Salvando…':'Salvar'}</button></div><div class="garg-entry-status" role="status">${esc(draft.error||'')}</div></form>`:`<p>${esc(x.description||'Sem descrição.')}</p>`}</article>`;
 }).join('')||'<p class="garg-sheet-empty">Nenhum registro nesta categoria.</p>'}</div>`;
 $('#garg-sheet-page-powers').innerHTML=`<h2 class="garg-sheet-h2">Poderes</h2>${entries('powers')}`;
 $('#garg-sheet-page-spells').innerHTML=`<h2 class="garg-sheet-h2">Magias</h2>${entries('spells')}`;
 $('#garg-sheet-page-equipment').innerHTML=`<h2 class="garg-sheet-h2">Equipamentos</h2><div class="garg-sheet-metrics">${metric('Carga atual',sheet.loadCurrent)}${metric('Carga máxima',sheet.loadMax)}${metric('Levantar',sheet.lift)}${metric('T$',sheet.currency)}</div><div class="garg-sheet-boxlist">${sheet.items.map(a=>{const detail=(sheet.itemDetails||[]).find(d=>a===d.name||a.startsWith(d.name+' ('));return detail?.description?`<details class="garg-sheet-item-detail"><summary>${esc(a)}</summary><p>${esc(detail.description)}</p></details>`:`<div>${esc(a)}</div>`;}).join('')}</div>`;
}
function discardEntryDraft(){
 if(!entryDraft)return true;
 if(entryDraft.saving){notify('Aguarde o salvamento do registro.');return false;}
 if((entryDraft.title!==entryDraft.originalTitle||entryDraft.description!==entryDraft.originalDescription)&&!confirm('Descartar a edição deste registro?'))return false;
 entryDraft=null;return true;
}
function beginEntryEdit(kind,index){
 const sheet=current(),item=sheet?.[kind]?.[index];
 if(!['powers','spells'].includes(kind)||!item||!meCanEdit(sheet)||editMode)return;
 if(!discardEntryDraft())return;
 const title=String(item.title??''),description=String(item.description??'');
 entryDraft={sheetId:sheet.id,kind,index,title,description,originalTitle:title,originalDescription:description,saving:false,error:''};
 renderDetails(sheet);root.querySelector('[data-entry-form] textarea')?.focus({preventScroll:true});
}
async function saveEntry(form){
 const draft=entryDraft,sheet=current();
 if(!draft||draft.saving||sheet?.id!==draft.sheetId||!meCanEdit(sheet))return;
 const title=form.elements.title.value.trim(),description=form.elements.description.value;
 if(!title||title.length>250||description.length>10000){draft.error='Informe um nome válido e uma descrição de até 10.000 caracteres.';renderDetails(sheet);return;}
 draft.title=title;draft.description=description;draft.error='';draft.saving=true;
 renderDetails(sheet);
 try{
  const item=sheet[draft.kind]?.[draft.index];
  if(!item||String(item.title??'')!==draft.originalTitle||String(item.description??'')!==draft.originalDescription)throw Error('Este registro foi alterado. Copie seu texto, cancele e abra a versão atual antes de editar novamente.');
  if(online())await bridge.request('room:sheet:entry:update',{id:sheet.id,kind:draft.kind,index:draft.index,title,description,expectedTitle:draft.originalTitle,expectedDescription:draft.originalDescription});
  else{
   const updated=structuredClone(sheet);updated[draft.kind][draft.index]={...item,title,description};upsert(updated);persist();
  }
  if(entryDraft===draft)entryDraft=null;
  if(current()?.id===sheet.id&&!viewer.hidden)renderViewer();
  notify((draft.kind==='powers'?'Poder':'Magia')+' atualizado: '+title+'.');
 }catch(error){
  draft.saving=false;draft.error=error.message||'Não foi possível salvar.';
  if(entryDraft===draft&&current()?.id===sheet.id&&!viewer.hidden)renderDetails(current());
  notify(draft.error);
 }
}
function renderLibrary(){
 const n=bridge.network();
 $('#garg-sheet-card').hidden=true;$('#garg-sheet-empty').hidden=true;
 const box=$('#garg-sheet-library');
 box.innerHTML=sheets.filter(s=>filter==='all'||s.category===filter).map(s=>`<section class="garg-sheet-listing" data-sheet-card="${esc(s.id)}"><div class="garg-sheet-listing-head"><div class="garg-sheet-initial">${esc(s.name[0]||'?')}</div><div><div class="garg-sheet-name">${esc(s.name)}</div><div class="garg-sheet-meta">${esc(s.race||'')} · ${esc(s.class||'')} · ${esc(labels[s.category])}</div></div></div><div class="garg-sheet-quick"><div><span>PV</span><strong>${esc(s.pvCurrent)}</strong></div><div><span>PM</span><strong>${esc(s.pmCurrent)}</strong></div><div><span>Def.</span><strong>${esc(s.defense)}</strong></div></div><button type="button" class="vtt-action vtt-action-primary" data-sheet-open="${esc(s.id)}">Abrir ficha</button>${s.sourceType==='pdf'?`<p class="garg-sheet-source-note">PDF: ${esc(s.sourceFileName||'importado')}</p>`:''}<div class="garg-sheet-card-actions">${meCanEdit(s)?`<button type="button" data-sheet-replace="${esc(s.id)}">Substituir PDF</button>`:''}${meCanDelete(s)?`<button type="button" class="is-delete" data-sheet-delete="${esc(s.id)}">Excluir</button>`:''}</div></section>`).join('')||'<p class="garg-sheet-empty">Nenhuma ficha disponível nesta categoria.</p>';
 root.querySelectorAll('[data-sheet-filter]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.sheetFilter===filter));b.querySelector('small').textContent=String(filter==='all'&&b.dataset.sheetFilter==='all'?sheets.length:sheets.filter(s=>s.category===b.dataset.sheetFilter).length);});
 const panelCategory=$('#garg-sheet-category');
 if(panelCategory){panelCategory.disabled=!master()||!current();panelCategory.value=labels[current()?.category]||'Jogador';}
 const cat=$('#vtt-accordion-fichas');cat.classList.toggle('garg-sheet-role-player',!master());
 $('#garg-sheet-clone').textContent='+ Criar ficha manual';
 $('#garg-sheet-clone').disabled=n.roomId&&(!n.connected||n.paused);
 $('#garg-sheet-sync-status').textContent=n.roomId?(n.role==='host'?'Mestre · sessão online':'Jogador · sessão online'):'Sessão local';
 if(typeof updateLinkPanel==='function')updateLinkPanel();
 const manage=$('.garg-sheet-manage');
 if(manage&&master()){
  let owner=$('#garg-sheet-owner-panel');if(!owner){owner=document.createElement('div');owner.id='garg-sheet-owner-panel';owner.className='garg-sheet-owner-panel';manage.append(owner);}
  const doc=current();const members=n.participants.filter(x=>x.role!=='host');
  owner.innerHTML=`<label for="garg-sheet-owner">Responsável</label><select id="garg-sheet-owner"><option value="">Mestre / não atribuída</option>${members.map(m=>`<option value="${esc(m.id)}" ${m.id===doc?.ownerId?'selected':''}>${esc(m.name)}</option>`).join('')}</select><label for="garg-sheet-grant">Compartilhar com</label><select id="garg-sheet-grant"><option value="">Ninguém adicional</option>${members.map(m=>`<option value="${esc(m.id)}" ${doc?.grants?.includes(m.id)?'selected':''}>${esc(m.name)}</option>`).join('')}</select><button class="garg-sheet-action" data-sheet-access="1" ${doc?'':'disabled'}>Salvar acesso</button>`;
 }
}
function renderViewer(){
 const sheet=current();if(!sheet){viewer.hidden=true;renderLibrary();return;}
 $('#garg-sheet-dialog-title').textContent=sheet.name;
 $('.garg-sheet-subtitle').textContent=[sheet.race,sheet.origin,sheet.class,sheet.deity].filter(Boolean).join(' · ');
 $('#garg-sheet-tag').textContent=labels[sheet.category];
 $('#garg-sheet-edit').disabled=!meCanEdit(sheet);
 $('#garg-sheet-edit').textContent=editMode?'Editando':'Editar ficha';
 $('#garg-sheet-replace-pdf').hidden=!meCanEdit(sheet);
 $('#garg-sheet-delete').hidden=!meCanDelete(sheet);
 $('#garg-sheet-original-pdf').hidden=sheet.id!==DEMO.id;
 renderDetails(sheet);
 if(!$('#garg-sheet-page-catalog').hidden)renderCatalog();
 if(editMode)showEditor(sheet);
 renderLibrary();
}
function selectTab(key){
 root.querySelectorAll('[data-sheet-tab]').forEach(t=>{const active=t.dataset.sheetTab===key;t.setAttribute('aria-selected',String(active));t.tabIndex=active?0:-1;});
 for(const tab of tabs)$('#garg-sheet-page-'+tab).hidden=tab!==key;
 const editor=$('#garg-sheet-page-editor');if(editor)editor.hidden=true;
 scroller.scrollTop=0;
}
function showViewer(id){if(id&&id!==current()?.id&&!discardEntryDraft())return;if(id)currentId=id;editMode=false;viewer.hidden=false;renderViewer();selectTab('overview');}
function hideViewer(){if(editMode){if(!confirm('Descartar alterações não salvas?'))return;cancelEdit();}viewer.hidden=true;}
function counter(field,delta){
 const sheet=current();if(!sheet||!meCanEdit(sheet))return;
 if(online()){
  bridge.request('room:sheet:resource',{id:sheet.id,field,delta}).catch(e=>notify(e.message));
 }else{
  const key=field+'Current';sheet[key]=Math.max(-9999,Math.min(99999,rules.num(sheet[key])+delta));
  bridge.refreshLinked(sheet);persist();renderViewer();
 }
}
async function roll(kind,index){
 const sheet=current();if(!sheet||!meCanEdit(sheet)){notify('Sem acesso à ficha.');return;}
 try{
  const spec=rules.rollSpec(sheet,kind,index);
  let batch;
  if(online()){
   const r=await bridge.request('room:sheet:roll',{id:sheet.id,kind,index});batch=r.batch;
   // Eventos da própria origem são ignorados pelo cliente: mostra os dados diretamente.
   // A mensagem no chat já é distribuída pelo servidor.
   window.GargoyleVTTBridge?.addDiceBatch?.(batch);
  }else{
   batch=bridge.dice(spec.rolls,{label:spec.label,owner:sheet.name});
  }
  $('#garg-sheet-roll-status').textContent=`${spec.label} · Resultado: ${batch?.total??'?'}${kind==='attack'&&spec.critical&&batch?.dice?.[0]?.face>=spec.critical.threat?' · Ameaça de crítico!':''}`;
  notify(spec.label+': '+(batch?.total??'?'));
 }catch(e){notify(e.message||'Falha na rolagem.');}
}
function renderEditField(name,path,val,type='text'){
 return `<label>${esc(name)}${type==='textarea'?`<textarea data-sheet-field="${esc(path)}">${esc(val)}</textarea>`:`<input data-sheet-field="${esc(path)}" type="${type}" ${type==='checkbox'?(val?'checked':''):`value="${esc(val)}"`}>`}</label>`;
}
const EDIT_SECTIONS=[
 ['identity','Identidade'],['attributes','Atributos'],['resources','Recursos'],
 ['attacks','Ataques'],['skills','Perícias'],['armors','Defesa'],
 ['powers','Poderes'],['spells','Magias'],['equipment','Equipamento']
];
let editSection='identity';
function editorMarkup(sheet){
 const names={name:'Nome',race:'Raça',origin:'Origem',class:'Classe e nível',level:'Nível',deity:'Divindade',age:'Idade',size:'Tamanho',defense:'Defesa',speed:'Deslocamento (m)',pvMax:'PV máximo',pmMax:'PM máximo',pvCurrent:'PV atual',pmCurrent:'PM atual',currency:'Dinheiro T$',loadCurrent:'Carga atual',loadMax:'Carga máxima',lift:'Levantar',armorPenalty:'Penalidade de armadura',armorLimit:'Limite de atributo'};
 const section=(key,title,contents)=>`<section class="garg-edit-section" data-edit-content="${key}" ${editSection===key?'':'hidden'}><h3>${esc(title)}</h3>${contents}</section>`;
 const simple=(keys)=>`<div class="garg-sheet-edit-grid">${keys.map(k=>renderEditField(names[k]||k,k,sheet[k],'text')).join('')}</div>`;
 const fieldRows=(group,rows,title,keys)=>{
  const items=rows.map((x,i)=>{
   const name=x.name||x.title||x.key||'Registro '+(i+1);
   const keyFields=keys.map(k=>renderEditField(({name:'Nome',title:'Nome',key:'Atributo',value:'Valor',test:'Acerto',damage:'Dano',critical:'Crítico',type:'Tipo',range:'Alcance',attribute:'Atributo',training:'Treino',other:'Outros',trained:'Treinada',defense:'Defesa',penalty:'Penalidade',description:'Descrição'}[k]||k),group+'.'+i+'.'+k,x[k],k==='description'?'textarea':k==='trained'?'checkbox':'text')).join('');
   const preview=x.damage?` · ${x.damage}`:x.value!==undefined?` · ${x.value}`:'';
   return `<details class="garg-edit-record" data-edit-lookup="${esc(name.toLocaleLowerCase('pt-BR'))}"><summary><span>${esc(name)}</span><small>${esc(preview)}</small></summary><div class="garg-sheet-edit-grid">${keyFields}</div></details>`;
  }).join('');
  return `<div class="garg-edit-section-tools"><span>${rows.length} ${esc(title.toLocaleLowerCase('pt-BR'))}</span><button type="button" data-edit-expand="open">Expandir</button><button type="button" data-edit-expand="close">Recolher</button></div><label class="garg-edit-search">Localizar<input type="search" data-edit-search placeholder="Buscar neste grupo..." autocomplete="off"></label><div class="garg-edit-record-list">${items||'<p>Nenhum registro.</p>'}</div>`;
 };
 const nav=EDIT_SECTIONS.map(([key,label])=>`<button type="button" data-edit-section="${key}" aria-pressed="${editSection===key?'true':'false'}" class="garg-edit-tab ${editSection===key?'is-active':''}">${esc(label)}</button>`).join('');
 return `<form id="garg-sheet-edit-form" class="garg-sheet-edit-form"><p class="garg-edit-intro">Escolha o que deseja editar. Os valores permanecem no formulário ao trocar de categoria.</p><nav class="garg-edit-nav" aria-label="Categorias da edição">${nav}</nav>
 ${section('identity','Personagem',simple(['name','race','origin','class','level','deity','age','size']))}
 ${section('attributes','Atributos',fieldRows('attributes',sheet.attributes,'atributos',['key','value']))}
 ${section('resources','Recursos e deslocamento',simple(['pvMax','pvCurrent','pmMax','pmCurrent','speed','currency','loadCurrent','loadMax','lift']))}
 ${section('attacks','Ataques',fieldRows('attacks',sheet.attacks,'ataques',['name','test','damage','critical','type','range']))}
 ${section('skills','Perícias',fieldRows('skills',sheet.skills,'perícias',['name','attribute','training','other','trained']))}
 ${section('armors','Defesa e armaduras',simple(['defense','armorPenalty','armorLimit'])+fieldRows('armors',sheet.armors,'armaduras e escudos',['name','defense','penalty']))}
 ${section('powers','Poderes',fieldRows('powers',sheet.powers,'poderes',['title','description']))}
 ${section('spells','Magias',fieldRows('spells',sheet.spells,'magias',['title','description']))}
 ${section('equipment','Equipamento',renderEditField('Itens — um por linha','itemsText',sheet.items.join('\n'),'textarea')+renderEditField('Proficiências — uma por linha','proficienciesText',sheet.proficiencies.join('\n'),'textarea'))}
 <div class="garg-sheet-edit-actions"><button class="garg-sheet-action" id="garg-sheet-edit-cancel" type="button">Cancelar</button><button class="garg-sheet-action vtt-action-primary" type="submit">Salvar todas as alterações</button></div></form>`;
}
function showEditSection(key){
 if(!EDIT_SECTIONS.some(x=>x[0]===key))return;
 editSection=key;
 root.querySelectorAll('[data-edit-section]').forEach(b=>{const active=b.dataset.editSection===key;b.setAttribute('aria-pressed',String(active));b.classList.toggle('is-active',active);});
 root.querySelectorAll('[data-edit-content]').forEach(p=>p.hidden=p.dataset.editContent!==key);
 const page=$('#garg-sheet-page-editor');if(page&&!page.hidden)scroller.scrollTop=Math.max(0,page.offsetTop-scroller.offsetTop);
}
function showEditor(sheet){
 let page=$('#garg-sheet-page-editor');if(!page){page=document.createElement('section');page.className='garg-sheet-page';page.id='garg-sheet-page-editor';scroller.append(page);}
 page.innerHTML=`<h2 class="garg-sheet-h2">Editar ${esc(sheet.name)}</h2>${editorMarkup(sheet)}`;
 root.querySelectorAll('[data-sheet-tab]').forEach(t=>t.setAttribute('aria-selected','false'));
 for(const tab of tabs)$('#garg-sheet-page-'+tab).hidden=true;
 page.hidden=false;scroller.scrollTop=0;
}
function enterEdit(){const sheet=current();if(!meCanEdit(sheet))return notify('Sem acesso para editar.');if(!discardEntryDraft())return;editMode=true;editSection='identity';editingId=sheet.id;renderViewer();}
function cancelEdit(){editMode=false;editingId=null;renderViewer();selectTab('overview');}
async function saveEditor(form){
 const old=current();if(!old||!meCanEdit(old))return;
 const updated=structuredClone(old);
 for(const field of form.querySelectorAll('[data-sheet-field]')){
  const path=field.dataset.sheetField,parts=path.split('.');let value=field.type==='checkbox'?field.checked:field.value;
  if(path==='itemsText'){updated.items=String(value).split('\n').map(x=>x.trim()).filter(Boolean);continue;}
  if(path==='proficienciesText'){updated.proficiencies=String(value).split('\n').map(x=>x.trim()).filter(Boolean);continue;}
  let cur=updated;for(let i=0;i<parts.length-1;i++)cur=cur[parts[i]];
  const key=parts[parts.length-1];cur[key]=value;
 }
 for(const f of ['pvMax','pmMax','pvCurrent','pmCurrent','defense','speed']){
  const v=Number(updated[f]);if(!Number.isFinite(v)||Math.abs(v)>99999)throw Error(f+' inválido');updated[f]=v;
 }
 for(const skill of updated.skills)skill.total=String(rules.skillTotal(updated,skill));
 if(!updated.name.trim())throw Error('O personagem precisa de nome.');
 if(online())await bridge.request('room:sheet:update',{sheet:updated});
 else{upsert(updated);bridge.refreshLinked(updated);persist();}
 editMode=false;editingId=null;renderViewer();selectTab('overview');notify('Ficha salva.');
}
let pdfTargetId=null,pdfWorking=false;
function pdfStatus(message,error=false){const area=$('#garg-sheet-upload-state');if(area){area.textContent=message;area.dataset.state=error?'error':'ready';}}
function selectPdf(targetId=null){
 if(pdfWorking)return;
 if(online()&&(!bridge.network().connected||bridge.network().paused))return notify('Sala indisponível.');
 if(targetId){const doc=sheets.find(s=>s.id===targetId);if(!meCanEdit(doc))return notify('Sem acesso para substituir esta ficha.');}
 pdfTargetId=targetId;
 const input=$('#garg-sheet-pdf-file');input.value='';input.click();
}
async function importPdf(file,targetId){
 if(!file)return;
 if(!/\.pdf$/i.test(file.name)||file.size>10*1024*1024||!file.size)throw Error('Escolha um PDF válido com até 10 MB.');
 const previous=targetId?sheets.find(s=>s.id===targetId):null;
 if(targetId&&!previous)throw Error('A ficha a substituir não existe.');
 if(previous&&!meCanEdit(previous))throw Error('Sem permissão para substituir.');
 if(online()&&(!bridge.network().connected||bridge.network().paused))throw Error('A sala está desconectada.');
 pdfStatus('Lendo os campos do PDF…');
 const res=await fetch('/api/sheet/parse',{method:'POST',headers:{'Content-Type':'application/pdf','X-Sheet-Filename':encodeURIComponent(file.name)},body:file});
 let payload;try{payload=await res.json();}catch(_){throw Error('Não foi possível ler o PDF. Inicie o VTT por INICIAR_MESA_ONLINE.bat.');}
 if(!res.ok||!payload?.sheet)throw Error(payload?.error||'PDF não pôde ser importado.');
 const doc=payload.sheet;
 if(previous){
   if(!confirm('Substituir a ficha "'+previous.name+'" pelos dados do PDF "'+doc.name+'"? Os dados anteriores serão trocados, mas vínculos e acessos serão mantidos.')){pdfStatus('Substituição cancelada.');return;}
   doc.id=previous.id;doc.category=previous.category;doc.ownerId=previous.ownerId;doc.grants=previous.grants||[];
   if(online())await bridge.request('room:sheet:replace',{id:previous.id,sheet:doc});
   else{upsert(doc);bridge.refreshLinked(doc);persist();}
 }else{
   doc.id='ficha-'+(crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2));
   doc.ownerId=master()?null:bridge.network().memberId;
   if(online())await bridge.request('room:sheet:create',{sheet:doc});
   else{upsert(doc);persist();}
 }
 currentId=doc.id;editMode=false;editingId=null;
 renderLibrary();showViewer(doc.id);
 const verb=previous?'substituída':'importada';pdfStatus('Ficha de '+doc.name+' '+verb+' com sucesso.');notify('Ficha '+verb+': '+doc.name+'.');
}
async function deleteSheet(id){
 const doc=sheets.find(s=>s.id===id);if(!doc||!meCanDelete(doc))throw Error('Você não pode excluir esta ficha.');
 if(!confirm('Excluir a ficha "'+doc.name+'"? A exclusão desvinculará suas miniaturas. Esta ação não pode ser desfeita.'))return;
 if(online())await bridge.request('room:sheet:delete',{id});
 else{
   sheets=sheets.filter(s=>s.id!==id);
   for(const t of bridge.tokens())if(t.sheetId===id)bridge.setLink(t.id,{sheetId:null});
   persist();
 }
 if(currentId===id)currentId=sheets[0]?.id||null;
 editMode=false;editingId=null;
 if(!currentId)viewer.hidden=true;else if(!viewer.hidden)renderViewer();
 renderLibrary();refreshTokenSelector(bridge.selected());
 pdfStatus('Ficha excluída.');notify('Ficha excluída: '+doc.name+'.');
}
async function cloneSheet(){
 const n=bridge.network();if(n.roomId&&(!n.connected||n.paused))return notify('Sala indisponível.');
 const base=current()||DEMO,doc=structuredClone(base);
 doc.id='ficha-'+(crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2));
 doc.name='Novo personagem';doc.ownerId=master()?null:n.memberId;doc.grants=[];
 if(online())await bridge.request('room:sheet:create',{sheet:doc});
 else{upsert(doc);persist();}
 currentId=doc.id;renderLibrary();showViewer(doc.id);
}
async function setAccess(){
 const doc=current();if(!doc||!master())return;
 const ownerId=$('#garg-sheet-owner')?.value||null,grantId=$('#garg-sheet-grant')?.value||null;
 const category={Jogador:'player',NPC:'npc',Inimigo:'enemy'}[$('#garg-sheet-category').value]||doc.category;
 if(online())await bridge.request('room:sheet:access',{id:doc.id,ownerId,grantId,category});
 else{doc.ownerId=ownerId;doc.grants=grantId?[grantId]:[];doc.category=category;persist();renderViewer();}
 notify('Acesso à ficha atualizado.');
}
function patchFromSheet(sheet){return sheet?{sheetId:sheet.id,name:sheet.name,title:sheet.class,hpCurrent:Number(sheet.pvCurrent),hpMax:Number(sheet.pvMax),pmCurrent:Number(sheet.pmCurrent),pmMax:Number(sheet.pmMax),moveMeters:Number(sheet.speed)}:{sheetId:null};}
async function setTokenSheet(id,sheetId){
 if(!id)return;
 if(!master())return notify('Somente o mestre pode vincular fichas.');
 const sheet=sheets.find(s=>s.id===sheetId)||null;
 if(sheetId&&!sheet)throw Error('Ficha não encontrada.');
 if(online())await bridge.request('room:sheet:link',{tokenId:id,sheetId:sheetId||null});
 else{bridge.setLink(id,patchFromSheet(sheet));persist();}
 refreshTokenSelector(id);
 notify(sheet?'Ficha vinculada a miniatura.':'Vínculo removido.');
}
function refreshTokenSelector(tokenId){
 selectedToken=tokenId;
 if(typeof updateLinkPanel==='function')updateLinkPanel();
 const selector=$('#garg-token-sheet-select'),open=$('#garg-token-sheet-open');if(!selector)return;
 const tok=bridge.tokens().find(x=>x.id===tokenId);
 selector.replaceChildren(new Option('Nenhuma ficha',''));
 for(const s of sheets)selector.add(new Option(s.name+' · '+s.class,s.id));
 selector.value=tok?.sheetId||'';
 selector.disabled=!master()||!tok;
 open.hidden=!tok?.sheetId||!sheets.some(s=>s.id===tok.sheetId);
}
function applyMutation(msg){
 const p=msg.payload||{};
 if(msg.type==='sheet:delete'){
  sheets=sheets.filter(s=>s.id!==p.id);
  if(currentId===p.id){currentId=sheets[0]?.id||null;editMode=false;editingId=null;if(!currentId)viewer.hidden=true;}
 }else if(p.sheet){upsert(p.sheet);currentId=currentId||p.sheet.id;}
 else if(['sheet:access','sheet:update','sheet:replace','sheet:resource','sheet:catalog:apply'].includes(msg.type)&&p.id&&!master()){
  sheets=sheets.filter(s=>s.id!==p.id);if(currentId===p.id){currentId=sheets[0]?.id||null;if(!currentId)viewer.hidden=true;}
 }
 for(const patch of p.tokenPatches||[])bridge.setLink(patch.id,patch);
 if(p.sheet)bridge.refreshLinked(p.sheet);
 if(entryDraft&&!sheets.some(s=>s.id===entryDraft.sheetId&&meCanEdit(s)))entryDraft=null;
 if(!currentId&&sheets.length)currentId=sheets[0].id;
 if(!viewer.hidden&&!editMode)renderViewer();else renderLibrary();
 refreshTokenSelector(bridge.selected());
}
function restore(docs,opts={}){
 const n=bridge.network();
 const valid=Array.isArray(docs)?docs.filter(d=>d&&typeof d==='object'&&typeof d.id==='string'&&Array.isArray(d.attributes)):[];
 sheets=valid.map(d=>structuredClone(d));
 if(entryDraft&&!sheets.some(s=>s.id===entryDraft.sheetId&&meCanEdit(s)))entryDraft=null;
 // Uma biblioteca esvaziada permanece vazia após salvar/reabrir.
 if(!sheets.some(s=>s.id===currentId))currentId=sheets[0]?.id||null;
 editMode=false;
 if(!viewer.hidden)renderViewer();else renderLibrary();
 refreshTokenSelector(bridge.selected());
}
function onRoomLeft(){
 entryDraft=null;
 if(!sheets.length)currentId=null;
 renderLibrary();
}
window.GargoyleSheets={serialize:()=>structuredClone(sheets),restore,applyMutation,onTokenSelection:refreshTokenSelector,onRoomLeft};
// The SVG-free compact panel preserves the look of the original preview.
$('.garg-sheet-as')?.remove();
root.querySelectorAll('.garg-sheet-label').forEach(n=>{if(n.textContent.trim()==='Visualizar interface como')n.remove();});
$('#garg-sheet-owner-panel')?.remove();
$('#garg-sheet-card').hidden=true;
const container=document.createElement('div');container.id='garg-sheet-library';
$('#garg-sheet-card').after(container);
// Associação direta: disponível também para miniaturas que não estejam selecionadas.
const linkPanel=document.createElement('section');
linkPanel.id='garg-sheet-link-panel';linkPanel.className='garg-sheet-manage garg-sheet-master-only';
linkPanel.innerHTML=`<div class="garg-sheet-label">Vincular ficha à miniatura</div>
<label for="garg-sheet-link-token">Miniatura</label><select id="garg-sheet-link-token"><option value="">Selecione uma miniatura</option></select>
<label for="garg-sheet-link-sheet">Ficha</label><select id="garg-sheet-link-sheet"><option value="">Nenhuma ficha</option></select>
<button type="button" class="garg-sheet-action" id="garg-sheet-link-apply">Vincular</button>
<p class="garg-sheet-note" id="garg-sheet-link-status">Escolha uma miniatura e a ficha desejada.</p>`;
container.after(linkPanel);
const linkToken=$('#garg-sheet-link-token'),linkSheet=$('#garg-sheet-link-sheet');
function updateLinkPanel(){
 const tokens=bridge.tokens(),prevToken=linkToken.value,prevSheet=linkSheet.value;
 const selected=bridge.selected(),defaultToken=tokens.some(t=>t.id===prevToken)?prevToken:(selected||'');
 linkToken.replaceChildren(new Option('Selecione uma miniatura',''));
 for(const t of tokens)linkToken.add(new Option(t.name+(t.sheetId?' · vinculada':''),t.id));
 linkToken.value=defaultToken;
 const token=tokens.find(t=>t.id===linkToken.value);
 linkSheet.replaceChildren(new Option('Nenhuma ficha',''));
 for(const s of sheets)linkSheet.add(new Option(s.name+' · '+s.class,s.id));
 linkSheet.value=token?.sheetId||prevSheet&&sheets.some(s=>s.id===prevSheet)?token?.sheetId||prevSheet:'';
 $('#garg-sheet-link-apply').disabled=!master()||!token;
 linkPanel.hidden=!master();
}
linkToken.addEventListener('change',()=>{
 const token=bridge.tokens().find(t=>t.id===linkToken.value);
 linkSheet.value=token?.sheetId||'';
});
$('#garg-sheet-link-apply').addEventListener('click',async()=>{
 const id=linkToken.value;if(!id)return notify('Selecione uma miniatura.');
 try{await setTokenSheet(id,linkSheet.value);updateLinkPanel();$('#garg-sheet-link-status').textContent=linkSheet.value?'Ficha vinculada.':'Ficha desvinculada.';}
 catch(error){notify(error.message||'Não foi possível vincular.');}
});
// Catálogo de referência: os nomes iniciais não incluem descrições protegidas.
let catType='all',catSearch='',catBook='all',catLimit=120,catVisible=[];
const catalogPage=document.createElement('section');catalogPage.className='garg-sheet-page';catalogPage.id='garg-sheet-page-catalog';catalogPage.hidden=true;
catalogPage.setAttribute('role','tabpanel');catalogPage.setAttribute('aria-labelledby','garg-sheet-tab-catalog');scroller.append(catalogPage);
const catalogTab=document.createElement('button');catalogTab.type='button';catalogTab.id='garg-sheet-tab-catalog';catalogTab.dataset.sheetTab='catalog';catalogTab.setAttribute('role','tab');catalogTab.setAttribute('aria-controls','garg-sheet-page-catalog');catalogTab.setAttribute('aria-selected','false');catalogTab.tabIndex=-1;catalogTab.textContent='Catálogo';
$('.garg-sheet-tabs').append(catalogTab);
let catalogStatus='';
function renderCatalog(){
 if(!catalog||!catalogPage)return;
 const all=catalog.all(),normalize=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const books=[...new Set(all.map(x=>x.supplement).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
 const results=all.filter(x=>(catType==='all'||catType===x.type)&&(catBook==='all'||catBook===x.supplement)&&(!catSearch||normalize([x.name,x.description,x.school,x.kind,x.supplement,x.source,x.prerequisite,x.group].join(' ')).includes(normalize(catSearch))));
 catVisible=results;
 const options=(values,current)=>values.map(([value,label])=>`<option value="${esc(value)}" ${value===current?'selected':''}>${esc(label)}</option>`).join('');
 const typeOptions=[['all','Todas as categorias'],...Object.entries(catalog.labels)];
 const doc=current(),mayEdit=meCanEdit(doc);
 const rows=results.slice(0,catLimit).map((rec,i)=>{
  const details=[rec.group,rec.circle?rec.circle+'º círculo':'',rec.school,rec.kind,rec.execution,rec.damage?'Dano '+rec.damage:'',rec.defense?'Defesa '+rec.defense:'',rec.supplement,rec.source].filter(Boolean).join(' · ');
  const issues=doc?catRules.requirements(doc,rec):[];
  const repeated=doc&&catRules.duplicate(doc,rec);
  const disabled=!mayEdit||!!issues.length||repeated;
  const priced=typeof rec.price==='number'&&Number.isFinite(rec.price)&&rec.price>=0;
  const balance=catRules.n(doc?.currency);
  const buyDisabled=disabled||!priced||!Number.isFinite(balance)||balance<rec.price;
  const priceLabel=priced?'T$ '+rec.price.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):(rec.priceText?'Preço: '+rec.priceText:'Sem preço');
  const warning=repeated?'Já consta na ficha':issues.length?'Requisitos não atendidos: '+issues.join('; '):priced&&Number.isFinite(balance)&&balance<rec.price?'Saldo insuficiente para comprar':'';
  return `<article class="garg-cat-row"><div class="garg-cat-copy"><b>${esc(rec.name)}</b><div class="garg-cat-meta">${esc(catalog.labels[rec.type])} · ${esc(priceLabel)}${details?' · '+esc(details):''}</div>
  ${rec.prerequisite?`<p class="garg-cat-requirements">Pré-requisitos: ${esc(rec.prerequisite)}</p>`:''}
  ${rec.description?`<details class="garg-cat-description"><summary>Ler descrição</summary><p>${esc(rec.description)}</p></details>`:`<small>Descrição completa não informada na planilha.</small>`}
  ${warning?`<p class="garg-cat-warning">${esc(warning)}</p>`:''}</div>
  <div class="garg-cat-actions"><button type="button" class="garg-sheet-action" data-garg-cat-add="${i}" ${disabled?'disabled':''}>Adicionar</button>
  <button type="button" class="garg-sheet-action garg-cat-buy" data-garg-cat-buy="${i}" ${buyDisabled?'disabled':''} title="${esc(priced?priceLabel:'Preço não informado')}">Comprar</button>
  </div></article>`;
 }).join('');
 catalogPage.innerHTML=`<h2 class="garg-sheet-h2">Catálogo</h2>
 <p class="garg-cat-intro">Base atualizada de Tormenta 20. Adicionar não altera T$; Comprar debita o preço e exige saldo suficiente.</p>
 <div class="garg-cat-tools"><label>Pesquisar<input id="garg-cat-search" type="search" placeholder="Nome, descrição ou suplemento" value="${esc(catSearch)}" autocomplete="off"></label>
 <label>Categoria<select id="garg-cat-type">${options(typeOptions,catType)}</select></label>
 <label>Suplemento<select id="garg-cat-book">${options([['all','Todos os suplementos'],...books.map(b=>[b,b])],catBook)}</select></label></div>
 <div class="garg-cat-summary"><strong>${results.length}</strong> registros encontrados · Saldo: T$ ${esc(current()?.currency??"—")} · ${catalog.countStarter} registros na base</div>
 <div id="garg-cat-results" class="garg-cat-results">${rows||'<p>Nenhum registro encontrado.</p>'}</div>
 ${results.length>catLimit?`<button type="button" class="garg-sheet-action garg-cat-more" id="garg-cat-more">Mostrar mais (${results.length-catLimit} restantes)</button>`:''}
 <p class="garg-cat-feedback" id="garg-cat-feedback" role="status">${esc(catalogStatus)}</p>
 <p class="garg-cat-legal">Fonte exclusiva: Tormenta20_Banco_de_Dados_atualizado.xlsx. Preços variáveis e descrições ausentes não são inventados.</p>`;
}
function refreshCatalogResults(){
 const e=$('#garg-cat-search');if(!e)return;
 const focus=document.activeElement===e,position=e.selectionStart;
 renderCatalog();if(focus){const newInput=$('#garg-cat-search');newInput?.focus();if(position!==null)try{newInput.setSelectionRange(position,position)}catch(_){}}
}
function rowAlready(sheet,record){const norm=v=>String(v||'').trim().toLowerCase();const name=norm(record.name);
 if(record.type==='spell')return sheet.spells.some(x=>norm(x.title)===name||norm(x.title).startsWith(name+' ('));
 if(record.type==='power')return sheet.powers.some(x=>norm(x.title)===name);
 if(record.type==='weapon')return sheet.attacks.some(x=>norm(x.name)===name);
 if(record.type==='armor')return sheet.armors.some(x=>norm(x.name)===name);
 if(record.type==='item')return sheet.items.some(x=>norm(x)===name||norm(x).startsWith(name+' ('));
 return false;
}
async function addFromCatalog(index,mode='add'){
 const rec=catVisible[index],base=current();if(!rec||!base)throw Error('Selecione um registro e uma ficha.');
 if(!meCanEdit(base))throw Error('Você não tem permissão para editar esta ficha.');
 // Mesmas regras e validação executadas novamente no servidor para multiplayer.
 const checked=catRules.apply(base,rec,mode);
 if(online()){
  await bridge.request('room:sheet:catalog:apply',{id:base.id,recordKey:catRules.id(rec),record:rec,mode});
 }else{upsert(checked.sheet);bridge.refreshLinked(checked.sheet);persist();}
 renderViewer();
 catalogStatus=rec.name+(mode==='buy'?' comprado por T$ '+checked.paid.toLocaleString('pt-BR',{minimumFractionDigits:2})+'.':' adicionado à ficha.') ;
 renderCatalog();notify(catalogStatus);
}
// Listener separado para manter controles do catálogo independentes da navegação normal.
catalogTab.addEventListener('click',()=>{if(editMode){if(!confirm('Descartar alterações não salvas?'))return;editMode=false;}selectTab('catalog');renderCatalog();});
root.addEventListener('input',e=>{if(e.target?.id==='garg-cat-search'){catSearch=e.target.value;catLimit=120;refreshCatalogResults();}});
root.addEventListener('change',async e=>{
 if(e.target?.id==='garg-cat-type'){catType=e.target.value;catLimit=120;renderCatalog();}
 if(e.target?.id==='garg-cat-book'){catBook=e.target.value;catLimit=120;renderCatalog();}

});
root.addEventListener('click',e=>{
 const add=e.target.closest('[data-garg-cat-add]');if(add){addFromCatalog(Number(add.dataset.gargCatAdd),'add').catch(err=>notify(err.message));return;}
 const buy=e.target.closest('[data-garg-cat-buy]');if(buy){addFromCatalog(Number(buy.dataset.gargCatBuy),'buy').catch(err=>notify(err.message));return;}
 if(e.target.id==='garg-cat-more'){catLimit+=120;renderCatalog();return;}
});
catalog?.load().then(()=>{if(!catalogPage.hidden)renderCatalog();}).catch(console.warn);

$('#garg-sheet-open').addEventListener('click',()=>showViewer());
$('#garg-sheet-close').addEventListener('click',hideViewer);
$('#garg-sheet-edit').addEventListener('click',()=>{if(!editMode)enterEdit();});
$('#garg-sheet-clone').addEventListener('click',()=>cloneSheet().catch(e=>notify(e.message)));
$('#garg-sheet-import-pdf').addEventListener('click',()=>selectPdf());
$('#garg-sheet-replace-pdf').addEventListener('click',()=>selectPdf(current()?.id));
$('#garg-sheet-delete').addEventListener('click',()=>deleteSheet(current()?.id).catch(e=>notify(e.message)));
$('#garg-sheet-pdf-file').addEventListener('change',async e=>{
 const file=e.target.files?.[0],target=pdfTargetId;pdfTargetId=null;if(!file)return;
 pdfWorking=true;$('#garg-sheet-import-pdf').disabled=true;
 try{await importPdf(file,target);}catch(err){pdfStatus(err.message,true);notify(err.message);}finally{pdfWorking=false;$('#garg-sheet-pdf-file').value='';$('#garg-sheet-import-pdf').disabled=false;}
});
root.querySelectorAll('[data-sheet-tab]').forEach(btn=>btn.addEventListener('click',()=>{if(editMode){if(!confirm('Descartar alterações não salvas?'))return;editMode=false;}selectTab(btn.dataset.sheetTab);}));
root.querySelectorAll('[data-sheet-filter]').forEach(btn=>btn.addEventListener('click',()=>{filter=btn.dataset.sheetFilter;renderLibrary();}));
root.addEventListener('click',e=>{
 const quickEdit=e.target.closest('[data-entry-edit]');if(quickEdit){beginEntryEdit(quickEdit.dataset.entryEdit,Number(quickEdit.dataset.index));return;}
 const quickCancel=e.target.closest('[data-entry-cancel]');if(quickCancel){if(discardEntryDraft()&&current())renderDetails(current());return;}
 const replacePdf=e.target.closest('[data-sheet-replace]');if(replacePdf){selectPdf(replacePdf.dataset.sheetReplace);return;}
 const deleteBtn=e.target.closest('[data-sheet-delete]');if(deleteBtn){deleteSheet(deleteBtn.dataset.sheetDelete).catch(err=>notify(err.message));return;}
 const card=e.target.closest('[data-sheet-open]');if(card){showViewer(card.dataset.sheetOpen);return;}
 const rollBtn=e.target.closest('[data-sheet-roll]');if(rollBtn){roll(rollBtn.dataset.sheetRoll,Number(rollBtn.dataset.index));return;}
 const resource=e.target.closest('[data-resource]');if(resource){counter(resource.dataset.resource,Number(resource.dataset.delta));return;}
 const editTab=e.target.closest('[data-edit-section]');if(editTab){showEditSection(editTab.dataset.editSection);return;}
 const expand=e.target.closest('[data-edit-expand]');if(expand){const group=expand.closest('.garg-edit-section');group?.querySelectorAll('.garg-edit-record:not([hidden])').forEach(d=>d.open=expand.dataset.editExpand==='open');return;}
 const cancel=e.target.closest('#garg-sheet-edit-cancel');if(cancel){cancelEdit();return;}
 const access=e.target.closest('[data-sheet-access]');if(access){setAccess().catch(err=>notify(err.message));return;}
});
root.addEventListener('input',e=>{
 if(e.target.closest('[data-entry-form]')&&entryDraft&&['title','description'].includes(e.target.name)){entryDraft[e.target.name]=e.target.value;return;}
 if(!e.target.matches('[data-edit-search]'))return;
 const q=e.target.value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const section=e.target.closest('.garg-edit-section');
 section?.querySelectorAll('[data-edit-lookup]').forEach(item=>{
  item.hidden=!item.dataset.editLookup.normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes(q);
 });
});
root.addEventListener('submit',e=>{
 if(e.target.matches('[data-entry-form]')){e.preventDefault();saveEntry(e.target);return;}

 if(e.target.id!=='garg-sheet-edit-form')return;e.preventDefault();
 saveEditor(e.target).catch(err=>notify(err.message));
});
root.addEventListener('change',e=>{
 if(e.target.id==='garg-token-sheet-select')setTokenSheet(bridge.selected(),e.target.value).catch(err=>{notify(err.message);refreshTokenSelector(bridge.selected());});
});
$('#garg-token-sheet-open').addEventListener('click',()=>{const token=bridge.tokens().find(t=>t.id===bridge.selected());if(token?.sheetId)showViewer(token.sheetId);});
root.addEventListener('keydown',e=>{if(e.key==='Escape'&&!viewer.hidden){e.preventDefault();hideViewer();}});
const MIN_WIDTH=300,MAX_BASE=1200;
function setWidth(n,save=false){sheetWidth=Math.max(MIN_WIDTH,Math.min(Math.min(MAX_BASE,innerWidth-32),Math.round(n)));viewer.style.setProperty('--garg-sheet-width',sheetWidth+'px');resizer?.setAttribute('aria-valuenow',sheetWidth);if(save)try{localStorage.setItem('garg-sheet-width',String(sheetWidth));}catch(_){}}
try{const w=Number(localStorage.getItem('garg-sheet-width'));if(Number.isFinite(w)&&w>=MIN_WIDTH)setWidth(w);}catch(_){}
let resizeStart=null;
resizer?.addEventListener('pointerdown',e=>{resizeStart={x:e.clientX,width:sheetWidth};resizer.setPointerCapture(e.pointerId);});
resizer?.addEventListener('pointermove',e=>{if(resizeStart)setWidth(resizeStart.width+e.clientX-resizeStart.x);});
resizer?.addEventListener('pointerup',()=>{resizeStart=null;setWidth(sheetWidth,true);});
resizer?.addEventListener('dblclick',()=>setWidth(360,true));
let lastNet='';
setInterval(()=>{
 const n=bridge.network(),signature=[n.roomId,n.role,n.memberId,n.connected,n.paused,n.participants.map(p=>p.id+p.name+p.connected).join('|')].join('|');
 if(signature!==lastNet){lastNet=signature;renderLibrary();refreshTokenSelector(bridge.selected());}
},1100);
renderLibrary();refreshTokenSelector(bridge.selected());setWidth(sheetWidth);
})();
