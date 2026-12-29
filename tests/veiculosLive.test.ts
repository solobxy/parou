import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emPortugal, posicaoFresca, semPrefixoTml, tintaSobre } from '../src/server/posicaoValida.ts';
import { veiculoDeTml, linhaTml } from '../src/server/tmlPosicoesMapa.ts';
import { veiculosDeSmtuc } from '../src/server/smtucTempoReal.ts';
import { veiculoEleven, FONTES_ELEVEN, linhaEleven } from '../src/server/elevenTempoReal.ts';
import { juntarVeiculos } from '../src/server/juntarVeiculos.ts';
import { operadorDoVeiculo, paraVeiculoLeve, lerLinhas } from '../src/server/veiculos.ts';
import { numeroComboioCp, codigoEstacaoCp, atrasoCpMinutos } from '../src/server/cpAtrasos.ts';
import { chaveDaPartida } from '../src/utils/chaveLinha.ts';
import { corDaLinha } from '../src/data/coresOperadores.ts';
import { etaParaPartida, prefixoViagemHf } from '../src/server/tmlEtaFunchal.ts';
import { estadoFontesLive, marcarFonteErro, marcarFonteOk, limparEstadoFontesLive } from '../src/server/estadoFonteLive.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const agora = 1_800_000_000;

describe('posições em direto extra', () => {
  it('rejeita coordenadas fora de Portugal e posições velhas', () => {
    assert.equal(emPortugal(38.72, -9.14), true);
    assert.equal(emPortugal(32.65, -16.91), true);
    assert.equal(emPortugal(37.74, -25.67), true);
    assert.equal(emPortugal(48.85, 2.35), false);
    assert.equal(emPortugal(0, 0), false);
    assert.equal(posicaoFresca(agora - 30, agora), true);
    assert.equal(posicaoFresca(agora - 400, agora), false);
  });

  it('lê Metro de Lisboa da TML com a linha curta e ignora CM/UNIR/Carris', () => {
    const metro = veiculoDeTml({
      agency_id: 'IA2N9', vehicle_id: '[IA2N9]2D', route_short_name: 'Vm',
      latitude: 38.73677, longitude: -9.136897, created_at: (agora - 20) * 1000, trip_id: '[0GBWR][IA2N9]VER_D_1_6.D042',
    }, agora);
    assert.ok(metro);
    assert.equal(metro!.operator, 'Metro de Lisboa');
    assert.equal(metro!.line_id, 'Vm');
    assert.equal(metro!.id, 'ml:2D');
    assert.equal(veiculoDeTml({
      agency_id: 'LA77N', vehicle_id: '[LA77N]1', route_short_name: '1529',
      latitude: 38.73, longitude: -9.14, created_at: agora * 1000,
    }, agora), null);
    assert.equal(veiculoDeTml({
      agency_id: 'IA2N9', vehicle_id: 'x', route_short_name: 'Az',
      latitude: 38.73, longitude: -9.14, created_at: (agora - 500) * 1000,
    }, agora), null);
    assert.equal(linhaTml({ route_short_name: 'Fertagus' }, 'fertagus'), 'Fertagus');
    assert.equal(semPrefixoTml('[HF16N]4010'), '4010');
  });

  it('SMTUC mostra a linha e não cola trip_id ao horário', () => {
    const lista = veiculosDeSmtuc({
      data: [{
        vehicleId: '426', routeId: '17', tripId: 'nao-casa',
        observedAt: new Date((agora - 10) * 1000).toISOString(),
        locations: [{ lat: 40.21, lon: -8.43 }],
        details: { bearing: 10, speedMetresPerSecond: 5 },
      }],
    }, agora);
    assert.equal(lista.length, 1);
    assert.equal(lista[0].line_id, '17');
    assert.equal(lista[0].trip_id, undefined);
    assert.equal(lista[0].operator, 'SMTUC');
  });

  it('AzoresBus e MobiCaB entram mesmo quando o detalhe marca a linha inativa', () => {
    const azb = veiculoEleven(FONTES_ELEVEN[0], {
      id: '11011256', position: { lat: 37.744, lon: -25.648 }, speed: 0,
    }, { route: { nameShort: 'N04', isActive: false } }, agora);
    assert.ok(azb);
    assert.equal(azb!.line_id, 'N04');
    assert.equal(azb!.operator, 'AzoresBus');
    const mcb = veiculoEleven(FONTES_ELEVEN[1], {
      id: '11010189', position: { lat: 39.818, lon: -7.486 },
    }, { route: { nameShort: '2', isActive: false } }, agora);
    assert.ok(mcb);
    assert.equal(mcb!.line_id, '2');
    assert.equal(linhaEleven({ route: { nameShort: 'N02' } }), 'N02');
    assert.equal(veiculoEleven(FONTES_ELEVEN[0], {
      id: '1', position: { lat: 38.72, lon: -9.14 },
    }, { route: { nameShort: 'N04' } }, agora), null);
  });

  it('não duplica o mesmo veículo e o mapa reconhece os operadores novos', () => {
    const a = { id: 'ml:1', line_id: 'Az', operator: 'Metro de Lisboa', lat: 38.72, lon: -9.14, timestamp: agora };
    const juntos = juntarVeiculos([[a], [{ ...a, id: 'ml:1' }]]);
    assert.equal(juntos.length, 1);
    assert.equal(operadorDoVeiculo({ operator: 'Metro de Lisboa' }), 'ml');
    assert.equal(operadorDoVeiculo({ operator: 'Horários do Funchal' }), 'hf');
    assert.equal(operadorDoVeiculo({ operator: 'Carris Metropolitana' }), 'cm');
    const leve = paraVeiculoLeve(a);
    assert.equal(leve?.op, 'ml');
    assert.equal(leve?.cor, corDaLinha({ feedId: 'metro_lisboa', operatorName: 'Metro de Lisboa', lineCode: 'Az' }));
    assert.ok(lerLinhas('ml:VM,fertagus:FERTAGUS,smtuc:17').has('ml:VM'));
    assert.equal(chaveDaPartida({ routeId: 'metro_lisboa:D', lineCode: 'Vm' }), 'ml:VM');
    assert.equal(tintaSobre('#EAB308'), '#111111');
    assert.equal(tintaSobre('#005AA9'), '#FFFFFF');
  });

  it('casa o atraso CP pelo número do comboio, sem inventar posição', () => {
    assert.equal(codigoEstacaoCp('cp:94_31039'), '94-31039');
    assert.equal(numeroComboioCp('cp:4440_20261225'), '4440');
    assert.equal(atrasoCpMinutos([{ trainNumber: 4440, delay: 2, departureTime: '00:04' }], 'cp:4440_20261225', '00:04'), 2);
    assert.equal(atrasoCpMinutos([{ trainNumber: 4440, departureTime: '00:04' }], 'cp:4440_20261225', '00:04'), null);
    assert.equal(atrasoCpMinutos([{ trainNumber: 1, delay: 3, departureTime: '10:00' }], 'cp:4440_20261225', '00:04'), null);
  });

  it('casa a viagem do Funchal sem o sufixo de calendário e só com uma ETA', () => {
    assert.equal(prefixoViagemHf('[RYZ6S][REUCE]019_0_1_2400_2429_0_UNE_046'), '019_0_1_2400_2429_0');
    assert.equal(prefixoViagemHf('horarios_funchal:019_0_1_2400_2429_0_UNE_044'), '019_0_1_2400_2429_0');
    const etas = [{ trip: '019_0_1_2400_2429_0', stop: '00010', stopName: 'Hotel Savoy (00010)', etaEpoch: agora + 120 }];
    const eta = etaParaPartida(etas, { trip_id: 'horarios_funchal:019_0_1_2400_2429_0_UNE_044', stop_id: 'horarios_funchal:00010' }, 'Hotel Savoy  D (10)', ['horarios_funchal:00010']);
    assert.equal(eta?.etaEpoch, agora + 120);
    assert.equal(etaParaPartida(etas, { trip_id: 'horarios_funchal:008_0_1_2400_2429_0_UNE_044', stop_id: 'horarios_funchal:00010' }, 'Hotel Savoy', ['horarios_funchal:00010']), null);
  });

  it('cada fonte em direto guarda sucesso, erro e contagem', () => {
    limparEstadoFontesLive();
    marcarFonteOk('azb', 4);
    marcarFonteErro('smtuc', new Error('fetch failed'));
    const fontes = estadoFontesLive();
    assert.equal(fontes.find((f) => f.id === 'azb')?.veiculos, 4);
    assert.match(fontes.find((f) => f.id === 'smtuc')?.ultimo_erro || '', /fetch failed/);
    limparEstadoFontesLive();
  });

  it('a sentinela verifica cada fonte nova', () => {
    const s = readFileSync(resolve(import.meta.dirname, '../scripts/sentinela.mjs'), 'utf8');
    for (const id of ['metro_lisboa', 'mobicascais', 'fertagus', 'transtejo', 'horarios_funchal', 'cam', 'siga', 'smtuc', 'azoresbus', 'mobicab', 'live.cp.sem_posicoes_inventadas', '15 min']) {
      assert.match(s, new RegExp(id.replace('.', '\\.')));
    }
  });
});
