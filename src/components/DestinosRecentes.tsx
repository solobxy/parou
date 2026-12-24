// Pesquisas recentes: aparecem com a caixa vazia, para voltar a um local sem o escrever outra vez.
import React, { useState } from 'react';
import { X } from 'lucide-react';
import { t } from '../i18n';
import { ConteudoSugestao } from './SugestaoDestino';
import { destinosRecentes, esquecerDestino, esquecerDestinos } from '../utils/destinosRecentes';
import type { DestinationSuggestion } from '../types/perto';

interface Props {
  aqui?: { latitude: number; longitude: number } | null;
  /** Não mostrar este (em «De onde partes?», o destino já escolhido) */
  fora?: DestinationSuggestion | null;
  onEscolher: (s: DestinationSuggestion) => void;
  /** Ecrã inteiro do telemóvel: linhas maiores, de lado a lado */
  ecra?: boolean;
  /** O que se mostra quando ainda não há nenhuma */
  vazio?: React.ReactNode;
}

export const DestinosRecentes: React.FC<Props> = ({ aqui, fora, onEscolher, ecra, vazio = null }) => {
  const [versao, setVersao] = useState(0);
  const lista = destinosRecentes(aqui, fora);
  void versao;
  if (!lista.length) return <>{vazio}</>;
  // o toque não tira o cursor ao campo (o teclado não salta e a lista do computador não se fecha antes da escolha)
  const segurar = (e: React.MouseEvent) => e.preventDefault();
  return (
    <section data-teste="destinos-recentes" onMouseDown={segurar}>
      <div className={`flex items-center justify-between gap-2 ${ecra ? 'pl-4 pr-2 pt-2' : 'pl-3 pr-1'}`}>
        <h2 className="text-[13px] font-semibold text-[#5C5C5C]">{t('Pesquisas recentes')}</h2>
        <button
          type="button"
          onClick={() => { esquecerDestinos(); setVersao((n) => n + 1); }}
          className="h-11 px-2 text-[13px] font-semibold text-[#111111] underline underline-offset-2 cursor-pointer"
        >
          {t('Limpar')}
        </button>
      </div>
      <ul className="divide-y divide-[#E6E6E3] border-t border-[#E6E6E3]">
        {lista.map((s) => (
          <li key={`${s.title}-${s.latitude}-${s.longitude}`} className="flex items-stretch">
            <button
              type="button"
              onClick={() => onEscolher(s)}
              className={`min-w-0 flex-1 text-left flex items-center active:bg-[#F4F4F2] hover:bg-[#F4F4F2] cursor-pointer ${ecra ? 'pl-4 pr-1 py-3 min-h-[64px] gap-3' : 'pl-3 pr-1 py-2.5 min-h-[48px] gap-2.5'}`}
            >
              <ConteudoSugestao s={s} ecra={ecra} recente />
            </button>
            <button
              type="button"
              onClick={() => { esquecerDestino(s); setVersao((n) => n + 1); }}
              aria-label={t('Tirar «{t}» das pesquisas recentes', { t: s.title })}
              className="shrink-0 w-11 flex items-center justify-center text-[#5C5C5C] active:bg-[#F4F4F2] hover:text-[#111111] cursor-pointer"
            >
              <X className="w-4 h-4 stroke-[2]" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};
