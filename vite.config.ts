import 'dotenv/config';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, Plugin} from 'vite';
import {temasPlugin} from './vite.temas.ts';

function hmrSilencer(): Plugin {
  const silencerScript = `(function() {
  const levels = ['log', 'info', 'warn', 'error', 'debug'];
  levels.forEach(function(level) {
    const orig = console[level];
    console[level] = function(...args) {
      for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (typeof arg === 'string') {
          if (arg.includes('[vite]') || arg.includes('[hmr]') || arg.includes('WebSocket') || arg.includes('websocket') || arg.includes('ws://') || arg.includes('wss://')) {
            return;
          }
        } else if (arg && typeof arg === 'object' && typeof arg.message === 'string') {
          if (arg.message.includes('[vite]') || arg.message.includes('[hmr]') || arg.message.includes('WebSocket') || arg.message.includes('websocket')) {
            return;
          }
        }
      }
      if (orig) orig.apply(console, args);
    };
  });

  window.addEventListener('error', function(e) {
    const msg = e && e.message ? String(e.message) : '';
    const src = e && e.filename ? String(e.filename) : '';
    if (msg.includes('vite') || msg.includes('WebSocket') || msg.includes('websocket') || src.includes('@vite')) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  window.addEventListener('unhandledrejection', function(e) {
    const reason = e && e.reason ? String(e.reason.message || e.reason) : '';
    if (reason.includes('vite') || reason.includes('WebSocket') || reason.includes('websocket')) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  const OrigWebSocket = window.WebSocket;
  window.WebSocket = function(url, protocols) {
    const urlStr = String(url || '');
    const protoStr = Array.isArray(protocols) ? protocols.join(',') : String(protocols || '');
    if (protoStr.includes('vite') || urlStr.includes('vite') || urlStr.includes('token=') || urlStr.startsWith('ws:') || urlStr.startsWith('wss:')) {
      const listeners = {};
      const fakeWs = {
        readyState: 1,
        url: urlStr,
        protocol: protoStr,
        binaryType: 'blob',
        bufferedAmount: 0,
        extensions: '',
        onopen: null,
        onclose: null,
        onerror: null,
        onmessage: null,
        send: function() {},
        close: function() {
          fakeWs.readyState = 3;
          if (fakeWs.onclose) fakeWs.onclose({ type: 'close', wasClean: true, code: 1000, reason: '' });
          if (listeners['close']) {
            listeners['close'].forEach(function(fn) {
              try { fn({ type: 'close', wasClean: true, code: 1000, reason: '' }); } catch(err) {}
            });
          }
        },
        addEventListener: function(event, handler) {
          listeners[event] = listeners[event] || [];
          listeners[event].push(handler);
          if (event === 'open') {
            setTimeout(function() {
              try { handler({ type: 'open' }); } catch(err) {}
            }, 0);
          }
        },
        removeEventListener: function(event, handler) {
          if (!listeners[event]) return;
          listeners[event] = listeners[event].filter(function(h) { return h !== handler; });
        },
        dispatchEvent: function() { return true; }
      };
      setTimeout(function() {
        if (fakeWs.onopen) fakeWs.onopen({ type: 'open' });
        if (listeners['open']) {
          listeners['open'].forEach(function(fn) {
            try { fn({ type: 'open' }); } catch(err) {}
          });
        }
      }, 0);
      return fakeWs;
    }
    return new OrigWebSocket(url, protocols);
  };
  if (OrigWebSocket) {
    window.WebSocket.CONNECTING = OrigWebSocket.CONNECTING || 0;
    window.WebSocket.OPEN = OrigWebSocket.OPEN || 1;
    window.WebSocket.CLOSING = OrigWebSocket.CLOSING || 2;
    window.WebSocket.CLOSED = OrigWebSocket.CLOSED || 3;
    window.WebSocket.prototype = OrigWebSocket.prototype;
  }
})();`;

  return {
    name: 'hmr-silencer',
    // Só no desenvolvimento: na versão publicada este script não faz falta (e trocava o WebSocket por um falso)
    apply: 'serve',
    transformIndexHtml: {
      order: 'pre' as const,
      handler() {
        return [
          {
            tag: 'script',
            attrs: { type: 'text/javascript' },
            children: silencerScript,
            injectTo: 'head-prepend' as const,
          },
        ];
      },
    },
  };
}

/**
 * O CSS principal deixa de travar o primeiro ecrã: em vez de um <link rel="stylesheet"> (o browser não pinta nada até ele
 * chegar), vai com media="print" (não bloqueia o primeiro ecrã) e passa a media="all" quando chega. O esqueleto da app
 * (index.html) tem os estilos dentro dele, por isso aparece logo; o main.tsx só monta a app quando o CSS já está aplicado
 * (sem ecrã sem estilos). media="print" evita o preload, cujo evento "load" se perde quando a folha já está em cache.
 * Medido (Lighthouse, telemóvel em 4G lenta): o primeiro ecrã esperava ~0,3 s pelo CSS e pelo que competia com ele.
 */
export function cssSemBloquear(): Plugin {
  return {
    name: 'parou-css-sem-bloquear',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html: string) {
        let feito = false;
        const novo = html.replace(/<link rel="stylesheet"( crossorigin)? href="(\/assets\/index-[^"]+\.css)">/, (_m, co: string | undefined, href: string) => {
          feito = true;
          const c = co || '';
          return `<link rel="stylesheet"${c} href="${href}" id="parou-css" media="print">`
            + `<script>(function(){var l=document.getElementById('parou-css');if(!l)return;var f=function(){l.media='all'};if(l.sheet)f();l.addEventListener('load',f);l.addEventListener('error',f)})()</script>`
            + `<noscript><link rel="stylesheet"${c} href="${href}"></noscript>`;
        });
        if (!feito) throw new Error('[parou-css-sem-bloquear] não encontrei o CSS principal no index.html');
        return novo;
      },
    },
  };
}

export default defineConfig(async ({ command }) => {
  const plugins = [
    hmrSilencer(),
    react(),
    tailwindcss(),
    temasPlugin(),
    cssSemBloquear(),
  ];

  if (command === 'build') {
    const { VitePWA } = await import('vite-plugin-pwa');
    plugins.push(
      VitePWA({
        registerType: 'autoUpdate',
        // O registo do service worker vai com "defer": como <script> normal no <head>, o browser parava de ler a página até
        // ele chegar (numa ligação lenta, atrás de ~300 KB de JavaScript) e o esqueleto só aparecia ~2 s depois
        injectRegister: 'script-defer',
        // sw-offline.js: sem rede, a app usa as últimas partidas, paragens, linhas e mapa guardados (ver o ficheiro); as letras
        // também ficam guardadas para a app abrir igual sem rede
        includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'badge-96.png', 'sw-push-handler.js', 'sw-offline.js', 'fontes/plusjakarta-*.woff2'],
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          // Guardar logo só o que serve a quem anda de transportes. Ecrãs de administração, editor de avatar, cartazes e as outras
          // línguas (~900 KB com dados móveis, na 1.ª visita) vêm da rede quando se abrem e ficam na cache normal do browser.
          globIgnores: ['**/Painel*.js', '**/Admin*.js', '**/cartazAviso*.js', '**/AvatarEditor*.js', '**/Coverage*.js', '**/PublicSources*.js', '**/{en,de,fr,es,it,nl,pl}-*.js', '**/Celebracao*.js', '**/paginasInfo{En,De,Fr}-*.js'],
          runtimeCaching: [{
            urlPattern: ({ url, sameOrigin }: any) => sameOrigin && /^\/assets\/.+\.js$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'parou-pedacos', expiration: { maxEntries: 60, maxAgeSeconds: 30 * 24 * 3600 } },
          }],
          importScripts: ['/sw-push-handler.js', '/sw-offline.js'],
          // Versão nova entra logo (sem ficar presa na antiga) e a API nunca vem da cache
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          // Páginas feitas no servidor (linhas, paragens, greves, sitemaps) e ficheiros (imagens, ícones, letras) nunca vêm da cópia da app:
          // abrir o endereço de uma imagem tem de mostrar a imagem, não arrancar a app nesse endereço («Página não encontrada»)
          navigateFallbackDenylist: [/^\/api\//, /^\/_estado/, /^\/health/, /^\/linhas/, /^\/paragens/, /^\/linha\//, /^\/paragem\//, /^\/greves/, /^\/incendios/, /^\/fogos/, /^\/pesquisa/, /^\/poveira/, /^\/diagnostico/, /^\/sitemap/, /^\/robots/, /^\/llms/, /^\/\.well-known/, /^\/novidades\//, /^\/comprovativo\//, /^\/avisos\//, /^\/fontes\//, /^\/aeroporto/, /^\/hospita/, /^\/universidade/, /^\/cidade/, /^\/cidades/, /^\/(en|de|fr|es|it|nl|pl)(\/|$)/, /\/[^/?]+\.[^/]+$/],
        },
        manifest: {
          id: '/',
          name: 'PAROU — Transportes em tempo real',
          short_name: 'PAROU',
          description: 'Próximos autocarros, metro e comboios perto de ti, horários, greves e alertas em Portugal. Gratuito e sem fins lucrativos.',
          lang: 'pt-PT',
          theme_color: '#FFFFFF',
          background_color: '#FFFFFF',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/?origem=app',
          scope: '/',
          categories: ['travel', 'navigation', 'utilities'],
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
          shortcuts: [
            { name: 'Perto', url: '/?origem=atalho', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
            { name: 'Horários', url: '/transportes', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
            { name: 'Notícias', url: '/alertas', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
          ],
        },
        devOptions: {
          enabled: false,
        },
      })
    );
  }

  return {
    plugins,
    resolve: {
      alias: {
        '@': path.resolve(process.cwd(), 'src'),
      },
    },
    build: {
      // Vite 8 / Rolldown: o objecto manualChunks já não existe; codeSplitting.groups junta os ícones e os vendors.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor-react', test: /node_modules[\\/](?:react|react-dom|scheduler)(?:[\\/]|$)/, priority: 30 },
              { name: 'icons', test: /node_modules[\\/]lucide-react(?:[\\/]|$)/, priority: 20 },
              { name: 'vendor-leaflet', test: /node_modules[\\/]leaflet(?:[\\/]|$)/, priority: 20 },
            ],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
