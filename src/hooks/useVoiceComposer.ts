import { useCallback, useEffect, useRef, useState } from 'react';
import { authFetch, readApiResponse } from '../lib/firebase';

export type VoiceMode = 'idle' | 'recording_audio' | 'dictating' | 'processing';

export interface VoiceSendPayload {
  transcript: string;
  attachmentUrl?: string;
  attachmentName?: string;
  durationSec: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const PREFERRED_AUDIO_MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

function pickAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  return PREFERRED_AUDIO_MIMES.find((mime) => MediaRecorder.isTypeSupported(mime));
}

function extensionForMime(mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/ogg') return 'ogg';
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a') return 'm4a';
  if (base === 'audio/wav' || base === 'audio/wave') return 'wav';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'mp3';
  return 'webm';
}

function blobToBase64DataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler áudio gravado.'));
    reader.readAsDataURL(blob);
  });
}

export function formatVoiceDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function buildVoiceMessageBody(transcript: string, durationSec: number): string {
  const clean = transcript.trim();
  const dur = formatVoiceDuration(durationSec);
  if (clean) {
    return `🎤 Mensagem de voz (${dur}): ${clean}`;
  }
  return `🎤 Mensagem de voz (${dur})`;
}

function mapMicErrorToPortuguese(err: unknown): string {
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Permissão de microfone bloqueada. Libere o acesso ao microfone nas configurações do navegador para enviar mensagens por voz.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Nenhum microfone foi encontrado neste dispositivo.';
  }
  if (name === 'NotReadableError') {
    return 'O microfone está sendo usado por outro aplicativo no momento.';
  }
  return err instanceof Error && err.message
    ? err.message
    : 'Não foi possível iniciar a gravação de áudio neste navegador.';
}

export function useVoiceComposer(options: {
  onDictatedTranscript: (text: string) => void;
  onVoiceMessageReady: (payload: VoiceSendPayload) => Promise<void> | void;
  onError: (message: string) => void;
}) {
  const [mode, setMode] = useState<VoiceMode>('idle');
  const [durationSec, setDurationSec] = useState(0);
  const [livePreview, setLivePreview] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recognitionTextRef = useRef<string>('');
  const stopIntentRef = useRef<'cancel' | 'send' | 'transcribe'>('cancel');

  const cleanupMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore stop failure
      }
      recognitionRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      stopIntentRef.current = 'cancel';
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const startLiveRecognition = useCallback((onTextUpdate?: (fullText: string) => void) => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return false;
    try {
      const rec = new Ctor();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = true;
      recognitionTextRef.current = '';
      let finalCommitted = '';

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const piece = event.results[i][0]?.transcript ?? '';
          if (event.results[i].isFinal) {
            finalCommitted = `${finalCommitted} ${piece}`.trim();
          } else {
            interim = `${interim} ${piece}`.trim();
          }
        }
        const combined = `${finalCommitted} ${interim}`.trim();
        recognitionTextRef.current = combined;
        setLivePreview(combined);
        if (onTextUpdate && finalCommitted) {
          onTextUpdate(finalCommitted);
        }
      };
      rec.onerror = () => {
        // Silent fallback: MediaRecorder + server transcription handles browsers/errors without crashing
      };
      rec.start();
      recognitionRef.current = rec;
      return true;
    } catch {
      return false;
    }
  }, []);

  const transcribeViaServer = useCallback(async (base64Data: string, mimeType: string): Promise<string> => {
    try {
      const res = await authFetch('/api/ai/transcribe', {
        method: 'POST',
        body: JSON.stringify({
          base64Data,
          mimeType,
          language: 'pt-BR',
        }),
      });
      const data = await readApiResponse<{ transcript?: string; error?: string }>(res);
      if (res.ok && typeof data.transcript === 'string' && data.transcript.trim()) {
        return data.transcript.trim();
      }
      return '';
    } catch {
      return '';
    }
  }, []);

  const finalizeAudioCapture = useCallback(
    async (blob: Blob, rawMime: string, capturedDurationSec: number, intent: 'send' | 'transcribe') => {
      const fallbackLiveText = recognitionTextRef.current.trim();
      const effectiveMime = (blob.type || rawMime || 'audio/webm').split(';')[0].trim().toLowerCase();

      setMode('processing');
      try {
        const base64Data = await blobToBase64DataUrl(blob);
        const serverTranscript = await transcribeViaServer(base64Data, effectiveMime);
        const finalTranscript = (serverTranscript || fallbackLiveText).trim();

        if (intent === 'transcribe') {
          if (finalTranscript) {
            options.onDictatedTranscript(finalTranscript);
          } else {
            options.onError('Não foi possível transcrever fala audível neste áudio. Tente falar mais perto do microfone ou digitar.');
          }
          return;
        }

        const ext = extensionForMime(effectiveMime);
        const fileName = `mensagem-de-voz-${Math.max(1, capturedDurationSec)}s.${ext}`;
        const uploadRes = await authFetch('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({
            base64Data,
            mimeType: effectiveMime,
            fileName,
          }),
        });
        const uploadData = await readApiResponse<{ url?: string; originalName?: string; error?: string }>(uploadRes);
        if (!uploadRes.ok || !uploadData.url) {
          throw new Error(uploadData.error || 'Falha ao enviar o arquivo de áudio.');
        }

        await options.onVoiceMessageReady({
          transcript: finalTranscript,
          attachmentUrl: uploadData.url,
          attachmentName: uploadData.originalName || fileName,
          durationSec: capturedDurationSec,
        });
      } catch (err) {
        options.onError(err instanceof Error ? err.message : 'Erro ao processar mensagem de voz.');
      } finally {
        setDurationSec(0);
        setLivePreview('');
        recognitionTextRef.current = '';
        setMode('idle');
      }
    },
    [options, transcribeViaServer],
  );

  const startRecording = useCallback(
    async (kind: 'recording_audio' | 'dictating' = 'recording_audio') => {
      if (mode !== 'idle') return;
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (kind === 'dictating' && getSpeechRecognitionCtor()) {
          setLivePreview('');
          setDurationSec(0);
          setMode('dictating');
          startedAtRef.current = Date.now();
          timerRef.current = window.setInterval(() => {
            setDurationSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
          }, 300);
          startLiveRecognition();
          return;
        }
        options.onError('Seu navegador não oferece suporte à captura de áudio pelo microfone.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;

        const chosenMime = pickAudioMimeType();
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);
        const activeMime = recorder.mimeType || chosenMime || 'audio/webm';

        chunksRef.current = [];
        stopIntentRef.current = kind === 'dictating' ? 'transcribe' : 'send';
        startedAtRef.current = Date.now();
        setDurationSec(0);
        setLivePreview('');
        setMode(kind);

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          const intent = stopIntentRef.current;
          const capturedSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
          const blob = new Blob(chunksRef.current, { type: activeMime });
          cleanupMedia();

          if (intent === 'cancel' || blob.size === 0) {
            setDurationSec(0);
            setLivePreview('');
            setMode('idle');
            return;
          }

          void finalizeAudioCapture(blob, activeMime, capturedSec, intent);
        };

        recorder.start(250);
        mediaRecorderRef.current = recorder;

        startLiveRecognition();

        timerRef.current = window.setInterval(() => {
          const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
          setDurationSec(elapsed);
          if (elapsed >= 180 && mediaRecorderRef.current?.state === 'recording') {
            stopIntentRef.current = kind === 'dictating' ? 'transcribe' : 'send';
            mediaRecorderRef.current.stop();
          }
        }, 300);
      } catch (err) {
        cleanupMedia();
        setMode('idle');
        options.onError(mapMicErrorToPortuguese(err));
      }
    },
    [cleanupMedia, finalizeAudioCapture, mode, options, startLiveRecognition],
  );

  const stopAndCommit = useCallback(
    (intent: 'send' | 'transcribe') => {
      stopIntentRef.current = intent;
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop();
        return;
      }

      // SpeechRecognition-only fallback path (no MediaRecorder active)
      const fallbackText = recognitionTextRef.current.trim();
      cleanupMedia();
      setDurationSec(0);
      setLivePreview('');
      setMode('idle');
      if (intent === 'transcribe' && fallbackText) {
        options.onDictatedTranscript(fallbackText);
      } else if (intent === 'send' && fallbackText) {
        void options.onVoiceMessageReady({
          transcript: fallbackText,
          durationSec: Math.max(1, durationSec),
        });
      }
    },
    [cleanupMedia, durationSec, options],
  );

  const cancel = useCallback(() => {
    stopIntentRef.current = 'cancel';
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      return;
    }
    cleanupMedia();
    setDurationSec(0);
    setLivePreview('');
    recognitionTextRef.current = '';
    setMode('idle');
  }, [cleanupMedia]);

  const toggleDictation = useCallback(() => {
    if (mode === 'dictating') {
      stopAndCommit('transcribe');
      return;
    }
    if (mode === 'idle') {
      void startRecording('dictating');
    }
  }, [mode, startRecording, stopAndCommit]);

  return {
    mode,
    durationSec,
    livePreview,
    startVoiceRecording: () => void startRecording('recording_audio'),
    toggleDictation,
    stopAndSendVoice: () => stopAndCommit('send'),
    stopAndTranscribeToDraft: () => stopAndCommit('transcribe'),
    cancelVoice: cancel,
  };
}
