import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  HeartHandshake,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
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

type AuthMode = 'login' | 'register' | 'reset';

interface FieldErrors {
  displayName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  acceptedLgpd?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function evaluatePasswordRules(password: string) {
  return {
    minLength: password.length >= 8,
    hasUpper: /[A-ZÁÀÂÃÉÈÊÍÏÓÔÕÖÚÇ]/.test(password),
    hasLower: /[a-záàâãéèêíïóôõöúç]/.test(password),
    hasNumber: /\d/.test(password),
    hasSymbol: /[^A-Za-z0-9ÁÀÂÃÉÈÊÍÏÓÔÕÖÚÇáàâãéèêíïóôõöúç\s]/.test(password),
  };
}

function getPasswordStrengthLabel(rules: ReturnType<typeof evaluatePasswordRules>) {
  const score = [
    rules.minLength,
    rules.hasUpper,
    rules.hasLower,
    rules.hasNumber,
    rules.hasSymbol,
  ].filter(Boolean).length;

  if (score <= 2) return { label: 'Fraca', color: 'bg-red-500', text: 'text-red-700 dark:text-red-400', score };
  if (score <= 3) return { label: 'Média', color: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400', score };
  if (score === 4) return { label: 'Boa', color: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400', score };
  return { label: 'Forte', color: 'bg-[#1E6B5C]', text: 'text-[#1E6B5C] dark:text-[#4DB69F]', score };
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  const msg = err instanceof Error ? err.message : '';
  const combined = `${code} ${msg}`;

  if (combined.includes('operation-not-allowed')) {
    return 'O login por e-mail/senha ainda não foi ativado no console do Firebase. Use "Continuar com Google" ou ative o provedor E-mail/Senha no Firebase Console.';
  }
  if (combined.includes('email-already-in-use')) {
    return 'Já existe uma conta cadastrada com este e-mail. Use a aba "Entrar" ou recupere sua senha.';
  }
  if (combined.includes('invalid-email')) {
    return 'O endereço de e-mail informado não é válido.';
  }
  if (combined.includes('weak-password')) {
    return 'A senha escolhida é muito fraca. Utilize pelo menos 8 caracteres com letras e números.';
  }
  if (combined.includes('invalid-credential') || combined.includes('wrong-password')) {
    return 'E-mail ou senha incorretos.';
  }
  if (combined.includes('user-not-found')) {
    return 'Nenhuma conta foi encontrada com este e-mail.';
  }
  if (combined.includes('too-many-requests')) {
    return 'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.';
  }
  if (combined.includes('network-request-failed')) {
    return 'Falha de conexão com o servidor. Verifique sua internet e tente novamente.';
  }
  if (combined.includes('popup-blocked')) {
    return 'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente novamente.';
  }
  if (combined.includes('popup-closed-by-user')) {
    return 'Janela de login fechada antes da conclusão.';
  }
  return msg || 'Não foi possível concluir a autenticação agora. Tente novamente.';
}

const GoogleMark: React.FC = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.8 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.1-1.6H12z"
    />
  </svg>
);

export const AuthScreen: React.FC<AuthScreenProps> = ({
  needsEmailVerification,
  pendingEmail,
  onRefreshVerification,
  onSignOutPending,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  // LGPD Art. 8º: consentimento deve ser livre, informado e nunca pré-marcado.
  const [acceptedLgpd, setAcceptedLgpd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  const passwordRules = evaluatePasswordRules(password);
  const strength = getPasswordStrengthLabel(passwordRules);
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;

  useEffect(() => {
    if (!showPrivacyModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowPrivacyModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPrivacyModal]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setErrorMsg(null);
    setInfoMsg(null);
    setFieldErrors({});
  };

  const clearFieldError = (key: keyof FieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleGoogle = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!acceptedLgpd) {
      setFieldErrors((prev) => ({
        ...prev,
        acceptedLgpd: 'Confirme que leu e concorda com os Termos de Uso e a Política de Privacidade (LGPD).',
      }));
      setErrorMsg('Marque a confirmação de uso dos dados (LGPD) antes de continuar.');
      return;
    }
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const validateEmailForm = (): boolean => {
    const errors: FieldErrors = {};
    const cleanEmail = email.trim();
    const cleanName = displayName.trim();

    if (mode === 'register') {
      if (cleanName.length < 2) {
        errors.displayName = 'Informe como prefere ser chamado(a) (mínimo de 2 caracteres).';
      } else if (cleanName.length > 80) {
        errors.displayName = 'O nome deve ter no máximo 80 caracteres.';
      }
    }

    if (!cleanEmail) {
      errors.email = 'Informe seu endereço de e-mail.';
    } else if (!EMAIL_PATTERN.test(cleanEmail)) {
      errors.email = 'Digite um endereço de e-mail válido (ex.: voce@exemplo.com.br).';
    }

    if (mode === 'login') {
      if (!password) {
        errors.password = 'Informe sua senha.';
      }
    } else if (mode === 'register') {
      if (!passwordRules.minLength) {
        errors.password = 'A senha deve ter pelo menos 8 caracteres.';
      } else if (!(passwordRules.hasLower || passwordRules.hasUpper) || !passwordRules.hasNumber) {
        errors.password = 'Inclua pelo menos uma letra e um número na sua senha.';
      }

      if (!confirmPassword) {
        errors.confirmPassword = 'Confirme a senha digitada.';
      } else if (password !== confirmPassword) {
        errors.confirmPassword = 'As senhas não coincidem. Verifique os dois campos.';
      }
    }

    if (mode !== 'reset' && !acceptedLgpd) {
      errors.acceptedLgpd = 'Confirme que leu e concorda com os Termos de Uso e a Política de Privacidade (LGPD).';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!validateEmailForm()) {
      setErrorMsg('Revise os campos destacados antes de continuar.');
      return;
    }

    setLoading(true);
    try {
      const cleanEmail = email.trim();
      if (mode === 'login') {
        await signInWithEmail(cleanEmail, password);
      } else if (mode === 'register') {
        await registerWithEmail(cleanEmail, password, displayName.trim());
        setPassword('');
        setConfirmPassword('');
        setInfoMsg('Conta criada! Enviamos um link de verificação para o seu e-mail.');
      } else {
        await sendPasswordReset(cleanEmail);
        setInfoMsg('Se houver uma conta com este e-mail, enviaremos as instruções de recuperação em instantes.');
      }
    } catch (err: unknown) {
      setErrorMsg(mapFirebaseAuthError(err));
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
            <p role="alert" className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-3">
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
                  setErrorMsg(null);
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
              alt="Famílias conversando em roda acolhedora na Stella"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex flex-col justify-end p-6 sm:p-8">
              <p className="text-xs font-medium text-white/90 tracking-wide">
                Brasil · Comunidade para Famílias e Responsáveis TEA
              </p>
              <h1 className="text-2xl sm:text-4xl font-semibold text-white mt-1 leading-tight">
                Stella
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
                  Fontes citadas e minimização de dados — sem diagnósticos automáticos.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Auth Panel Right Column */}
        <div className="lg:col-span-5 bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 sm:p-8 flex flex-col justify-center space-y-5">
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

          <div
            role="tablist"
            aria-label="Tipo de acesso"
            className="grid grid-cols-3 gap-1 p-1 bg-[#EFF3F1] dark:bg-[#192420] rounded-xl"
          >
            {(
              [
                { id: 'login', label: 'Entrar' },
                { id: 'register', label: 'Cadastrar' },
                { id: 'reset', label: 'Esqueci a senha' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={mode === tab.id}
                onClick={() => switchMode(tab.id)}
                className={`min-h-[40px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap px-1 ${
                  mode === tab.id
                    ? 'bg-white dark:bg-[#141D1A] text-[#14201C] dark:text-[#EDF2EF] shadow-xs'
                    : 'text-[#4A5A54] dark:text-[#A3B5AE] hover:text-[#14201C] dark:hover:text-[#EDF2EF]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {mode !== 'reset' && (
            <div className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] space-y-1.5">
              <label
                htmlFor="auth-lgpd"
                className="flex items-start gap-2.5 text-xs text-[#4A5A54] dark:text-[#A3B5AE] cursor-pointer"
              >
                <input
                  id="auth-lgpd"
                  type="checkbox"
                  checked={acceptedLgpd}
                  aria-invalid={Boolean(fieldErrors.acceptedLgpd)}
                  aria-describedby={fieldErrors.acceptedLgpd ? 'auth-lgpd-error' : undefined}
                  onChange={(e) => {
                    setAcceptedLgpd(e.target.checked);
                    clearFieldError('acceptedLgpd');
                    if (e.target.checked && errorMsg?.includes('LGPD')) {
                      setErrorMsg(null);
                    }
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-[#DDE5E1] accent-[#1E6B5C] shrink-0"
                />
                <span className="leading-relaxed">
                  Li e concordo com o tratamento dos meus dados conforme os{' '}
                  <button
                    type="button"
                    onClick={() => setShowPrivacyModal(true)}
                    className="underline text-[#1E6B5C] dark:text-[#4DB69F] font-medium"
                  >
                    Termos de Uso e Política de Privacidade (LGPD)
                  </button>
                  <span className="text-red-600 dark:text-red-400"> *</span>
                </span>
              </label>
              {fieldErrors.acceptedLgpd && (
                <p id="auth-lgpd-error" role="alert" className="text-[11px] text-red-700 dark:text-red-400 flex items-start gap-1 pl-6">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{fieldErrors.acceptedLgpd}</span>
                </p>
              )}
            </div>
          )}

          {mode !== 'reset' && (
            <>
              <button
                type="button"
                onClick={handleGoogle}
                disabled={loading}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-white dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] text-[#14201C] dark:text-[#EDF2EF] text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
              >
                <GoogleMark />
                <span>Continuar com Google</span>
              </button>

              <div className="flex items-center gap-3 text-xs text-[#6B7B74] dark:text-[#84968F]">
                <div className="h-px flex-1 bg-[#DDE5E1] dark:bg-[#24332D]" />
                <span>ou use e-mail e senha</span>
                <div className="h-px flex-1 bg-[#DDE5E1] dark:bg-[#24332D]" />
              </div>
            </>
          )}

          <form onSubmit={handleEmailSubmit} noValidate className="space-y-4">
            {mode === 'register' && (
              <div className="space-y-1">
                <label
                  htmlFor="auth-display-name"
                  className="block text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE]"
                >
                  Como prefere ser chamado(a) na comunidade <span className="text-red-600">*</span>
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  required
                  autoComplete="name"
                  minLength={2}
                  maxLength={80}
                  value={displayName}
                  aria-invalid={Boolean(fieldErrors.displayName)}
                  aria-describedby={fieldErrors.displayName ? 'auth-display-name-error' : undefined}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    clearFieldError('displayName');
                  }}
                  placeholder="Ex.: Ana Paula"
                  className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border text-sm ${
                    fieldErrors.displayName
                      ? 'border-red-400 dark:border-red-700'
                      : 'border-[#DDE5E1] dark:border-[#24332D]'
                  }`}
                />
                {fieldErrors.displayName && (
                  <p id="auth-display-name-error" role="alert" className="text-[11px] text-red-700 dark:text-red-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{fieldErrors.displayName}</span>
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE]"
              >
                E-mail <span className="text-red-600">*</span>
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                value={email}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                placeholder="voce@exemplo.com.br"
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border text-sm ${
                  fieldErrors.email
                    ? 'border-red-400 dark:border-red-700'
                    : 'border-[#DDE5E1] dark:border-[#24332D]'
                }`}
              />
              {fieldErrors.email && (
                <p id="auth-email-error" role="alert" className="text-[11px] text-red-700 dark:text-red-400 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.email}</span>
                </p>
              )}
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE]"
                >
                  Senha <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    minLength={mode === 'register' ? 8 : undefined}
                    value={password}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    placeholder={mode === 'register' ? 'Mínimo de 8 caracteres' : 'Digite sua senha'}
                    className={`w-full min-h-[44px] pl-3.5 pr-12 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border text-sm ${
                      fieldErrors.password
                        ? 'border-red-400 dark:border-red-700'
                        : 'border-[#DDE5E1] dark:border-[#24332D]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    aria-pressed={showPassword}
                    className="absolute right-0 top-0 h-full w-11 flex items-center justify-center text-[#6B7B74] hover:text-[#14201C] dark:text-[#84968F] dark:hover:text-[#EDF2EF]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p id="auth-password-error" role="alert" className="text-[11px] text-red-700 dark:text-red-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{fieldErrors.password}</span>
                  </p>
                )}

                {mode === 'register' && password.length > 0 && (
                  <div className="pt-1 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex-1 flex gap-1" aria-hidden="true">
                        {[1, 2, 3, 4, 5].map((lvl) => (
                          <div
                            key={lvl}
                            className={`h-1 flex-1 rounded-full transition-colors ${
                              lvl <= strength.score ? strength.color : 'bg-[#DDE5E1] dark:bg-[#24332D]'
                            }`}
                          />
                        ))}
                      </div>
                      <span className={`font-medium shrink-0 ${strength.text}`}>
                        Força: {strength.label}
                      </span>
                    </div>
                    <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                      {[
                        { ok: passwordRules.minLength, text: '8 ou mais caracteres' },
                        { ok: passwordRules.hasNumber, text: 'Pelo menos 1 número' },
                        { ok: passwordRules.hasUpper && passwordRules.hasLower, text: 'Maiúscula e minúscula' },
                        { ok: passwordRules.hasSymbol, text: 'Símbolo (opcional)' },
                      ].map((rule) => (
                        <li
                          key={rule.text}
                          className={`flex items-center gap-1.5 ${
                            rule.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#6B7B74] dark:text-[#84968F]'
                          }`}
                        >
                          <Check className={`w-3 h-3 shrink-0 ${rule.ok ? 'opacity-100' : 'opacity-30'}`} />
                          <span>{rule.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {mode === 'register' && (
              <div className="space-y-1">
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE]"
                >
                  Confirmar senha <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    minLength={8}
                    value={confirmPassword}
                    aria-invalid={Boolean(fieldErrors.confirmPassword || (confirmPassword.length > 0 && !passwordsMatch))}
                    aria-describedby={fieldErrors.confirmPassword ? 'auth-confirm-password-error' : undefined}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      clearFieldError('confirmPassword');
                    }}
                    placeholder="Repita a senha digitada"
                    className={`w-full min-h-[44px] pl-3.5 pr-12 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border text-sm ${
                      fieldErrors.confirmPassword || (confirmPassword.length > 0 && !passwordsMatch)
                        ? 'border-red-400 dark:border-red-700'
                        : passwordsMatch
                          ? 'border-emerald-500 dark:border-emerald-700'
                          : 'border-[#DDE5E1] dark:border-[#24332D]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'Ocultar confirmação de senha' : 'Mostrar confirmação de senha'}
                    aria-pressed={showConfirmPassword}
                    className="absolute right-0 top-0 h-full w-11 flex items-center justify-center text-[#6B7B74] hover:text-[#14201C] dark:text-[#84968F] dark:hover:text-[#EDF2EF]"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.confirmPassword ? (
                  <p id="auth-confirm-password-error" role="alert" className="text-[11px] text-red-700 dark:text-red-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{fieldErrors.confirmPassword}</span>
                  </p>
                ) : confirmPassword.length > 0 && passwordsMatch ? (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>As senhas coincidem.</span>
                  </p>
                ) : confirmPassword.length > 0 && !passwordsMatch ? (
                  <p className="text-[11px] text-red-700 dark:text-red-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>As senhas ainda não coincidem.</span>
                  </p>
                ) : null}
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
              >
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
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {loading
                  ? 'Aguarde...'
                  : mode === 'login'
                    ? 'Entrar com e-mail'
                    : mode === 'register'
                      ? 'Criar conta'
                      : 'Enviar link de recuperação'}
              </span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        </div>
      </div>

      {showPrivacyModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowPrivacyModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="privacy-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="max-w-xl w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 id="privacy-modal-title" className="text-lg font-semibold">
                Termos de Uso, Proteção Infantil e Privacidade (LGPD)
              </h3>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                aria-label="Fechar política de privacidade"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#6B7B74] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
              <p>
                <strong>1. Proteção de Crianças e Adolescentes (ECA e LGPD Art. 14):</strong> Crianças não possuem contas na plataforma. Informações opcionais sobre rotina ou comunicação são privadas ao responsável e jamais exibidas no feed público ou enviadas a modelos externos de IA.
              </p>
              <p>
                <strong>2. Finalidade e Minimização:</strong> Seus dados são usados apenas para autenticar sua conta, organizar suas conversas e oferecer recursos da comunidade. Identificadores pessoais (e-mail, CPF, telefone) são removidos antes de chamadas de IA e nenhum dado privado é usado para treinar modelos.
              </p>
              <p>
                <strong>3. Seus direitos (Art. 18 LGPD):</strong> Você pode revogar preferências, exportar todos os seus dados em JSON ou excluir permanentemente sua conta e registros diretamente em Perfil e Privacidade.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm font-medium"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => {
                  setAcceptedLgpd(true);
                  clearFieldError('acceptedLgpd');
                  setShowPrivacyModal(false);
                }}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium"
              >
                Li e concordo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
