import React, { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { authFetch } from '../lib/firebase';

interface ProtectedAttachmentProps {
  url: string;
  name?: string;
  alt: string;
  compact?: boolean;
}

export const ProtectedAttachment: React.FC<ProtectedAttachmentProps> = ({
  url,
  name,
  alt,
  compact = false,
}) => {
  const isApiUpload = url.startsWith('/api/uploads/');
  const isPdf = (name || url).toLowerCase().endsWith('.pdf');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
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
        if (active) setBlobUrl(createdUrl);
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
        Carregando anexo...
      </span>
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
