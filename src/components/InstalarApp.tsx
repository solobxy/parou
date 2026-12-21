import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { t } from '../i18n';
import { browserIosNoAparelho, eIosNoAparelho } from '../utils/dispositivoIos';

// Convite discreto para instalar a PAROU no ecrã principal (abre como uma app, mais rápida,
// e no iPhone os dados guardados deixam de ser apagados pelo Safari ao fim de 7 dias).
// Não aparece se já estiver instalada ou se a pessoa o fechou.

const CHAVE_FECHADO = 'parou_instalar_fechado';

// O pedido de instalação do browser é apanhado logo no index.html (window.__parouInstalar),
// porque pode chegar antes de a app carregar. Aqui só o lemos.
function pedidoGuardado(): any {
  try { return (window as any).__parouInstalar || null; } catch { return null; }
}
function limparPedido() {
  try { (window as any).__parouInstalar = null; } catch {}
}
if (typeof window !== 'undefined' && !('__parouInstalar' in window)) {
  // Recurso (ex.: index.html antigo em cache)
  window.addEventListener('beforeinstallprompt', (e: any) => {
    e.preventDefault();
    (window as any).__parouInstalar = e;
    window.dispatchEvent(new CustomEvent('parou_pode_instalar'));
  });
}

/** Espera um pouco pelo pedido do browser (o Chrome só o dá depois de alguns segundos na página) */
function esperarPedido(ms: number): Promise<any> {
  const ja = pedidoGuardado();
  if (ja) return Promise.resolve(ja);
  return new Promise((resolve) => {
    const t = setTimeout(() => { window.removeEventListener('parou_pode_instalar', ok); resolve(null); }, ms);
    const ok = () => { clearTimeout(t); window.removeEventListener('parou_pode_instalar', ok); resolve(pedidoGuardado()); };
    window.addEventListener('parou_pode_instalar', ok);
  });
}

/** Está a correr dentro da app instalada (PWA ou app Android da Play Store)? */
function jaInstalada(): boolean {
  try {
    if (new URLSearchParams(window.location.search).get('origem') === 'android') sessionStorage.setItem('parou_na_app', '1');
    if (document.referrer.startsWith('android-app://')) sessionStorage.setItem('parou_na_app', '1');
  } catch {}
  try {
    return window.matchMedia('(display-mode: standalone)').matches
      || window.matchMedia('(display-mode: fullscreen)').matches
      || window.matchMedia('(display-mode: minimal-ui)').matches
      || (navigator as any).standalone === true
      || sessionStorage.getItem('parou_na_app') === '1';
  } catch {
    return false;
  }
}

function eSamsung(): boolean {
  return typeof navigator !== 'undefined' && /SamsungBrowser/i.test(navigator.userAgent || '');
}

/** Abre esta mesma página no Chrome (a app instalada pelo Chrome vem assinada pela Google e não leva aviso do Play Protect). */
export function enderecoChrome(): string {
  try {
    const { host, pathname, search, protocol } = window.location;
    const completo = encodeURIComponent(`${protocol}//${host}${pathname}${search}`);
    return `intent://${host}${pathname}${search}#Intent;scheme=${protocol.replace(':', '')};package=com.android.chrome;S.browser_fallback_url=${completo};end`;
  } catch { return 'https://parou.pt/'; }
}

/** iPhone, iPad e iPod em qualquer browser (Safari, Chrome, Firefox, Edge) e iPadOS que se apresenta como Mac. */
export function eIphone(): boolean {
  return eIosNoAparelho();
}

/** Estado partilhado da instalação (o cartão nos Favoritos e o botão no topo usam o mesmo).
 *  No site aparece sempre (mesmo para quem já instalou); dentro da app instalada nunca. */
export function useInstalarApp() {
  const [podeInstalar, setPodeInstalar] = useState<boolean>(() => Boolean(pedidoGuardado()));
  const naApp = (() => { try { return jaInstalada(); } catch { return false; } })();

  useEffect(() => {
    const aoPoder = () => setPodeInstalar(true);
    window.addEventListener('parou_pode_instalar', aoPoder);
    return () => window.removeEventListener('parou_pode_instalar', aoPoder);
  }, []);

  const iphone = typeof navigator !== 'undefined' && eIphone();
  const android = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
  const disponivel = !naApp;

  /** Abre o pedido do browser se houver; senão devolve 'passos' (mostrar como fazer). */
  const instalar = async (opcoes?: { aqui?: boolean }): Promise<'aceite' | 'recusado' | 'passos'> => {
    // No Samsung Internet a instalação gera o aviso "App insegura bloqueada" do Play Protect:
    // primeiro oferecemos o Chrome (sem aviso); a pessoa pode escolher instalar ali mesmo.
    if (eSamsung() && !opcoes?.aqui) return 'passos';
    // Abre diretamente o pedido nativo do telemóvel ("Instalar app"). Se o browser ainda não o
    // deu, espera um instante (o toque continua válido uns segundos) antes de mostrar os passos.
    const pedido = pedidoGuardado() || (iphone ? null : await esperarPedido(2500));
    if (pedido) {
      try {
        await pedido.prompt();
        const r = await pedido.userChoice;
        limparPedido();
        setPodeInstalar(false);
        return r?.outcome === 'accepted' ? 'aceite' : 'recusado';
      } catch {
        limparPedido();
        setPodeInstalar(false);
      }
    }
    return 'passos';
  };

  const plataforma: 'iphone' | 'android' | 'computador' = iphone ? 'iphone' : android ? 'android' : 'computador';
  return { disponivel, podeInstalar, plataforma, iphone: iphone && !podeInstalar, android: android && !podeInstalar, instalar };
}

export const PassosIphone: React.FC = () => {
  const browser = browserIosNoAparelho();
  if (browser === 'chrome') {
    return (
      <ol className="text-[13.5px] text-[#111111] space-y-1.5 list-decimal pl-4">
        <li>{t('Toca em Partilhar na barra de endereço')} <Share className="w-3.5 h-3.5 inline -mt-0.5" /> {t('(ou no menu ⋯).')}</li>
        <li>{t('Escolhe')} <strong>{t('Adicionar ao ecrã principal')}</strong>.</li>
        <li>{t('Toca em')} <strong>{t('Adicionar')}</strong>.</li>
      </ol>
    );
  }
  if (browser === 'firefox' || browser === 'edge') {
    return (
      <ol className="text-[13.5px] text-[#111111] space-y-1.5 list-decimal pl-4">
        <li>{t('Toca no menu do browser e depois em')} <strong>{t('Partilhar')}</strong> <Share className="w-3.5 h-3.5 inline -mt-0.5" />.</li>
        <li>{t('Escolhe')} <strong>{t('Adicionar ao ecrã principal')}</strong>.</li>
        <li>{t('Toca em')} <strong>{t('Adicionar')}</strong>.</li>
      </ol>
    );
  }
  return (
    <ol className="text-[13.5px] text-[#111111] space-y-1.5 list-decimal pl-4">
      <li>{t('Toca em')} <strong>⋯</strong> {t('e depois em')} <strong>{t('Partilhar')}</strong> <Share className="w-3.5 h-3.5 inline -mt-0.5" />. {t('Nas versões anteriores, Partilhar está na barra do Safari.')}</li>
      <li>{t('Escolhe')} <strong>{t('Adicionar ao ecrã principal')}</strong>.</li>
      <li>{t('Toca em')} <strong>{t('Adicionar')}</strong>.</li>
    </ol>
  );
};

const AvisoSamsung: React.FC<{ onAqui?: () => void }> = ({ onAqui }) => (
  <div className="mb-2.5 rounded-[10px] bg-[#FFF6E5] border border-[#F3DDB0] p-2.5" data-teste="aviso-samsung">
    <p className="text-[12.5px] leading-snug text-[#111111]">
      {t('No Samsung Internet o Google Play Protect pode mostrar «App insegura bloqueada». É um falso alarme, mas no Chrome a instalação faz-se sem avisos.')}
    </p>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <a href={enderecoChrome()} className="h-10 px-3.5 rounded-[10px] bg-[#111111] text-[#FFFFFF] text-[13px] font-semibold inline-flex items-center" data-teste="abrir-no-chrome">{t('Abrir no Chrome')}</a>
      {onAqui && <button type="button" onClick={onAqui} className="h-10 px-2 text-[12.5px] font-semibold text-[#4A4A4A] underline underline-offset-2 cursor-pointer" data-teste="instalar-aqui">{t('Instalar aqui mesmo')}</button>}
    </div>
    <p className="mt-1.5 text-[12px] text-[#5C5C5C] leading-snug">{t('Se aparecer o aviso, toca em «Mais detalhes» e depois em «Instalar mesmo assim».')}</p>
  </div>
);

export const PassosAndroid: React.FC<{ onAqui?: () => void }> = ({ onAqui }) => (
  <>
  {eSamsung() && <AvisoSamsung onAqui={onAqui} />}
  <ol className="text-[12.5px] text-[#111111] space-y-1 list-decimal pl-4">
    <li>Toca no menu <strong>⋮</strong> do browser (canto superior direito).</li>
    <li>Escolhe <strong>Instalar app</strong> {t('ou')} <strong>Adicionar ao ecrã principal</strong>.</li>
    <li>Confirma em <strong>{t('Instalar')}</strong>.</li>
    <li className="list-none -ml-4 pt-1 text-[#5C5C5C]">Se já a instalaste, abre-a pelo ícone <strong>PAROU</strong> no ecrã principal.</li>
  </ol>
  </>
);

export const PassosComputador: React.FC = () => (
  <ol className="text-[12.5px] text-[#111111] space-y-1 list-decimal pl-4">
    <li>No <strong>Chrome</strong> ou no <strong>Edge</strong>: toca no ícone de instalar na barra do endereço (ou menu › <strong>Instalar PAROU</strong>).</li>
    <li>No <strong>Safari</strong> (Mac): menu Ficheiro › <strong>Adicionar à Dock</strong>.</li>
  </ol>
);

/** Botão compacto para o topo da página */
export const BotaoInstalar: React.FC = () => {
  const { disponivel, plataforma, instalar } = useInstalarApp();
  const [verPassos, setVerPassos] = useState(false);
  const [aEsperar, setAEsperar] = useState(false);
  if (!disponivel) return null;
  const tocar = async () => {
    if (aEsperar) return;
    if (verPassos) { setVerPassos(false); return; }
    setAEsperar(true);
    const r = await instalar();
    setAEsperar(false);
    if (r === 'passos') setVerPassos(true);
  };
  const instalarAqui = async () => {
    setVerPassos(false);
    const r = await instalar({ aqui: true });
    if (r === 'passos') setVerPassos(true);
  };
  return (
    <div className="relative max-[339px]:hidden">
      <button
        onClick={tocar}
        className="w-10 h-10 min-[420px]:w-11 min-[420px]:h-11 flex items-center justify-center bg-[#F4F4F2] hover:bg-[#E6E6E3] border border-[#E6E6E3] rounded-[10px] text-[#111111] transition-colors cursor-pointer"
        aria-label={t('Instalar a app PAROU')}
        title={t('Instalar a app')}
        data-teste="instalar-topo"
      >
        <Download className={`w-5 h-5 stroke-[2.25] ${aEsperar ? 'animate-pulse' : ''}`} />
      </button>
      {verPassos && (
        <>
          <button className="fixed inset-0 z-40 cursor-default" aria-label={t('Fechar')} onClick={() => setVerPassos(false)} />
          <div className="fixed right-3 top-[64px] z-50 w-[min(300px,calc(100vw-24px))] rounded-[12px] border border-[#E6E6E3] bg-[#FFFFFF] p-3.5 shadow-lg" role="dialog" aria-label={t('Como instalar')}>
            <div className="flex items-center gap-2.5 mb-2">
              <img src="/icon-192.png" alt="" className="w-8 h-8 rounded-[8px]" />
              <div className="text-[13.5px] font-semibold text-[#111111] leading-tight">Instalar a PAROU{plataforma === 'iphone' ? ` ${t('no iPhone ou iPad')}` : ''}</div>
            </div>
            {plataforma === 'iphone' ? <PassosIphone /> : plataforma === 'android' ? <PassosAndroid onAqui={() => void instalarAqui()} /> : <PassosComputador />}
          </div>
        </>
      )}
    </div>
  );
};

/** Botão simples de instalar, dentro da própria página (para quem tem o ecrã muito ampliado e não vê o do topo).
 *  Não aparece dentro da app instalada. Se o browser não deixar instalar com um toque, mostra os passos por baixo. */
export const BotaoInstalarPagina: React.FC = () => {
  const { disponivel, plataforma, instalar } = useInstalarApp();
  const [verPassos, setVerPassos] = useState(false);
  const [aEsperar, setAEsperar] = useState(false);
  if (!disponivel) return null;
  const tocar = async () => {
    if (aEsperar) return;
    if (verPassos) { setVerPassos(false); return; }
    setAEsperar(true);
    const r = await instalar();
    setAEsperar(false);
    if (r === 'passos') setVerPassos(true);
  };
  const instalarAqui = async () => {
    setVerPassos(false);
    const r = await instalar({ aqui: true });
    if (r === 'passos') setVerPassos(true);
  };
  return (
    <div data-teste="instalar-pagina">
      <button
        type="button"
        onClick={() => void tocar()}
        aria-expanded={verPassos}
        data-teste="instalar-pagina-botao"
        className="w-full sm:w-auto min-h-11 px-4 rounded-[10px] bg-[#111111] text-[#FFFFFF] text-[14.5px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
      >
        <Download className={`w-[18px] h-[18px] shrink-0 stroke-[2.4] ${aEsperar ? 'animate-pulse' : ''}`} aria-hidden="true" />
        <span>{t('Instalar a app')}</span>
      </button>
      {verPassos && (
        <div className="mt-2.5 rounded-[12px] border border-[#E6E6E3] bg-[#FFFFFF] p-3.5" role="region" aria-label={t('Como instalar')}>
          <div className="flex items-center gap-2.5 mb-2">
            <img src="/icon-192.png" alt="" className="w-8 h-8 rounded-[8px]" />
            <div className="text-[13.5px] font-semibold text-[#111111] leading-tight">Instalar a PAROU{plataforma === 'iphone' ? ` ${t('no iPhone ou iPad')}` : ''}</div>
          </div>
          {plataforma === 'iphone' ? <PassosIphone /> : plataforma === 'android' ? <PassosAndroid onAqui={() => void instalarAqui()} /> : <PassosComputador />}
        </div>
      )}
    </div>
  );
};

export const InstalarApp: React.FC = () => {
  const [fechado, setFechado] = useState<boolean>(() => {
    try { return localStorage.getItem(CHAVE_FECHADO) === '1'; } catch { return false; }
  });
  const [verPassos, setVerPassos] = useState(false);
  const { disponivel, plataforma, podeInstalar, iphone, instalar: pedirInstalar } = useInstalarApp();
  const android = plataforma === 'android' && !podeInstalar;

  if (fechado || !disponivel) return null;

  const fechar = () => {
    setFechado(true);
    try { localStorage.setItem(CHAVE_FECHADO, '1'); } catch {}
  };

  const instalar = async () => {
    const r = await pedirInstalar();
    if (r === 'aceite') fechar();
    else if (r === 'passos') setVerPassos((v) => !v);
  };
  const instalarAqui = async () => {
    const r = await pedirInstalar({ aqui: true });
    if (r === 'aceite') fechar();
  };

  return (
    <div className="rounded-[14px] border border-[#E6E6E3] bg-[#FFFFFF] p-3.5">
      <div className="flex items-start gap-3">
        <img src="/icon-192.png" alt="" className="w-10 h-10 rounded-[10px] shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-[#111111] leading-snug">{t('Põe a PAROU no ecrã principal')}</div>
          <div className="text-[12.5px] text-[#5C5C5C] leading-snug mt-0.5">
            {t('Abre como uma app, num toque, e os teus favoritos ficam sempre guardados.')}
          </div>
          <button
            onClick={instalar}
            className="mt-2.5 h-9 px-3.5 rounded-[10px] bg-[#111111] text-[#FFFFFF] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {iphone ? <Share className="w-4 h-4" /> : <Download className="w-4 h-4" />}
            {iphone || android ? t('Como instalar') : t('Instalar')}
          </button>
          {verPassos && (
            <div className="mt-2.5">{plataforma === 'iphone' ? <PassosIphone /> : plataforma === 'android' ? <PassosAndroid onAqui={() => void instalarAqui()} /> : <PassosComputador />}</div>
          )}
        </div>
        <button onClick={fechar} className="shrink-0 w-10 h-10 -mr-2 -mt-2 rounded-full text-[#5C5C5C] flex items-center justify-center cursor-pointer" aria-label={t('Fechar')}>
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
