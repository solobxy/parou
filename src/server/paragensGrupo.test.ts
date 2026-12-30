import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { codigosUnirDoGrupo, paragensStcpDoGrupo, pedeTempoReal } from './paragensGrupo';
import { aindaNaOrigem, soHorario } from './stcpFantasmas';
import { eIos, browserIos } from '../utils/dispositivoIos';
import { parseDepartureTime } from '../utils/transitFormatter';
import { pdfDoComprovativo } from './pdfComprovativo';
import type { Comprovativo } from './comprovativoAtraso';
import { estadoFrescura, mostraPrevisto, minutosAtePartida } from '../utils/frescura';
import { instanteDe } from '../components/AvisoPartida';
import { readFileSync } from 'node:fs';
import { folhaDesmontaJa, folhaDeveFechar, velocidadeDoArrasto } from '../utils/folhaGesto';
import { empilharJanela, janelaNoTopo } from '../components/Folha';

describe('paragens agrupadas', () => {
  it('inclui todas as paragens STCP do grupo, sem cortar a 3', () => {
    const ids = ['stcp:A1', 'stcp:A2', 'cm:9', 'stcp:A3', 'stcp:A4', 'stcp:A5', 'stcp:A1'];
    assert.deepEqual(paragensStcpDoGrupo(ids), ['stcp:A1', 'stcp:A2', 'stcp:A3', 'stcp:A4', 'stcp:A5']);
  });

  it('inclui todos os códigos UNIR do grupo, sem cortar a 2', () => {
    const ids = ['unir:vng:1', 'unir:vng:2', 'stcp:X', 'unir:gon:3', 'unir:vng:1'];
    assert.deepEqual(codigosUnirDoGrupo(ids), ['vng:1', 'vng:2', 'gon:3']);
  });

  it('só pede tempo real a STCP, CM e TUB', () => {
    assert.equal(pedeTempoReal({ member_stop_ids: ['stcp:AAL2', 'stcp:1AL2'] }), true);
    assert.equal(pedeTempoReal({ member_stop_ids: ['cm:123'] }), true);
    assert.equal(pedeTempoReal({ member_stop_ids: ['cp:94_2006'], feed_ids: ['cp'] }), false);
    assert.equal(pedeTempoReal({ member_stop_ids: ['unir:prt:3'], feed_ids: ['unir'] }), true); // desde 30/12/2026 (previsões da TMP)
    assert.equal(pedeTempoReal({ member_stop_ids: ['metro_porto:5766'] }), false);
  });
});

describe('atraso na origem', () => {
  it('reconhece a viagem atrasada ainda na origem', () => {
    const agora = 1_000_000;
    assert.equal(aindaNaOrigem({ estEpoch: agora + 30, atrasoS: 12 * 60, agora, naOrigem: true }), true);
  });

  it('não marca atraso pequeno nem paragem a meio da linha', () => {
    const agora = 1_000_000;
    assert.equal(aindaNaOrigem({ estEpoch: agora + 30, atrasoS: 4 * 60, agora, naOrigem: true }), false);
    assert.equal(aindaNaOrigem({ estEpoch: agora + 30, atrasoS: 12 * 60, agora, naOrigem: false }), false);
  });

  it('mostra o horário marcado, não «a chegar», quando ainda não saiu', () => {
    const parsed = parseDepartureTime({
      isRealtime: true,
      aindaNaOrigem: true,
      scheduledTime: '18:26',
      delaySeconds: 12 * 60,
      countdown_minutes: 0,
    });
    assert.equal(parsed.bigText, '18:26');
    assert.equal(parsed.delayMinutes, 12);
  });
});

describe('só horário STCP', () => {
  it('não trata como tempo real uma hora certa sem atraso', () => {
    assert.equal(soHorario({ delay_minutes: 0, estimated_arrival_time: '2026-12-21T05:00:00+00:00' }), true);
    assert.equal(soHorario({ delay_minutes: 4, estimated_arrival_time: '2026-12-21T05:00:00+00:00' }), false);
  });
});

describe('iOS em todos os browsers', () => {
  it('apanha Chrome, Firefox e Edge no iPhone', () => {
    assert.equal(eIos('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) CriOS/120.0.0.0'), true);
    assert.equal(eIos('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) FxiOS/120.0'), true);
    assert.equal(eIos('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) EdgiOS/120.0'), true);
    assert.equal(browserIos('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/120.0'), 'chrome');
    assert.equal(browserIos('Mozilla/5.0 FxiOS/120.0'), 'firefox');
    assert.equal(browserIos('Mozilla/5.0 EdgiOS/120.0'), 'edge');
    assert.equal(browserIos('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'), 'safari');
  });

  it('apanha iPadOS que se apresenta como Macintosh e ignora Android', () => {
    assert.equal(eIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), true);
    assert.equal(eIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), false);
    assert.equal(eIos('Mozilla/5.0 (Linux; Android 14) Chrome/120.0.0.0', 5), false);
  });
});

describe('PDF do comprovativo', () => {
  it('gera um PDF com o código e o texto do atraso', () => {
    const exemplo: Comprovativo = {
      id: 'abcd1234efgh',
      fonte: 'cm',
      operador: 'Carris Metropolitana',
      linha: '3703',
      destino: 'Lisboa',
      paragem: 'Almada',
      previsto: 1_700_000_000,
      prova: { estado: 'passou', passa: 1_700_000_600, atraso_s: 600 },
      criado: 1_700_000_700_000,
    };
    const pdf = pdfDoComprovativo(exemplo);
    const txt = pdf.toString('latin1');
    assert.equal(txt.startsWith('%PDF-1.4'), true);
    assert.equal(txt.includes('%%EOF'), true);
    assert.equal(txt.includes('abcd1234efgh'), true);
    assert.equal(txt.includes('Comprovativo'), true);
  });
});

describe('em direto, previsto e frescura', () => {
  it('marca previsto só quando não há tempo real nem greve sem serviço', () => {
    assert.equal(mostraPrevisto(false), true);
    assert.equal(mostraPrevisto(true), false);
    assert.equal(mostraPrevisto(false, 'sem-servico'), false);
  });

  it('diz atualizado agora, há Xs, ou sem atualização há mais de 2 min', () => {
    const agora = 1_000_000;
    assert.equal(estadoFrescura(agora - 2000, agora).texto, 'Atualizado agora');
    assert.equal(estadoFrescura(agora - 25_000, agora).texto, 'há {n} s');
    assert.equal(estadoFrescura(agora - 25_000, agora).segundos, 25);
    assert.equal(estadoFrescura(agora - 121_000, agora).stale, true);
    assert.equal(estadoFrescura(agora - 121_000, agora).texto, 'Sem atualização há >2 min');
  });

  it('só oferece o sino quando faltam mais de 5 min', () => {
    assert.equal(minutosAtePartida({ countdown_minutes: 6 }), 6);
    assert.equal((minutosAtePartida({ etaMinutes: 4 }) ?? 0) > 5, false);
  });
});

describe('hora do aviso de partida', () => {
  it('converte HH:MM no instante de hoje', () => {
    const agora = new Date('2026-12-21T10:00:00').getTime();
    const ms = instanteDe('10:20', agora);
    assert.equal(ms != null && new Date(ms).getHours() === 10 && new Date(ms).getMinutes() === 20, true);
  });
});

describe('folha, direto e janelas', () => {
  it('desmonta a folha já quando o movimento está reduzido', () => {
    assert.equal(folhaDesmontaJa(true), true);
    assert.equal(folhaDesmontaJa(false), false);
  });

  it('só fecha a folha com um puxão claro', () => {
    assert.equal(folhaDeveFechar(20, 1), false);
    assert.equal(folhaDeveFechar(30, 0.2), false);
    assert.equal(folhaDeveFechar(30, 0.6), true);
    assert.equal(folhaDeveFechar(97, 0), true);
    assert.equal(velocidadeDoArrasto(50, 100), 0.5);
  });

  it('Esc fica na janela de cima', () => {
    const baixo = {};
    const cima = {};
    const sairBaixo = empilharJanela(baixo);
    const sairCima = empilharJanela(cima);
    assert.equal(janelaNoTopo(cima), true);
    assert.equal(janelaNoTopo(baixo), false);
    sairCima();
    assert.equal(janelaNoTopo(baixo), true);
    sairBaixo();
  });

  it('a etiqueta Em direto é uma pílula verde sem ponto e as janelas já não usam a animação antiga', () => {
    const estado = readFileSync(new URL('../components/EstadoPartida.tsx', import.meta.url), 'utf8');
    assert.match(estado, /d6-live/);
    assert.doesNotMatch(estado, /parou-live-dot/);
    assert.doesNotMatch(estado, /bg-\[#14693A\]/);
    const cartao = readFileSync(new URL('../components/LineCard.tsx', import.meta.url), 'utf8');
    assert.match(cartao, /EstadoPartida/);
    assert.doesNotMatch(cartao, /<Radio/);
    const perto = readFileSync(new URL('../components/PertoView.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(perto, /parsed\.isRealtime && \(\s*<Radio/);
    const toast = readFileSync(new URL('../components/NotificationToast.tsx', import.meta.url), 'utf8');
    assert.match(toast, /ponto-entra/);
    assert.match(toast, /w-11 h-11 shrink-0/);
    const login = readFileSync(new URL('../components/LoginModal.tsx', import.meta.url), 'utf8');
    assert.match(login, /empilharJanela/);
    assert.match(login, /min-h-\[44px\]/);
    const folha = readFileSync(new URL('../components/Folha.tsx', import.meta.url), 'utf8');
    assert.match(folha, /folha-sai/);
    assert.match(folha, /createPortal/);
    assert.match(folha, /useVoltarFecha\(aberta, onFechar\)/);
  });
});
