import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-dia-'));
process.env.PAROU_DATA_DIR = dir;

test('um feriado sem serviço fica sem viagens; só fora das datas publicadas se usa outro dia', async () => {
  const { getDatabase, getActiveServiceIds, _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase');
  const db = getDatabase();
  const cal = db.prepare('INSERT INTO calendar (feed_id, service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  // Leiria a 25/12/2026: a rede não anda no Natal nem no Ano Novo (exceções do operador)
  cal.run('leiria', 'util', 1, 1, 1, 1, 1, 0, 0, '20261201', '20270131');
  const exc = db.prepare('INSERT INTO calendar_dates (feed_id, service_id, date, exception_type) VALUES (?,?,?,?)');
  exc.run('leiria', 'util', '20261225', 2);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('l1','leiria','r','util')").run();
  // Barcelos só com datas soltas
  for (const d of ['20261230', '20261231', '20270104']) exc.run('barcelos', 'u', d, 1);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('b1','barcelos','r','u')").run();

  assert.deepEqual([...getActiveServiceIds('leiria', '20261225', 'friday')], [], 'Natal sem serviço');
  assert.deepEqual([...getActiveServiceIds('leiria', '20261224', 'thursday')], ['util']);
  assert.deepEqual([...getActiveServiceIds('barcelos', '20270101', 'friday')], [], '1 de janeiro sem serviço');
  assert.deepEqual([...getActiveServiceIds('leiria', '20270203', 'wednesday')], ['util'], 'calendário acabado: usa o último dia igual');
  assert.deepEqual([...getActiveServiceIds('barcelos', '20270106', 'wednesday')], ['u'], 'datas acabadas: usa o último dia útil');
  // Ponte de Lima a 31/12/2026: parada por aviso da Transdev, com viagens só a partir de 4/1: não se mostra nada antes
  exc.run('ponte_de_lima', 'aulas', '20270104', 1);
  exc.run('ponte_de_lima', 'aulas', '20270211', 1);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('pl1','ponte_de_lima','r','aulas')").run();
  assert.deepEqual([...getActiveServiceIds('ponte_de_lima', '20261231', 'thursday')], [], 'antes do primeiro dia publicado não se adivinha');
  // o mesmo aviso como o construtor o grava: o serviço fica publicado mas oco, e as viagens passam para um «~fest» retirado nesse dia
  for (const d of ['20261230', '20261231', '20270104']) exc.run('transdev_pl', 's1', d, 1);
  for (const d of ['20261230', '20270104']) exc.run('transdev_pl', 's1~fest0', d, 1);
  exc.run('transdev_pl', 's1~fest0', '20261231', 2);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('tp1','transdev_pl','r','s1~fest0')").run();
  assert.deepEqual([...getActiveServiceIds('transdev_pl', '20261231', 'thursday')], [], 'dia retirado por aviso do operador fica sem autocarros');
  assert.deepEqual([...getActiveServiceIds('transdev_pl', '20270104', 'monday')], ['s1~fest0']);
  // Carris Metropolitana: depois da janela completa há domingos com um só serviço solto; serve de modelo o último domingo inteiro
  exc.run('cm_teste', 'domingo', '20270103', 1);
  for (const d of ['20270110', '20270117']) exc.run('cm_teste', 'solto', d, 1);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('cd1','cm_teste','r','domingo'),('cd2','cm_teste','r','domingo'),('cd3','cm_teste','r','domingo'),('cs1','cm_teste','r','solto')").run();
  assert.deepEqual([...getActiveServiceIds('cm_teste', '20270124', 'sunday')], ['domingo'], 'domingo inteiro e não o serviço solto');
  // Portalegre só tem o horário de Natal (até 3/1): a partir de 4/1 volta o normal, que é outro, por isso não se adivinha
  for (const d of ['20261230', '20270102']) exc.run('smat_portalegre', 'natal', d, 1);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('p1','smat_portalegre','r','natal')").run();
  assert.deepEqual([...getActiveServiceIds('smat_portalegre', '20261230', 'wednesday')], ['natal']);
  assert.deepEqual([...getActiveServiceIds('smat_portalegre', '20270104', 'monday')], [], 'horário de Natal acabado: não se usa em janeiro');
  // Feriado fora das datas publicadas: horário de domingo (ou nada), nunca o de dia útil; e um feriado publicado não serve de modelo a um dia útil
  for (const [s, d] of [['semana', '20261230'], ['semana', '20261231'], ['domingo', '20261227'], ['domingo', '20270101']]) exc.run('guarda', s, d, 1);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('g1','guarda','r','semana'),('g2','guarda','r','domingo')").run();
  assert.deepEqual([...getActiveServiceIds('guarda', '20270326', 'friday')], ['domingo'], 'Sexta-feira Santa: horário de domingo');
  assert.deepEqual([...getActiveServiceIds('guarda', '20270104', 'monday')], ['semana'], 'segunda-feira: não herda o 1 de janeiro');
  assert.deepEqual([...getActiveServiceIds('barcelos', '20270326', 'friday')], [], 'rede sem domingos: feriado sem viagens');
  _fecharDbParaTeste();
});

test('serviço publicado sem viagens não esvazia um dia útil; feriado e dia sem serviço ficam vazios; o fallback salta datas ocas', async () => {
  const { getDatabase, getActiveServiceIds, _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase');
  const db = getDatabase();
  const exc = db.prepare('INSERT INTO calendar_dates (feed_id, service_id, date, exception_type) VALUES (?,?,?,?)');
  // STCP: férias até 11, escola a partir de 12 mas o serviço escolar não tem viagens; sábado 16 tem viagens
  exc.run('stcp', 'ferias', '20270111', 1);
  exc.run('stcp', 'escolar', '20270111', 1);
  for (const d of ['20270112', '20270113', '20270114', '20270115', '20270118', '20270122']) exc.run('stcp', 'escolar', d, 1);
  exc.run('stcp', 'sabado', '20270116', 1);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('f1','stcp','r','ferias')").run();
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('s1','stcp','r','sabado')").run();

  assert.deepEqual([...getActiveServiceIds('stcp', '20270111', 'monday')], ['ferias'], 'dia com viagens fica igual');
  assert.deepEqual([...getActiveServiceIds('stcp', '20270112', 'tuesday')], ['ferias'], 'terça oca usa o último dia útil com viagens');
  assert.deepEqual([...getActiveServiceIds('stcp', '20270116', 'saturday')], ['sabado'], 'sábado com viagens não muda');
  assert.deepEqual([...getActiveServiceIds('stcp', '20270125', 'monday')], ['ferias'], 'depois do fim salta a sexta oca');
  // Elétricos do Porto: entram no mesmo feed com calendário próprio e não podem tapar os dias que os autocarros têm vazios
  for (const d of ['20270111', '20270112', '20270116', '20270125', '20270201']) exc.run('stcp', 'ELETRICO_18_TODOANO', d, 1);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('e18','stcp','r18','ELETRICO_18_TODOANO')").run();
  assert.deepEqual([...getActiveServiceIds('stcp', '20270111', 'monday')].sort(), ['ELETRICO_18_TODOANO', 'ferias']);
  assert.deepEqual([...getActiveServiceIds('stcp', '20270112', 'tuesday')].sort(), ['ELETRICO_18_TODOANO', 'ferias'], 'terça oca: autocarros do último dia útil e os elétricos');
  assert.deepEqual([...getActiveServiceIds('stcp', '20270125', 'monday')].sort(), ['ELETRICO_18_TODOANO', 'ferias'], 'depois do fim do calendário dos autocarros');
  assert.deepEqual([...getActiveServiceIds('stcp', '20270113', 'wednesday')], ['ferias'], 'num dia sem elétricos só há autocarros');

  // TUBA a 1 de janeiro: serviço oco no feriado, sem inventar o domingo anterior
  exc.run('tuba', 'dom', '20261227', 1);
  exc.run('tuba', 'oco', '20270101', 1);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('d1','tuba','r','dom')").run();
  assert.deepEqual([...getActiveServiceIds('tuba', '20270101', 'friday')], [], 'feriado oco continua sem serviço');

  // Leiria no Natal: o serviço é retirado, não é um serviço oco
  const cal = db.prepare('INSERT INTO calendar (feed_id, service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  cal.run('leiria2', 'util', 1, 1, 1, 1, 1, 0, 0, '20261201', '20270131');
  exc.run('leiria2', 'util', '20261225', 2);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('l2','leiria2','r','util')").run();
  assert.deepEqual([...getActiveServiceIds('leiria2', '20261225', 'friday')], [], 'Natal sem serviço');
  _fecharDbParaTeste();
});

test('CM área YA15B sem dia útil usa o weekday seguinte; feriado e dia retirado ficam vazios', async () => {
  const { getDatabase, getActiveServiceIds, _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase');
  const db = getDatabase();
  const exc = db.prepare('INSERT INTO calendar_dates (feed_id, service_id, date, exception_type) VALUES (?,?,?,?)');
  const trip = db.prepare('INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES (?,?,?,?)');
  // outra área da CM circula a 29; YA15B só tem ESC_DU a 4 e 5 de janeiro; FER_DU existe mas sem viagens
  exc.run('cmh', '[0YAF4][LA77N]4', '20261229', 1);
  trip.run('cm-a', 'cmh', 'r1', '[0YAF4][LA77N]4');
  exc.run('cmh', '[NQL9S][YA15B]ESC_DU', '20270104', 1);
  exc.run('cmh', '[NQL9S][YA15B]ESC_DU', '20270105', 1);
  trip.run('cm-y', 'cmh', 'r2', '[NQL9S][YA15B]ESC_DU');
  exc.run('cmh', '[NQL9S][YA15B]FER_DU', '20270208', 1);
  const ativos = getActiveServiceIds('cmh', '20261229', 'tuesday');
  assert.ok(ativos.has('[0YAF4][LA77N]4'), 'a outra área continua');
  assert.equal(ativos.has('[NQL9S][YA15B]ESC_DU'), false, 'nas férias de Natal não se copia o dia útil escolar');
  assert.deepEqual([...getActiveServiceIds('cmh', '20270101', 'friday')].filter((s) => s.includes('YA15B')), [], 'Ano Novo YA15B vazio');
  exc.run('cmh', '[NQL9S][YA15B]ESC_DU', '20261230', 2);
  assert.equal(getActiveServiceIds('cmh', '20261230', 'wednesday').has('[NQL9S][YA15B]ESC_DU'), false, 'dia retirado pelo operador');
  _fecharDbParaTeste();
});

test('CM YA15B nas férias usa FER_DU com viagens e não mexe num dia que já tem serviço', async () => {
  const { getDatabase, getActiveServiceIds, _fecharDbParaTeste, periodoEscolarYmd, clearAllCaches } = await import('../src/server/db/gtfsDatabase');
  assert.equal(periodoEscolarYmd('20261228'), 'ferias');
  assert.equal(periodoEscolarYmd('20270104'), 'aulas');
  assert.equal(periodoEscolarYmd('20270209'), 'ferias');
  const db = getDatabase();
  const exc = db.prepare('INSERT OR IGNORE INTO calendar_dates (feed_id, service_id, date, exception_type) VALUES (?,?,?,?)');
  const trip = db.prepare('INSERT OR IGNORE INTO trips (trip_id, feed_id, route_id, service_id) VALUES (?,?,?,?)');
  exc.run('cmh', '[0YAF4][LA77N]4', '20261228', 1);
  trip.run('cm-a2', 'cmh', 'r1', '[0YAF4][LA77N]4');
  trip.run('cm-fer', 'cmh', 'r2', '[S3LWY][YA15B]FER_DU');
  trip.run('cm-esc', 'cmh', 'r2', '[NQL9S][YA15B]ESC_DU');
  exc.run('cmh', '[NQL9S][YA15B]ESC_DU', '20270104', 1);
  clearAllCaches();
  const ativos = getActiveServiceIds('cmh', '20261228', 'monday');
  assert.ok(ativos.has('[S3LWY][YA15B]FER_DU'), 'férias: FER_DU');
  assert.equal(ativos.has('[NQL9S][YA15B]ESC_DU'), false, 'férias: não ESC_DU');
  // dia em que o feed oficial já tem viagens YA15B: fica o que o calendário diz
  exc.run('cmh2', '[S3LWY][YA15B]FER_DU', '20261228', 1);
  trip.run('cm-fer2', 'cmh2', 'r2', '[S3LWY][YA15B]FER_DU');
  trip.run('cm-esc2', 'cmh2', 'r2', '[NQL9S][YA15B]ESC_DU');
  exc.run('cmh2', '[0YAF4][LA77N]4', '20261228', 1);
  trip.run('cm-a3', 'cmh2', 'r1', '[0YAF4][LA77N]4');
  clearAllCaches();
  const ja = getActiveServiceIds('cmh2', '20261228', 'monday');
  assert.ok(ja.has('[S3LWY][YA15B]FER_DU'));
  assert.equal(ja.has('[NQL9S][YA15B]ESC_DU'), false, 'não acrescenta ESC por cima do FER oficial');
  _fecharDbParaTeste();
});
