import React, { useState } from 'react';
import { ShieldCheck, Lock, HeartHandshake, Mail, KeyRound, ArrowRight, CheckCircle2 } from 'lucide-react';
import {
  registerWithEmail,
  resendVerification,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase';

interface AuthScreenProps {
  needsEmailVerification?: boolean;
  pendingEmail?: string | null;
  onRefreshVerification?: () => Promise<void>;
  onSignOutPending?: () => Promise<void>;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  needsEmailVerification,
  pendingEmail,
  onRefreshVerification,
  onSignOutPending,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [acceptedLgpd, setAcceptedLgpd] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  const handleGoogle = async () => {
    if (!acceptedLgpd) {
      setErrorMsg('Confirme a leitura da Política de Privacidade e LGPD para continuar.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('Janela de login fechada antes da conclusão.');
      } else {
        setErrorMsg('Não foi possível entrar com sua conta Google agora. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!acceptedLgpd && mode !== 'reset') {
      setErrorMsg('Confirme a leitura da Política de Privacidade e LGPD para continuar.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email.trim(), password);
      } else if (mode === 'register') {
        if (password.length < 6) {
          throw new Error('A senha precisa ter pelo menos 6 caracteres.');
        }
        await registerWithEmail(email.trim(), password, displayName);
        setInfoMsg('Conta criada! Enviamos um link de verificação para o seu e-mail.');
      } else {
        await sendPasswordReset(email.trim());
        setInfoMsg('Instruções de recuperação enviadas para seu e-mail.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('operation-not-allowed')) {
        setErrorMsg(
          'O login por e-mail/senha ainda não foi ativado no console do Firebase. Use "Entrar com Google" ou ative o provedor E-mail/Senha no Firebase Console.',
        );
      } else if (msg.includes('invalid-credential') || msg.includes('wrong-password')) {
        setErrorMsg('E-mail ou senha incorretos.');
      } else {
        setErrorMsg(msg || 'Não foi possível concluir a autenticação.');
      }
    } finally {
      setLoading(false);
    }
  };

  if (needsEmailVerification) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8F7] dark:bg-[#0D1311] p-6">
        <div className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-8 space-y-5">
          <div className="flex items-center gap-3 text-[#1E6B5C] dark:text-[#4DB69F]">
            <Mail className="w-6 h-6 shrink-0" />
            <h1 className="text-xl font-semibold">Confirme seu e-mail para proteger a comunidade</h1>
          </div>
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
            Enviamos um link de confirmação para <strong>{pendingEmail}</strong>. Isso protege as famílias contra perfis automatizados e garante a segurança das conversas.
          </p>
          {infoMsg && (
            <p className="text-sm text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-3">
              {infoMsg}
            </p>
          )}
          {errorMsg && (
            <p className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-3">
              {errorMsg}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onRefreshVerification}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium hover:bg-[#175549] transition-colors"
            >
              Já confirmei meu e-mail
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  await resendVerification();
                  setInfoMsg('Novo e-mail de verificação enviado.');
                } catch {
                  setErrorMsg('Aguarde um minuto antes de solicitar outro reenvio.');
                }
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420] transition-colors"
            >
              Reenviar link
            </button>
            <button
              type="button"
              onClick={onSignOutPending}
              className="min-h-[44px] px-4 py-2.5 text-sm text-[#4A5A54] dark:text-[#A3B5AE] hover:underline"
            >
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#0D1311] flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Editorial Left Column */}
        <div className="lg:col-span-7 bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl overflow-hidden flex flex-col">
          <div className="relative h-64 sm:h-80 w-full bg-[#DCE6E1] dark:bg-[#192420]">
            <img
              src="/src/assets/images/hero_family_welcome_1796960602649.jpg"
              alt="Famílias conversando em roda acolhedora na Rede de Apoio TEA"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex flex-col justify-end p-6 sm:p-8">
              <p className="text-xs font-medium text-white/90 tracking-wide">
                Brasil · Comunidade para Famílias e Responsáveis TEA
              </p>
              <h1 className="text-2xl sm:text-4xl font-semibold text-white mt-1 leading-tight">
                Rede de Apoio TEA
              </h1>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6 flex-1 flex flex-col justify-between">
            <div className="space-y-3">
              <h2 className="text-xl font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                Acolhimento real, informação confiável e conexão segura entre famílias.
              </h2>
              <p className="text-sm sm:text-base text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
                Troque experiências no feed da comunidade, converse em tempo real em grupos temáticos, encontre conteúdos revisados e conte com um assistente com IA para organizar dúvidas e localizar direitos.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#DDE5E1] dark:border-[#24332D]">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                  <HeartHandshake className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                  <span>Sem exposição infantil</span>
                </div>
                <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
                  Crianças não têm conta. Dados opcionais da família ficam estritamente privados.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                  <Lock className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                  <span>Privacidade e LGPD</span>
                </div>
                <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
                  Controle total de visibilidade, exportação de dados e exclusão imediata da conta.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                  <ShieldCheck className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                  <span>IA responsável</span>
                </div>
                <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
                  NVIDIA Nemotron com fontes citadas e minimização de dados — sem diagnósticos automáticos.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Auth Panel Right Column */}
        <div className="lg:col-span-5 bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 sm:p-8 flex flex-col justify-center space-y-6">
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold text-[#14201C] dark:text-[#EDF2EF]">
              {mode === 'login' && 'Entrar na comunidade'}
              {mode === 'register' && 'Criar conta de responsável'}
              {mode === 'reset' && 'Recuperar acesso'}
            </h2>
            <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
              Não é necessário informar diagnóstico para participar.
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={loading}
            className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Continuar com Google</span>
          </button>

          <div className="flex items-center gap-3 text-xs text-[#6B7B74] dark:text-[#84968F]">
            <div className="h-px flex-1 bg-[#DDE5E1] dark:bg-[#24332D]" />
            <span>ou use e-mail e senha</span>
            <div className="h-px flex-1 bg-[#DDE5E1] dark:bg-[#24332D]" />
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-[#EFF3F1] dark:bg-[#192420] rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`min-h-[40px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#141D1A] text-[#14201C] dark:text-[#EDF2EF]'
                  : 'text-[#4A5A54] dark:text-[#A3B5AE]'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
              }}
              className={`min-h-[40px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#141D1A] text-[#14201C] dark:text-[#EDF2EF]'
                  : 'text-[#4A5A54] dark:text-[#A3B5AE]'
              }`}
            >
              Cadastrar
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('reset');
                setErrorMsg(null);
              }}
              className={`min-h-[40px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === 'reset'
                  ? 'bg-white dark:bg-[#141D1A] text-[#14201C] dark:text-[#EDF2EF]'
                  : 'text-[#4A5A54] dark:text-[#A3B5AE]'
              }`}
            >
              Esqueci a senha
            </button>
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE] mb-1.5">
                  Como prefere ser chamado(a) na comunidade
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex.: Ana Paula"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE] mb-1.5">
                E-mail
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@exemplo.com.br"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>

            {mode !== 'reset' && (
              <div>
                <label className="block text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE] mb-1.5">
                  Senha
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo de 6 caracteres"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
            )}

            {mode !== 'reset' && (
              <label className="flex items-start gap-2.5 text-xs text-[#4A5A54] dark:text-[#A3B5AE] cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptedLgpd}
                  onChange={(e) => setAcceptedLgpd(e.target.checked)}
                  className="mt-0.5 rounded border-[#DDE5E1]"
                />
                <span>
                  Concordo com os{' '}
                  <button
                    type="button"
                    onClick={() => setShowPrivacyModal(true)}
                    className="underline text-[#1E6B5C] dark:text-[#4DB69F] font-medium"
                  >
                    Termos de Uso e Política de Privacidade (LGPD)
                  </button>
                  .
                </span>
              </label>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}
            {infoMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
                {infoMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] bg-[#EFF3F1] dark:bg-[#192420] hover:bg-[#E4ECE8] dark:hover:bg-[#22312B] text-sm font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {mode === 'login' && 'Entrar com e-mail'}
                {mode === 'register' && 'Criar conta'}
                {mode === 'reset' && 'Enviar link de recuperação'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      {showPrivacyModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-xl w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <h3 className="text-lg font-semibold">Política de Privacidade, Proteção Infantil e LGPD</h3>
            <div className="space-y-3 text-sm text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
              <p>
                <strong>1. Proteção de Crianças e Adolescentes (ECA e LGPD Art. 14):</strong> Crianças não possuem contas na plataforma. Informações opcionais sobre rotina ou comunicação são privadas ao responsável e jamais exibidas no feed público ou enviadas a modelos externos de IA.
              </p>
              <p>
                <strong>2. Minimização nas chamadas de IA:</strong> Antes de enviar dúvidas ao provedor NVIDIA Nemotron, identificadores pessoais (e-mail, CPF, telefone) são removidos automaticamente. Nenhum dado privado é usado para treinar modelos.
              </p>
              <p>
                <strong>3. Seus direitos (Art. 18 LGPD):</strong> Você pode exportar todos os seus dados em JSON ou excluir permanentemente sua conta e registros diretamente em Perfil e Privacidade.
              </p>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
