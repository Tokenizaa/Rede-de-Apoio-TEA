import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { createApp } from '../server/app.ts';
import { setTokenVerifierForTesting } from '../server/middleware/auth.ts';
import { readStoredUploadFromStorage, removeUploadArtifacts, saveValidatedBase64UploadToStorage } from '../server/services/uploads.ts';
import { PIPER_VOICE_BY_AGENT, PiperTtsUnavailableError, synthesizeAgentSpeech } from '../server/services/speech/synthesize.ts';

function wavBuffer(): Buffer {
  const buffer = Buffer.alloc(48);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(40, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  return buffer;
}

test('Piper: seleciona uma voz brasileira por agente e envia a requisição autenticada', async () => {
  process.env.PIPER_TTS_URL = 'https://piper.example.test/';
  process.env.PIPER_TTS_API_KEY = 'test-secret';
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const result = await synthesizeAgentSpeech(
    { text: 'Olá, sou a Marina.', agentId: 'direitos-legislacao' },
    async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(new Uint8Array(wavBuffer()), { status: 200, headers: { 'content-type': 'audio/wav' } });
    },
  );
  assert.equal(requestUrl, 'https://piper.example.test/synthesize');
  assert.equal(new Headers(requestInit?.headers).get('Authorization'), 'Bearer test-secret');
  assert.equal(JSON.parse(String(requestInit?.body)).voice, 'pt_BR-faber-medium');
  assert.equal(result.voice, 'pt_BR-faber-medium');
  assert.equal(result.audio.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.ok(PIPER_VOICE_BY_AGENT['educacao-inclusiva']);
});

test('Piper: falha de forma explícita quando o serviço não está configurado', async () => {
  delete process.env.PIPER_TTS_URL;
  delete process.env.PIPER_TTS_API_KEY;
  await assert.rejects(
    () => synthesizeAgentSpeech({ text: 'Olá.', agentId: 'stella' }),
    (error: unknown) => error instanceof PiperTtsUnavailableError,
  );
});

test('Piper: rejeita respostas que não sejam WAV válido', async () => {
  process.env.PIPER_TTS_URL = 'https://piper.example.test';
  process.env.PIPER_TTS_API_KEY = 'test-secret';
  await assert.rejects(
    () => synthesizeAgentSpeech(
      { text: 'Olá.', agentId: 'stella' },
      async () => new Response('não é áudio', { status: 200, headers: { 'content-type': 'text/plain' } }),
    ),
    (error: unknown) => error instanceof PiperTtsUnavailableError,
  );
});


test('API Piper: autentica, gera WAV e disponibiliza o anexo protegido para o chat', async () => {
  const previousUrl = process.env.PIPER_TTS_URL;
  const previousKey = process.env.PIPER_TTS_API_KEY;
  process.env.PIPER_TTS_API_KEY = 'integration-secret';

  const piperServer = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/synthesize' || req.headers.authorization !== 'Bearer integration-secret') {
      res.writeHead(401).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'audio/wav' });
    res.end(wavBuffer());
  });
  await new Promise<void>((resolve) => piperServer.listen(0, '127.0.0.1', resolve));
  const piperPort = (piperServer.address() as { port: number }).port;
  process.env.PIPER_TTS_URL = `http://127.0.0.1:${piperPort}`;

  setTokenVerifierForTesting(async (token: string) => {
    if (token === 'piper-integration-token') {
      return {
        uid: 'piper-agent-test',
        email: 'teste@exemplo.com.br',
        email_verified: true,
      } as DecodedIdToken;
    }
    throw new Error('invalid token');
  });

  const appServer = http.createServer(createApp());
  await new Promise<void>((resolve) => appServer.listen(0, '127.0.0.1', resolve));
  const appPort = (appServer.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${appPort}`;
  let uploadId = '';

  try {
    const response = await fetch(`${baseUrl}/api/ai/speech`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer piper-integration-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: 'Olá, sou a Stella.', agentId: 'stella' }),
    });
    assert.equal(response.status, 201);
    const result = await response.json() as { url: string; originalName: string; voice: string };
    assert.match(result.url, /^\/api\/uploads\//);
    assert.equal(result.voice, 'pt_BR-faber-medium');
    uploadId = result.url.split('/').pop() || '';

    const playback = await fetch(`${baseUrl}${result.url}`, {
      headers: { Authorization: 'Bearer piper-integration-token' },
    });
    assert.equal(playback.status, 200);
    assert.match(playback.headers.get('content-type') || '', /audio\/wav/);
    assert.equal(Buffer.from(await playback.arrayBuffer()).subarray(0, 4).toString('ascii'), 'RIFF');
  } finally {
    if (uploadId) removeUploadArtifacts(uploadId);
    setTokenVerifierForTesting(null);
    await new Promise<void>((resolve) => appServer.close(() => resolve()));
    await new Promise<void>((resolve) => piperServer.close(() => resolve()));
    if (previousUrl === undefined) delete process.env.PIPER_TTS_URL;
    else process.env.PIPER_TTS_URL = previousUrl;
    if (previousKey === undefined) delete process.env.PIPER_TTS_API_KEY;
    else process.env.PIPER_TTS_API_KEY = previousKey;
  }
});


test('Firebase Storage REST: persiste e recupera anexos com o token do usuário, sem service account', async () => {
  const previousBucket = process.env.FIREBASE_STORAGE_BUCKET;
  process.env.FIREBASE_STORAGE_BUCKET = 'gen-lang-client-0965770254.firebasestorage.app';
  const uploadCalls: Array<{ url: string; authorization: string; contentType: string; body: ArrayBuffer }> = [];
  const saved = await saveValidatedBase64UploadToStorage(
    {
      base64Data: wavBuffer().toString('base64'),
      mimeType: 'audio/wav',
      originalName: 'voz-agente.wav',
      uploadedByUid: 'storage-user',
      authToken: 'Bearer firebase-user-token',
    },
    async (input, init) => {
      uploadCalls.push({
        url: String(input),
        authorization: new Headers(init?.headers).get('Authorization') || '',
        contentType: new Headers(init?.headers).get('Content-Type') || '',
        body: init?.body as ArrayBuffer,
      });
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    },
  );

  assert.equal(uploadCalls.length, 2);
  assert.ok(uploadCalls.every((call) => call.authorization === 'Bearer firebase-user-token'));
  assert.ok(uploadCalls.some((call) => call.contentType === 'audio/wav'));
  assert.ok(uploadCalls.some((call) => call.contentType === 'application/json'));
  assert.ok(uploadCalls.every((call) => call.url.includes(encodeURIComponent(`chat-uploads/${saved.id}/`))));

  const metadata = { ...saved, storagePath: `chat-uploads/${saved.id}/${saved.fileName}` };
  let downloadCount = 0;
  const restored = await readStoredUploadFromStorage(saved.id, 'Bearer firebase-user-token', async (input, init) => {
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer firebase-user-token');
    downloadCount += 1;
    if (String(input).includes('metadata.json')) {
      return Response.json(metadata);
    }
    return new Response(new Uint8Array(wavBuffer()), { status: 200, headers: { 'content-type': 'audio/wav' } });
  });

  assert.equal(downloadCount, 2);
  assert.ok(restored);
  assert.equal(restored.meta.originalName, 'voz-agente.wav');
  assert.equal(restored.buffer.subarray(0, 4).toString('ascii'), 'RIFF');
  if (previousBucket === undefined) delete process.env.FIREBASE_STORAGE_BUCKET;
  else process.env.FIREBASE_STORAGE_BUCKET = previousBucket;
});
