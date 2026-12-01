(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GargoyleDiceStyle=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const defaults=Object.freeze({color:'#ff055a',ink:'#fff4ed',font:'classic',material:'plastic',critical:'gold',failure:'fracture'});
const fonts=Object.freeze({classic:'Georgia, serif',roman:'"Times New Roman", serif',modern:'Arial, sans-serif',bold:'Impact, "Arial Black", sans-serif',mono:'"Courier New", monospace',elegant:'Palatino, "Palatino Linotype", Georgia, serif'});
const palettes=Object.freeze({gold:['#ffe5a2','#ffc04b','#fff8d5'],arcane:['#e4c3ff','#9d70ff','#f2e2ff'],inferno:['#ffc17d','#ff5a21','#ffed9e'],storm:['#bfeaff','#74b8ff','#f6ffff'],fracture:['#ff8588','#fa3349','#ffd2d2'],shadow:['#aeb0bf','#7f607e','#dfc5dc'],embers:['#ff784c','#b33228','#ffd4a0']});
const storageKey='gargoyle-vtt-dice-style';
const hex=(x,fallback)=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x)?x.toLowerCase():fallback;
function normalize(raw,legacyColor){const x=raw&&typeof raw==='object'?raw:{};return {color:hex(x.color,hex(legacyColor,defaults.color)),ink:hex(x.ink,defaults.ink),font:typeof x.font==='string'&&Object.hasOwn(fonts,x.font)?x.font:defaults.font,material:['plastic','metal','glass'].includes(x.material)?x.material:defaults.material,critical:['gold','arcane','inferno','storm'].includes(x.critical)?x.critical:defaults.critical,failure:['fracture','shadow','embers'].includes(x.failure)?x.failure:defaults.failure};}
return Object.freeze({defaults,fonts,palettes,normalize,storageKey});
});
