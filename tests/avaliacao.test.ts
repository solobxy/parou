import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { juntarDia, juntarDiasAntigos, devePedir, depoisDePedir, type EstadoAvaliacao } from '../src/utils/pedidoAvaliacao';

const novo: EstadoAvaliacao = { dias: [], fechos: 0 };
const usar = (e: EstadoAvaliacao, ...dias: string[]) => dias.reduce(juntarDia, e);

test('só pede ao terceiro dia diferente; abrir muitas vezes no mesmo dia conta uma vez', () => {
  let e = usar(novo, '2026-12-01', '2026-12-01', '2026-12-01');
  assert.equal(devePedir(e, '2026-12-01'), false);
  e = usar(e, '2026-12-05');
  assert.equal(devePedir(e, '2026-12-05'), false);
  e = usar(e, '2026-12-20');
  assert.equal(devePedir(e, '2026-12-20'), true);
});
test('depois de responder: 30 dias e mais 3 dias de uso', () => {
  let e = depoisDePedir(usar(novo, '2026-12-01', '2026-12-02', '2026-12-03'), '2026-12-03', true);
  assert.equal(devePedir(juntarDia(e, '2026-12-03'), '2026-12-03'), false);
  e = usar(e, '2026-12-04', '2026-12-05', '2026-12-06');
  assert.equal(devePedir(e, '2026-12-31'), false);
  assert.equal(devePedir(e, '2027-01-02'), true);
});
test('fechar: 60 dias; fechar duas vezes seguidas: nunca mais', () => {
  let e = usar(depoisDePedir(usar(novo, '2026-12-01', '2026-12-02', '2026-12-03'), '2026-12-03', false), '2026-12-04', '2026-12-05', '2026-12-06');
  assert.equal(devePedir(e, '2027-01-20'), false);
  assert.equal(devePedir(e, '2027-02-01'), true);
  e = usar(depoisDePedir(e, '2027-02-01', false), '2027-02-02', '2027-02-03', '2027-02-04');
  assert.equal(devePedir(e, '2028-02-01'), false);
});
test('servidor: uma resposta por pessoa, o texto não se perde e corta-se nos 800 caracteres', async () => {
  process.env.PAROU_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-aval-'));
  const { guardarAvaliacao, resumoAvaliacoes } = await import('../src/server/avaliacoes');
  const t0 = Date.parse('2026-12-22T12:00:00Z');
  guardarAvaliacao({ pessoa: 'a', estrelas: 2 }, t0);
  guardarAvaliacao({ pessoa: 'a', estrelas: 4, texto: 'x'.repeat(2000), lingua: 'es', origem: 'inventada' }, t0 + 1000);
  guardarAvaliacao({ pessoa: 'a', estrelas: 5 }, t0 + 2000);
  guardarAvaliacao({ pessoa: 'b', estrelas: 1, texto: '<script>alert(1)</script>' }, t0);
  const r = resumoAvaliacoes(t0 + 5000);
  assert.equal(r.total, 2);
  assert.equal(r.media, 3);
  assert.equal(r.comTexto, 2);
  assert.equal((r.opinioes[0] as any).texto.length <= 800, true);
  guardarAvaliacao({ pessoa: 'a', estrelas: 3 }, t0 + 25 * 24 * 3600_000);
  assert.equal(resumoAvaliacoes(t0 + 26 * 24 * 3600_000).total, 3);
});

test('quem já usava a PAROU antes de isto existir pode avaliar logo; depois de um pedido só contam os dias seguintes', () => {
  const e = juntarDiasAntigos(usar(novo, '2026-12-23'), ['2026-11-30', '2026-12-10', '2026-12-23']);
  assert.deepEqual(e.dias, ['2026-11-30', '2026-12-10', '2026-12-23']);
  assert.equal(devePedir(e, '2026-12-23'), true);
  assert.equal(devePedir(juntarDiasAntigos(usar(novo, '2026-12-23'), ['2026-12-23']), '2026-12-23'), false);
  const fechou = depoisDePedir(e, '2026-12-23', false);
  assert.deepEqual(juntarDiasAntigos(fechou, ['2026-12-10', '2026-12-23', '2026-12-24']).dias, ['2026-12-24']);
  assert.deepEqual(juntarDiasAntigos(novo, { x: 1 }).dias, []);
  assert.deepEqual(juntarDiasAntigos(novo, ['<b>', 5]).dias, []);
});
test('contagens: uma pessoa conta uma vez, e os dias vêm só do próprio número de visita', async () => {
  const { guardarEvento, resumoAvaliacoes } = await import('../src/server/avaliacoes');
  const { registarVisita, diasDeUso } = await import('../src/server/estatisticas');
  guardarEvento('pedido_visto', 'ev-a', '2026-12-23'); guardarEvento('pedido_visto', 'ev-a', '2026-12-23'); guardarEvento('pedido_visto', 'ev-a', '2027-02-23');
  guardarEvento('pedido_visto', 'ev-b', '2026-12-23'); guardarEvento('pedido_fechado', 'ev-b', '2026-12-23');
  guardarEvento('apoio_visto_menu', 'ev-a', '2026-12-23'); guardarEvento('apoio_visto_avaliacao', 'ev-a', '2026-12-23'); guardarEvento('apoio_toque_rodape', 'ev-c', '2026-12-23');
  guardarEvento('pedido_visto', 'ev-d', '2026-12-23'); guardarEvento('pedido_fechado', 'ev-d', '2026-12-23');
  const { guardarAvaliacao } = await import('../src/server/avaliacoes');
  guardarAvaliacao({ pessoa: 'ev-d', estrelas: 5 }, Date.parse('2026-12-24T12:00:00Z')); // fechou e respondeu noutro dia: conta só como resposta
  const f = resumoAvaliacoes().funil;
  assert.deepEqual(f, { viram: 3, fecharam: 1, responderam: 1, semTocar: 1, apoioViram: 1, apoioTocaram: 1 });
  assert.equal(f.viram, f.fecharam + f.responderam + f.semTocar);
  const eu = '11111111-1111-4111-8111-111111111111', outro = '22222222-2222-4222-8222-222222222222';
  for (const d of ['2026-12-01', '2026-12-05', '2026-12-06', '2026-12-09']) registarVisita(eu, 'site', 'pt', Date.parse(`${d}T12:00:00Z`));
  registarVisita(eu, 'site', 'pt', Date.parse('2026-12-20T12:00:00Z'), 'pagina');
  assert.deepEqual(diasDeUso(eu, 3), ['2026-12-05', '2026-12-06', '2026-12-09']);
  assert.deepEqual(diasDeUso(outro, 3), []);
  assert.deepEqual(diasDeUso("' OR 1=1 --", 3), []);
});
test('o que falhou: só motivos conhecidos, não se perde com o texto e desaparece com 4 ou 5 estrelas', async () => {
  const { guardarAvaliacao, resumoAvaliacoes } = await import('../src/server/avaliacoes');
  const { base } = await import('../src/server/comunidade/baseDados');
  const t0 = Date.parse('2027-06-01T12:00:00Z');
  const de = (id: string) => (base().prepare('SELECT motivos FROM avaliacoes WHERE id = ?').get(id) as any).motivos;
  const id = guardarAvaliacao({ pessoa: 'm', estrelas: 3 }, t0);
  assert.equal(de(id), '');
  guardarAvaliacao({ pessoa: 'm', estrelas: 3, motivos: ['lenta', 'horarios', 'lenta', "x'; DROP TABLE avaliacoes; --", 7] }, t0 + 1);
  assert.equal(de(id), 'horarios,lenta');
  guardarAvaliacao({ pessoa: 'm', estrelas: 2, texto: 'a 8003' }, t0 + 2); // versão antiga da app: sem lista
  assert.equal(de(id), 'horarios,lenta');
  assert.deepEqual(resumoAvaliacoes(t0 + 3).porMotivo, { horarios: 1, lenta: 1 });
  assert.equal((resumoAvaliacoes(t0 + 3).opinioes[0] as any).motivos, 'horarios,lenta');
  guardarAvaliacao({ pessoa: 'm', estrelas: 3, motivos: [] }, t0 + 4);
  assert.equal(de(id), '');
  guardarAvaliacao({ pessoa: 'm', estrelas: 3, motivos: ['outro'] }, t0 + 5);
  guardarAvaliacao({ pessoa: 'm', estrelas: 5, motivos: ['outro'] }, t0 + 6);
  assert.equal(de(id), '');
});

test('o que a app fez antes de uma nota baixa: limpo, retirável, e nunca com 4 ou 5 estrelas', async () => {
  const { guardarAvaliacao, resumoAvaliacoes } = await import('../src/server/avaliacoes');
  const { base } = await import('../src/server/comunidade/baseDados');
  const { juntarPasso } = await import('../src/utils/rasto');
  const t0 = Date.parse('2028-01-01T12:00:00Z');
  const de = (id: string) => (base().prepare('SELECT contexto FROM avaliacoes WHERE id = ?').get(id) as any).contexto;
  const passos = [{ t: 'linha', x: '801 Cordoaria (stcp)', ha: 3 }, { t: 'erro', x: 'falhou em 41.15234,-8.60912 <b> a@b.pt', ha: 1, n: 4 }, { t: 'morada', x: 'Rua X 3', ha: 1 }, { t: 'linha', x: 'sem hora' }, null];
  const id = guardarAvaliacao({ pessoa: 'cx', estrelas: 1, contexto: { passos, aparelho: 'Android 14 · 390 px' } }, t0);
  assert.deepEqual(JSON.parse(de(id)), { passos: [{ t: 'linha', x: '801 Cordoaria (stcp)', ha: 3 }, { t: 'erro', x: 'falhou em …,… b …', ha: 1, n: 4 }], aparelho: 'Android 14 · 390 px' });
  assert.equal((resumoAvaliacoes(t0).opinioes as any[]).filter((o) => o.id === id).length, 1, 'uma estrela sem texto também aparece no painel');
  guardarAvaliacao({ pessoa: 'cx', estrelas: 1, texto: 'x' }, t0 + 1);
  assert.notEqual(de(id), '', 'o pedido do texto não apaga');
  guardarAvaliacao({ pessoa: 'cx', estrelas: 1, contexto: null }, t0 + 2);
  assert.equal(de(id), '', '«Não enviar» tira');
  guardarAvaliacao({ pessoa: 'cx', estrelas: 2, contexto: { passos } }, t0 + 3);
  guardarAvaliacao({ pessoa: 'cx', estrelas: 5 }, t0 + 4);
  assert.equal(de(id), '');
  const velho = guardarAvaliacao({ pessoa: 'cv', estrelas: 1, contexto: { passos } }, t0);
  guardarAvaliacao({ pessoa: 'cz', estrelas: 5 }, t0 + 181 * 86_400_000);
  assert.equal(de(velho), '', 'apaga-se ao fim de 180 dias');
  let l = juntarPasso([], 'linha', '801', 1);
  for (let i = 0; i < 50; i++) l = juntarPasso(l, 'erro', 'o mesmo', i + 2);
  assert.deepEqual(l.map((p) => [p.t, p.n]), [['linha', undefined], ['erro', 50]], 'uma avaria repetida não apaga o resto');
});
