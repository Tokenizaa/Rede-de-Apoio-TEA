import React, { useEffect, useState } from 'react';
import { FileText, Mic } from 'lucide-react';
import { authFetch } from '../lib/firebase';

interface ProtectedAttachmentProps {
  url: string;
  name?: string;
  alt: string;
  compact?: boolean;
}

const AUDIO_EXT_RE = /\.(webm|ogg|mp4|m4a|mp3|wav)$/i;

export const ProtectedAttachment: React.FC<ProtectedAttachmentProps> = ({
  url,
  name,
  alt,
  compact = false,
}) => {
  const isApiUpload = url.startsWith('/api/uploads/');
  const isPdf = (name || url).toLowerCase().endsWith('.pdf');
  const isAudioHint = AUDIO_EXT_RE.test(name || '') || AUDIO_EXT_RE.test(url);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [detectedMime, setDetectedMime] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isApiUpload) {
      setBlobUrl(url);
      return;
    }

    let active = true;
    let createdUrl: string | null = null;

    authFetch(url)
      .then(async (res) => {
        if (!res.ok) throw new Error('Falha ao carregar anexo');
        const blob = await res.blob();
        createdUrl = URL.createObjectURL(blob);
        if (active) {
          setDetectedMime(blob.type || '');
          setBlobUrl(createdUrl);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [url, isApiUpload]);

  if (failed) {
    return (
      <span className="text-xs opacity-75">
        Anexo indisponível ({name || 'arquivo'})
      </span>
    );
  }

  if (!blobUrl) {
    return (
      <span className="text-xs opacity-75">
        {isAudioHint ? 'Carregando mensagem de voz...' : 'Carregando anexo...'}
      </span>
    );
  }

  if (isAudioHint || detectedMime.startsWith('audio/')) {
    return (
      <div className="mt-1 flex flex-col gap-1 rounded-xl bg-black/5 dark:bg-white/10 px-2.5 py-2 min-w-[220px] max-w-[300px]">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#008069] dark:text-[#53BDEB]">
          <Mic size={13} className="shrink-0" />
          <span className="truncate">{name || 'Mensagem de voz'}</span>
        </div>
        <audio
          controls
          preload="metadata"
          src={blobUrl}
          className="w-full h-9"
          aria-label={alt || 'Reproduzir mensagem de voz'}
        />
      </div>
    );
  }

  if (isPdf) {
    return (
      <a
        href={blobUrl}
        download={name || 'documento.pdf'}
        target="_blank"
        rel="noreferrer"
        className={`inline-flex items-center gap-1.5 text-xs font-medium hover:underline ${
          compact ? 'pt-1' : 'p-3.5 text-[#1E6B5C] dark:text-[#4DB69F]'
        }`}
      >
        <FileText className="w-3.5 h-3.5 shrink-0" />
        <span>Abrir documento anexo: {name || 'arquivo.pdf'}</span>
      </a>
    );
  }

  return (
    <img
      src={blobUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      className={compact ? 'mt-1.5 rounded-lg max-h-52 object-cover' : 'w-full max-h-80 object-cover'}
    />
  );
};
