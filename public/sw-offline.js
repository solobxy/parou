// PAROU sem rede: o service worker guarda no telemóvel as últimas respostas (partidas, paragens, linhas, mapa)
// e usa-as quando não há rede, ou quando a rede é tão fraca que não responde a tempo.
//
// - Com rede: vai sempre primeiro à rede (o tempo real nunca vem de uma cópia); a resposta boa fica guardada.
// - Sem rede: usa a cópia guardada. As partidas que já passaram saem, os minutos contam-se outra vez a partir
//   da hora do horário e o tempo real da cópia deixa de contar (fica «Programado»): o que ficou guardado é o horário.
// - A app é avisada («Sem rede · horários guardados de …») por mensagem.
//
// Também corre em Node (testes): as funções puras ficam em globalThis.parouSemRede.
/* eslint-disable no-undef */
(function (g) {
  'use strict';

  var CACHE_API = 'parou-sem-rede-api-v1';
  var CACHE_MAPA = 'parou-sem-rede-mapa-v1';
  var MAX_API = 400;
  var MAX_MAPA = 900; // ~15–20 MB de mosaicos
  var PRAZO_API_MS = 8 * 864e5; // cópias com mais de 8 dias já não servem
  var REFRESCAR_MOSAICO_MS = 14 * 864e5;
  var ESPERA_REDE_MS = 6000; // rede muito fraca: ao fim de 6 s usa a cópia (só quando há cópia; a app desiste aos 8–15 s)
  var LONGE_M = 3000; // «perto de mim» guardado noutro sítio: só serve até 3 km
  var CABECALHO = 'x-parou-guardado';

  // Pedidos da API (GET, mesmo endereço) que ficam guardados. cortar = tirar as partidas que já passaram.
  var REGRAS = [
    { re: /^\/api\/transit\/nearby$/, cortar: true, horarios: true, perto: 'latlon' },
    { re: /^\/api\/lines$/, cortar: true, horarios: true, perto: 'near' },
    { re: /^\/api\/stops\/[^/]+\/departures$/, cortar: true, horarios: true, partidas: true },
    { re: /^\/api\/transit\/stop\/[^/]+$/, cortar: true, horarios: true },
    { re: /^\/api\/lines\/[^/]+\/dia$/, cortar: false, horarios: true },
    { re: /^\/api\/lines\/[^/]+$/, cortar: true, horarios: true },
    { re: /^\/api\/transit\/line\/[^/]+$/, cortar: true },
    { re: /^\/api\/transit\/percurso$/, cortar: false },
    { re: /^\/api\/transit\/stops-cell$/, cortar: false },
    { re: /^\/api\/transit\/desenhos-linha$/, cortar: false },
    { re: /^\/api\/transit\/caminho-a-pe$/, cortar: false },
    { re: /^\/api\/(alertas|alerts|central-alerts|mapa)$/, cortar: false },
    { re: /^\/api\/estatisticas\/populares$/, cortar: false },
    { re: /^\/api\/comunidade\/(ocorrencias|reclamacoes)$/, cortar: false },
  ];

  var MIN = ['countdown_minutes', 'etaMinutes', 'departureMinutes'];
  var TEXTOS = ['displayText', 'display_text', 'departureTime'];
  var PASSOU = {};

  function regraDe(pathname) {
    if (pathname === '/api/lines/cidades') return { re: null, cortar: false };
    for (var i = 0; i < REGRAS.length; i++) if (REGRAS[i].re.test(pathname)) return REGRAS[i];
    return null;
  }

  /** Endereço sem o «_t» (anti-cache) e com os parâmetros por ordem: a mesma pergunta tem sempre a mesma chave. */
  function chaveDe(url) {
    var u = new URL(url);
    u.searchParams.delete('_t');
    u.searchParams.sort();
    u.hash = '';
    return u.toString();
  }

  function eTempoReal(o) {
    return o.isRealtime === true || o.is_realtime === true || /tempo real/i.test(String(o.state || ''));
  }
  function horaDe(o) {
    var h = o.scheduled_time || o.scheduledTime || o.time;
    return typeof h === 'string' && /^\d{1,2}:\d{2}/.test(h) ? h.slice(0, 5) : null;
  }
  function texto(o, mins, antes) {
    if (/suprimid|cada|sem hor/i.test(antes)) return antes;
    if (!/\d+\s*min|a chegar|chega|daqui|agora/i.test(antes)) return antes;
    var h = horaDe(o);
    if (h) return mins < 60 ? h + ' · Programado · daqui a ~' + mins + ' min' : h + ' · Programado';
    if (mins <= 0) return 'a chegar';
    return 'daqui a ' + mins + ' min';
  }

  /**
   * Ajusta uma resposta guardada à hora de agora.
   * - partidas (objetos com dep_epoch_secs ou minutos até partir): minutos contados outra vez; as que já passaram saem
   *   (só com cortar); o tempo real guardado deixa de contar;
   * - veículos em direto: listas vazias (a posição de há horas não serve).
   */
  function ajustar(dados, guardadoMs, agoraMs, opcoes) {
    var cortar = !opcoes || opcoes.cortar !== false;
    var passouMin = Math.max(0, (agoraMs - guardadoMs) / 60000);
    var agoraS = agoraMs / 1000;

    function visitar(v) {
      if (Array.isArray(v)) {
        var out = [];
        for (var i = 0; i < v.length; i++) {
          var x = visitar(v[i]);
          if (x !== PASSOU) out.push(x);
        }
        return out;
      }
      if (!v || typeof v !== 'object') return v;
      var o = {};
      for (var k in v) {
        if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
        if (k === 'vehicles' && Array.isArray(v[k])) { o[k] = []; continue; }
        o[k] = visitar(v[k]);
      }
      var temEpoch = typeof o.dep_epoch_secs === 'number' && o.dep_epoch_secs > 1e9;
      var campo = null;
      for (var j = 0; j < MIN.length; j++) if (typeof o[MIN[j]] === 'number') { campo = MIN[j]; break; }
      if (!temEpoch && !campo) return o;

      var real = eTempoReal(o);
      var mins;
      if (temEpoch) mins = Math.round((o.dep_epoch_secs - agoraS) / 60);
      else {
        var atraso = real && typeof o.delay_minutes === 'number' ? o.delay_minutes : 0;
        mins = Math.round(o[campo] - atraso - passouMin);
      }
      if (cortar && mins < 0 && !/suprimid/i.test(String(o.state || ''))) return PASSOU;
      var m = Math.max(0, mins);
      for (var c = 0; c < MIN.length; c++) if (typeof o[MIN[c]] === 'number') o[MIN[c]] = m;

      if (real) {
        if ('isRealtime' in o) o.isRealtime = false;
        if ('is_realtime' in o) o.is_realtime = false;
        if (typeof o.state === 'string') o.state = o.state === o.state.toUpperCase() ? 'PROGRAMADO' : 'Programado';
        delete o.realtime_epoch_secs; delete o.realtime_time; delete o.actual_time;
        delete o.delay_minutes; delete o.delay_seconds; delete o.delaySeconds; delete o.vehicleId; delete o.isDelayed;
        if (typeof o.statusDescription === 'string') o.statusDescription = o.state || 'Programado';
        delete o.state_reason;
      }
      for (var t = 0; t < TEXTOS.length; t++) if (typeof o[TEXTOS[t]] === 'string') o[TEXTOS[t]] = texto(o, m, o[TEXTOS[t]]);
      return o;
    }
    return visitar(dados);
  }

  /** Quantas partidas ainda por vir há numa resposta (para escolher a melhor cópia de uma paragem). */
  function contarPartidas(dados) {
    var n = 0;
    (function ver(v) {
      if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) ver(v[i]); return; }
      if (!v || typeof v !== 'object') return;
      if ((typeof v.dep_epoch_secs === 'number' && v.dep_epoch_secs > 1e9) || typeof v.countdown_minutes === 'number' || typeof v.etaMinutes === 'number') n++;
      for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k) && v[k] && typeof v[k] === 'object') ver(v[k]);
    })(dados);
    return n;
  }

  function distanciaM(a, b) {
    var R = 6371000, r = Math.PI / 180;
    var dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  /** Posição de um pedido «perto de mim» (lat/lon ou near=lat,lon). */
  function posicaoDe(url, tipo) {
    var u = new URL(url);
    var lat, lon;
    if (tipo === 'near') {
      var p = String(u.searchParams.get('near') || '').split(',');
      lat = Number(p[0]); lon = Number(p[1]);
    } else {
      lat = Number(u.searchParams.get('lat')); lon = Number(u.searchParams.get('lon'));
    }
    return isFinite(lat) && isFinite(lon) && (lat || lon) ? [lat, lon] : null;
  }

  /**
   * Entre as cópias guardadas, a que serve para este pedido (ou null):
   * igual > «perto de mim» guardado até 3 km > outra cópia da mesma paragem (a com mais partidas por vir).
   * copias: [{ url, guardado, dados }] já ajustadas à hora de agora.
   */
  function escolherCopia(urlPedido, copias, regra) {
    var chave = chaveDe(urlPedido);
    var igual = null;
    for (var i = 0; i < copias.length; i++) if (chaveDe(copias[i].url) === chave) igual = copias[i];
    if (regra && regra.partidas) {
      var u = new URL(urlPedido);
      var melhor = null, melhorN = -1;
      for (var j = 0; j < copias.length; j++) {
        if (new URL(copias[j].url).pathname !== u.pathname) continue;
        var n = contarPartidas(copias[j].dados);
        if (n > melhorN || (n === melhorN && copias[j] === igual)) { melhor = copias[j]; melhorN = n; }
      }
      if (!melhor) return null;
      var lim = Number(u.searchParams.get('n')) || 5;
      var d = melhor.dados;
      if (d && Array.isArray(d.departures) && d.departures.length > lim) {
        var copia = {};
        for (var k in d) if (Object.prototype.hasOwnProperty.call(d, k)) copia[k] = d[k];
        copia.departures = d.departures.slice(0, lim);
        return { url: melhor.url, guardado: melhor.guardado, dados: copia };
      }
      return melhor;
    }
    if (igual) return igual;
    if (regra && regra.perto) {
      var aqui = posicaoDe(urlPedido, regra.perto);
      if (!aqui) return null;
      var pedidoSemPos = new URL(urlPedido);
      var mais = null, maisD = Infinity;
      for (var c = 0; c < copias.length; c++) {
        var uc = new URL(copias[c].url);
        if (uc.pathname !== pedidoSemPos.pathname) continue;
        if (regra.perto === 'near' && !uc.searchParams.get('near')) continue;
        var p = posicaoDe(copias[c].url, regra.perto);
        if (!p) continue;
        var dist = distanciaM(aqui, p);
        if (dist < maisD || (dist === maisD && copias[c].guardado > mais.guardado)) { mais = copias[c]; maisD = dist; }
      }
      return mais && maisD <= LONGE_M ? mais : null;
    }
    return null;
  }

  var puras = { ajustar: ajustar, chaveDe: chaveDe, escolherCopia: escolherCopia, contarPartidas: contarPartidas, regraDe: regraDe, CABECALHO: CABECALHO };
  g.parouSemRede = puras;

  // ---------------------------------------------------------------- só no service worker
  if (typeof g.addEventListener !== 'function' || typeof g.caches === 'undefined' || typeof g.clients === 'undefined') return;

  var aUsarCopia = false;
  var guardados = 0;

  function avisar(msg) {
    g.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cs) {
      cs.forEach(function (c) { try { c.postMessage(msg); } catch (e) { /* janela a fechar */ } });
    }).catch(function () {});
  }

  function aparar(nomeCache, maximo) {
    return caches.open(nomeCache).then(function (cache) {
      return cache.keys().then(function (chaves) {
        var tirar = chaves.length - maximo;
        var ps = [];
        for (var i = 0; i < tirar; i++) ps.push(cache.delete(chaves[i])); // as mais antigas primeiro
        return Promise.all(ps);
      });
    }).catch(function () {});
  }

  function guardarApi(chave, resposta) {
    return resposta.text().then(function (txt) {
      var dados;
      try { dados = JSON.parse(txt); } catch (e) { return; }
      // «a carregar» (servidor a arrancar) nunca substitui uma cópia boa
      if (!dados || dados.isLoading === true || dados.status === 'loading') return;
      return caches.open(CACHE_API).then(function (cache) {
        var h = {};
        h['content-type'] = resposta.headers.get('content-type') || 'application/json; charset=utf-8';
        h[CABECALHO] = String(Date.now());
        return cache.delete(chave).then(function () { return cache.put(chave, new Response(txt, { headers: h })); });
      }).then(function () {
        if (++guardados % 25 === 0) aparar(CACHE_API, MAX_API);
      });
    }).catch(function () {});
  }

  function lerCopias(urlPedido, regra) {
    return caches.open(CACHE_API).then(function (cache) {
      var alvo = new URL(urlPedido);
      var chave = chaveDe(urlPedido);
      // a cópia igual; «perto de mim»: as guardadas noutros sítios; paragem: as outras cópias da mesma paragem
      var serve = function (r) {
        if (r.url === chave) return true;
        if (new URL(r.url).pathname !== alvo.pathname) return false;
        if (regra.partidas) return true;
        if (regra.perto) return Boolean(posicaoDe(r.url, regra.perto));
        return false;
      };
      return cache.keys().then(function (chaves) {
        var escolhidas = chaves.filter(serve);
        return Promise.all(escolhidas.slice(-60).map(function (r) {
          return cache.match(r).then(function (resp) {
            if (!resp) return null;
            var guardado = Number(resp.headers.get(CABECALHO)) || 0;
            if (!guardado || Date.now() - guardado > PRAZO_API_MS) return null;
            return resp.text().then(function (txt) {
              try {
                return { url: r.url, guardado: guardado, dados: ajustar(JSON.parse(txt), guardado, Date.now(), regra) };
              } catch (e) { return null; }
            });
          });
        }));
      });
    }).then(function (l) { return l.filter(Boolean); });
  }

  function respostaDaCopia(urlPedido, regra) {
    return lerCopias(urlPedido, regra).then(function (copias) {
      var c = escolherCopia(urlPedido, copias, regra);
      if (!c) return null;
      aUsarCopia = true;
      if (regra.horarios) avisar({ tipo: 'parou-sem-rede', guardado: c.guardado });
      var h = { 'content-type': 'application/json; charset=utf-8' };
      h[CABECALHO] = String(c.guardado);
      return new Response(JSON.stringify(c.dados), { status: 200, headers: h });
    }).catch(function () { return null; });
  }

  function tratarApi(event, regra) {
    var req = event.request;
    var chave = chaveDe(req.url);
    var rede = fetch(req).then(function (r) {
      if (r.ok) {
        event.waitUntil(guardarApi(chave, r.clone()));
        if (aUsarCopia) { aUsarCopia = false; avisar({ tipo: 'parou-rede-ok' }); }
      }
      return r;
    });
    var tempo;
    var esperar = new Promise(function (resolve) { tempo = setTimeout(function () { resolve('tempo'); }, ESPERA_REDE_MS); });
    return Promise.race([rede, esperar]).then(function (r) {
      clearTimeout(tempo);
      if (r === 'tempo') {
        // rede muito fraca: cópia se houver; senão continua à espera da rede
        return respostaDaCopia(req.url, regra).then(function (c) { return c || rede; });
      }
      if (r.status >= 500) return respostaDaCopia(req.url, regra).then(function (c) { return c || r; });
      return r;
    }, function (erro) {
      clearTimeout(tempo);
      return respostaDaCopia(req.url, regra).then(function (c) { if (c) return c; throw erro; });
    });
  }

  function tratarMosaico(req) {
    return caches.open(CACHE_MAPA).then(function (cache) {
      return cache.match(req.url).then(function (guardado) {
        var idade = guardado ? Date.now() - (Number(guardado.headers.get(CABECALHO)) || 0) : Infinity;
        var daRede = fetch(req.url, { mode: 'cors', credentials: 'omit' }).then(function (r) {
          if (r.ok && idade > REFRESCAR_MOSAICO_MS) {
            r.clone().blob().then(function (b) {
              var h = { 'content-type': r.headers.get('content-type') || 'image/png' };
              h[CABECALHO] = String(Date.now());
              return cache.delete(req.url).then(function () { return cache.put(req.url, new Response(b, { headers: h })); });
            }).then(function () { if (++guardados % 25 === 0) aparar(CACHE_MAPA, MAX_MAPA); }).catch(function () {});
          }
          return r;
        });
        return daRede.catch(function (erro) {
          if (guardado) return guardado;
          // o servidor do mapa pode não aceitar o pedido «cors»: pedido normal da imagem
          return fetch(req).catch(function () { throw erro; });
        });
      });
    });
  }

  g.addEventListener('fetch', function (event) {
    var req = event.request;
    if (req.method !== 'GET') return;
    var u;
    try { u = new URL(req.url); } catch (e) { return; }
    if (u.hostname === 'tile.openstreetmap.org') {
      event.respondWith(tratarMosaico(req));
      return;
    }
    if (u.origin !== g.location.origin || u.pathname.indexOf('/api/') !== 0) return;
    var regra = regraDe(u.pathname);
    if (!regra) return;
    event.respondWith(tratarApi(event, regra));
  });

  // A app pergunta de quando são os horários guardados (para o aviso «Sem rede»)
  g.addEventListener('message', function (event) {
    var d = event.data || {};
    if (d.tipo !== 'parou-quando-guardado') return;
    event.waitUntil(caches.open(CACHE_API).then(function (cache) {
      return cache.keys().then(function (chaves) {
        var deHorarios = chaves.filter(function (r) { var x = regraDe(new URL(r.url).pathname); return x && x.horarios; });
        return Promise.all(deHorarios.slice(-80).map(function (r) {
          return cache.match(r).then(function (resp) { return resp ? Number(resp.headers.get(CABECALHO)) || 0 : 0; });
        }));
      });
    }).then(function (datas) {
      var mais = 0;
      for (var i = 0; i < datas.length; i++) if (datas[i] > mais && Date.now() - datas[i] <= PRAZO_API_MS) mais = datas[i];
      if (event.source) event.source.postMessage({ tipo: 'parou-guardado-ultimo', guardado: mais || null });
    }).catch(function () {}));
  });
})(typeof self !== 'undefined' ? self : globalThis);
