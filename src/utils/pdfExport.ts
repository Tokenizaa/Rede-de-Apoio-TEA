import { jsPDF } from 'jspdf';
import type { EducationalContent } from '../types/domain';

export interface PdfConversationMessage {
  id: string;
  senderName: string;
  isAgent?: boolean;
  agentLabel?: string;
  timestampLabel?: string;
  body: string;
  replyToPreview?: string;
  citations?: string[];
  attachmentUrl?: string;
  attachmentName?: string;
  imageDataUrl?: string | null;
}

export interface ConversationPdfExportOptions {
  conversationTitle: string;
  participants: string[];
  messages: PdfConversationMessage[];
  range?: { startIndex: number; endIndex: number };
  exportedAt?: Date;
  download?: boolean;
  fileName?: string;
}

export interface ContentPdfExportOptions {
  relatedTitles?: string[];
  coverDataUrl?: string | null;
  exportedAt?: Date;
  download?: boolean;
  fileName?: string;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp)(?:$|\?)/i;
const AUDIO_EXT_RE = /\.(webm|ogg|opus|mp4|mp3|m4a|wav|aac)(?:$|\?)/i;

export function isAudioAttachment(url?: string, name?: string): boolean {
  const sample = `${name || ''} ${url || ''}`.toLowerCase();
  return AUDIO_EXT_RE.test(sample) || sample.includes('audio') || sample.includes('voz') || sample.includes('voice');
}

export function isImageAttachment(url?: string, name?: string): boolean {
  const sample = `${name || ''} ${url || ''}`.toLowerCase();
  if (isAudioAttachment(url, name)) return false;
  return IMAGE_EXT_RE.test(sample);
}

function sanitizeFileSlug(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 48) || 'documento-stella'
  );
}

/**
 * Loads an image URL (e.g. /api/uploads/... via authFetch) and returns a PNG/JPEG dataURL
 * usable directly in jsPDF. Returns null gracefully for audio, SVG or unavailable assets.
 */
export async function loadImageAsDataUrl(
  url: string,
  fetcher: (input: string) => Promise<Response>,
): Promise<string | null> {
  if (!url || typeof window === 'undefined') return null;
  try {
    const res = await fetcher(url);
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('audio/') || !contentType.startsWith('image/')) {
      return null;
    }
    if (contentType.includes('svg')) {
      return null;
    }
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function addHeadersAndFooters(doc: jsPDF, headerTitle: string, exportedLabel: string): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(210, 222, 217);
    doc.setLineWidth(0.3);
    doc.line(14, 15, pageWidth - 14, 15);
    doc.line(14, pageHeight - 14, pageWidth - 14, pageHeight - 14);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 107, 92);
    doc.text(headerTitle, 14, 11.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 110);
    doc.text(`Exportado em ${exportedLabel}`, pageWidth - 14, 11.5, { align: 'right' });

    doc.text(
      'Stella · Plataforma de apoio informativo e comunitário TEA (não substitui avaliação profissional).',
      14,
      pageHeight - 9,
    );
    doc.text(`Página ${p} de ${pageCount}`, pageWidth - 14, pageHeight - 9, { align: 'right' });
  }
}

function normalizeTextForPdf(raw: string): string {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .trim();
}

export function exportConversationToPdf(options: ConversationPdfExportOptions): {
  bytes: Uint8Array;
  fileName: string;
  exportedCount: number;
} {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const maxWidth = pageWidth - margin * 2;
  const bottomLimit = pageHeight - 20;

  const exportedAt = options.exportedAt ?? new Date();
  const exportedLabel = exportedAt.toLocaleString('pt-BR');

  const total = options.messages.length;
  const start = options.range ? Math.max(0, Math.min(total - 1, options.range.startIndex)) : 0;
  const end = options.range ? Math.max(start, Math.min(total - 1, options.range.endIndex)) : Math.max(0, total - 1);
  const selected = total > 0 ? options.messages.slice(start, end + 1) : [];

  let y = 23;
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 22;
    }
  };

  // Summary block
  doc.setFillColor(240, 246, 243);
  doc.roundedRect(margin, y, maxWidth, 24, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(20, 32, 28);
  const titleLines = doc.splitTextToSize(normalizeTextForPdf(options.conversationTitle || 'Conversa Stella'), maxWidth - 8);
  doc.text(titleLines.slice(0, 2), margin + 4, y + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(74, 90, 84);
  const participantsText = `Participantes: ${options.participants.join(', ') || 'Não especificado'}`;
  const partLines = doc.splitTextToSize(normalizeTextForPdf(participantsText), maxWidth - 8);
  doc.text(partLines.slice(0, 2), margin + 4, y + 14);
  const rangeText = options.range
    ? `Intervalo exportado: mensagens ${start + 1} a ${end + 1} de ${total}`
    : `Conversa completa: ${selected.length} mensagem(ns)`;
  doc.text(rangeText, margin + 4, y + 21);

  y += 30;

  if (selected.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.text('Nenhuma mensagem registrada no intervalo selecionado.', margin, y);
  }

  for (const msg of selected) {
    const header = msg.isAgent
      ? `${msg.agentLabel || msg.senderName} · ${msg.timestampLabel || ''}`.trim()
      : `${msg.senderName} · ${msg.timestampLabel || ''}`.trim();
    const safeBody = normalizeTextForPdf(msg.body) || '(sem texto)';
    const bodyLines = doc.splitTextToSize(safeBody, maxWidth - 6);
    const neededHeader = 8 + bodyLines.length * 4.7;
    ensureSpace(Math.min(neededHeader, 45));

    // Message header bar
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    if (msg.isAgent) {
      doc.setTextColor(14, 91, 75);
    } else {
      doc.setTextColor(29, 62, 110);
    }
    doc.text(normalizeTextForPdf(header), margin, y);
    y += 4.5;

    if (msg.replyToPreview) {
      ensureSpace(6);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.2);
      doc.setTextColor(102, 119, 129);
      const replyLines = doc.splitTextToSize(
        `Em resposta a: ${normalizeTextForPdf(msg.replyToPreview)}`,
        maxWidth - 4,
      );
      doc.text(replyLines.slice(0, 2), margin + 2, y);
      y += replyLines.slice(0, 2).length * 4 + 1;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.6);
    doc.setTextColor(25, 35, 32);
    for (const line of bodyLines) {
      ensureSpace(5.5);
      doc.text(line, margin + 2, y);
      y += 4.7;
    }

    // Attachments handling: embed images cleanly, identify audio explicitly without textifying bytes
    if (msg.attachmentUrl || msg.attachmentName) {
      const attName = normalizeTextForPdf(msg.attachmentName || 'anexo');
      if (isAudioAttachment(msg.attachmentUrl, msg.attachmentName)) {
        ensureSpace(7);
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8.5);
        doc.setTextColor(92, 105, 100);
        doc.text(`[Anexo de áudio: ${attName} — não incorporado como texto]`, margin + 2, y + 1);
        y += 6;
      } else if (msg.imageDataUrl) {
        ensureSpace(46);
        try {
          const format = msg.imageDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
          doc.addImage(msg.imageDataUrl, format, margin + 2, y + 1, 56, 38, undefined, 'FAST');
          y += 42;
        } catch {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(8.5);
          doc.text(`[Imagem anexada: ${attName}]`, margin + 2, y + 1);
          y += 5.5;
        }
      } else {
        ensureSpace(7);
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8.5);
        doc.setTextColor(92, 105, 100);
        doc.text(`[Anexo: ${attName}]`, margin + 2, y + 1);
        y += 5.5;
      }
    }

    if (msg.citations && msg.citations.length > 0) {
      ensureSpace(8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(30, 107, 92);
      doc.text('Referências citadas:', margin + 2, y + 1);
      y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(74, 90, 84);
      for (const cit of msg.citations) {
        const citLines = doc.splitTextToSize(`• ${normalizeTextForPdf(cit)}`, maxWidth - 6);
        for (const cl of citLines) {
          ensureSpace(4.5);
          doc.text(cl, margin + 3, y);
          y += 4;
        }
      }
    }

    doc.setDrawColor(232, 238, 235);
    doc.setLineWidth(0.2);
    ensureSpace(4);
    doc.line(margin, y + 1.5, pageWidth - margin, y + 1.5);
    y += 5.5;
  }

  addHeadersAndFooters(doc, 'Stella · Exportação de Conversa', exportedLabel);

  const fileName =
    options.fileName ||
    `stella-conversa-${sanitizeFileSlug(options.conversationTitle)}-${exportedAt.toISOString().slice(0, 10)}.pdf`;
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  if (options.download !== false && typeof window !== 'undefined') {
    doc.save(fileName);
  }
  return { bytes, fileName, exportedCount: selected.length };
}

function appendEditorialArticleToDoc(
  doc: jsPDF,
  item: EducationalContent,
  options?: { relatedTitles?: string[]; coverDataUrl?: string | null; startOnNewPage?: boolean },
): void {
  if (options?.startOnNewPage) {
    doc.addPage();
  }
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const maxWidth = pageWidth - margin * 2;
  const bottomLimit = pageHeight - 20;
  let y = 23;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 22;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 107, 92);
  doc.text(
    normalizeTextForPdf(`${item.category} · Publicado em ${item.publishedAt}`),
    margin,
    y,
  );
  y += 5.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(20, 32, 28);
  const titleLines = doc.splitTextToSize(normalizeTextForPdf(item.title), maxWidth);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 6 + 2;

  if (options?.coverDataUrl) {
    ensureSpace(50);
    try {
      const format = options.coverDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(options.coverDataUrl, format, margin, y, maxWidth, 45, undefined, 'FAST');
      y += 49;
    } catch {
      // ignore non-raster cover fallback
    }
  }

  doc.setFillColor(243, 247, 245);
  doc.roundedRect(margin, y, maxWidth, 21, 2, 2, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(60, 74, 68);
  doc.text(normalizeTextForPdf(`Autoria: ${item.author}`), margin + 4, y + 6);
  doc.text(normalizeTextForPdf(`Fonte principal: ${item.sourceName}`), margin + 4, y + 12);
  if (item.technicalReviewer) {
    doc.text(normalizeTextForPdf(`Revisão técnica: ${item.technicalReviewer}`), margin + 4, y + 18);
  }
  y += 27;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  doc.setTextColor(52, 73, 66);
  const sumLines = doc.splitTextToSize(normalizeTextForPdf(item.summary), maxWidth);
  for (const line of sumLines) {
    ensureSpace(5.5);
    doc.text(line, margin, y);
    y += 4.8;
  }
  y += 4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.2);
  doc.setTextColor(26, 36, 33);
  const paragraphs = normalizeTextForPdf(item.body).split(/\n{2,}/);
  for (const para of paragraphs) {
    const lines = doc.splitTextToSize(para, maxWidth);
    for (const line of lines) {
      ensureSpace(5.5);
      doc.text(line, margin, y);
      y += 4.9;
    }
    y += 3;
  }

  if (item.references && item.references.length > 0) {
    ensureSpace(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 107, 92);
    doc.text('Referências documentais e normativas:', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(68, 82, 76);
    for (const ref of item.references) {
      const refLines = doc.splitTextToSize(`• ${normalizeTextForPdf(ref)}`, maxWidth - 3);
      for (const rl of refLines) {
        ensureSpace(4.8);
        doc.text(rl, margin + 2, y);
        y += 4.3;
      }
    }
    y += 2;
  }

  if (item.sourceUrl) {
    ensureSpace(7);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(29, 62, 110);
    doc.text(`Link da fonte oficial: ${item.sourceUrl}`, margin, y);
    y += 5;
  }

  if (options?.relatedTitles && options.relatedTitles.length > 0) {
    ensureSpace(10);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(30, 107, 92);
    doc.text('Conteúdos relacionados na Biblioteca Stella:', margin, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(68, 82, 76);
    for (const relTitle of options.relatedTitles) {
      const rLines = doc.splitTextToSize(`• ${normalizeTextForPdf(relTitle)}`, maxWidth - 3);
      for (const rl of rLines) {
        ensureSpace(4.5);
        doc.text(rl, margin + 2, y);
        y += 4.2;
      }
    }
  }
}

export function exportSingleContentToPdf(
  item: EducationalContent,
  options?: ContentPdfExportOptions,
): { bytes: Uint8Array; fileName: string } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const exportedAt = options?.exportedAt ?? new Date();
  const exportedLabel = exportedAt.toLocaleString('pt-BR');

  appendEditorialArticleToDoc(doc, item, {
    relatedTitles: options?.relatedTitles,
    coverDataUrl: options?.coverDataUrl,
    startOnNewPage: false,
  });

  addHeadersAndFooters(doc, 'Stella · Biblioteca de Conhecimento Confiável', exportedLabel);
  const fileName = options?.fileName || `stella-biblioteca-${sanitizeFileSlug(item.title)}.pdf`;
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  if (options?.download !== false && typeof window !== 'undefined') {
    doc.save(fileName);
  }
  return { bytes, fileName };
}

export function exportBatchContentsToPdf(
  items: EducationalContent[],
  options?: { exportedAt?: Date; download?: boolean; fileName?: string },
): { bytes: Uint8Array; fileName: string; exportedCount: number } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const exportedAt = options?.exportedAt ?? new Date();
  const exportedLabel = exportedAt.toLocaleString('pt-BR');

  // Cover / Table of Contents
  const margin = 14;
  const maxWidth = doc.internal.pageSize.getWidth() - margin * 2;
  let y = 26;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(20, 32, 28);
  doc.text('Coletânea de Conteúdos — Biblioteca Stella', margin, y);
  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(74, 90, 84);
  doc.text(`Total de materiais selecionados: ${items.length}`, margin, y);
  y += 8;

  items.forEach((item, idx) => {
    if (y > doc.internal.pageSize.getHeight() - 25) {
      doc.addPage();
      y = 22;
    }
    const line = `${idx + 1}. ${normalizeTextForPdf(item.title)} (${normalizeTextForPdf(item.author)})`;
    const wrapped = doc.splitTextToSize(line, maxWidth);
    doc.text(wrapped, margin, y);
    y += wrapped.length * 4.8 + 1.5;
  });

  items.forEach((item) => {
    appendEditorialArticleToDoc(doc, item, { startOnNewPage: true });
  });

  addHeadersAndFooters(doc, 'Stella · Coletânea Editorial', exportedLabel);
  const fileName =
    options?.fileName || `stella-coletanea-${exportedAt.toISOString().slice(0, 10)}.pdf`;
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  if (options?.download !== false && typeof window !== 'undefined') {
    doc.save(fileName);
  }
  return { bytes, fileName, exportedCount: items.length };
}
