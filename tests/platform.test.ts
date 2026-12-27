import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { createApp } from '../server/app.ts';
import { createRateLimiter } from '../server/middleware/rateLimit.ts';
import { setTokenVerifierForTesting } from '../server/middleware/auth.ts';
import { minimizePromptForExternalAI, screenContent } from '../server/services/moderation.ts';
import { AIProviderService } from '../server/services/nvidia/AIProviderService.ts';
import { AIUnavailableError, ProviderRequestError } from '../server/services/nvidia/types.ts';
import { RagEngine, chunkDocument } from '../server/services/rag/RagEngine.ts';
import {
  clearUploadRegistryForTesting,
  removeUploadArtifacts,
  resolveSafeUpload,
  saveValidatedBase64Upload,
} from '../server/services/uploads.ts';
import { ModelRouter } from '../server/services/nvidia/ModelRouter.ts';
import {
  COORDINATOR_AGENT,
  detectSummonedAgentIds,
  routeSpecialistAgents,
  SPECIALIST_AGENTS,
} from '../server/services/agents/specialistAgents.ts';
import { AIAssistantService } from '../server/services/aiAssistant.ts';

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('CENÁRIO A: Modelo principal NVIDIA Nemotron disponível retorna resposta normal sem fallback', async () => {
  const calls: string[] = [];
  const service = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body));
      calls.push(payload.model);
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: 'A Lei Berenice Piana assegura atendimento multiprofissional.' } }],
        usage: { prompt_tokens: 120, completion_tokens: 45 },
      });
    },
  });

  const res = await service.generateCompletion({
    messages: [{ role: 'user', content: 'Quais direitos estão na Lei Berenice Piana?' }],
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0], 'nvidia/nemotron-3.5-lightning-30b-a3b');
  assert.equal(res.fallbackUsed, false);
  assert.equal(res.modelUsed, 'nvidia/nemotron-3.5-lightning-30b-a3b');
  assert.match(res.content, /Lei Berenice Piana/);

  const health = service.getHealthReport();
  assert.equal(health.overallStatus, 'operational');
  assert.equal(health.totalTokensUsed, 165);
});

test('CENÁRIO B: Modelo principal indisponível aciona fallback Nemotron preservando contexto', async () => {
  const seenPayloads: Array<{ model: string; messages: unknown[] }> = [];
  const service = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0, circuitFailureThreshold: 1 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body));
      seenPayloads.push(payload);
      if (payload.model === 'nvidia/nemotron-3.5-lightning-30b-a3b') {
        return makeJsonResponse(503, { error: { message: 'Primary NIM overloaded' } });
      }
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: 'Resposta entregue pelo fallback com contexto preservado.' } }],
        usage: { prompt_tokens: 90, completion_tokens: 30 },
      });
    },
  });

  const history = [
    { role: 'user' as const, content: 'Meu filho tem hipersensibilidade a barulho.' },
    { role: 'assistant' as const, content: 'Entendi, podemos pensar em adaptações.' },
    { role: 'user' as const, content: 'O que levar para a reunião escolar?' },
  ];

  const res = await service.generateCompletion({ messages: history });

  assert.equal(seenPayloads.length, 2);
  assert.equal(seenPayloads[0].model, 'nvidia/nemotron-3.5-lightning-30b-a3b');
  assert.equal(seenPayloads[1].model, 'nvidia/nemotron-3.5-bolt-e4b');
  assert.equal(seenPayloads[1].messages.length, 3);
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.modelUsed, 'nvidia/nemotron-3.5-bolt-e4b');

  const health = service.getHealthReport();
  assert.equal(health.overallStatus, 'degraded');
  assert.equal(health.recentEvents[0]?.outcome, 'fallback_succeeded');
});

test('CENÁRIO C: Ambos modelos indisponíveis retornam erro de indisponibilidade sem resposta inventada', async () => {
  const service = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async () => makeJsonResponse(503, { error: { message: 'Service unavailable' } }),
  });

  await assert.rejects(
    () => service.generateCompletion({ messages: [{ role: 'user', content: 'Olá' }] }),
    (err: unknown) => {
      assert.ok(err instanceof AIUnavailableError);
      assert.equal(err.attempts.length, 2);
      assert.match(err.message, /temporariamente indisponível/i);
      return true;
    },
  );
});

test('Erro permanente (401/400) NÃO executa fallback nem repete chamadas desnecessárias', async () => {
  let calls = 0;
  const service = new AIProviderService({
    apiKey: 'nvapi-invalid',
    config: { maxRetries: 2 },
    fetchImpl: async () => {
      calls += 1;
      return makeJsonResponse(401, { error: { message: 'Invalid API key' } });
    },
  });

  await assert.rejects(
    () => service.generateCompletion({ messages: [{ role: 'user', content: 'Teste' }] }),
    (err: unknown) => err instanceof ProviderRequestError && err.isPermanent && err.statusCode === 401,
  );
  assert.equal(calls, 1);
});

test('CENÁRIO D: Isolamento de dados, autenticação obrigatória e proteção de rotas admin', async () => {
  setTokenVerifierForTesting(async (token: string) => {
    if (token === 'regular-user-token') {
      return {
        uid: 'user-regular-1',
        email: 'familia@exemplo.com.br',
        email_verified: true,
      } as DecodedIdToken;
    }
    if (token === 'admin-token') {
      return {
        uid: 'admin-1',
        email: 'olfnetto@gmail.com',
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

  try {
    // Sem token -> 401
    const unauthRes = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(unauthRes.status, 401);

    const unauthGroupAgent = await fetch(`${baseUrl}/api/ai/group-chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Ajude o grupo', agentId: 'stella' }),
    });
    assert.equal(unauthGroupAgent.status, 401);

    // Usuário comum tentando acessar rota administrativa -> 403
    const forbiddenAdmin = await fetch(`${baseUrl}/api/ai/admin/status`, {
      headers: { Authorization: 'Bearer regular-user-token' },
    });
    assert.equal(forbiddenAdmin.status, 403);

    // Admin verificado acessa normalmente -> 200
    const allowedAdmin = await fetch(`${baseUrl}/api/ai/admin/status`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(allowedAdmin.status, 200);

    // Verifica que as regras Firestore isolam conversas privadas e dados de crianças
    const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
    assert.match(rulesText, /match \/conversations\/\{conversationId\}[\s\S]*members\/\$\(request\.auth\.uid\)/);
    assert.match(rulesText, /match \/children_private_profiles\/\{childId\}[\s\S]*parentUid == request\.auth\.uid/);
    assert.match(rulesText, /match \/professionals\/\{profId\}[\s\S]*verificationStatus == 'pending'/);
  } finally {
    setTokenVerifierForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('CENÁRIO E: Moderação bloqueia conteúdo proibido/PII, orienta em crise e higieniza prompts para IA', () => {
  const toxic = screenContent('Experimente dióxido de cloro, cura milagrosa do autismo!');
  assert.equal(toxic.allowed, false);
  assert.equal(toxic.severity, 'blocked');

  const piiLeak = screenContent('Meu filho mora na Rua das Flores, nº 120 e CPF 123.456.789-01.');
  assert.equal(piiLeak.allowed, false);

  const crisis = screenContent('Estou exausta, pensando em me machucar hoje.');
  assert.equal(crisis.flagged, true);
  assert.match(crisis.emergencyGuidance ?? '', /188/);

  const minimized = minimizePromptForExternalAI(
    'Contato: maria@teste.com, telefone (11) 99999-8888, CPF 123.456.789-01.',
  );
  assert.doesNotMatch(minimized, /maria@teste\.com/);
  assert.doesNotMatch(minimized, /99999-8888/);
  assert.doesNotMatch(minimized, /123\.456\.789-01/);
});

test('RAG Engine: segmenta documentos, recupera fontes relevantes e sinaliza ausência de fonte', async () => {
  const chunks = chunkDocument({
    id: 'doc-1',
    title: 'Teste',
    category: 'Direitos e benefícios',
    author: 'Equipe',
    sourceName: 'Fonte Oficial',
    publishedAt: '2026-01-01',
    body: 'A '.repeat(450) + 'Lei Berenice Piana garante atendimento.',
  });
  assert.ok(chunks.length >= 2);

  const rag = new RagEngine();
  const hit = await rag.search('Como emitir a CIPTEA pela Lei Romeo Mion?', 3);
  assert.equal(hit.hasSufficientContext, true);
  assert.ok(hit.citations.some((c) => c.docId === 'lib-ciptea-romeo-mion'));

  const miss = await rag.search('Receita de bolo de chocolate com cobertura', 3);
  assert.equal(miss.hasSufficientContext, false);
});

test('Upload seguro: aceita PNG válido, rehidrata metadados em disco, limpa artefatos e rejeita payload falso', () => {
  const validPngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const uploaded = saveValidatedBase64Upload({
    base64Data: validPngHeader.toString('base64'),
    mimeType: 'image/png',
    originalName: '../../evil.png',
    uploadedByUid: 'user-1',
  });
  assert.ok(uploaded.id.length > 0);

  // Simulate server restart by clearing in-memory registry and rehydrating from .meta.json
  clearUploadRegistryForTesting();
  const resolved = resolveSafeUpload(uploaded.id);
  assert.ok(resolved);
  assert.equal(resolved.meta.originalName, 'evil.png');

  // Cleanup test upload binary + .meta.json
  removeUploadArtifacts(uploaded.id);
  assert.equal(resolveSafeUpload(uploaded.id), null);

  // Reject HTML disguised as PNG
  assert.throws(() =>
    saveValidatedBase64Upload({
      base64Data: Buffer.from('<script>alert(1)</script>').toString('base64'),
      mimeType: 'image/png',
      originalName: 'xss.png',
      uploadedByUid: 'user-1',
    }),
  );
});

test('Circuit breaker OPEN encaminha direto para fallback, resetCircuit recupera primário e rate limiter retorna 429', async () => {
  const seenModels: string[] = [];
  let failPrimary = true;
  const service = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0, circuitFailureThreshold: 1 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body));
      seenModels.push(payload.model);
      if (payload.model === 'nvidia/nemotron-3.5-lightning-30b-a3b' && failPrimary) {
        return makeJsonResponse(503, { error: { message: 'Overloaded' } });
      }
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: 'Resposta ok.' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      });
    },
  });

  // 1st call fails primary (opens circuit), succeeds fallback
  await service.generateCompletion({ messages: [{ role: 'user', content: 'Pergunta 1' }] });
  // 2nd call skips primary because circuit is OPEN and goes straight to fallback
  await service.generateCompletion({ messages: [{ role: 'user', content: 'Pergunta 2' }] });
  assert.deepEqual(seenModels, [
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'nvidia/nemotron-3.5-bolt-e4b',
    'nvidia/nemotron-3.5-bolt-e4b',
  ]);

  // Resetting circuit allows trying primary again
  failPrimary = false;
  service.resetCircuit();
  const recovered = await service.generateCompletion({ messages: [{ role: 'user', content: 'Pergunta 3' }] });
  assert.equal(recovered.modelUsed, 'nvidia/nemotron-3.5-lightning-30b-a3b');
  assert.equal(recovered.fallbackUsed, false);

  // Verify rate limiter blocks excessive requests with 429
  const expressApp = createApp();
  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2, keyPrefix: 'test-rl' });
  expressApp.get('/__test_rl', limiter, (_req, res) => res.json({ ok: true }));
  const server = http.createServer(expressApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  try {
    const r1 = await fetch(`http://127.0.0.1:${addr.port}/__test_rl`);
    const r2 = await fetch(`http://127.0.0.1:${addr.port}/__test_rl`);
    const r3 = await fetch(`http://127.0.0.1:${addr.port}/__test_rl`);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('ModelRouter prioriza modelo especializado em complex_analysis quando habilitado e rota admin reset-circuit exige admin', async () => {
  const router = new ModelRouter();
  const baseService = new AIProviderService({ apiKey: 'nvapi-test-key' });
  const baseCfg = baseService.getConfig();

  assert.deepEqual(
    router.selectCandidateModels('complex_analysis', { ...baseCfg, enableSpecializedModel: false }),
    [baseCfg.primaryModel, baseCfg.fallbackModel],
  );
  assert.deepEqual(
    router.selectCandidateModels('complex_analysis', { ...baseCfg, enableSpecializedModel: true }),
    [baseCfg.specializedModel, baseCfg.primaryModel, baseCfg.fallbackModel],
  );

  setTokenVerifierForTesting(async (token: string) => {
    if (token === 'regular-user-token') {
      return { uid: 'user-regular-1', email: 'familia@exemplo.com.br', email_verified: true } as DecodedIdToken;
    }
    if (token === 'admin-token') {
      return { uid: 'admin-1', email: 'olfnetto@gmail.com', email_verified: true } as DecodedIdToken;
    }
    throw new Error('invalid token');
  });

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const forbidden = await fetch(`${baseUrl}/api/ai/admin/reset-circuit`, {
      method: 'POST',
      headers: { Authorization: 'Bearer regular-user-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(forbidden.status, 403);

    const allowed = await fetch(`${baseUrl}/api/ai/admin/reset-circuit`, {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(allowed.status, 200);
    const body = (await allowed.json()) as { ok: boolean };
    assert.equal(body.ok, true);
  } finally {
    setTokenVerifierForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('RAG Engine: ingestDocument indexa novos artigos em PT-BR e torna o conteúdo recuperável', async () => {
  const rag = new RagEngine();
  const result = await rag.ingestDocument({
    id: 'lib-transporte-interestadual-passe-livre',
    title: 'Passe Livre Interestadual para Pessoas com TEA',
    category: 'Direitos e benefícios',
    author: 'Equipe Stella',
    sourceName: 'Ministério dos Transportes — Lei nº 8.899/1994',
    publishedAt: '2026-02-01',
    body: 'O Passe Livre Federal garante gratuidade em viagens interestaduais de ônibus, trem ou barco para pessoas com deficiência, incluindo TEA, com renda familiar per capita dentro dos critérios legais.',
  });
  assert.ok(result.chunkCount >= 1);

  const search = await rag.search('Como funciona o Passe Livre Interestadual para viagens de ônibus?', 3);
  assert.equal(search.hasSufficientContext, true);
  assert.ok(search.citations.some((c) => c.docId === 'lib-transporte-interestadual-passe-livre'));
});



test('Agentes especializados: roteia uma ou mais áreas e prioriza segurança', () => {
  assert.equal(SPECIALIST_AGENTS.length, 10);

  const schoolAndRights = routeSpecialistAgents(
    'A escola não aceita a prancha de CAA e quero entender meus direitos pela LBI.',
  );
  assert.ok(schoolAndRights.some((agent) => agent.id === 'educacao-inclusiva'));
  assert.ok(schoolAndRights.some((agent) => agent.id === 'direitos-legislacao'));
  assert.ok(schoolAndRights.length <= 3);

  const communication = routeSpecialistAgents(
    'Como posso usar comunicação aumentativa e uma prancha de CAA?',
  );
  assert.equal(communication[0].id, 'comunicacao-caa');

  const safety = routeSpecialistAgents(
    'Estou relatando uma situação de violência e preciso de proteção urgente.',
  );
  assert.equal(safety.length, 1);
  assert.equal(safety[0].id, 'seguranca-protecao');

  const general = routeSpecialistAgents('Quero entender melhor como funciona a comunidade.');
  assert.equal(general[0].id, 'orientacao-geral');
});

test('Identidade dos agentes: nomes únicos, personalidade, voz e documentação individual', () => {
  assert.equal(SPECIALIST_AGENTS.length, 10);
  const names = SPECIALIST_AGENTS.map((agent) => agent.name);
  assert.equal(new Set(names).size, 10);
  for (const agent of SPECIALIST_AGENTS) {
    assert.ok(agent.name.length >= 3);
    assert.ok(agent.personality.length > 20);
    assert.ok(agent.voice.length > 20);
    assert.ok(agent.role.length > 10);
    assert.match(agent.systemPrompt, /persona de IA fictícia/i);
  }
  assert.equal(COORDINATOR_AGENT.name, 'Stella');
  assert.match(COORDINATOR_AGENT.systemPrompt, /coordena especialistas/i);

  const docs = [
    'marina-direitos.md',
    'rafael-educacao.md',
    'clara-comunicacao-caa.md',
    'miguel-desenvolvimento.md',
    'beatriz-saude.md',
    'joana-assistencia-social.md',
    'livia-acolhimento.md',
    'andre-ciencia.md',
    'camila-rede-servicos.md',
    'daniel-protecao.md',
    'helena-coordenacao.md',
  ];
  for (const doc of docs) {
    assert.ok(fs.existsSync(path.resolve(process.cwd(), 'docs/agents', doc)), `Documento ausente: ${doc}`);
  }
});

test('Orquestração: especialistas leem contribuições dos colegas, conversam e Stella consolida', async () => {
  const observedMessages: Array<Array<{ role: string; content: string }>> = [];
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model: string; messages: Array<{ role: string; content: string }> };
      observedMessages.push(payload.messages);
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: `Contribuição simulada ${observedMessages.length}.` } }],
        usage: { prompt_tokens: 10, completion_tokens: 8 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const reply = await assistant.chat({
    userMessage: 'A escola não aceita a prancha de CAA e quero entender meus direitos pela LBI.',
  });

  assert.ok(reply.answer.length > 0);
  assert.ok(reply.specialistsUsed.some((name) => name.startsWith('Marina')));
  assert.ok(reply.specialistsUsed.some((name) => name.startsWith('Rafael')));
  assert.ok(reply.specialistsUsed.some((name) => name.startsWith('Clara')));
  assert.equal(observedMessages.length, 7, 'três análises, duas respostas em sequência, direito de resposta e síntese');
  assert.ok(observedMessages.some((messages) => messages.some((message) => message.content.includes('CONVERSA ENTRE COLEGAS'))));
  assert.ok(observedMessages.some((messages) => messages.some((message) => message.content.includes('CONVERSA COMPLETA ENTRE ESPECIALISTAS'))));
  assert.ok(observedMessages.some((messages) => messages.some((message) => message.content.includes('Você é Stella'))));
});

test('Chat em grupo: invocação explícita preserva a identidade do especialista escolhido', async () => {
  const observed: Array<Array<{ role: string; content: string }>> = [];
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      observed.push(payload.messages);
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: 'Use recursos de comunicação acessível e respeite a forma de expressão da pessoa.' } }],
        usage: { prompt_tokens: 12, completion_tokens: 20 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const reply = await assistant.chat({
    userMessage: 'Como posso apoiar uma pessoa que usa prancha?',
    requestedAgentId: 'comunicacao-caa',
  });

  assert.equal(reply.respondingAgent.id, 'comunicacao-caa');
  assert.equal(reply.respondingAgent.name, 'Clara');
  assert.ok(reply.answer.length > 0);
  assert.ok(observed.some((messages) => messages.some((message) => message.content.includes('Você é Clara'))));
});

test('Chat em grupo: agente de proteção tem prioridade sobre agente solicitado', () => {
  const routed = routeSpecialistAgents(
    'Há uma situação de abuso e preciso proteger uma criança.',
    3,
    'comunicacao-caa',
  );
  assert.equal(routed.length, 1);
  assert.equal(routed[0].id, 'seguranca-protecao');
});

test('Chat em grupo: regras validam IDs de agentes, associação à sala e autoria na criação', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  assert.match(rules, /data\.agentId in \['helena', 'direitos-legislacao'[\s\S]*'stella'\]/);
  assert.match(
    rules,
    /allow create: if isValidId\(messageId\) && isVerified\(\)[\s\S]*?isValidChatMessage\(incoming\(\)\)[\s\S]*?incoming\(\)\.senderUid == request\.auth\.uid[\s\S]*?incoming\(\)\.createdAt == request\.time/,
  );
});

test('Agentes especialistas: todos os IDs (Stella, legado Helena, orientacao-geral e 10 especialistas) preservam identidade explícita', async () => {
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model: string };
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: 'Orientação acolhedora e objetiva.' } }],
        usage: { prompt_tokens: 15, completion_tokens: 15 },
      });
    },
  });
  const assistant = new AIAssistantService(provider, new RagEngine());

  for (const agent of SPECIALIST_AGENTS) {
    const reply = await assistant.chat({
      userMessage: 'Preciso de orientação sobre este tema.',
      requestedAgentId: agent.id,
    });
    assert.equal(reply.respondingAgent.id, agent.id);
    assert.equal(reply.respondingAgent.name, agent.name);
  }

  for (const generalId of ['stella', 'helena', 'orientacao-geral']) {
    const reply = await assistant.chat({
      userMessage: 'Olá Stella, por onde começar?',
      requestedAgentId: generalId,
    });
    assert.equal(reply.respondingAgent.id, 'stella');
    assert.equal(reply.respondingAgent.name, 'Stella');
  }
});

test('Integridade Firestore, unificação do chat sem WebSocket/aba separada e artefatos PWA', () => {
  const serviceText = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firestoreService.ts'), 'utf-8');
  const appendSection = serviceText.slice(serviceText.indexOf('export async function appendAIMessage'));
  const appendFnBody = appendSection.slice(0, appendSection.indexOf('export async function deleteAIConversation'));
  assert.doesNotMatch(appendFnBody, /specialistsUsed/);

  const appText = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
  const domainText = fs.readFileSync(path.resolve(process.cwd(), 'src/types/domain.ts'), 'utf-8');
  const activeTabSection = domainText.slice(domainText.indexOf('export type ActiveTab'));
  assert.doesNotMatch(appText, /useRealtimeSocket|'assistant'/);
  assert.doesNotMatch(activeTabSection, /'assistant'/);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/hooks/useRealtimeSocket.ts')), false);

  const viteText = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf-8');
  assert.match(viteText, /VitePWA/);
  for (const asset of [
    'public/icon.svg',
    'public/pwa-192x192.png',
    'public/pwa-512x512.png',
    'public/pwa-maskable-512x512.png',
    'public/apple-touch-icon.png',
    'src/components/PWAInstallNotice.tsx',
    'src/hooks/usePWAInstall.ts',
  ]) {
    assert.ok(fs.existsSync(path.resolve(process.cwd(), asset)), `Artefato PWA ausente: ${asset}`);
  }
});

test('Colaboração multiagente visível: detectSummonedAgentIds e turnos sequenciais na mesma conversa', async () => {
  const summoned = detectSummonedAgentIds('Stella, pode chamar a @Marina e convidar o Rafael para opinar?');
  assert.deepEqual(summoned, ['stella', 'direitos-legislacao', 'educacao-inclusiva']);

  const observedSystemPrompts: string[] = [];
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      const sys = payload.messages[0]?.content ?? '';
      observedSystemPrompts.push(sys);
      const isStella = sys.includes('Você é Stella');
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [
          {
            message: {
              content: isStella
                ? 'Acolho sua dúvida e convido a Marina (Direitos) para detalhar o amparo legal agora.'
                : 'Pela Lei Berenice Piana e LBI, a pessoa autista tem direitos assegurados.',
            },
          },
        ],
        usage: { prompt_tokens: 18, completion_tokens: 22 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const reply = await assistant.collaborateInConversation({
    userMessage: 'Stella, chame a @Marina para responder comigo nesta conversa.',
    requestedAgentId: 'stella',
    activeAgentIds: ['stella', 'direitos-legislacao'],
  });

  assert.ok(Array.isArray(reply.agentTurns));
  assert.equal(reply.agentTurns?.length, 1);
  assert.ok(reply.summonedAgentIds?.includes('direitos-legislacao'));
  assert.match(observedSystemPrompts[0], /PACOTE DE HANDOFF CONTEXTUAL/);
  assert.match(observedSystemPrompts[0], /Marina/);

  const safetyReply = await assistant.collaborateInConversation({
    userMessage: 'Há risco de violência e agressão contra uma criança, preciso proteger.',
    requestedAgentId: 'comunicacao-caa',
  });
  assert.equal(safetyReply.agentTurns?.length, 1);
  assert.equal(safetyReply.agentTurns?.[0].agentId, 'seguranca-protecao');
  assert.equal(safetyReply.agentTurns?.[0].agentName, 'Daniel');
});

test('Conversas unificadas: regras do Firestore e shell principal preservam convite humano + múltiplos agentes', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  assert.match(rules, /'agentIds' in data/);
  assert.match(rules, /incoming\(\)\.participantUids\.hasAll\(existing\(\)\.participantUids\)/);
  assert.match(rules, /request\.auth\.uid in get\([\s\S]*?conversations\/\$\(conversationId\)\)\.data\.participantUids/);

  const appText = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
  assert.match(appText, /onThreadOpenChange=\{setChatThreadOpen\}/);
  assert.match(appText, /Administração/);
  assert.match(appText, /Comunidade/);
  assert.match(appText, /Grupos/);
  assert.match(appText, /PWAInstallButton/);
});


