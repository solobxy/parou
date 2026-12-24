// Pesquisa de moradas numa base pequena com a mesma forma da verdadeira (parou-dados/moradas/construir.py).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-moradas-'));
process.env.PAROU_MORADAS_DB = path.join(pasta, 'moradas.db');
const { procurarMoradas, lerMorada, canon, _teste } = await import('../src/server/moradas.ts');

type Linha = [nome: string, zona: string, freguesia: string, concelho: string, lugar: string, lat: number, lon: number, cp: string, portas: number[], extra?: string];
const RUAS: Linha[] = [
  ['Rua das Cangostas', 'São Pedro da Cova', 'Fânzeres e São Pedro da Cova', 'Gondomar', '', 41.1423, -8.4960, '4510-222', [29, 257, 323]],
  ['Rua das Cangostas', 'Braga', 'Merelim', 'Braga', '', 41.5700, -8.4500, '4700-151', [2, 8]],
  ['Rua da Igreja', 'São Pedro da Cova', 'Fânzeres e São Pedro da Cova', 'Gondomar', '', 41.1560, -8.5030, '4510-283', [5, 12]],
  ['Rua da Igreja', 'Barcelos', 'Vila Boa', 'Barcelos', 'Vila Boa', 41.5400, -8.6300, '4750-781', [3]],
  ['Rua da Igreja', 'Barcelos', 'Arcozelo', 'Barcelos', 'Arcozelo', 41.5500, -8.6100, '4750-166', [3]],
  ['Rua 25 de Abril', 'Rio Tinto', 'Rio Tinto', 'Gondomar', '', 41.1800, -8.5600, '4435-100', [25, 40]],
  ['Rua de Cinco de Outubro', 'Porto', 'Cedofeita', 'Porto', '', 41.1600, -8.6300, '4100-172', [5, 100], '5'],
  ['Rua 5 de Outubro', 'Porto de Mós', 'Porto de Mós', 'Porto de Mós', '', 39.6000, -8.8200, '2480-326', [5], 'cinco'],
  ['Avenida da Liberdade', 'Lisboa', 'Santo António', 'Lisboa', '', 38.7200, -9.1460, '1250-143', [1, 245]],
  ['Rua Doutor João Baptista', 'Funchal', 'Sé', 'Funchal', '', 32.6500, -16.9100, '9000-040', [7]],
  ['Rua A', 'Guimarães', 'Creixomil', 'Guimarães', '', 41.4400, -8.3100, '4810-217', [418]],
  ['Travessa da Calçada', 'Horta', 'Angústias', 'Horta', '', 38.5300, -28.6300, '9900-010', [1]],
];
const fichas = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(canon);

before(() => {
  const db = new DatabaseSync(process.env.PAROU_MORADAS_DB as string);
  db.exec(`CREATE TABLE ruas (id INTEGER PRIMARY KEY, nome TEXT, zona TEXT, freguesia TEXT, concelho TEXT, lugar TEXT, distrito TEXT, lat REAL, lon REAL, n INTEGER, cp TEXT, alt TEXT, portas BLOB);
    CREATE VIRTUAL TABLE ruas_fts USING fts5(nome, sitio, content='', columnsize=0, detail='column', prefix='1 2 3', tokenize='ascii');
    CREATE TABLE cps (cp TEXT PRIMARY KEY, lat REAL, lon REAL, sitio TEXT, ruas TEXT) WITHOUT ROWID;
    CREATE TABLE lugares (chave TEXT, nome TEXT, concelho TEXT, lat REAL, lon REAL, peso INTEGER);
    CREATE TABLE palavras (p TEXT PRIMARY KEY, n INTEGER) WITHOUT ROWID;`);
  RUAS.forEach(([nome, zona, freg, conc, lugar, lat, lon, cp, portas, extra], i) => {
    const buf = Buffer.alloc(16 * portas.length);
    portas.forEach((n, k) => {
      buf.writeUInt16LE(n, k * 16); buf.write('  ', k * 16 + 2, 'latin1');
      buf.writeInt32LE(n, k * 16 + 4); buf.writeInt32LE(0, k * 16 + 8); buf.writeUInt32LE(Number(cp.replace('-', '')), k * 16 + 12);
    });
    db.prepare('INSERT INTO ruas VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(i + 1, nome, zona, freg, conc, lugar, '', lat, lon, portas.length, cp, '', buf);
    const cel = `zq${Math.floor(lat * 10)}y${Math.floor(-lon * 10)}`;
    db.prepare('INSERT INTO ruas_fts (rowid, nome, sitio) VALUES (?,?,?)').run(i + 1, [...fichas(nome), extra || ''].join(' '), [...fichas(`${zona} ${freg} ${conc} ${lugar}`), cel, `cp${cp.slice(0, 4)}`].join(' '));
    db.prepare('INSERT OR IGNORE INTO cps VALUES (?,?,?,?,?)').run(cp, lat, lon, zona === conc ? zona : `${zona}, ${conc}`, nome);
    for (const p of fichas(nome)) if (p.length >= 4) db.prepare('INSERT INTO palavras VALUES (?,2) ON CONFLICT DO NOTHING').run(p);
    db.prepare('INSERT INTO lugares VALUES (?,?,?,?,?,?)').run(fichas(zona).join(' '), zona, conc, lat, lon, 100);
  });
  db.close();
});
after(() => { _teste.fechar(); fs.rmSync(pasta, { recursive: true, force: true }); });

const COVA: [number, number] = [41.157, -8.507];
const primeiro = (q: string, u?: [number, number]) => procurarMoradas(q, u?.[0], u?.[1]).itens[0];

describe('pesquisa de moradas', () => {
  it('a morada aparece escrita de várias maneiras', () => {
    for (const q of ['Rua das Cangostas 325, São Pedro da Cova', 'rua cangostas 325 sao pedro da cova', 'R. Cangostas nº 325 gondomar', 'rua das cangostas 325 2º esq, 4510-222 Gondomar', 'cangostas 325 gondomar']) {
      const m = primeiro(q);
      assert.equal(m?.titulo, 'Rua das Cangostas 325', q);
      assert.match(m.sitio, /São Pedro da Cova, Gondomar · 4510-222/, q);
      assert.ok(!m.aproximada, 'o 323 é mesmo ao lado');
    }
  });
  it('entre ruas iguais, a mais perto vem primeiro e cada uma diz onde fica', () => {
    const r = procurarMoradas('rua da igreja', ...COVA).itens;
    assert.match(r[0].sitio, /São Pedro da Cova/);
    const onde = r.filter((x) => x.titulo === 'Rua da Igreja').map((x) => x.sitio);
    assert.equal(new Set(onde).size, onde.length);
    assert.ok(onde.some((x) => /Vila Boa/.test(x)) && onde.some((x) => /Arcozelo/.test(x)), onde.join(' | '));
  });
  it('os números das datas não são portas', () => {
    assert.equal(primeiro('rua 25 de abril', COVA).titulo, 'Rua 25 de Abril');
    assert.equal(primeiro('rua 25 de abril 40 rio tinto').titulo, 'Rua 25 de Abril 40');
    assert.match(primeiro('rua 5 de outubro 5 porto').sitio, /^Porto ·/);
    assert.match(primeiro('rua cinco de outubro 5 porto').sitio, /^Porto ·/);
  });
  it('códigos postais: o de 7 números, só 4, e um que não vem na lista', () => {
    for (const q of ['4510-222', '4510222', '4510 222']) assert.equal(primeiro(q).titulo, '4510-222');
    assert.match(primeiro('4510').sitio, /São Pedro da Cova/);
    const novo = primeiro('4510-224');
    assert.equal(novo.titulo, '4510-224');
    assert.ok(novo.aproximada);
  });
  it('erros de escrita, ortografia antiga, títulos a menos e ruas de uma letra', () => {
    assert.equal(primeiro('rua cangotas 29 gondomar').titulo, 'Rua das Cangostas 29');
    assert.equal(primeiro('rua joao batista 7 funchal').titulo, 'Rua Doutor João Baptista 7');
    assert.equal(primeiro('rua a 418 guimaraes').titulo, 'Rua A 418');
    assert.equal(primeiro('travessa da calcada 1 horta').titulo, 'Travessa da Calçada 1');
  });
  it('sem essa rua, fica a terra que se escreveu', () => {
    assert.equal(primeiro('rua xptozw 5, funchal').titulo, 'Funchal');
  });
  it('texto estranho não rebenta', () => {
    for (const q of ['', ' ', '"', "'; DROP", '((', 'rua', 'rua ,,, 5', '*', '1', '0000-000', 'ª º', 'NEAR(', 'a'.repeat(500)]) assert.doesNotThrow(() => procurarMoradas(q, ...COVA), q);
  });
  it('andar, loja e fração não contam', () => {
    const l = lerMorada('Av. da Liberdade 245, 3º Dto, Loja 4, 1250-143 Lisboa');
    assert.equal(l?.leituras[0].porta, 245);
    assert.equal(l?.cp7, '1250-143');
  });
  it('as palavras de loja, andar e cave só saem quando o são', () => {
    const nome = (q: string) => lerMorada(q)?.leituras.at(-1)?.nome.join(' ');
    assert.equal(nome('rua fria'), 'fria');
    assert.equal(nome('rua do salado'), 'salado');
    assert.equal(nome('rua de portugal'), 'portugal');
    assert.equal(nome('rua da cave'), 'cave');
    assert.equal(nome('caixa postal 523'), 'caixa postal 523');
    for (const q of ['rua fria 5 r/c, loja 4', 'rua fria 5, sala 7.6', 'rua fria 5 bloco C', 'rua fria 5 cave dto', 'rua fria 5, 2º esq, Portugal']) {
      const l = lerMorada(q)!.leituras[0];
      assert.deepEqual([l.nome.join(' '), l.porta], ['fria', 5], q);
    }
  });
  it('estradas nacionais escritas de todas as maneiras', () => {
    for (const q of ['EN 125', 'en125', 'N125', 'E.N. 125', 'estrada nacional 125']) assert.deepEqual(lerMorada(q)!.leituras.at(-1)!.nome, ['nacional', '125'], q);
    assert.deepEqual(lerMorada('EN 349-3')!.leituras.at(-1)!.nome, ['nacional', '349', '3']);
    assert.equal(lerMorada('rua fria n 12')!.leituras[0].porta, 12);
    assert.equal(lerMorada('rua fria 12-14')!.leituras[0].porta, 12);
  });
  it('com o disco lento, a resposta é a mesma (só demora mais)', () => {
    const Q = ['rua cangostas 325', 'rua da igreja barcelos', 'rua 5 de outubro 5 porto', 'avenida da liberdade 245 lisboa'];
    const normal = Q.map((q) => primeiro(q, COVA));
    const agora = performance.now.bind(performance);
    let atraso = 0;
    performance.now = () => agora() + (atraso += 400); // cada leitura «demora» 400 ms
    try { Q.forEach((q, i) => assert.equal(primeiro(q, COVA)?.id, normal[i].id, q)); } finally { performance.now = agora; }
  });
  it('canon dá o mesmo que construir.py', () => {
    for (const [a, b] of [['baptista', 'batista'], ['victor', 'vitor'], ['assuncao', 'asuncao'], ['luiz', 'luis'], ['xxiii', 'xxiii'], ['carro', 'caro'], ['philippe', 'filipe'], ['iii', 'iii'], ['terra', 'tera']]) assert.equal(canon(a), b);
  });
});
