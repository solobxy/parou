// Uma sugestão da pesquisa "Para onde vais?": ícone do tipo de local, nome, tipo traduzido, onde fica e a distância.
// Antes todas tinham o mesmo alfinete e o texto vinha só em português ("Paragem · STCP").
import React from 'react';
import {
  Plane, ShoppingBag, ShoppingCart, Hospital, GraduationCap, School, Trophy, Trees, Waves, Landmark, Castle, Church, Hotel,
  TrainFront, Bus, Ship, MapPin, Building2, Mountain, Drama, Film, Library, Shield, Mail, Fish, PawPrint, FerrisWheel,
  Binoculars, Tent, Anchor, Signpost, House, Store, History,
} from 'lucide-react';
import { t, LOCALE } from '../i18n';
import { textoMetros } from '../utils/distancia';
import { formatTransitName } from '../utils/transitFormatter';
import type { DestinationSuggestion } from '../types/perto';

type Icone = React.ComponentType<{ className?: string }>;

const ICONE: Record<string, Icone> = {
  aeroporto: Plane, centro_comercial: ShoppingBag, grande_armazem: ShoppingBag, loja: Store, supermercado: ShoppingCart, mercado: ShoppingCart,
  hospital: Hospital, clinica: Hospital, centro_saude: Hospital, universidade: GraduationCap, faculdade: GraduationCap, escola: School,
  estadio: Trophy, pavilhao: Trophy, golfe: Trophy, parque: Trees, jardim: Trees, reserva: Trees, praia: Waves, parque_aquatico: Waves,
  museu: Landmark, monumento: Landmark, atracao: Landmark, cultura: Landmark, castelo: Castle, palacio: Castle, igreja: Church,
  hotel: Hotel, alojamento: Hotel, campismo: Tent, teatro: Drama, cinema: Film, biblioteca: Library, policia: Shield, bombeiros: Shield,
  tribunal: Building2, camara: Building2, servico_publico: Building2, embaixada: Building2, correios: Mail, aquario: Fish, zoo: PawPrint,
  parque_tematico: FerrisWheel, miradouro: Binoculars, pico: Mountain, cabo: Mountain, marina: Anchor, terminal_fluvial: Ship,
  terminal_autocarros: Bus, rua: Signpost, praca: Signpost, morada: House, cidade: Building2, vila: Building2, aldeia: House,
  bairro: House, localidade: House, ilha: Mountain,
};

/** Nome de cada tipo de local, em português (passa por t() para os outros idiomas) */
export const NOME_TIPO_LOCAL: Record<string, string> = {
  aeroporto: 'Aeroporto', centro_comercial: 'Centro comercial', grande_armazem: 'Grande armazém', loja: 'Loja', supermercado: 'Supermercado',
  hospital: 'Hospital', clinica: 'Clínica', centro_saude: 'Centro de saúde', universidade: 'Universidade', faculdade: 'Faculdade',
  escola: 'Escola', estadio: 'Estádio', pavilhao: 'Pavilhão', parque: 'Parque', jardim: 'Jardim', parque_aquatico: 'Parque aquático',
  marina: 'Marina', golfe: 'Golfe', reserva: 'Reserva natural', praia: 'Praia', pico: 'Pico', cabo: 'Cabo', zoo: 'Jardim zoológico',
  parque_tematico: 'Parque temático', aquario: 'Aquário', museu: 'Museu', cultura: 'Cultura', atracao: 'Atração', miradouro: 'Miradouro',
  hotel: 'Hotel', alojamento: 'Alojamento', campismo: 'Parque de campismo', castelo: 'Castelo', palacio: 'Palácio', monumento: 'Monumento',
  teatro: 'Teatro', cinema: 'Cinema', biblioteca: 'Biblioteca', mercado: 'Mercado', camara: 'Câmara municipal', tribunal: 'Tribunal',
  policia: 'Polícia', bombeiros: 'Bombeiros', correios: 'Correios', terminal_autocarros: 'Terminal de autocarros',
  terminal_fluvial: 'Terminal fluvial', embaixada: 'Embaixada', servico_publico: 'Serviço público', igreja: 'Igreja',
  cidade: 'Cidade', vila: 'Vila', aldeia: 'Aldeia', bairro: 'Bairro', localidade: 'Localidade', ilha: 'Ilha', praca: 'Praça', rua: 'Rua',
  estacao: 'Estação', paragem: 'Paragem', morada: 'Morada',
};

/** Ícone da sugestão: pelo tipo de local; nas estações, pelo meio de transporte que lá passa */
function iconeDe(s: DestinationSuggestion): Icone {
  if (s.category === 'estacao') {
    const ops = `${s.place || ''} ${s.subtitle || ''}`.toLowerCase();
    // Cais do Sodré e Barreiro têm barco, mas também comboio ou metro: aí fica o comboio
    if (!/\bcp\b|metro|fertagus/.test(ops) && /barco|transtejo|ttsl|soflusa|fluvial|atlantic ferries/.test(ops)) return Ship;
    return TrainFront;
  }
  if (s.category === 'paragem') return Bus;
  return (s.category && ICONE[s.category]) || MapPin;
}

/** Segunda linha: tipo traduzido e onde fica (ou os operadores); as versões antigas do servidor só mandam o subtítulo */
/** Ruas e moradas: o ícone já diz o que é; a linha fica toda para dizer onde (há centenas de «Rua da Igreja») */
const MORADA = new Set(['morada', 'rua', 'praca']);

export function subtituloSugestao(s: DestinationSuggestion): string {
  if (!s.category) return s.subtitle || '';
  if (MORADA.has(s.category) && s.place) {
    // o código postal não se parte ao meio («4510-» numa linha e «222» na outra)
    const onde = s.place.replace(/(\d{4})-(\d{3})/, '$1\u2060-\u2060$2');
    return s.approx ? `${onde} · ${t('número aproximado')}` : onde;
  }
  const tipo = NOME_TIPO_LOCAL[s.category] ? t(NOME_TIPO_LOCAL[s.category]) : '';
  return [tipo, s.place].filter(Boolean).join(' · ') || s.subtitle || '';
}

function distanciaCurta(m: number): string {
  if (m < 950) return textoMetros(Math.round(m / 10) * 10);
  const km = m / 1000;
  return `${km.toLocaleString(LOCALE, { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
}

/** Conteúdo de uma linha da lista (vai dentro do botão de cada sugestão). «ecra»: a pesquisa em ecrã inteiro do
 *  telemóvel, com letra maior e o subtítulo em até duas linhas (as moradas iguais distinguem-se pelo sítio e código) */
export const ConteudoSugestao: React.FC<{ s: DestinationSuggestion; grande?: boolean; ecra?: boolean; recente?: boolean }> = ({ s, grande, ecra, recente }) => {
  const Ic = recente ? History : iconeDe(s);
  const sub = subtituloSugestao(s);
  // Paragens da STCP e outras vêm TODAS EM MAIÚSCULAS nos horários: aqui leem-se como no resto da app
  const titulo = s.category === 'paragem' || s.category === 'estacao' ? formatTransitName(s.title) : s.title;
  const morada = MORADA.has(s.category || '');
  const temDistancia = typeof s.distanceFromUserMeters === 'number' && Number.isFinite(s.distanceFromUserMeters);
  if (ecra) {
    return (
      <>
        <span className="shrink-0 w-10 h-10 rounded-full bg-[#F4F4F2] flex items-center justify-center" aria-hidden="true">
          <Ic className="w-[18px] h-[18px] text-[#111111] stroke-[2]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] leading-snug font-semibold text-[#111111] line-clamp-2 break-words">{titulo}</span>
          {sub && <span className="block mt-0.5 text-[14px] leading-snug text-[#5C5C5C] line-clamp-2 break-words">{sub}</span>}
        </span>
        {temDistancia && (
          <span className="shrink-0 self-start mt-0.5 text-[13px] font-medium text-[#5C5C5C] tabular-nums pl-1 whitespace-nowrap">{distanciaCurta(s.distanceFromUserMeters as number)}</span>
        )}
      </>
    );
  }
  return (
    <>
      <span className="shrink-0 w-8 h-8 rounded-full bg-[#F4F4F2] flex items-center justify-center" aria-hidden="true">
        <Ic className="w-4 h-4 text-[#111111] stroke-[2]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block ${grande ? 'text-[14px]' : 'text-[13px]'} font-semibold text-[#111111] ${morada ? 'leading-snug line-clamp-2 break-words' : 'truncate'}`}>{titulo}</span>
        {sub && <span className={`block ${grande ? 'text-[12px]' : 'text-[12px]'} text-[#5C5C5C] ${morada ? 'leading-snug line-clamp-2 break-words' : 'truncate'}`}>{sub}</span>}
      </span>
      {temDistancia && (
        <span className="shrink-0 text-[12px] font-medium text-[#5C5C5C] tabular-nums pl-1">{distanciaCurta(s.distanceFromUserMeters as number)}</span>
      )}
    </>
  );
};
