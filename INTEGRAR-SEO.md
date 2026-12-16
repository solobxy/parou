# Integrar (ramo `seo`): o que fica fora dos ficheiros do SEO

## 1. vite.config.ts: o service worker não deve abrir a app nestas páginas
Em `navigateFallbackDenylist` juntar:
`/^\/aeroporto/`, `/^\/hospita/` (hospital e hospitais), `/^\/universidade/` (universidade e universidades)
e `/^\/cidade/` (já faltava: quem tem a app instalada e abre /cidade/lisboa vê a app em vez da página).
Sem isto só quem já tem o service worker é afetado; o Google e o ChatGPT não.

## 2. Estatísticas: robôs contados como pessoas
- Desde 7/12/2026, ~134 000 entradas «Direto» vêm de Windows + Chrome nos EUA, 0 interações, 0–4 s. Fazem os «1000+/dia».
- Entradas «Google» em /en, /de e /fr/paragens/… vêm de Linux nos EUA, 0,2–0,7 s, 0 interações (~280 em 30 dias): robô, não pesquisa.
- Entradas «Direto» em /de e /fr com ~1 s (~740 em 30 dias): quase de certeza robôs.
Pessoas reais (16/11–15/12): ~375/dia do ChatGPT, ~200/dia diretas de Portugal, 25–45/dia do Google.
Sugestão: filtrar estes padrões no painel (ou em _e.js) antes de decidir com estes números.

## 3. Para o Dinis decidir (não mudei nada): paragens e páginas em alemão/francês
Dados: estat.visitas, 16/11–15/12/2026, só entradas, sem os robôs do ponto 2.

**Paragens em português** (cerca de 51 000 no sitemap)
- 3 833 paragens (≈7,5%) tiveram pelo menos uma entrada; 136 tiveram 5 ou mais; só 1 teve 20 ou mais.
- 5 745 entradas no total: 3 612 do ChatGPT (63%), 149 dos motores de pesquisa (2,6%).
- Leitura: para o Google as paragens quase não trazem ninguém e são a maior parte das páginas do site
  (o que pode pesar na confiança do Google no site, evidência C). Mas o ChatGPT manda para lá muita gente:
  tirar do índice pode cortar essa entrada se o ChatGPT usar o índice do Bing ou respeitar o noindex (incerto, C).
- Opção prudente: manter indexadas as paragens com procura (as 3 833 com visitas, ou as das linhas mais usadas)
  e pôr noindex nas restantes; medir 4–6 semanas no Search Console e nas estatísticas antes de ir mais longe.

**Alemão e francês** (as paragens nestas línguas já têm noindex)
- Alemão: 76 entradas reais do ChatGPT e 5 de motores de pesquisa em 30 dias. Francês: 85 do ChatGPT e 14 de pesquisa.
- Linhas em alemão: 122 entradas (61 do ChatGPT, 14 de pesquisa); em francês: 125 (64 do ChatGPT, 22 de pesquisa).
- Leitura: ~90% de quem chega às páginas DE/FR vem do ChatGPT; o Google quase não as mostra. Custam milhares de
  páginas a mais no índice. Opção: noindex nas linhas DE/FR (continuam no ar para o ChatGPT e para quem muda de língua)
  e manter só o inglês indexado. Decisão do Dinis.

## 4. Depois de publicar
- Testar com o servidor a correr:
  `BASE=http://127.0.0.1:3000 APP=… tsx auditoria/seo-aeroportos.mjs` e
  `BASE=http://127.0.0.1:3000 APP=… tsx auditoria/seo-familias-lugares.mjs` (ramo `testes-seo` do parou-dados).
  Também correr o seo-respostas.mjs (a Linha de Sintra passa a ter 1 página no sitemap; continua dentro do limite de 4).
- Pedir indexação (Search Console) de /linhas/cp/<linha de Cascais/Sintra/Azambuja principal>, /aeroporto/…, /hospitais, /universidades.
- As linhas da CP passam de 188 páginas para 89: os endereços antigos dão 301 para a página da linha (nenhum 404).
