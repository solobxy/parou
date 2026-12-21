import React from 'react';
import { TriangleAlert, Newspaper, Compass, Clock, Users } from 'lucide-react';
import { t } from '../i18n';

export type MobileTab = 'mapa' | 'reports' | 'perto' | 'horarios' | 'favoritos' | 'alertas' | 'catalogo' | 'filtros' | 'reclamacoes' | 'comunidade';

interface MobileNavProps {
  activeMobileView: MobileTab;
  onMobileViewChange: (view: MobileTab) => void;
  onOpenReportModal: () => void;
  totalAlertsCount: number;
  activeFiltersCount?: number;
  favoritesCount?: number;
}

export const MobileNav: React.FC<MobileNavProps> = ({
  activeMobileView,
  onMobileViewChange,
}) => {
  // Ordem: o que se usa mais, à esquerda. Os Favoritos vivem dentro do Perto (estrela no topo do Perto).
  const tabs: Array<{ id: MobileTab; label: string; icon: React.ElementType }> = [
    { id: 'perto' as MobileTab, label: 'Perto', icon: Compass },
    { id: 'horarios' as MobileTab, label: 'Horários', icon: Clock },
    { id: 'mapa' as MobileTab, label: 'Alertas', icon: TriangleAlert },
    { id: 'alertas' as MobileTab, label: 'Notícias', icon: Newspaper },
    { id: 'comunidade' as MobileTab, label: 'Comunidade', icon: Users },
  ];

  return (
    <nav
      aria-label={t('Navegação inferior')}
      className="d6-tabbar lg:hidden fixed bottom-0 left-0 right-0 z-40 pb-[env(safe-area-inset-bottom)] w-full overflow-hidden"
    >
      <div className="grid grid-cols-5 items-center h-16 max-w-lg mx-auto px-0 min-[360px]:px-1 gap-0 min-[360px]:gap-0.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          // As ocorrências da comunidade vivem dentro do Mapa e os Favoritos dentro do Perto
          const isActive = activeMobileView === tab.id
            || (tab.id === 'mapa' && activeMobileView === 'reports')
            || (tab.id === 'perto' && activeMobileView === 'favoritos');

          return (
            <button
              key={tab.id}
              onClick={() => onMobileViewChange(tab.id)}
              className={`min-h-[56px] min-w-0 flex flex-col items-center justify-center transition-transform duration-150 active:scale-95 relative cursor-pointer py-1 ${
                isActive ? 'text-[var(--d6-ink)]' : 'text-[var(--d6-ink-soft)]'
              }`}
              aria-label={t(tab.label)}
              aria-current={isActive ? 'page' : undefined}
            >
              <div className={`d6-tab-capsula ${isActive ? 'd6-tab-capsula-ativa' : ''}`}>
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.35]' : 'stroke-[2]'}`} />
              </div>
              <span className={`text-[12px] max-[340px]:text-[11px] mt-1 leading-none tracking-[-0.01em] max-[340px]:tracking-[-0.045em] max-w-full truncate max-[340px]:max-w-none max-[340px]:overflow-visible ${isActive ? 'font-semibold text-[var(--d6-ink)]' : 'font-medium text-[var(--d6-muted)]'}`}>
                {t(tab.label)}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
