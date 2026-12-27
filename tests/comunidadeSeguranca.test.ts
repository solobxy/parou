import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-seg-'));
process.env.PAROU_DATA_DIR = pasta;
process.env.PAROU_ADMIN_EMAILS = 'dono@exemplo.pt';
const contas = await import('../src/server/comunidade/contas');
const conteudo = await import('../src/server/comunidade/conteudo');
const { base } = await import('../src/server/comunidade/baseDados');
const { nomeReservado } = await import('../src/server/comunidade/textoPublico');
const { dentroDoLimite } = await import('../src/server/limites');
after(() => fs.rmSync(pasta, { recursive: true, force: true }));

const oc = (x: object = {}) => ({ title: 'Autocarro avariado', description: 'Parado na paragem', district: 'Porto', type: 'AVARIA', severity: 'Moderada', ...x });
const rec = (x: object = {}) => ({ title: 'Atrasos', text: 'Sempre atrasado', companyOrService: 'STCP', district: 'Porto', ...x });

test('ninguém se faz passar pela PAROU, pela moderação ou por um operador', () => {
  for (const n of ['PAROU', 'Parou.pt', 'P A R O U', 'PAR0U', 'РАROU', 'Pa\u200brou', 'Pàrou Suporte', 'Moderador', 'M0derador', 'Administração', 'Admin', 'STCP', 'S.T.C.P.', 'Metro do Porto', 'Carris Oficial', 'UNIR']) assert.equal(nomeReservado(n), true, n);
  for (const n of ['Dinis', 'Ana Paroula', 'João Admino', 'Carrisa', 'Maria Carris Lopes', 'Cp Silva', 'Utilizador PAROU', 'Oleksandr Коваль', 'Zé da STCP linha 205', 'Rui 1990']) assert.equal(nomeReservado(n), n === 'Ana Paroula', n);
});

test('registo e mudança de nome recusam esses nomes; o email de administração nunca se regista', async () => {
  await assert.rejects(contas.registar('a@x.pt', 'palavra-boa', 'PAROU Suporte'), /não pode ser usado/);
  await assert.rejects(contas.registar('a@x.pt', 'palavra-boa', 'ver www.site.com'), /não pode ser usado/);
  await assert.rejects(contas.registar('DONO@exemplo.pt ', 'palavra-boa', 'Eu'), /Já existe/);
  const { conta } = await contas.registar('admin@x.pt', 'palavra-boa', '');
  assert.equal(conta.nome, 'Utilizador PAROU');
  assert.throws(() => contas.mudarNome(conta.id, 'Moderador'), /não pode ser usado/);
  contas.mudarNome(conta.id, 'Utilizador PAROU');
  contas.mudarNome(conta.id, 'Rita');
  assert.equal(contas.contaPorId(conta.id)!.nome, 'Rita');
});

test('uma conta suspensa não publica, não vota nem denuncia por nenhum caminho', async () => {
  const { conta } = await contas.registar('s@x.pt', 'palavra-boa', 'Sara');
  contas.suspenderConta('s@x.pt', 5);
  const s = contas.contaPorId(conta.id)!;
  const id = conteudo.criarReclamacao(rec(), null);
  for (const f of [() => conteudo.criarOcorrencia(oc(), s), () => conteudo.criarReclamacao(rec(), s), () => conteudo.criarComentario(id, 'olá', '', s), () => conteudo.identificarVotante(s, '')]) assert.throws(f, /suspensa/);
});

test('ocorrências, reclamações e comentários: sem ligações, emails nem telefones, e sem nomes a fingir', () => {
  for (const t of ['vê em https://mau.exemplo', 'vai a sitio.com', 'liga 912 345 678', 'escreve a@b.pt', 'si\u200btio.com']) {
    assert.throws(() => conteudo.criarOcorrencia(oc({ description: t }), null), Error, t);
    assert.throws(() => conteudo.criarReclamacao(rec({ text: t }), null), Error, t);
  }
  const id = conteudo.criarReclamacao(rec({ authorName: 'Suporte PAROU' }), null);
  conteudo.criarComentario(id, 'A linha 205 passou às 18:45.', 'STCP', null);
  assert.equal(conteudo.listarReclamacoes(false).find((r: any) => r.id === id).authorName, 'Utilizador Anónimo');
  assert.equal(conteudo.listarComentarios(id)[0].authorName, 'Comentador');
});

test('o texto guardado com HTML sai como texto e nunca perde os sinais (é o ecrã que o escreve como texto)', () => {
  const id = conteudo.criarOcorrencia(oc({ title: '<b>Metro</b> parado' }), null);
  assert.equal(conteudo.obterOcorrencia(id, false)!.title, '<b>Metro</b> parado');
});

test('criar e apagar ocorrências não dá pontos sem fim', async () => {
  const { conta } = await contas.registar('p@x.pt', 'palavra-boa', 'Pedro');
  for (let i = 0; i < 8; i++) conteudo.apagarOcorrencia(conteudo.criarOcorrencia(oc({ title: `Avaria ${i}` }), conta), { admin: false, contaId: conta.id });
  const c = contas.contaPorId(conta.id)!;
  assert.equal(c.pontos, 60);
  assert.equal(c.ocorrencias, 8);
});

test('ninguém apaga nem muda o que é dos outros', async () => {
  const { conta: a } = await contas.registar('a1@x.pt', 'palavra-boa', 'Ana');
  const { conta: b } = await contas.registar('b1@x.pt', 'palavra-boa', 'Bia');
  const id = conteudo.criarOcorrencia(oc(), a), r = conteudo.criarReclamacao(rec(), a);
  for (const quem of [{ admin: false, contaId: b.id }, { admin: false }]) {
    assert.throws(() => conteudo.apagarOcorrencia(id, quem), /Sem permissão/);
    assert.throws(() => conteudo.mudarEstadoOcorrencia(id, 'Resolvida', quem), /Sem permissão/);
    assert.throws(() => conteudo.apagarReclamacao(r, quem), /Sem permissão/);
  }
  assert.throws(() => conteudo.mudarEstadoOcorrencia(id, 'Ocultada', { admin: false, contaId: a.id }), /Sem permissão/);
});

test('mudar a palavra-passe fecha as outras sessões e anula o link de recuperação pedido antes', async () => {
  const { conta, token } = await contas.registar('r@x.pt', 'palavra-boa', 'Rui');
  const outra = await contas.entrar('r@x.pt', 'palavra-boa');
  const pedido = contas.criarPedidoRecuperacao('r@x.pt')!;
  await contas.mudarPalavra(conta.id, 'palavra-nova', token);
  assert.ok(contas.contaDaSessao(token));
  assert.equal(contas.contaDaSessao(outra.token), null);
  await assert.rejects(contas.redefinirPalavra(pedido.token, 'do-atacante'), /já não é válido/);
  assert.equal((base().prepare('SELECT COUNT(*) AS n FROM sessoes WHERE resumo = ?').get(token) as any).n, 0, 'a base nunca guarda a sessão em claro');
});

test('limite por endereço: continua fechado para quem insiste', () => {
  for (let i = 0; i < 5; i++) assert.equal(dentroDoLimite('t:1', 5, 60_000), true);
  for (let i = 0; i < 5000; i++) assert.equal(dentroDoLimite('t:1', 5, 60_000), false);
});
