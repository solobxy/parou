# Integrar (ramo `seo`): o que fica fora dos ficheiros do SEO

## 1. vite.config.ts: service worker não deve abrir a app nestas páginas
Em `navigateFallbackDenylist` juntar `/^\/aeroporto/` (novo) e `/^\/cidade/` (já faltava: quem tem a app
instalada e abre /cidade/lisboa vê a app em vez da página). Sem isto, só quem já tem o service worker é afetado;
o Google e o ChatGPT não.

## 2. Estatísticas: um robô conta como «Direto»
Desde 7/12/2026, ~134 000 entradas «Direto» vêm de Windows + Chrome nos EUA, 0 interações, 0–4 s
(estat.visitas, fonte='Direto', pais='US'). Fazem os «1000+/dia». Pessoas reais: ~375/dia do ChatGPT,
~200/dia diretas de Portugal, 25–45/dia do Google. Sugestão: filtrar esse padrão no painel (ou em _e.js)
para as decisões não serem tomadas sobre tráfego falso.

## 3. Depois de publicar
- Testar com `BASE=http://127.0.0.1:3000 APP=… tsx auditoria/seo-aeroportos.mjs` (ramo `testes-seo` do parou-dados).
- Pedir indexação de /aeroporto/lisboa, /porto, /faro, /madeira, /ponta-delgada (Search Console) e IndexNow.
