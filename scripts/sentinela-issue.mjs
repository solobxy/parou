// Escreve o texto da issue da sentinela (sentinela-issue.md) e a marca das falhas (sentinela-marcador.txt)
import fs from 'node:fs';
const r = fs.existsSync('sentinela-resultado.json') ? JSON.parse(fs.readFileSync('sentinela-resultado.json', 'utf8')) : {};
const limpo = (x) => String(x || '').replace(/`/g, "'");
const link = (u) => (u ? ` — ${u}` : '');
const ids = [...new Set((r.falhas || []).map((f) => f.id))].sort();
const marcador = `<!-- falhas:${ids.join(',')} -->`;
const linhas = (r.falhas || []).map((f) => `- **${f.id}**: observado \`${limpo(f.observado)}\`; esperado \`${limpo(f.esperado)}\`${link(f.url)}`);
const avisos = (r.avisos || []).map((f) => `- ${f.id}: ${limpo(f.observado)}${link(f.url)}`);
fs.writeFileSync('sentinela-issue.md', [marcador, `Corrida de ${r.quando_lisboa || r.quando || '?'} contra ${r.parou || 'a Parou'}.`, '', 'Falhas:', ...(linhas.length ? linhas : ['- (sem JSON de falhas)']), '', 'Avisos (não contam como falha):', ...(avisos.length ? avisos : ['- nenhum'])].join('\n'));
fs.writeFileSync('sentinela-marcador.txt', marcador);
