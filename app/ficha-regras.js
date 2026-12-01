/* gargoyleVTT — regras de rolagem baseadas nos campos da ficha, sem catálogo externo. */
(function(root,factory){const obj=factory();if(typeof module==='object'&&module.exports)module.exports=obj;root.GargSheetRules=obj;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const trainedOnly=new Set(['Adestramento','Conhecimento','Guerra','Jogatina','Ladinagem','Misticismo','Nobreza','Ofício (Escriba)','Ofício (Qualquer)','Pilotagem','Religião']);
const num=x=>Number(x)||0;
const bonus=n=>n>=0?'+'+n:String(n);
function skillTotal(sheet,skill){const half=Math.floor(Math.max(0,num(sheet.level))/2);const attr=sheet.attributes.find(a=>a.key.toUpperCase()===String(skill.attribute||'').toUpperCase());return half+num(attr?.value)+num(skill.training)+num(skill.other);}
function damageFormula(text){
 const match=/^\s*(\d{1,2})d(4|6|8|10|12|20|100)(?:\s*([+-])\s*(\d{1,4}))?\s*$/i.exec(String(text));
 if(!match)throw Error('Dano inválido. Use a expressão 1d6+2, por exemplo.');
 const count=Number(match[1]),sides=Number(match[2]),modifier=(match[3]==='-'?-1:1)*num(match[4]);
 if(count<1||count>20)throw Error('Quantidade de dados inválida.');
 return {count,type:'d'+sides,modifier};
}
function criticalInfo(text){const s=String(text||'').toLowerCase();const threat=Number(s.match(/\b(1[5-9]|20)\b/)?.[1])||20;const multiplier=Number(s.match(/x([2-5])/)?.[1])||2;return {threat,multiplier};}
function rollSpec(sheet,kind,index){
 const i=Number(index);
 if(!Number.isInteger(i)||i<0||i>200)throw Error('Campo da ficha inválido.');
 if(kind==='attribute'){
   const field=sheet.attributes?.[i];if(!field)throw Error('Atributo inexistente.');
   return {label:sheet.name+' · '+field.key,rolls:[{type:'d20',count:1,modifier:num(field.value)}]};
 }
 if(kind==='skill'){
   const skill=sheet.skills?.[i];if(!skill)throw Error('Perícia inexistente.');
   if(trainedOnly.has(skill.name)&&!skill.trained)throw Error(skill.name+' exige treinamento.');
   const total=skillTotal(sheet,skill);
   return {label:sheet.name+' · '+skill.name,rolls:[{type:'d20',count:1,modifier:total}],parts:{half:Math.floor(num(sheet.level)/2),attribute:skill.attribute,training:num(skill.training),other:num(skill.other)}};
 }
 const attack=sheet.attacks?.[i];if(!attack)throw Error('Ataque inexistente.');
 if(kind==='attack')return {label:sheet.name+' · Acerto: '+attack.name,rolls:[{type:'d20',count:1,modifier:num(attack.test)}],critical:criticalInfo(attack.critical)};
 if(kind==='damage'||kind==='critical'){
   const spec=damageFormula(attack.damage),crit=criticalInfo(attack.critical);
   if(kind==='critical')spec.count*=crit.multiplier;
   return {label:sheet.name+' · '+(kind==='critical'?'Dano crítico: ':'Dano: ')+attack.name,
       rolls:[spec],critical:crit};
 }
 throw Error('Rolagem desconhecida.');
}
function totalRolls(rolls,faces){return faces.reduce((a,b)=>a+b,0)+rolls.reduce((a,r)=>a+num(r.modifier),0);}
return Object.freeze({trainedOnly,skillTotal,damageFormula,criticalInfo,rollSpec,totalRolls,num,bonus});
});
