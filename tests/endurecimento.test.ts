import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { urlHttpSeguro } from '../src/utils/urlHttpSeguro.ts';
import { caminhoImagemParou } from '../src/utils/imagemParou.ts';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-endurecimento-'));
process.env.PAROU_DATA_DIR = pasta;
const conteudo = await import('../src/server/comunidade/conteudo.ts');
const { base } = await import('../src/server/comunidade/baseDados.ts');
const { registarRotasComunidade } = await import('../src/server/comunidade/rotas.ts');

after(() => fs.rmSync(pasta, { recursive: true, force: true }));

test('urlHttpSeguro aceita http(s) e recusa outros esquemas', () => {
  assert.equal(urlHttpSeguro('https://www.cp.pt/avisos'), 'https://www.cp.pt/avisos');
  assert.equal(urlHttpSeguro('http://stcp.pt/pt/alteracoes-de-servico'), 'http://stcp.pt/pt/alteracoes-de-servico');
  assert.equal(urlHttpSeguro('  HTTPS://fogos.pt  '), 'HTTPS://fogos.pt');
  assert.equal(urlHttpSeguro('javascript:alert(1)'), null);
  assert.equal(urlHttpSeguro('data:text/html,oi'), null);
  assert.equal(urlHttpSeguro('//evil.example/x'), null);
  assert.equal(urlHttpSeguro('/avisos'), null);
  assert.equal(urlHttpSeguro(''), null);
  assert.equal(urlHttpSeguro(null), null);
  assert.equal(urlHttpSeguro(undefined), null);
});

test('caminhoImagemParou aceita as imagens da PAROU e recusa o resto', () => {
  for (const c of ['/novidades/boas-vindas-1.jpg', '/avisos/tempo.jpg', '/avisos/greve.png', '/novidades/x.webp', '/avisos/y.jpeg']) {
    assert.equal(caminhoImagemParou(c), true, c);
  }
  for (const c of ['', 'https://evil.example/x.jpg', 'javascript:alert(1)', '/novidades/../secret.jpg', '/outra/foto.jpg', 'data:image/png;base64,xx', '/novidades/foto.gif', '/avisos/foto.jpg.exe']) {
    assert.equal(caminhoImagemParou(c), false, c);
  }
});

test('a leitura de ocorrências só devolve imageUrl da lista segura', () => {
  const id = conteudo.criarOcorrencia({ title: 'Autocarro avariado', description: 'Parado na paragem', district: 'Porto', type: 'AVARIA', severity: 'Moderada' }, null);
  const ler = () => JSON.parse((base().prepare('SELECT dados FROM ocorrencias WHERE id = ?').get(id) as { dados: string }).dados);

  const gravar = (imageUrl: string) => {
    const d = ler();
    d.imageUrl = imageUrl;
    base().prepare('UPDATE ocorrencias SET dados = ? WHERE id = ?').run(JSON.stringify(d), id);
  };

  gravar('/avisos/tempo.jpg');
  assert.equal(conteudo.obterOcorrencia(id, false)!.imageUrl, '/avisos/tempo.jpg');
  gravar('/novidades/boas-vindas-1.jpg');
  assert.equal(conteudo.obterOcorrencia(id, false)!.imageUrl, '/novidades/boas-vindas-1.jpg');
  gravar('https://evil.example/foto.jpg');
  assert.equal(conteudo.obterOcorrencia(id, false)!.imageUrl, '');
  gravar('javascript:alert(1)');
  assert.equal(conteudo.obterOcorrencia(id, false)!.imageUrl, '');
  gravar('data:image/png;base64,aaaa');
  assert.equal(conteudo.obterOcorrencia(id, false)!.imageUrl, '');
  gravar('');
  assert.equal(conteudo.obterOcorrencia(id, false)!.imageUrl, '');
});

function cookieDe(res: Response): string {
  const bruto = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie().join(';') : String(res.headers.get('set-cookie') || '');
  const m = bruto.match(/parou_sessao=([^;]+)/);
  return m ? `parou_sessao=${m[1]}` : '';
}

test('comentários e respostas com o campo isco fingem sucesso e não gravam', async () => {
  const app = express();
  app.use(express.json());
  registarRotasComunidade(app, { eAdmin: () => false });
  const servidor = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = servidor.address();
  const porto = typeof addr === 'object' && addr ? addr.port : 0;
  const origem = `http://127.0.0.1:${porto}`;
  const pedir = (caminho: string, corpo: unknown, extra: Record<string, string> = {}) =>
    fetch(`${origem}${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...extra },
      body: JSON.stringify(corpo),
    });

  try {
    const rec = await pedir('/api/comunidade/reclamacoes', { title: 'Atrasos', text: 'Sempre atrasado', companyOrService: 'STCP', district: 'Porto' });
    assert.equal(rec.status, 201);
    const recId = (await rec.json() as { id: string }).id;

    const normal = await pedir(`/api/comunidade/reclamacoes/${recId}/comentarios`, { texto: 'A linha 205 passou às 18:45.', nome: 'Ana' });
    assert.equal(normal.status, 201);
    const idNormal = (await normal.json() as { id: string }).id;
    assert.ok(idNormal.startsWith('comm-'));
    assert.equal(conteudo.listarComentarios(recId).length, 1);

    const isco = await pedir(`/api/comunidade/reclamacoes/${recId}/comentarios`, { texto: 'spam do robô', nome: 'Bot' }, { 'x-parou-isco': '1' });
    assert.equal(isco.status, 201);
    const idIsco = (await isco.json() as { id: string }).id;
    assert.ok(idIsco.startsWith('comm-'));
    assert.equal(conteudo.listarComentarios(recId).length, 1);
    assert.equal(conteudo.listarComentarios(recId)[0].text, 'A linha 205 passou às 18:45.');

    const conta = await pedir('/api/conta/registar', { email: 'isco@exemplo.pt', palavraPasse: 'palavra-boa', nome: 'Rita' });
    assert.equal(conta.status, 200);
    const cookie = cookieDe(conta);
    assert.ok(cookie);

    const pub = await pedir('/api/comunidade/conversas', { titulo: 'Linha 500 atrasada', texto: 'Esperámos 20 minutos.', tipo: 'queixa' }, { Cookie: cookie });
    assert.equal(pub.status, 201);
    const pubId = (await pub.json() as { id: string }).id;

    const resp = await pedir(`/api/comunidade/conversas/${pubId}/respostas`, { texto: 'Aqui também atrasou.' }, { Cookie: cookie });
    assert.equal(resp.status, 201);
    const conversa1 = await fetch(`${origem}/api/comunidade/conversas/${pubId}`, { headers: { Cookie: cookie } });
    const dados1 = await conversa1.json() as { respostas: Array<{ texto: string }> };
    assert.equal(dados1.respostas.length, 1);

    const respIsco = await pedir(`/api/comunidade/conversas/${pubId}/respostas`, { texto: 'spam da resposta' }, { Cookie: cookie, 'x-parou-isco': '1' });
    assert.equal(respIsco.status, 201);
    const idRespIsco = (await respIsco.json() as { id: string }).id;
    assert.ok(idRespIsco.startsWith('res-'));
    const conversa2 = await fetch(`${origem}/api/comunidade/conversas/${pubId}`, { headers: { Cookie: cookie } });
    const dados2 = await conversa2.json() as { respostas: Array<{ texto: string }> };
    assert.equal(dados2.respostas.length, 1);
    assert.equal(dados2.respostas[0].texto, 'Aqui também atrasou.');
  } finally {
    await new Promise<void>((resolve, reject) => servidor.close((err) => err ? reject(err) : resolve()));
  }
});
