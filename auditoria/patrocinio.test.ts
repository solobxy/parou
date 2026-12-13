// Regras da linha patrocinada: raio, datas, limites do dia e da sessão, ocultar 30 dias, duas ocultações 90 dias.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PATROCINIOS } from '../src/data/patrocinios.ts';
import { metros } from '../src/utils/geoPercurso.ts';
import {
  DIAS_OCULTAR_TODOS, DIAS_OCULTAR_UM, MAX_IMPRESSOES_DIA, NOME_MAX, RAIO_OMISSAO_M, SUBLINHA_MAX,
  bloqueadoPorFrequencia, cortarTexto, escolherPatrocinio, lerMemoriaPatrocinio, logoLocal,
  memoriaAposDispensa, memoriaAposImpressao, memoriaVazia, painelPermitePatrocinio,
  patrocinadorOculto, silencioAtivo,
  type MemoriaPatrocinio,
} from '../src/utils/patrocinio.ts';
import type { Patrocinador } from '../src/data/patrocinios.ts';

const DIA = 24 * 3600_000;
// 13 Dez 2026, 12:00 UTC. Em dezembro Lisboa está em WET (UTC+0): o dia civil é 2026-12-13.
const AGORA = Date.UTC(2026, 11, 13, 12, 0, 0);
const LAT = 41.15;
const LON = -8.61;

function norte(lat: number, lon: number, distanciaM: number): { lat: number; lon: number } {
  const graus = distanciaM / metros({ lat, lon }, { lat: lat + 1, lon });
  return { lat: lat + graus, lon };
}

function base(parcial: Partial<Patrocinador> = {}): Patrocinador {
  return {
    id: 'cafe',
    name: 'Café da Esquina',
    subline: 'Aberto até às 19h',
    url: 'https://example.com/cafe',
    lat: LAT,
    lon: LON,
    radius_m: 300,
    active: true,
    ...parcial,
  };
}

function escolher(
  lista: readonly Patrocinador[],
  lat: number,
  lon: number,
  memoria: MemoriaPatrocinio = memoriaVazia(),
  vistoNestaSessao = false,
  agora = AGORA,
) {
  return escolherPatrocinio({ lista, lat, lon, memoria, vistoNestaSessao, agora });
}

const painelLivre = {
  linhaAberta: false, aBordo: false, emRota: false, outraHora: false,
  aCarregar: false, conviteVisivel: false, temGreve: false, ecraDeAlerta: false,
};

describe('patrocínio publicado', () => {
  it('a lista do repositório está vazia', () => {
    assert.deepEqual([...PATROCINIOS], []);
  });
});

describe('raio e quem está ativo', () => {
  it('mostra dentro do raio e não mostra fora', () => {
    const dentro = norte(LAT, LON, 250);
    const fora = norte(LAT, LON, 450);
    assert.ok(metros({ lat: LAT, lon: LON }, dentro) <= 300);
    assert.ok(metros({ lat: LAT, lon: LON }, fora) > 300);
    assert.equal(escolher([base()], dentro.lat, dentro.lon)?.id, 'cafe');
    assert.equal(escolher([base()], fora.lat, fora.lon), null);
  });

  it('no limite do raio ainda mostra; um metro além já não', () => {
    const noLimite = norte(LAT, LON, 300);
    const alem = norte(LAT, LON, 301);
    assert.ok(metros({ lat: LAT, lon: LON }, noLimite) <= 300);
    assert.ok(metros({ lat: LAT, lon: LON }, alem) > 300);
    assert.equal(escolher([base()], noLimite.lat, noLimite.lon)?.id, 'cafe');
    assert.equal(escolher([base()], alem.lat, alem.lon), null);
  });

  it('sem radius_m usa 300 metros', () => {
    const p = base();
    delete p.radius_m;
    const dentro = norte(LAT, LON, RAIO_OMISSAO_M - 20);
    const fora = norte(LAT, LON, RAIO_OMISSAO_M + 40);
    assert.equal(escolher([p], dentro.lat, dentro.lon)?.id, 'cafe');
    assert.equal(escolher([p], fora.lat, fora.lon), null);
  });

  it('escolhe o estabelecimento mais perto', () => {
    const perto = base({ id: 'perto', lat: norte(LAT, LON, 40).lat });
    const longe = base({ id: 'longe', lat: norte(LAT, LON, 180).lat });
    assert.equal(escolher([longe, perto], LAT, LON)?.id, 'perto');
  });

  it('ignora inativo, fora das datas, url inválido e lista vazia', () => {
    const aqui = { lat: LAT, lon: LON };
    assert.equal(escolher([], LAT, LON), null);
    assert.equal(escolher([base({ active: false })], LAT, LON), null);
    assert.equal(escolher([base({ start: '2026-12-14' })], LAT, LON), null);
    assert.equal(escolher([base({ end: '2026-12-12' })], LAT, LON), null);
    assert.equal(escolher([base({ start: '2026-12-13', end: '2026-12-13' })], LAT, LON)?.id, 'cafe');
    assert.equal(escolher([base({ url: 'javascript:alert(1)' })], LAT, LON), null);
    assert.equal(escolher([base({ name: '  ' })], LAT, LON), null);
    assert.equal(escolher([base()], Number.NaN, LON), null);
    assert.equal(escolher([base({ lat: 999 })], ...Object.values(aqui) as [number, number]), null);
  });
});

describe('limites e ocultar', () => {
  it('no máximo uma impressão por sessão e duas por dia', () => {
    assert.equal(escolher([base()], LAT, LON, memoriaVazia(), true), null);
    let mem = memoriaAposImpressao(memoriaVazia(), AGORA);
    assert.equal(escolher([base()], LAT, LON, mem, false)?.id, 'cafe');
    mem = memoriaAposImpressao(mem, AGORA);
    assert.equal(mem.dias['2026-12-13'], MAX_IMPRESSOES_DIA);
    assert.equal(escolher([base()], LAT, LON, mem, false), null);
    assert.equal(bloqueadoPorFrequencia(mem, false, AGORA), true);
    const amanha = AGORA + DIA;
    assert.equal(escolher([base()], LAT, LON, mem, false, amanha)?.id, 'cafe');
  });

  it('ocultar esconde esse patrocinador 30 dias e deixa os outros', () => {
    const outro = base({ id: 'padaria', lat: norte(LAT, LON, 80).lat, name: 'Padaria' });
    const mem = memoriaAposDispensa(memoriaVazia(), 'cafe', AGORA);
    assert.equal(patrocinadorOculto(mem, 'cafe', AGORA), true);
    assert.equal(escolher([base(), outro], LAT, LON, mem)?.id, 'padaria');
    const quase = AGORA + (DIAS_OCULTAR_UM * DIA) - 1;
    assert.equal(escolher([base()], LAT, LON, mem, false, quase), null);
    const depois = AGORA + DIAS_OCULTAR_UM * DIA;
    assert.equal(escolher([base()], LAT, LON, mem, false, depois)?.id, 'cafe');
  });

  it('duas ocultações escondem todos durante 90 dias', () => {
    const outro = base({ id: 'padaria', lat: LAT, lon: LON, name: 'Padaria' });
    const primeira = memoriaAposDispensa(memoriaVazia(), 'cafe', AGORA);
    const segunda = memoriaAposDispensa(primeira, 'padaria', AGORA + DIA);
    assert.equal(silencioAtivo(segunda, AGORA + DIA), true);
    assert.equal(escolher([base(), outro], LAT, LON, segunda, false, AGORA + DIA), null);
    const terceiro = base({ id: 'livraria', name: 'Livraria' });
    assert.equal(escolher([terceiro], LAT, LON, segunda, false, AGORA + DIA), null);
    const antesDeAcabar = AGORA + DIA + DIAS_OCULTAR_TODOS * DIA - 1;
    assert.equal(escolher([terceiro], LAT, LON, segunda, false, antesDeAcabar), null);
    const acabou = AGORA + DIA + DIAS_OCULTAR_TODOS * DIA;
    assert.equal(silencioAtivo(segunda, acabou), false);
    assert.equal(escolher([terceiro], LAT, LON, segunda, false, acabou)?.id, 'livraria');
  });

  it('memória ilegível conta como vazia', () => {
    assert.deepEqual(lerMemoriaPatrocinio('isto não é json', AGORA), memoriaVazia());
    assert.deepEqual(lerMemoriaPatrocinio(null, AGORA), memoriaVazia());
  });
});

describe('texto, logótipo e ecrãs em que não aparece', () => {
  it('corta o nome e a frase ao tamanho pedido', () => {
    assert.equal(cortarTexto('a'.repeat(40), NOME_MAX).length, NOME_MAX);
    assert.equal(cortarTexto('b'.repeat(60), SUBLINHA_MAX).length, SUBLINHA_MAX);
    assert.equal(cortarTexto('  Café   da   esquina  ', 28), 'Café da esquina');
  });

  it('só aceita logótipo do próprio site', () => {
    assert.equal(logoLocal('/patrocinios/cafe.png'), '/patrocinios/cafe.png');
    assert.equal(logoLocal('https://cdn.example/logo.png'), null);
    assert.equal(logoLocal('//cdn.example/logo.png'), null);
    assert.equal(logoLocal('/patrocinios/../segredo.png'), null);
    assert.equal(logoLocal(''), null);
  });

  it('não aparece em greve, alerta, percurso, a bordo, rota, outra hora, a carregar ou com convite', () => {
    assert.equal(painelPermitePatrocinio(painelLivre), true);
    for (const chave of ['linhaAberta', 'aBordo', 'emRota', 'outraHora', 'aCarregar', 'conviteVisivel', 'temGreve', 'ecraDeAlerta'] as const) {
      assert.equal(painelPermitePatrocinio({ ...painelLivre, [chave]: true }), false, chave);
    }
  });
});
