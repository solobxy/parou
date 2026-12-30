import test from 'node:test';
import assert from 'node:assert/strict';
import { semEntidades, textoDeAviso, tituloDeAviso } from '../src/utils/textoAviso';

test('entidades HTML dos sites dos operadores aparecem como letras', () => {
  assert.equal(semEntidades('Via Porto &ndash; concession&aacute;ria da Opera&ccedil;&atilde;o'), 'Via Porto – concessionária da Operação');
  assert.equal(semEntidades('A &amp;ndash; B &#8211; C &#x2013; D'), 'A – B – C – D');
  assert.equal(semEntidades('CP & Fertagus; AT&T; &desconhecida;'), 'CP & Fertagus; AT&T; &desconhecida;');
});
test('pontuação solta arrumada, sem mexer em horas, reticências e abreviaturas', () => {
  assert.equal(textoDeAviso('ALTERAÇÃO DE PERCURSO . A partir do dia 23, percurso:. 601 . IDA . Av. Antunes'), 'ALTERAÇÃO DE PERCURSO. A partir do dia 23, percurso: 601. IDA. Av. Antunes');
  assert.equal(textoDeAviso('Das 09:00 às 10:30... e depois. Ver www.stcp.pt , obrigado .'), 'Das 09:00 às 10:30... e depois. Ver www.stcp.pt, obrigado.');
});
test('título em maiúsculas passa a letra normal', () => {
  assert.equal(tituloDeAviso('ALTERAÇÃO PERCURSO - OBRAS - AV. DR. ANTÓNIO MACEDO'), 'Alteração percurso - obras - Av. Dr. António Macedo');
  assert.equal(tituloDeAviso('Metro do Porto com serviço condicionado'), 'Metro do Porto com serviço condicionado');
});

test('título: a data em que o operador atualizou a página não fica no título (parecia a data da greve)', () => {
  assert.equal(tituloDeAviso('Greve - Atualização - 23-12-2026'), 'Greve');
  assert.equal(tituloDeAviso('Greve Geral – Atualização 11/12/2026'), 'Greve Geral');
  assert.equal(tituloDeAviso('Obras na Linha do Norte (atualizado a 02/12)'), 'Obras na Linha do Norte');
  assert.equal(tituloDeAviso('Atualização de tarifários para 2027'), 'Atualização de tarifários para 2027');
  assert.equal(tituloDeAviso('Atualização'), 'Atualização');
});
