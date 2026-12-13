import React, { useEffect, useState } from 'react';
import { FileText, Loader2, Mic, Send, Square, Trash2, Volume2, VolumeX } from 'lucide-react';
import { formatVoiceDuration, type VoiceMode } from '../hooks/useVoiceComposer';

interface VoiceRecorderBarProps {
  mode: VoiceMode;
  durationSec: number;
  livePreview: string;
  onCancel: () => void;
  onTranscribeToDraft: () => void;
  onSendVoice: () => void;
}

export const VoiceRecorderBar: React.FC<VoiceRecorderBarProps> = ({
  mode,
  durationSec,
  livePreview,
  onCancel,
  onTranscribeToDraft,
  onSendVoice,
}) => {
  if (mode === 'idle') return null;

  if (mode === 'processing') {
    return (
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#2A3942] border border-[#DDE3E7] dark:border-[#34434B] text-xs text-[#111B21] dark:text-[#E9EDEF]">
        <div className="flex items-center gap-2">
          <Loader2 size={16} className="animate-spin text-[#008069] dark:text-[#4DB69F]" />
          <span>Processando e transcrevendo áudio...</span>
        </div>
      </div>
    );
  }

  const isDictating = mode === 'dictating';

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-white dark:bg-[#2A3942] border border-[#00A884]/50 shadow-xs">
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span className="relative flex h-3 w-3 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-3 w-3 bg-red-600" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#111B21] dark:text-[#E9EDEF]">
            <Mic size={13} className="text-red-600 shrink-0" />
            <span>
              {isDictating ? 'Ditando consulta por voz' : 'Gravando mensagem de voz'} ·{' '}
              <span className="tabular-nums font-mono">{formatVoiceDuration(durationSec)}</span>
            </span>
          </div>
          {livePreview && (
            <p className="text-[11px] text-[#54656D] dark:text-[#AEBAC1] truncate mt-0.5">
              “{livePreview}”
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancelar gravação de voz"
          title="Cancelar"
          className="min-h-[36px] px-2.5 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs text-red-600 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1"
        >
          <Trash2 size={14} />
          <span className="hidden sm:inline">Cancelar</span>
        </button>

        <button
          type="button"
          onClick={onTranscribeToDraft}
          aria-label="Transcrever áudio para o campo de texto"
          title="Converter fala em texto para editar"
          className="min-h-[36px] px-2.5 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium text-[#111B21] dark:text-[#E9EDEF] hover:bg-[#F5F6F6] dark:hover:bg-[#1E2A31] inline-flex items-center gap-1"
        >
          {isDictating ? <Square size={13} /> : <FileText size={14} />}
          <span>{isDictating ? 'Concluir ditado' : 'Usar texto'}</span>
        </button>

        {!isDictating && (
          <button
            type="button"
            onClick={onSendVoice}
            aria-label="Enviar mensagem de voz"
            title="Enviar áudio e consultar"
            className="min-h-[36px] px-3 rounded-xl bg-[#00A884] hover:bg-[#008F72] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Send size={13} />
            <span>Enviar áudio</span>
          </button>
        )}
      </div>
    </div>
  );
};

export const SpeakMessageButton: React.FC<{ text: string }> = ({ text }) => {
  const [speaking, setSpeaking] = useState(false);
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    return () => {
      if (speaking && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speaking]);

  if (!supported || !text.trim()) return null;

  const toggleSpeak = () => {
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    synth.cancel();
    const clean = text.replace(/\*\*/g, '').replace(/#+\s*/g, '').slice(0, 3200);
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = 'pt-BR';
    utterance.rate = 1;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utterance);
  };

  return (
    <button
      type="button"
      onClick={toggleSpeak}
      aria-label={speaking ? 'Parar leitura em voz alta' : 'Ouvir resposta em voz alta'}
      title={speaking ? 'Parar leitura' : 'Ouvir resposta'}
      className="p-1 rounded hover:bg-black/5 text-[#667781] dark:text-[#AEBAC1]"
    >
      {speaking ? <VolumeX size={13} className="text-[#008069] dark:text-[#4DB69F]" /> : <Volume2 size={13} />}
    </button>
  );
};
