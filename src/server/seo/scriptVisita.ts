// Aviso anónimo de que uma página pública do site (linha, paragem, greve, cidade…) foi aberta.
// Estas páginas não carregam a app, por isso sem isto quem chega pelo Google a uma delas nunca aparecia nas contas.
// Faz o mesmo que a app (ver src/services/estatisticas.ts e src/server/estatisticas.ts): o servidor conta cada
// pessoa uma só vez por dia. Aqui, no máximo um aviso de 30 em 30 minutos (e um por dia novo), para navegar
// de página em página não contar como várias aberturas.
// Só páginas públicas: espera ~3 s com o separador à vista, ou um gesto da pessoa, para não contar robôs
// que abrem e fecham. Um computador fora de Portugal só conta depois de um gesto de verdade (rato, tecla, toque): de 9 a
// 21/12/2026 um robô num Chrome de Windows em Nova Iorque abriu ~175 000 páginas, a deslizar por código e sem um único gesto. A app (entrada app) continua a avisar logo, sem esta espera.
export function scriptVisita(idioma: string): string {
  return `(function(){try{
var I=${JSON.stringify(idioma)};
function enviar(r){
var o='site';
try{if(document.referrer.indexOf('android-app://')===0)o='android';else if((window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone===true)o='instalada'}catch(x){}
var b={o:o,i:I,e:'pagina',p:location.pathname};
if(r)b.r=r;
try{fetch('/api/estatisticas/visita',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b),credentials:'same-origin',keepalive:true}).catch(function(){})}catch(x){}
}
if(navigator.webdriver===true){enviar('webdriver');return}
var K='parou_visita_pagina',MS=1800000,D='';
try{D=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Lisbon'})}catch(x){}
try{var g=(localStorage.getItem(K)||'').split('|');if(g[1]===D&&Date.now()-(+g[0]||0)<MS)return}catch(x){}
var feito=false,desde=0,timer=0,longe=false;
try{longe=!/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)&&!(navigator.maxTouchPoints>1)&&!/^(Europe\\/Lisbon|Atlantic\\/(Madeira|Azores))$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone||'')}catch(x){}
function avisar(){
if(feito||document.visibilityState!=='visible')return;
feito=true;
if(timer){clearTimeout(timer);timer=0}
try{localStorage.setItem(K,Date.now()+'|'+D)}catch(x){}
enviar();
}
function agendar(){
if(feito||longe)return;
if(document.visibilityState!=='visible'){desde=0;if(timer){clearTimeout(timer);timer=0}return}
if(!desde)desde=Date.now();
if(Date.now()-desde>=3000){avisar();return}
if(timer)clearTimeout(timer);
timer=setTimeout(agendar,3000-(Date.now()-desde));
}
['scroll','pointerdown','pointermove','wheel','keydown','touchstart'].forEach(function(ev){
document.addEventListener(ev,function(e){if(!feito&&(!longe||(ev!=='scroll'&&e.isTrusted)))avisar()},{passive:true});
});
agendar();
document.addEventListener('visibilitychange',agendar);
}catch(x){}})();`;
}
