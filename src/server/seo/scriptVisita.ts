// Aviso anónimo de que uma página pública do site (linha, paragem, greve, cidade…) foi aberta.
// Estas páginas não carregam a app, por isso sem isto quem chega pelo Google a uma delas nunca aparecia nas contas.
// Faz o mesmo que a app (ver src/services/estatisticas.ts e src/server/estatisticas.ts): o servidor conta cada
// pessoa uma só vez por dia. Aqui, no máximo um aviso de 30 em 30 minutos (e um por dia novo), para navegar
// de página em página não contar como várias aberturas.
// Só páginas públicas: espera por um gesto da pessoa, ou 12 s com o separador à vista, para não contar robôs
// que abrem e fecham. Um computador fora de Portugal só conta depois de um gesto de verdade (rato, tecla, toque): de 9 a
// 21/12/2026 um robô num Chrome de Windows em Nova Iorque abriu ~175 000 páginas, a deslizar por código e sem um único gesto.
// A 30/12/2026 a regra passou a valer também para telemóveis: 3 s à vista não chegavam (havia dias com 1 600 «pessoas» de telemóvel que
// abriam uma página, nunca tocavam em nada e não apareciam nas estatísticas próprias do site). Agora conta-se com um gesto de verdade
// (tocar, deslizar com o dedo, rato, tecla) ou, só na hora de Portugal, com 12 s seguidos à vista (quem lê a hora e não toca em nada).
// Nem assim chegou (1 300 «pessoas» às 14h, contra 158 nas estatísticas próprias): agora o aviso leva a prova (quantos gestos, passado
// quanto tempo, e se o resto da página carregou) e quem decide é o servidor (sinalDePessoa, estatisticas.ts).
export function scriptVisita(idioma: string): string {
  return `(function(){try{
var T0=Date.now(),I=${JSON.stringify(idioma)};
function enviar(r,k,n){
var o='site';
try{if(document.referrer.indexOf('android-app://')===0)o='android';else if((window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone===true)o='instalada'}catch(x){}
var b={o:o,i:I,e:'pagina',p:location.pathname};
if(r)b.r=r;
if(k){b.k=k;b.n=n;b.ms=Date.now()-T0;b.l=window.__estat===1}
try{fetch('/api/estatisticas/visita',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b),credentials:'same-origin',keepalive:true}).catch(function(){})}catch(x){}
}
if(navigator.webdriver===true){enviar('webdriver');return}
var K='parou_visita_pagina',MS=1800000,D='';
try{D=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Lisbon'})}catch(x){}
try{var g=(localStorage.getItem(K)||'').split('|');if(g[1]===D&&Date.now()-(+g[0]||0)<MS)return}catch(x){}
var feito=false,desde=0,timer=0,longe=false,gestos=0;
try{longe=!/^(Europe\\/Lisbon|Atlantic\\/(Madeira|Azores))$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone||'')}catch(x){}
function avisar(k){
if(feito||document.visibilityState!=='visible')return;
feito=true;
if(timer){clearTimeout(timer);timer=0}
try{localStorage.setItem(K,Date.now()+'|'+D)}catch(x){}
enviar('',k,gestos);
}
function agendar(){
if(feito||longe)return;
if(document.visibilityState!=='visible'){desde=0;if(timer){clearTimeout(timer);timer=0}return}
if(!desde)desde=Date.now();
if(Date.now()-desde>=12000){avisar('tempo');return}
if(timer)clearTimeout(timer);
timer=setTimeout(agendar,12000-(Date.now()-desde));
}
['pointerdown','pointermove','wheel','keydown','touchstart','touchend','click'].forEach(function(ev){
document.addEventListener(ev,function(e){if(feito||!e.isTrusted||Date.now()-T0<700)return;gestos++;if(gestos>=2)avisar('gesto')},{passive:true});
});
agendar();
document.addEventListener('visibilitychange',agendar);
}catch(x){}})();`;
}
