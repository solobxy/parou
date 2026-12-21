import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  decidirAvisos, estadoTempoAposDecisao, type CandidatoLike, type EstadoAvisos, type Proposta,
} from './avisosDecisao.ts';
import {
  garantirTabelaTempo, gravarEstadoTempo, lerEstadoTempo, parseEstadoTempo, reconstruirTempoDePublicados,
  serializarEstadoTempo, type EstadoTempoEvento,
} from './avisosTempoEstado.ts';
import { postAvisosTempo } from './avisosTextos.ts';

const AGORA = Date.parse('2026-12-18T10:00:00+00:00');

function ipma(area: string, distrito: string, nivel: 'orange' | 'red', tipos: string[], inicio: string): CandidatoLike {
  return {
    id: `ipma:${area}:${nivel}:${inicio}`,
    grupo: `ipma:${area}:${nivel}`,
    pausaHoras: 12,
    titulo: `Aviso ${nivel === 'red' ? 'vermelho' : 'laranja'} · ${distrito}`,
    corpo: `${tipos.join(', ')} · até segunda, 21 de dezembro às 18:00`,
    distritos: [distrito],
    urgente: nivel === 'red',
    categoria: 'tempo',
  };
}

function estado(over: Partial<EstadoAvisos> = {}): EstadoAvisos {
  return {
    agoraMs: AGORA,
    hora: 10,
    jaPublicados: new Set(),
    ultimoPorGrupo: new Map(),
    naoUrgentes24h: 0,
    ultimoNaoUrgenteMs: 0,
    fogos24h: 0,
    ultimoFogoMs: 0,
    tempo: null,
    ...over,
  };
}

function postsNovos(propostas: Proposta[]): Proposta[] {
  return propostas.filter((p) => p.tipo === 'tempo' && !p.atualizarPublicacaoId);
}

function ciclo(candidatos: CandidatoLike[], s: EstadoAvisos, agoraMs: number, pubId = 'pub-tempo-1') {
  const propostas = decidirAvisos({ candidatos, incidentes: [], feriados: [] }, { ...s, agoraMs });
  const novos = postsNovos(propostas);
  const publicacaoId = novos.length ? pubId : (s.tempo?.publicacaoId || s.publicacaoTempoId || (propostas.some((p) => p.atualizarPublicacaoId) ? pubId : null));
  const aindaHaAvisos = candidatos.some((c) => c.id.startsWith('ipma:'));
  const tempo = estadoTempoAposDecisao(s.tempo, propostas, agoraMs, publicacaoId, aindaHaAvisos);
  const jaPublicados = new Set(s.jaPublicados);
  for (const p of propostas) for (const x of p.ids) jaPublicados.add(x.id);
  const seguinte: EstadoAvisos = {
    ...s,
    agoraMs,
    jaPublicados,
    tempo,
    publicacaoTempoId: tempo.publicacaoId,
    ultimoTempoMs: tempo.ultimoMs,
  };
  return { propostas, novos, atualizacoes: propostas.filter((p) => p.tipo === 'tempo' && p.atualizarPublicacaoId), estado: seguinte };
}

const RAJADA: CandidatoLike[] = [
  ipma('LSB', 'Lisboa', 'red', ['Precipitação', 'Vento'], '2026-12-18T07:00:00'),
  ipma('STB', 'Setúbal', 'red', ['Precipitação'], '2026-12-18T07:00:00'),
  ipma('PTO', 'Porto', 'red', ['Vento', 'Agitação Marítima'], '2026-12-18T07:15:00'),
  ipma('FAR', 'Faro', 'orange', ['Precipitação'], '2026-12-18T08:00:00'),
  ipma('CBR', 'Coimbra', 'orange', ['Vento'], '2026-12-18T08:00:00'),
  ipma('BRG', 'Braga', 'red', ['Precipitação', 'Trovoada'], '2026-12-18T07:30:00'),
];

describe('avisos IPMA na Comunidade', () => {
  it('uma rajada multi-distrito e multi-fenómeno gera um único post consolidado', () => {
    const { propostas, novos } = ciclo(RAJADA, estado(), AGORA);
    assert.equal(novos.length, 1);
    assert.equal(propostas.filter((p) => p.tipo === 'tempo').length, 1);
    const post = novos[0].post;
    assert.match(post.titulo, /IPMA/);
    assert.match(post.texto, /Lisboa/);
    assert.match(post.texto, /Porto/);
    assert.match(post.texto, /Faro/);
    assert.match(post.texto, /aviso vermelho/i);
    assert.match(post.texto, /aviso laranja/i);
    assert.match(post.texto, /transportes/i);
    assert.doesNotMatch(post.texto, /ranking|mais atrasad/i);
    assert.ok(post.texto.length <= 600);
    assert.ok(novos[0].ids.some((x) => x.id === 'ipma:LSB:red'));
    assert.ok(novos[0].ids.some((x) => x.id === 'ipma:FAR:orange'));
  });

  it('ciclos repetidos com timestamps iguais ou ligeiramente diferentes não criam posts duplicados', () => {
    const primeiro = ciclo(RAJADA, estado(), AGORA);
    assert.equal(primeiro.novos.length, 1);

    const iguais = ciclo(RAJADA, primeiro.estado, AGORA + 5 * 60_000);
    assert.equal(postsNovos(iguais.propostas).length, 0);
    assert.equal(iguais.propostas.filter((p) => p.tipo === 'tempo').length, 0);

    const timestampsNovos = RAJADA.map((c, i) => ({
      ...c,
      id: c.id.replace(/T\d{2}:\d{2}:\d{2}$/, `T0${7 + (i % 2)}:${10 + i}:00`),
      corpo: c.corpo.replace('18:00', '18:30'),
    }));
    const refrescado = ciclo(timestampsNovos, iguais.estado, AGORA + 10 * 60_000);
    assert.equal(postsNovos(refrescado.propostas).length, 0);
    assert.equal(refrescado.propostas.filter((p) => p.tipo === 'tempo').length, 0);
  });

  it('o estado persistido sobrevive a um reload e continua a suprimir duplicados', () => {
    const primeiro = ciclo(RAJADA, estado(), AGORA);
    const json = serializarEstadoTempo(primeiro.estado.tempo as EstadoTempoEvento);
    const recarregado = parseEstadoTempo(JSON.parse(json));
    assert.ok(recarregado);
    const depois = ciclo(RAJADA, estado({
      jaPublicados: new Set(primeiro.estado.jaPublicados),
      tempo: recarregado,
      publicacaoTempoId: recarregado!.publicacaoId,
      ultimoTempoMs: recarregado!.ultimoMs,
    }), AGORA + 60_000);
    assert.equal(postsNovos(depois.propostas).length, 0);
    assert.equal(depois.propostas.filter((p) => p.tipo === 'tempo').length, 0);
  });

  it('a SQLite guarda o episódio e lê-o outra vez após reabrir', () => {
    const db = new DatabaseSync(':memory:');
    garantirTabelaTempo(db);
    const primeiro = ciclo(RAJADA, estado(), AGORA);
    gravarEstadoTempo(db, primeiro.estado.tempo as EstadoTempoEvento);
    const lido = lerEstadoTempo(db);
    assert.ok(lido);
    assert.equal(lido!.publicacaoId, 'pub-tempo-1');
    assert.equal(lido!.nivelMax, 'red');
    assert.ok(lido!.chaves.includes('ipma:LSB:red'));
    const outra = new DatabaseSync(':memory:');
    garantirTabelaTempo(outra);
    gravarEstadoTempo(outra, lido!);
    const outraVez = lerEstadoTempo(outra);
    const depois = ciclo(RAJADA, estado({ tempo: outraVez, publicacaoTempoId: outraVez!.publicacaoId }), AGORA + 120_000);
    assert.equal(postsNovos(depois.propostas).length, 0);
  });

  it('ids antigos com timestamp do IPMA não voltam a publicar o mesmo episódio', () => {
    const ja = new Set(RAJADA.map((c) => c.id));
    const tempo = reconstruirTempoDePublicados(ja, AGORA - 30 * 60_000, 'pub-antiga', AGORA);
    const r = ciclo(RAJADA, estado({ jaPublicados: ja, tempo, publicacaoTempoId: 'pub-antiga', ultimoTempoMs: AGORA - 30 * 60_000 }), AGORA);
    assert.equal(postsNovos(r.propostas).length, 0);
  });

  it('distritos que chegam em ciclos seguintes actualizam o post e não criam uma rajada', () => {
    const primeiros = RAJADA.slice(0, 2);
    const a = ciclo(primeiros, estado(), AGORA);
    assert.equal(a.novos.length, 1);
    const b = ciclo(RAJADA, a.estado, AGORA + 5 * 60_000);
    assert.equal(postsNovos(b.propostas).length, 0);
    assert.equal(b.atualizacoes.length, 1);
    assert.equal(b.atualizacoes[0].atualizarPublicacaoId, 'pub-tempo-1');
    assert.match(b.atualizacoes[0].post.texto, /Porto/);
    const c = ciclo(RAJADA, b.estado, AGORA + 10 * 60_000);
    assert.equal(postsNovos(c.propostas).length, 0);
    assert.equal(c.propostas.filter((p) => p.tipo === 'tempo').length, 0);
  });

  it('agravamento de laranja para vermelho actualiza o post existente', () => {
    const laranja = [ipma('LSB', 'Lisboa', 'orange', ['Precipitação'], '2026-12-18T07:00:00')];
    const a = ciclo(laranja, estado(), AGORA);
    assert.equal(a.novos.length, 1);
    assert.match(a.novos[0].post.titulo, /laranja/i);
    const vermelho = [ipma('LSB', 'Lisboa', 'red', ['Precipitação'], '2026-12-18T12:00:00')];
    const b = ciclo(vermelho, a.estado, AGORA + 2 * 3600_000);
    assert.equal(postsNovos(b.propostas).length, 0);
    assert.equal(b.atualizacoes.length, 1);
    assert.match(b.atualizacoes[0].post.titulo, /Atualização/);
    assert.match(b.atualizacoes[0].post.texto, /vermelho/);
  });

  it('aviso vermelho novo num distrito grande actualiza o post, sem segundo post', () => {
    const a = ciclo([ipma('LSB', 'Lisboa', 'red', ['Vento'], '2026-12-18T07:00:00')], estado(), AGORA);
    const b = ciclo([
      ipma('LSB', 'Lisboa', 'red', ['Vento'], '2026-12-18T07:00:00'),
      ipma('PTO', 'Porto', 'red', ['Vento'], '2026-12-18T11:00:00'),
    ], a.estado, AGORA + 90 * 60_000);
    assert.equal(postsNovos(b.propostas).length, 0);
    assert.equal(b.atualizacoes.length, 1);
    assert.match(b.atualizacoes[0].post.texto, /Porto/);
  });

  it('sem post activo, um agravamento material espera o cooldown e depois sai um único update', () => {
    const laranja = [ipma('LSB', 'Lisboa', 'orange', ['Precipitação'], '2026-12-18T07:00:00')];
    const a = ciclo(laranja, estado(), AGORA);
    const semPost: EstadoAvisos = {
      ...a.estado,
      tempo: { ...(a.estado.tempo as EstadoTempoEvento), publicacaoId: null },
      publicacaoTempoId: null,
    };
    const cedo = ciclo([ipma('LSB', 'Lisboa', 'red', ['Precipitação'], '2026-12-18T09:00:00')], semPost, AGORA + 30 * 60_000);
    assert.equal(cedo.propostas.filter((p) => p.tipo === 'tempo').length, 0);

    const tarde = ciclo([ipma('LSB', 'Lisboa', 'red', ['Precipitação'], '2026-12-18T13:00:00')], semPost, AGORA + 3 * 3600_000 + 60_000);
    assert.equal(postsNovos(tarde.propostas).length, 1);
    assert.match(tarde.novos[0].post.titulo, /Atualização|vermelho/i);
  });
});

describe('texto consolidado dos avisos IPMA', () => {
  it('escreve em português de Portugal, com o nível mais grave à cabeça', () => {
    const post = postAvisosTempo({
      vermelhos: ['Lisboa', 'Setúbal'],
      laranjas: ['Faro'],
      tipos: ['Precipitação', 'Vento'],
    });
    assert.match(post.titulo, /Avisos do IPMA/);
    assert.match(post.texto, /aviso vermelho/);
    assert.match(post.texto, /aviso laranja/);
    assert.match(post.texto, /Confirma a tua linha na PAROU/);
    assert.equal(post.imagem, '/avisos/tempo.jpg');
  });
});
