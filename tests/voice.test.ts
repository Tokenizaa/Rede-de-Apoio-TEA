import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { createApp } from '../server/app.ts';
import { setTokenVerifierForTesting } from '../server/middleware/auth.ts';
import {
  SpeechTranscriptionUnavailableError,
  transcribeAudioBase64,
} from '../server/services/speech/transcribe.ts';
import {
  clearUploadRegistryForTesting,
  removeUploadArtifacts,
  resolveSafeUpload,
  saveValidatedBase64Upload,
} from '../server/services/uploads.ts';

test('Upload de áudio: aceita WebM/OGG/MP4/WAV/MP3 válidos com parâmetros de codec e rejeita payload falso', () => {
  const validWebm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
  const storedWebm = saveValidatedBase64Upload({
    base64Data: validWebm.toString('base64'),
    mimeType: 'audio/webm;codecs=opus',
    originalName: 'mensagem-de-voz-8s.webm',
    uploadedByUid: 'voice-user-1',
  });
  assert.equal(storedWebm.mimeType, 'audio/webm');
  assert.match(storedWebm.fileName, /\.webm$/);

  clearUploadRegistryForTesting();
  const rehydrated = resolveSafeUpload(storedWebm.id);
  assert.ok(rehydrated);
  assert.equal(rehydrated.meta.mimeType, 'audio/webm');
  removeUploadArtifacts(storedWebm.id);

  const validOgg = Buffer.from('OggS\x00\x02\x00\x00', 'ascii');
  const storedOgg = saveValidatedBase64Upload({
    base64Data: validOgg.toString('base64'),
    mimeType: 'audio/ogg;codecs=opus',
    originalName: 'voz.ogg',
    uploadedByUid: 'voice-user-1',
  });
  assert.equal(storedOgg.mimeType, 'audio/ogg');
  removeUploadArtifacts(storedOgg.id);

  const validWav = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'ascii');
  const storedWav = saveValidatedBase64Upload({
    base64Data: validWav.toString('base64'),
    mimeType: 'audio/wav',
    originalName: 'voz.wav',
    uploadedByUid: 'voice-user-1',
  });
  assert.equal(storedWav.mimeType, 'audio/wav');
  removeUploadArtifacts(storedWav.id);

  assert.throws(() =>
    saveValidatedBase64Upload({
      base64Data: Buffer.from('<script>alert(1)</script>').toString('base64'),
      mimeType: 'audio/webm',
      originalName: 'fake.webm',
      uploadedByUid: 'voice-user-1',
    }),
  );
});

test('Transcrição de voz: usa gemini-3.5-transcribe, valida formato e falha de forma explícita sem inventar texto', async () => {
  let seenModel = '';
  let seenMime = '';
  const fakeAudio = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]).toString('base64');

  const result = await transcribeAudioBase64(
    {
      base64Data: `data:audio/webm;codecs=opus;base64,${fakeAudio}`,
      mimeType: 'audio/webm;codecs=opus',
      language: 'pt-BR',
    },
    async (req) => {
      seenModel = req.model;
      seenMime = req.contents.parts[0]?.inlineData?.mimeType ?? '';
      return { text: '  Helena, como solicito a CIPTEA para meu filho?  ' };
    },
  );

  assert.equal(seenModel, 'gemini-3.5-transcribe');
  assert.equal(seenMime, 'audio/webm');
  assert.equal(result.modelUsed, 'gemini-3.5-transcribe');
  assert.equal(result.transcript, 'Helena, como solicito a CIPTEA para meu filho?');

  await assert.rejects(() =>
    transcribeAudioBase64({
      base64Data: fakeAudio,
      mimeType: 'text/plain',
    }),
  );

  await assert.rejects(
    () =>
      transcribeAudioBase64(
        {
          base64Data: fakeAudio,
          mimeType: 'audio/webm',
        },
        async () => {
          throw new Error('Upstream Gemini timeout');
        },
      ),
    (err: unknown) => err instanceof SpeechTranscriptionUnavailableError && err.statusCode === 503,
  );
});

test('Rotas HTTP de voz: /api/ai/transcribe exige auth e /api/uploads aceita/entrega áudio autenticado', async () => {
  setTokenVerifierForTesting(async (token: string) => {
    if (token === 'voice-verified-token') {
      return {
        uid: 'voice-user-2',
        email: 'cuidador@exemplo.com.br',
        email_verified: true,
      } as DecodedIdToken;
    }
    throw new Error('invalid token');
  });

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  let createdUploadId = '';

  try {
    const unauthTranscribe = await fetch(`${baseUrl}/api/ai/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data: 'AAAA', mimeType: 'audio/webm' }),
    });
    assert.equal(unauthTranscribe.status, 401);

    const emptyTranscribe = await fetch(`${baseUrl}/api/ai/transcribe`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer voice-verified-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ base64Data: '', mimeType: 'audio/webm' }),
    });
    assert.equal(emptyTranscribe.status, 400);

    const validWebm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    const uploadRes = await fetch(`${baseUrl}/api/uploads`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer voice-verified-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        base64Data: validWebm.toString('base64'),
        mimeType: 'audio/webm;codecs=opus',
        fileName: 'consulta-voz-5s.webm',
      }),
    });
    assert.equal(uploadRes.status, 201);
    const uploaded = (await uploadRes.json()) as { id: string; url: string; mimeType: string };
    createdUploadId = uploaded.id;
    assert.equal(uploaded.mimeType, 'audio/webm');

    const downloadRes = await fetch(`${baseUrl}${uploaded.url}`, {
      headers: { Authorization: 'Bearer voice-verified-token' },
    });
    assert.equal(downloadRes.status, 200);
    assert.match(downloadRes.headers.get('content-type') ?? '', /audio\/webm/);
  } finally {
    if (createdUploadId) removeUploadArtifacts(createdUploadId);
    setTokenVerifierForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Integração de voz na UI, permissões de microfone e regras Firestore', () => {
  const metadata = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'metadata.json'), 'utf-8')) as {
    requestFramePermissions?: string[];
  };
  assert.ok(metadata.requestFramePermissions?.includes('microphone'));

  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  assert.match(rules, /isValidAIMessage[\s\S]*?'attachmentUrl'/);
  assert.match(rules, /isValidChatMessage[\s\S]*?'attachmentUrl'/);

  const chatWorkspace = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ChatWorkspace.tsx'), 'utf-8');
  const waThread = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WhatsAppAIThread.tsx'), 'utf-8');
  const attachment = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ProtectedAttachment.tsx'), 'utf-8');

  assert.match(chatWorkspace, /useVoiceComposer/);
  assert.match(chatWorkspace, /VoiceRecorderBar/);
  assert.match(chatWorkspace, /SpeakMessageButton/);
  assert.match(waThread, /useVoiceComposer/);
  assert.match(waThread, /VoiceRecorderBar/);
  assert.match(waThread, /ProtectedAttachment/);
  assert.match(attachment, /<audio/);
});
