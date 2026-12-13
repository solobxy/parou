import assert from 'node:assert/strict';
import test from 'node:test';
import { descricaoLinha, intervaloPonta, tituloLinha, type DadosTituloLinha } from './titulos';

function base(extra: Partial<DadosTituloLinha> = {}): DadosTituloLinha {
  return {
    codigo: '204',
    percurso: 'Hospital de S. João – Foz',
    operador: 'STCP',
    modo: 'Autocarro',
    nParagens: 40,
    tempoReal: true,
    ...extra,
  };
}

/** De 7:00 a 9:36, de `passo` em `passo` minutos */
function cada(passoMin: number): number[] {
  const out: number[] = [];
  for (let m = 7 * 60; m < 10 * 60; m += passoMin) out.push(m * 60);
  return out;
}

test('intervalo da descrição é o do corpo (hoje), não o dos dias úteis', () => {
  const uteis = cada(13);
  const hoje = cada(35);
  assert.equal(intervaloPonta(uteis), 13);
  assert.equal(intervaloPonta(hoje), 35);
  const texto = descricaoLinha(base({
    uteis,
    resumo: { primeira: hoje[0], ultima: 24 * 3600, total: 35, intervalo: intervaloPonta(hoje), tipo: 'domingo' },
  }));
  assert.match(texto, /de 35 em 35 min/);
  assert.doesNotMatch(texto, /de 13 em 13/);
  assert.match(texto, /Domingos e feriados/);
});

test('sem serviço hoje, a descrição fica nos dias úteis e no mesmo intervalo', () => {
  const texto = descricaoLinha(base({ uteis: cada(13) }));
  assert.match(texto, /Dias úteis/);
  assert.match(texto, /de 13 em 13 min/);
});

test('partidas no mesmo minuto não encolhem o intervalo', () => {
  const partidas = [7 * 3600, 7 * 3600 + 40, 7 * 3600 + 35 * 60, 8 * 3600 + 10 * 60, 8 * 3600 + 45 * 60];
  assert.equal(intervaloPonta(partidas), 35);
});

test('título com atrasos: Linha N Porto, dentro do limite', () => {
  const t = tituloLinha(base({ comAtrasos: true, cidade: 'Porto' }));
  assert.equal(t, 'Linha 204 Porto: horário e atrasos | PAROU');
  assert.ok(t.length <= 65);
  const sem = tituloLinha(base());
  assert.doesNotMatch(sem, /atrasos/);
});

test('título com atrasos comprido demais volta ao título de horário', () => {
  const t = tituloLinha(base({
    codigo: 'Linha intermunicipal extraordinária do eixo ribeirinho',
    comAtrasos: true,
    cidade: 'Lisboa',
    percurso: 'Setúbal (ITS) – Vila Nogueira de Azeitão (Escola) via Palmela (Estação)',
  }));
  assert.ok(t.length <= 72, t);
  assert.doesNotMatch(t, /atrasos \| PAROU$/);
});
