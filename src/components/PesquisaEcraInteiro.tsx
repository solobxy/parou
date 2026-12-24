// Pesquisa de locais em ecrã inteiro (telemóvel). Por cima do mapa a lista ficava espremida entre a caixa, os avisos e o
// teclado: viam-se duas ou três linhas cortadas. Aqui a lista ocupa tudo o que o teclado deixa ver, como no Google Maps.
import React, { useRef } from 'react';
import { ArrowLeft, RefreshCw, Search } from 'lucide-react';
import { t } from '../i18n';
import { InputPesquisa } from './InputPesquisa';
import { ConteudoSugestao } from './SugestaoDestino';
import { DestinosRecentes } from './DestinosRecentes';
import { useVoltarFecha } from '../utils/janelas';
import { useAreaVisivel } from '../hooks/useAreaVisivel';
import type { DestinationSuggestion } from '../types/perto';

export type EstadoPesquisa = 'a-procurar' | 'pronto' | 'erro';

interface Props {
  valor: string;
  onTexto: (v: string) => void;
  onLimpar: () => void;
  onFechar: () => void;
  onEscolher: (s: DestinationSuggestion) => void;
  onTentarOutraVez: () => void;
  sugestoes: DestinationSuggestion[];
  estado: EstadoPesquisa;
  placeholder: string;
  /** Título por cima da lista ("De onde partes?") e o que vem por baixo dele ("Para Campanhã") */
  titulo?: string;
  subtitulo?: string;
  /** Opções antes dos resultados (por exemplo, partir da última posição conhecida) */
  extra?: React.ReactNode;
  /** Onde a pessoa está, para a distância das pesquisas recentes */
  aqui?: { latitude: number; longitude: number } | null;
  /** Local a deixar fora das pesquisas recentes (o destino, quando se pergunta de onde se parte) */
  fora?: DestinationSuggestion | null;
}

export const PesquisaEcraInteiro: React.FC<Props> = ({
  valor, onTexto, onLimpar, onFechar, onEscolher, onTentarOutraVez, sugestoes, estado, placeholder, titulo, subtitulo, extra, aqui, fora,
}) => {
  useVoltarFecha(true, onFechar);
  const visivel = useAreaVisivel();
  const caixaRef = useRef<HTMLDivElement>(null);
  const texto = valor.trim();
  const curto = texto.length < 2;

  // Ao deslizar a lista, o teclado desce para se verem mais resultados (como nos mapas do telemóvel)
  const tirarTeclado = () => {
    const el = document.activeElement as HTMLElement | null;
    if (el && el.tagName === 'INPUT' && caixaRef.current?.contains(el)) el.blur();
  };

  return (
    <div
      ref={caixaRef}
      role="dialog"
      aria-modal="true"
      aria-label={titulo || placeholder}
      data-teste="pesquisa-ecra-inteiro"
      className="folha-entra lg:hidden fixed inset-x-0 top-0 bottom-0 z-[70] flex flex-col bg-[#FFFFFF] pt-[env(safe-area-inset-top)]"
      style={visivel ? { top: visivel.top, bottom: 'auto', height: visivel.h } : undefined}
    >
      <div className="shrink-0 flex items-center gap-1 pl-1 pr-3 pt-2 pb-2 border-b border-[#E6E6E3]">
        <button
          type="button"
          onClick={onFechar}
          aria-label={t('Voltar')}
          data-teste="pesquisa-voltar"
          className="shrink-0 w-11 h-11 rounded-full flex items-center justify-center text-[#111111] active:bg-[#F4F4F2] cursor-pointer"
        >
          <ArrowLeft className="w-[22px] h-[22px] stroke-[2.25]" />
        </button>
        <div className="relative flex-1 min-w-0 flex items-center h-12 rounded-[12px] bg-[#F4F4F2] border border-[#E6E6E3] focus-within:border-[#111111] transition-colors">
          <Search className="absolute left-3 w-[18px] h-[18px] text-[#5C5C5C] stroke-[2] pointer-events-none" aria-hidden="true" />
          <InputPesquisa
            autoFocus
            valor={valor}
            onTexto={onTexto}
            onLimpar={onLimpar}
            onEnter={() => { if (sugestoes.length) onEscolher(sugestoes[0]); else tirarTeclado(); }}
            placeholder={placeholder}
            className="w-full h-full pl-10 pr-11 bg-transparent text-[16px] text-[#111111] placeholder-[#5C5C5C] focus:outline-none"
            classeLimpar="absolute right-1 w-10 h-10 flex items-center justify-center rounded-full text-[#5C5C5C] active:bg-[#E6E6E3] cursor-pointer"
            rotuloLimpar={t('Limpar pesquisa')}
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]" onTouchMove={tirarTeclado}>
        {titulo && (
          <div className="px-4 pt-4 pb-1">
            <h2 className="text-[17px] font-bold text-[#111111] leading-tight">{titulo}</h2>
            {subtitulo && <p className="mt-0.5 text-[14px] text-[#5C5C5C] truncate" data-teste="destino-pendente">{subtitulo}</p>}
          </div>
        )}
        {extra && <div className="px-4 pt-3">{extra}</div>}

        {sugestoes.length > 0 ? (
          <ul className="divide-y divide-[#E6E6E3]" data-teste="pesquisa-resultados" aria-live="polite">
            {sugestoes.map((sug, k) => (
              <li key={`${sug.id}-${k}`}>
                <button
                  type="button"
                  // o toque não tira o cursor ao campo antes de a escolha ser feita (o teclado não salta)
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onEscolher(sug)}
                  className="w-full text-left px-4 py-3 min-h-[64px] flex items-center gap-3 active:bg-[#F4F4F2] hover:bg-[#F4F4F2] cursor-pointer"
                >
                  <ConteudoSugestao s={sug} ecra />
                </button>
              </li>
            ))}
          </ul>
        ) : curto ? (
          <DestinosRecentes
            ecra
            aqui={aqui}
            fora={fora}
            onEscolher={onEscolher}
            vazio={!extra && (
              <p className="px-4 pt-5 text-[15px] text-[#5C5C5C] leading-snug">{t('Escreve uma rua, uma localidade, uma paragem ou uma estação.')}</p>
            )}
          />
        ) : estado === 'erro' ? (
          <div className="px-4 pt-5" role="alert">
            <p className="text-[15px] text-[#111111] leading-snug">{t('Não foi possível pesquisar agora. Verifica a ligação e tenta outra vez.')}</p>
            <button
              type="button"
              onClick={onTentarOutraVez}
              className="mt-3 h-11 px-4 rounded-[12px] bg-[#111111] text-[#FFFFFF] text-[15px] font-semibold cursor-pointer active:opacity-90"
            >
              {t('Tentar outra vez')}
            </button>
          </div>
        ) : estado === 'a-procurar' ? (
          <p className="px-4 pt-5 text-[15px] text-[#5C5C5C] flex items-center gap-2" aria-live="polite">
            <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none stroke-[2] shrink-0" aria-hidden="true" />
            {t('A procurar…')}
          </p>
        ) : (
          <p className="px-4 pt-5 text-[15px] text-[#5C5C5C] leading-snug" aria-live="polite">
            {t('Não encontrámos «{t}». Tenta outro nome ou morada.', { t: texto })}
          </p>
        )}
      </div>
    </div>
  );
};
