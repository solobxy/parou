import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useVoltarFecha } from '../utils/janelas';
import { empilharJanela, janelaNoTopo } from './Folha';
import { loginWithEmail, registerWithEmail, pedirRecuperacao, redefinirPalavraPasse } from '../services/conta';
import { BotaoFechar } from './BotaoFechar';
import { t } from '../i18n';
import { CampoIsco } from './CampoIsco';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  /** Código do link de recuperação (?redefinir=...), quando a pessoa chega pelo email */
  codigoRedefinir?: string | null;
}

type Modo = 'login' | 'register' | 'forgot' | 'reset';

export const LoginModal: React.FC<LoginModalProps> = ({ isOpen, onClose, onSuccess, codigoRedefinir }) => {
  const [mode, setMode] = useState<Modo>(codigoRedefinir ? 'reset' : 'login');
  const [aviso, setAviso] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [verPalavra, setVerPalavra] = useState(false);
  // Email ou palavra-passe errados: os dois caminhos a seguir aparecem logo por baixo do erro
  const [falhouEntrar, setFalhouEntrar] = useState(false);
  // A janela já está montada quando o código do email chega: sem isto abria no «Iniciar sessão» e ninguém que já tivesse
  // usado a PAROU conseguia mudar a palavra-passe (comentário no Reddit, 29/12/2026)
  useEffect(() => { if (codigoRedefinir) { setMode('reset'); setErrorMsg(''); setAviso(''); setPassword(''); } }, [codigoRedefinir]);

  useVoltarFecha(isOpen, onClose);
  useEffect(() => {
    if (!isOpen) return;
    const eu = {};
    const sair = empilharJanela(eu);
    const aoTecla = (e: KeyboardEvent) => {
      if (!janelaNoTopo(eu) || e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', aoTecla, true);
    return () => {
      sair();
      document.removeEventListener('keydown', aoTecla, true);
    };
  }, [isOpen, onClose]);
  if (!isOpen || typeof document === 'undefined') return null;

  const mudarModo = (m: Modo) => { setMode(m); setErrorMsg(''); setAviso(''); setFalhouEntrar(false); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setAviso('');
    setFalhouEntrar(false);

    if (mode === 'forgot') {
      if (!email.trim()) { setErrorMsg('Escreve o teu email.'); return; }
      setLoading(true);
      try {
        const enviado = await pedirRecuperacao(email.trim());
        if (enviado) setAviso('Se existir uma conta com este email, enviámos um link para criares uma palavra-passe nova. Vê também o lixo eletrónico.');
        else setErrorMsg('A recuperação por email ainda não está ativa. Escreve para diniscash@gmail.com e ajudamos.');
      } catch (err: any) {
        setErrorMsg(err?.message || 'Não foi possível concluir. Tenta outra vez.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (password.length < 8) { setErrorMsg('A palavra-passe tem de ter pelo menos 8 caracteres.'); return; }
      setLoading(true);
      try {
        await redefinirPalavraPasse(codigoRedefinir || '', password);
        if (onSuccess) onSuccess();
        onClose();
      } catch (err: any) {
        setErrorMsg(err?.message || 'Não foi possível concluir. Tenta outra vez.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!email.trim() || !password.trim()) {
      setErrorMsg('Preencha todos os campos.');
      return;
    }

    if (mode === 'register' && password.length < 8) {
      setErrorMsg('A palavra-passe tem de ter pelo menos 8 caracteres.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        if (!name.trim()) {
          setErrorMsg('Insira o seu nome.');
          setLoading(false);
          return;
        }
        await registerWithEmail(email.trim(), password, name.trim());
      } else {
        await loginWithEmail(email.trim(), password);
      }
      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      // O servidor já responde em português com uma mensagem clara
      setErrorMsg(err?.message || 'Não foi possível concluir. Tenta outra vez.');
      setFalhouEntrar(mode === 'login' && err?.codigo === 'credenciais');
    } finally {
      setLoading(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/45 sm:backdrop-blur-[8px] p-4 pt-[max(3rem,env(safe-area-inset-top))] sm:pt-4 overflow-y-auto">
      <div 
        className="d6-folha relative sm:my-auto w-full max-w-sm rounded-[24px] border p-5 text-[var(--d6-ink)]"
        role="dialog"
        aria-modal="true"
      >
        <BotaoFechar onClick={onClose} className="absolute right-2 top-2" />

        <div className="pb-3 pr-10 border-b border-[#E6E6E3]">
          <h3 className="text-lg font-bold text-[#111111]">
            {mode === 'login' ? t('Iniciar sessão') : mode === 'register' ? t('Criar conta') : mode === 'forgot' ? t('Recuperar palavra-passe') : t('Nova palavra-passe')}
          </h3>
        </div>

        {/* Mode Switcher */}
        {(mode === 'login' || mode === 'register') && (
          <div className="flex rounded-full bg-[#F4F4F2] p-1 border border-[#E6E6E3] my-3.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => mudarModo('login')}
              className={`flex-1 py-1.5 rounded-[6px] transition-colors cursor-pointer min-h-[44px] ${
                mode === 'login' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#5C5C5C] hover:text-[#111111]'
              }`}
            >
              {t('Iniciar sessão')}
            </button>
            <button
              type="button"
              onClick={() => mudarModo('register')}
              className={`flex-1 py-1.5 rounded-[6px] transition-colors cursor-pointer min-h-[44px] ${
                mode === 'register' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#5C5C5C] hover:text-[#111111]'
              }`}
            >
              {t('Criar conta')}
            </button>
          </div>
        )}

        {mode === 'forgot' && (
          <p className="text-[14px] leading-snug text-[#5C5C5C] my-3">{t('Escreve o email da tua conta e enviamos-te um link para criares uma palavra-passe nova.')}</p>
        )}
        {mode === 'reset' && (
          <p className="text-[14px] leading-snug text-[#5C5C5C] my-3">{t('Escolhe uma palavra-passe nova para a tua conta.')}</p>
        )}

        {errorMsg && (
          <div role="alert" className="mb-3 p-2.5 rounded-[8px] bg-[#F4F4F2] border border-[#D92D20] text-[13px] text-[#B42318] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 stroke-[2] shrink-0" />
            <span>{t(errorMsg)}</span>
          </div>
        )}
        {falhouEntrar && (
          <div className="mb-3 -mt-1 flex flex-wrap gap-2" data-teste="entrar-falhou">
            <button type="button" onClick={() => mudarModo('forgot')} className="flex-1 min-h-[44px] px-3 rounded-[8px] border border-[#D5D5D0] bg-[#FFFFFF] text-[13px] font-semibold text-[#111111] cursor-pointer">{t('Recuperar')}</button>
            <button type="button" onClick={() => mudarModo('register')} className="flex-1 min-h-[44px] px-3 rounded-[8px] border border-[#D5D5D0] bg-[#FFFFFF] text-[13px] font-semibold text-[#111111] cursor-pointer">{t('Criar conta')}</button>
          </div>
        )}
        {aviso && (
          <div role="status" className="mb-3 p-2.5 rounded-[8px] bg-[#F4F4F2] border border-[#E6E6E3] text-[13px] leading-snug text-[#111111]">
            {t(aviso)}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <CampoIsco />
          {mode === 'register' && (
            <div>
              <label className="block text-[13px] font-semibold text-[#5C5C5C] mb-1">
                {t('Nome')}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('O teu nome')}
                autoComplete="name"
                maxLength={60}
                className="w-full px-3 py-2 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[8px] text-[16px] text-[#111111] placeholder-[#6B6B6B] focus:outline-none focus:border-[#111111] min-h-[48px]"
              />
            </div>
          )}

          {mode !== 'reset' && (
            <div>
              <label className="block text-[13px] font-semibold text-[#5C5C5C] mb-1">
                {t('Email')}
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="exemplo@email.pt"
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full px-3 py-2 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[8px] text-[16px] text-[#111111] placeholder-[#6B6B6B] focus:outline-none focus:border-[#111111] min-h-[48px]"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div>
              <label className="block text-[13px] font-semibold text-[#5C5C5C] mb-1">
                {mode === 'reset' ? t('Palavra-passe nova') : t('Palavra-passe')}
              </label>
              <div className="relative">
              <input
                type={verPalavra ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'login' ? '' : t('Mínimo 8 caracteres')}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full pr-12 pl-3 py-2 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[8px] text-[16px] text-[#111111] placeholder-[#6B6B6B] focus:outline-none focus:border-[#111111] min-h-[48px]"
              />
              <button
                type="button"
                onClick={() => setVerPalavra((v) => !v)}
                aria-pressed={verPalavra}
                aria-label={verPalavra ? t('Esconder palavra-passe') : t('Mostrar palavra-passe')}
                className="absolute right-0 top-0 w-12 h-full flex items-center justify-center text-[#5C5C5C] cursor-pointer"
              >
                {verPalavra ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
              </div>
            </div>
          )}

          {mode === 'login' && (
            <button
              type="button"
              onClick={() => mudarModo('forgot')}
              className="text-[13px] font-semibold text-[#5C5C5C] underline cursor-pointer min-h-[40px]"
            >
              {t('Esqueci-me da palavra-passe')}
            </button>
          )}

          {/* Primary Action Button: Brand chamfer */}
          <button
            type="submit"
            disabled={loading}
            className="w-full mt-3 py-2.5 px-4 rounded-[8px] brand-chamfer bg-[#FF6B1A] text-[#111111] text-[15px] font-bold min-h-[48px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin stroke-[2]" />
                <span>{t('A processar...')}</span>
              </>
            ) : mode === 'login' ? (
              <span>{t('Entrar')}</span>
            ) : mode === 'register' ? (
              <span>{t('Criar conta')}</span>
            ) : mode === 'forgot' ? (
              <span>{t('Enviar link')}</span>
            ) : (
              <span>{t('Guardar palavra-passe')}</span>
            )}
          </button>

          {mode === 'forgot' && (
            <button
              type="button"
              onClick={() => mudarModo('login')}
              className="w-full text-[12px] font-semibold text-[#5C5C5C] underline cursor-pointer min-h-[36px]"
            >
              {t('Voltar a iniciar sessão')}
            </button>
          )}
        </form>
      </div>
    </div>,
    document.body,
  );
};
