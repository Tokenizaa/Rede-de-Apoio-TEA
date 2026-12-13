import assert from 'node:assert/strict';
import test from 'node:test';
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
      return new Response(wavBuffer(), { status: 200, headers: { 'content-type': 'audio/wav' } });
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
