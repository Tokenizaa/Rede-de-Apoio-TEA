import React, { useEffect, useState } from 'react';
import { Download, HelpCircle, Monitor, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallControlsProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallControlsProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showInstructions, setShowInstructions] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowInstructions(true);
      }
      return;
    }
    setShowInstructions(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Instalar aplicativo PWA e ver instruções"
        className={
          compact
            ? 'min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors'
            : 'min-h-[40px] px-3.5 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span className={compact ? 'hidden sm:inline' : ''}>Instalar app</span>
        {compact && <span className="sm:hidden">Instalar</span>}
      </button>

      {showInstructions && (
        <PWAInstructionsModal
          isInstallable={isInstallable}
          isIOS={isIOS}
          isAndroid={isAndroid}
          onInstallNow={async () => {
            const ok = await install();
            if (ok) setShowInstructions(false);
          }}
          onClose={() => setShowInstructions(false)}
        />
      )}
    </>
  );
};

export const PWAInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isAndroid, noticeDismissed, install, dismissNotice } =
    usePWAInstall();
  const [showModal, setShowModal] = useState(false);

  if (isInstalled || noticeDismissed) return null;

  return (
    <>
      <section
        aria-label="Instalação do aplicativo"
        className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#1E6B5C]/10 dark:bg-[#4DB69F]/15 text-[#1E6B5C] dark:text-[#4DB69F] flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF]">
              Instale a Rede de Apoio TEA no seu celular ou computador
            </p>
            <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
              {isIOS
                ? 'No iPhone ou iPad: toque em Compartilhar no Safari e escolha "Adicionar à Tela de Início".'
                : isInstallable
                  ? 'Acesso rápido direto da tela inicial com funcionamento em modo aplicativo.'
                  : 'Abra como aplicativo sem barra do navegador. Veja o passo a passo para seu aparelho.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          {isInstallable && (
            <button
              type="button"
              onClick={() => void install()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Instalar agora
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="min-h-[40px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <HelpCircle className="w-3.5 h-3.5 text-[#1E6B5C] dark:text-[#4DB69F]" />
            Como instalar
          </button>
          <button
            type="button"
            onClick={dismissNotice}
            aria-label="Dispensar aviso de instalação"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#6B7B74] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </section>

      {showModal && (
        <PWAInstructionsModal
          isInstallable={isInstallable}
          isIOS={isIOS}
          isAndroid={isAndroid}
          onInstallNow={async () => {
            const ok = await install();
            if (ok) setShowModal(false);
          }}
          onClose={() => setShowModal(false)}
        />
      )}
    </>
  );
};

interface PWAInstructionsModalProps {
  isInstallable: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  onInstallNow: () => Promise<void>;
  onClose: () => void;
}

export const PWAInstructionsModal: React.FC<PWAInstructionsModalProps> = ({
  isInstallable,
  isIOS,
  isAndroid,
  onInstallNow,
  onClose,
}) => {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pwa-install-title"
        className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="pwa-install-title" className="text-lg font-semibold text-[#14201C] dark:text-[#EDF2EF]">
              Como instalar a Rede de Apoio TEA (PWA)
            </h3>
            <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE] mt-1">
              Use como aplicativo dedicado na tela inicial, com abertura rápida e suporte offline para conteúdos em cache.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar instruções"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#6B7B74] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isInstallable && (
          <div className="p-4 rounded-xl bg-[#1E6B5C]/10 dark:bg-[#4DB69F]/15 border border-[#1E6B5C]/25 space-y-2">
            <p className="text-xs font-semibold text-[#1E6B5C] dark:text-[#9BE3D2]">
              Instalação automática disponível neste navegador
            </p>
            <button
              type="button"
              onClick={() => void onInstallNow()}
              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Instalar aplicativo agora
            </button>
          </div>
        )}

        <div className="space-y-3 text-xs text-[#2C3A35] dark:text-[#D1DDD8]">
          <div
            className={`p-3.5 rounded-xl border ${
              isAndroid
                ? 'border-[#1E6B5C] bg-[#F6F8F7] dark:bg-[#0D1311]'
                : 'border-[#DDE5E1] dark:border-[#24332D] bg-[#F6F8F7] dark:bg-[#0D1311]'
            } space-y-1.5`}
          >
            <p className="font-semibold flex items-center gap-2 text-sm text-[#14201C] dark:text-[#EDF2EF]">
              <Smartphone className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
              Android (Chrome ou Edge)
            </p>
            <ol className="list-decimal pl-5 space-y-1 leading-relaxed">
              <li>Toque em <strong>Instalar agora</strong> (quando aparecer acima) ou abra o menu <strong>⋮</strong> do navegador.</li>
              <li>Selecione <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.</li>
              <li>Confirme em <strong>Instalar</strong> para criar o ícone no aparelho.</li>
            </ol>
          </div>

          <div
            className={`p-3.5 rounded-xl border ${
              isIOS
                ? 'border-[#1E6B5C] bg-[#F6F8F7] dark:bg-[#0D1311]'
                : 'border-[#DDE5E1] dark:border-[#24332D] bg-[#F6F8F7] dark:bg-[#0D1311]'
            } space-y-1.5`}
          >
            <p className="font-semibold flex items-center gap-2 text-sm text-[#14201C] dark:text-[#EDF2EF]">
              <Share className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
              iPhone e iPad (Safari)
            </p>
            <ol className="list-decimal pl-5 space-y-1 leading-relaxed">
              <li>Abra esta página no <strong>Safari</strong>.</li>
              <li>Toque no botão <strong>Compartilhar</strong> (quadrado com seta para cima) na barra inferior ou superior.</li>
              <li>Role as opções, toque em <strong>Adicionar à Tela de Início</strong> e confirme em <strong>Adicionar</strong>.</li>
            </ol>
          </div>

          <div className="p-3.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] bg-[#F6F8F7] dark:bg-[#0D1311] space-y-1.5">
            <p className="font-semibold flex items-center gap-2 text-sm text-[#14201C] dark:text-[#EDF2EF]">
              <Monitor className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
              Computador (Chrome, Edge ou navegador compatível)
            </p>
            <ol className="list-decimal pl-5 space-y-1 leading-relaxed">
              <li>Clique em <strong>Instalar agora</strong> acima ou no ícone de instalação na barra de endereço.</li>
              <li>Confirme para fixar a Rede de Apoio TEA como aplicativo independente.</li>
            </ol>
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
          >
            Entendi
          </button>
        </div>
      </div>
    </div>
  );
};

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Modo offline — exibindo dados salvos até a conexão voltar.</span>
    </div>
  );
};
