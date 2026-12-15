import assert from 'node:assert/strict';
import test from 'node:test';

import { INITIAL_EDITORIAL_CATALOG } from '../shared/editorialCatalog.ts';
import {
  exportBatchContentsToPdf,
  exportConversationToPdf,
  exportSingleContentToPdf,
  isAudioAttachment,
  isImageAttachment,
} from '../src/utils/pdfExport.ts';

function asciiPrefix(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes.slice(0, 8));
}

function pdfText(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

test('Detecção de anexos de imagem e áudio classifica corretamente extensões suportadas', () => {
  assert.equal(isAudioAttachment('/uploads/voz.webm', 'voz.webm'), true);
  assert.equal(isAudioAttachment('/uploads/nota.m4a', 'nota.m4a'), true);
  assert.equal(isAudioAttachment('/uploads/nota.mp4', 'nota.mp4'), true);
  assert.equal(isImageAttachment('/uploads/laudo.jpg', 'laudo.jpg'), true);
  assert.equal(isAudioAttachment('/uploads/laudo.jpg', 'laudo.jpg'), false);
});

test('exportConversationToPdf gera PDF válido com intervalo, paginação, citações e rótulo explícito de áudio', () => {
  const messages = Array.from({ length: 24 }, (_, idx) => ({
    id: `msg-${idx + 1}`,
    senderName: idx % 2 === 0 ? 'Ana Paula' : 'Stella',
    isAgent: idx % 2 === 1,
    agentLabel: idx % 2 === 1 ? 'Stella · Coordenação geral' : undefined,
    timestampLabel: `14/12/2026 10:${String(idx).padStart(2, '0')}`,
    body: `Mensagem ${idx + 1}: orientações práticas sobre organização sensorial e direitos previstos na Lei Berenice Piana com detalhamento suficiente para gerar múltiplas páginas no documento final.`,
    ...(idx === 2
      ? {
          attachmentUrl: '/uploads/audio-familia.webm',
          attachmentName: 'audio-familia.webm',
        }
      : {}),
    ...(idx === 3
      ? {
          citations: ['Mapa dos primeiros 30 dias — Ministério da Saúde'],
        }
      : {}),
  }));

  const fullResult = exportConversationToPdf({
    conversationTitle: 'Acompanhamento Stella e Ana',
    participants: ['Ana Paula', 'Stella'],
    messages,
    download: false,
  });

  assert.equal(asciiPrefix(fullResult.bytes).startsWith('%PDF-'), true);
  assert.equal(fullResult.exportedCount, 24);
  const fullDecoded = pdfText(fullResult.bytes);
  assert.match(fullDecoded, /audio-familia\.webm/);
  assert.match(fullDecoded, /Anexo de audio|Anexo de áudio/);
  assert.match(fullDecoded, /P[áa]gina \d+ de \d+/);

  const rangeResult = exportConversationToPdf({
    conversationTitle: 'Acompanhamento Stella e Ana',
    participants: ['Ana Paula', 'Stella'],
    messages,
    range: { startIndex: 2, endIndex: 5 },
    download: false,
  });
  assert.equal(asciiPrefix(rangeResult.bytes).startsWith('%PDF-'), true);
  assert.equal(rangeResult.exportedCount, 4);
});

test('exportSingleContentToPdf e exportBatchContentsToPdf geram PDFs da Biblioteca com referências', () => {
  const single = exportSingleContentToPdf(INITIAL_EDITORIAL_CATALOG[0], {
    relatedTitles: [INITIAL_EDITORIAL_CATALOG[1].title],
    download: false,
  });
  assert.equal(asciiPrefix(single.bytes).startsWith('%PDF-'), true);
  assert.ok(single.bytes.byteLength > 1000);

  const batch = exportBatchContentsToPdf(INITIAL_EDITORIAL_CATALOG.slice(0, 3), {
    download: false,
  });
  assert.equal(asciiPrefix(batch.bytes).startsWith('%PDF-'), true);
  assert.equal(batch.exportedCount, 3);
  assert.match(pdfText(batch.bytes), /Coletanea de Conteudos|Coletânea/);
});
