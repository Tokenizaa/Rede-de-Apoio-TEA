import test from 'node:test';
import assert from 'node:assert/strict';

import { AIProviderService } from '../server/services/nvidia/AIProviderService.ts';
import { AIUnavailableError, ProviderRequestError } from '../server/services/nvidia/types.ts';

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('NVIDIA NIM: HTTP 400 DEGRADED aciona fallback imediatamente sem repetir o modelo indisponível', async () => {
  const calls: string[] = [];
  const service = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 3 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model: string };
      calls.push(payload.model);

      if (payload.model === 'nvidia/nemotron-3.5-lightning-30b-a3b') {
        return makeJsonResponse(400, {
          status: 400,
          title: 'Bad Request',
          detail: "Function id '9fd8dea3-511e-4771-bafb-e6f207d11cc8': DEGRADED function cannot be invoked",
        });
      }

      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: 'Resposta entregue pelo modelo alternativo.' } }],
        usage: { prompt_tokens: 12, completion_tokens: 18 },
      });
    },
  });

  const result = await service.generateCompletion({
    messages: [{ role: 'user', content: 'Preciso de orientação sobre inclusão escolar.' }],
  });

  assert.deepEqual(calls, [
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'nvidia/nemotron-3.5-bolt-e4b',
  ]);
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.modelUsed, 'nvidia/nemotron-3.5-bolt-e4b');
  assert.match(result.content, /modelo alternativo/);

  const health = service.getHealthReport();
  assert.equal(health.recentEvents[0]?.outcome, 'fallback_succeeded');
  assert.equal(health.recentEvents[0]?.toModel, 'nvidia/nemotron-3.5-bolt-e4b');
});

test('NVIDIA NIM: HTTP 400 comum continua sendo erro permanente e não aciona fallback', async () => {
  const calls: string[] = [];
  const service = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 3 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model: string };
      calls.push(payload.model);
      return makeJsonResponse(400, {
        error: { message: 'Invalid request: unsupported parameter.' },
      });
    },
  });

  await assert.rejects(
    () => service.generateCompletion({ messages: [{ role: 'user', content: 'Teste' }] }),
    (error: unknown) =>
      error instanceof ProviderRequestError
      && error.isPermanent
      && error.statusCode === 400
      && /unsupported parameter/i.test(error.message),
  );
  assert.equal(calls.length, 1);
});

test('NVIDIA NIM: se primário e fallback estiverem DEGRADED, retorna indisponibilidade recuperável', async () => {
  const calls: string[] = [];
  const service = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 2 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model: string };
      calls.push(payload.model);
      return makeJsonResponse(400, {
        status: 400,
        title: 'Bad Request',
        detail: 'Function id test-function: DEGRADED function cannot be invoked',
      });
    },
  });

  await assert.rejects(
    () => service.generateCompletion({ messages: [{ role: 'user', content: 'Olá' }] }),
    (error: unknown) => {
      assert.ok(error instanceof AIUnavailableError);
      assert.equal(error.attempts.length, 2);
      assert.match(error.message, /temporariamente indisponível/i);
      return true;
    },
  );

  assert.deepEqual(calls, [
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'nvidia/nemotron-3.5-bolt-e4b',
  ]);
});
