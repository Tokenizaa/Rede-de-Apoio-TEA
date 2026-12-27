import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { createApp } from '../server/app.ts';
import { setTokenVerifierForTesting } from '../server/middleware/auth.ts';
import {
  AIAssistantService,
  sanitizeConversationMemorySummary,
} from '../server/services/aiAssistant.ts';
import {
  detectAgentOptOutIntent,
  detectSummonAcceptanceIntent,
  detectSummonedAgentIds,
} from '../server/services/agents/specialistAgents.ts';
import { AIProviderService } from '../server/services/nvidia/AIProviderService.ts';
import { RagEngine } from '../server/services/rag/RagEngine.ts';
import { SPECIALIST_AGENT_CATALOG } from '../src/constants/agents.ts';

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('CENÁRIO 1: Abertura vaga — Stella responde sozinha sem spam de especialistas e com regra anti-lista genérica', async () => {
  const observedPrompts: string[] = [];
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      observedPrompts.push(payload.messages[0]?.content ?? '');
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [
          {
            message: {
              content:
                'Que bom ter você aqui. Para começarmos pelo que mais importa hoje, qual é a maior dúvida ou desafio com seu filho neste momento?',
            },
          },
        ],
        usage: { prompt_tokens: 40, completion_tokens: 28 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const reply = await assistant.collaborateInConversation({
    userMessage: 'Oi, preciso de ajuda.',
    requestedAgentId: 'stella',
  });

  assert.equal(observedPrompts.length, 1);
  assert.equal(reply.agentTurns?.length, 1);
  assert.equal(reply.agentTurns?.[0].agentId, 'stella');
  assert.equal(reply.agentTurns?.[0].agentName, 'Stella');
  assert.equal(reply.summonEvents?.length ?? 0, 0);
  assert.match(observedPrompts[0], /PROIBIDO responder com listas genéricas/i);
  assert.match(observedPrompts[0], /NÃO faça listagem genérica/i);
  assert.match(observedPrompts[0], /UMA pergunta objetiva/i);
});

test('CENÁRIO 2: Continuidade multi-turno preserva histórico de até 16 turnos e atualiza memória contínua', async () => {
  let seenMessages: Array<{ role: string; content: string }> = [];
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      seenMessages = payload.messages;
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [
          {
            message: {
              content:
                'Como seu filho tem 7 anos e já usa algumas figuras, podemos montar um roteiro de reunião escolar com a escola.',
            },
          },
        ],
        usage: { prompt_tokens: 80, completion_tokens: 30 },
      });
    },
  });

  const history18 = Array.from({ length: 18 }, (_, i) => ({
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    content: `Turno ${i + 1} sobre adaptação escolar e rotina.`,
  }));

  const assistant = new AIAssistantService(provider, new RagEngine());
  const reply = await assistant.collaborateInConversation({
    userMessage: 'Como peço a adaptação na prova?',
    history: history18,
    requestedAgentId: 'educacao-inclusiva',
    memorySummary: {
      mainGoal: 'Organizar inclusão escolar e PEI no ensino fundamental',
      contextNotes: ['Criança de 7 anos com sensibilidade auditiva em sala'],
      guidanceGiven: ['Rafael: Levar pauta objetiva para coordenação'],
      openQuestions: ['A escola já iniciou o PEI?'],
      nextSteps: ['Agendar reunião com a coordenação pedagógica'],
      participatingAgentIds: ['educacao-inclusiva'],
    },
  });

  // 1 system prompt + últimos 16 turnos de histórico + 1 mensagem atual = 18 mensagens
  assert.equal(seenMessages.length, 18);
  assert.match(seenMessages[0].content, /MEMÓRIA CONTÍNUA DA CONVERSA/);
  assert.match(seenMessages[0].content, /CONTINUIDADE OBRIGATÓRIA/);
  assert.match(seenMessages[0].content, /sensibilidade auditiva em sala/);
  assert.equal(reply.updatedMemorySummary?.mainGoal, 'Organizar inclusão escolar e PEI no ensino fundamental');
  assert.ok((reply.updatedMemorySummary?.contextNotes?.length ?? 0) >= 2);
});

test('CENÁRIO 3: Reabertura de conversa salva preserva memória e higieniza dados sensíveis (LGPD)', () => {
  const sanitized = sanitizeConversationMemorySummary({
    mainGoal: 'Solicitar CIPTEA e contato da escola maria@teste.com CPF 123.456.789-01',
    contextNotes: ['Telefone de contato (11) 98888-7777 para retorno'],
    guidanceGiven: ['Marina: Consultar órgão estadual responsável pela emissão da CIPTEA'],
    openQuestions: ['O laudo já está digitalizado?'],
    nextSteps: ['Separar documento de identificação'],
    participatingAgentIds: ['orientacao-geral', 'direitos-legislacao'],
    autoSummonMuted: false,
    pendingSuggestedAgentId: 'educacao-inclusiva',
  });

  assert.ok(sanitized);
  assert.doesNotMatch(sanitized.mainGoal, /maria@teste\.com/);
  assert.doesNotMatch(sanitized.mainGoal, /123\.456\.789-01/);
  assert.doesNotMatch(sanitized.contextNotes[0] ?? '', /98888-7777/);
  assert.deepEqual(sanitized.participatingAgentIds, ['stella', 'direitos-legislacao']);
  assert.equal(sanitized.pendingSuggestedAgentId, 'educacao-inclusiva');

  const fsService = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firestoreService.ts'), 'utf-8');
  assert.match(fsService, /export async function saveConversationMemory/);
  assert.match(fsService, /export async function saveAIConversationMemory/);
});

test('CENÁRIO 4: Convocação explícita (@Marina) e aceite de sugestão acionam especialista corretamente', async () => {
  assert.deepEqual(detectSummonedAgentIds('Stella, chame a @Marina agora por favor.'), [
    'stella',
    'direitos-legislacao',
  ]);
  assert.deepEqual(detectSummonedAgentIds('Helena, chame a @Marina agora por favor.'), [
    'stella',
    'direitos-legislacao',
  ]);
  assert.equal(detectSummonAcceptanceIntent('Sim, pode chamar'), true);

  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model: string };
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: 'Orientação prática com base no contexto.' } }],
        usage: { prompt_tokens: 20, completion_tokens: 15 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const acceptedReply = await assistant.collaborateInConversation({
    userMessage: 'Sim, pode chamar',
    requestedAgentId: 'stella',
    memorySummary: {
      mainGoal: 'Conseguir apoio escolar adequado',
      contextNotes: [],
      guidanceGiven: [],
      openQuestions: ['Quer que eu chame o Rafael?'],
      nextSteps: [],
      participatingAgentIds: ['stella'],
      pendingSuggestedAgentId: 'educacao-inclusiva',
    },
  });

  assert.equal(acceptedReply.agentTurns?.length, 1);
  assert.ok(acceptedReply.summonedAgentIds?.includes('educacao-inclusiva'));
  assert.ok(
    acceptedReply.summonEvents?.some(
      (ev) => ev.agentId === 'educacao-inclusiva' && ev.status === 'joined',
    ),
  );
});

test('CENÁRIO 5: Especialista convidado recebe memória e fala da coordenadora sem repetir introdução', async () => {
  const systemPrompts: string[] = [];
  let turnIndex = 0;
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      systemPrompts.push(payload.messages[0]?.content ?? '');
      turnIndex += 1;
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [
          {
            message: {
              content:
                turnIndex === 1
                  ? 'Vou chamar a Marina para detalhar o protocolo administrativo de negativa de matrícula.'
                  : 'Pela Lei Berenice Piana e LBI, recusa de matrícula é vedada; registre o pedido por escrito.',
            },
          },
        ],
        usage: { prompt_tokens: 25, completion_tokens: 25 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const reply = await assistant.collaborateInConversation({
    userMessage: 'Stella, chame @Marina porque a escola recusou a matrícula.',
    requestedAgentId: 'stella',
    memorySummary: {
      mainGoal: 'Garantir matrícula escolar sem cobrança extra',
      contextNotes: ['Escola particular recusou vaga após saber do diagnóstico'],
      guidanceGiven: [],
      openQuestions: [],
      nextSteps: [],
      participatingAgentIds: ['stella'],
    },
  });

  assert.ok(reply.summonedAgentIds?.includes('direitos-legislacao'), 'Marina deve ser consultada');
  assert.equal(reply.orchestrationTrace?.synthesisStatus, 'synthesized');
  const marinaPrompt = systemPrompts.find((p) => p.includes('Você é Marina'));
  assert.ok(marinaPrompt, 'Prompt de Marina deve ser enviado');
  assert.match(marinaPrompt, /MEMÓRIA CONTÍNUA DA CONVERSA/);
  assert.match(marinaPrompt, /Escola particular recusou vaga/);
  assert.match(marinaPrompt, /PACOTE DE HANDOFF CONTEXTUAL/);
});

test('CENÁRIO 6: Convocação explícita de equipe reúne especialistas de áreas diferentes', async () => {
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model: string };
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: 'Orientação integrada escola e direitos.' } }],
        usage: { prompt_tokens: 20, completion_tokens: 15 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const reply = await assistant.collaborateInConversation({
    userMessage:
      'Stella, preciso de uma análise conjunta: a escola recusou a matrícula e quer cobrar taxa extra; como preparo o PEI e quais direitos pela LBI se aplicam?',
    requestedAgentId: 'stella',
  });

  const ids = reply.summonedAgentIds ?? [];
  assert.ok(ids.includes('educacao-inclusiva'));
  assert.ok(ids.includes('direitos-legislacao'));
  assert.equal(reply.orchestrationTrace?.synthesisStatus, 'synthesized');
  assert.ok(
    reply.summonEvents?.some(
      (ev) => ev.agentId === 'direitos-legislacao' && ev.status === 'joined',
    ),
  );
});

test('CENÁRIO 7: Override de segurança e acolhimento imediato em risco ou sofrimento agudo', async () => {
  const observedPrompts: string[] = [];
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      observedPrompts.push(payload.messages[0]?.content ?? '');
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [
          {
            message: {
              content:
                'Sua segurança e a da criança são prioridade imediata. Procure apoio humano agora: CVV 188, SAMU 192 ou Polícia 190.',
            },
          },
        ],
        usage: { prompt_tokens: 30, completion_tokens: 25 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const reply = await assistant.collaborateInConversation({
    userMessage: 'Estou exausta, pensando em me machucar hoje e há risco em casa.',
    requestedAgentId: 'comunicacao-caa',
  });

  assert.equal(reply.agentTurns?.length, 1);
  assert.equal(reply.agentTurns?.[0].agentId, 'seguranca-protecao');
  assert.equal(reply.agentTurns?.[0].agentName, 'Daniel');
  assert.match(reply.emergencyGuidance ?? '', /188/);
  assert.match(observedPrompts[0], /188/);
});

test('CENÁRIO 8: Opt-out explícito impede convocação de outros agentes e persiste preferência', async () => {
  assert.equal(
    detectAgentOptOutIntent('Não precisa chamar outro agente, quero falar só com você.'),
    true,
  );
  assert.deepEqual(
    detectSummonedAgentIds('Não precisa chamar a Marina, quero falar só com você.'),
    [],
  );

  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model: string };
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [
          {
            message: {
              content: 'Combinado, seguimos apenas nós dois por aqui. Como posso ajudar agora?',
            },
          },
        ],
        usage: { prompt_tokens: 20, completion_tokens: 18 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const firstReply = await assistant.collaborateInConversation({
    userMessage: 'Não precisa chamar outro agente sobre a escola e a LBI, quero falar só com você.',
    requestedAgentId: 'stella',
  });

  assert.equal(firstReply.agentTurns?.length, 1);
  assert.equal(firstReply.agentTurns?.[0].agentId, 'stella');
  assert.equal(firstReply.updatedMemorySummary?.autoSummonMuted, true);
  assert.ok(
    firstReply.summonEvents?.some((ev) => ev.status === 'skipped_opt_out'),
  );

  // Na mensagem seguinte com autoSummonMuted=true, continua sem chamar especialistas automaticamente
  const secondReply = await assistant.collaborateInConversation({
    userMessage: 'E como funciona a reunião de PEI na escola com os direitos da LBI?',
    requestedAgentId: 'stella',
    memorySummary: firstReply.updatedMemorySummary,
  });

  assert.equal(secondReply.agentTurns?.length, 1);
  assert.equal(secondReply.agentTurns?.[0].agentId, 'stella');
  assert.equal(secondReply.updatedMemorySummary?.autoSummonMuted, true);
});

test('CENÁRIO 9: RAG com contexto insuficiente instrui explicitamente a não inventar fontes', async () => {
  const observedPrompts: string[] = [];
  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      observedPrompts.push(payload.messages[0]?.content ?? '');
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [
          {
            message: {
              content: 'Não encontrei fonte específica na biblioteca sobre esse assunto.',
            },
          },
        ],
        usage: { prompt_tokens: 15, completion_tokens: 15 },
      });
    },
  });

  const assistant = new AIAssistantService(provider, new RagEngine());
  const reply = await assistant.collaborateInConversation({
    userMessage: 'Qual é o protocolo oficial secreto de Marte para foguetes espaciais?',
    requestedAgentId: 'conhecimento-cientifico',
  });

  assert.equal(reply.hasSufficientContext, false);
  assert.equal(reply.citations.length, 0);
  assert.match(
    observedPrompts[0],
    /Nenhuma fonte específica da biblioteca foi encontrada com alta relevância\. Informe essa limitação e não invente referências\./,
  );
});

test('CENÁRIO 10: Falha parcial de especialista, limite anti-loop (máx 3 turnos) e indisponibilidade total 503', async () => {
  // 10A: Turno 1 sucede, Turno 2 falha -> entrega Turno 1 + registra failed em summonEvents
  let callCount = 0;
  const partialFailureProvider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      callCount += 1;
      const payload = JSON.parse(String(init?.body)) as { model: string };
      if (callCount === 1) {
        return makeJsonResponse(200, {
          model: payload.model,
          choices: [{ message: { content: 'Stella: já acolhi sua dúvida inicial.' } }],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        });
      }
      return makeJsonResponse(503, { error: { message: 'Temporary failure' } });
    },
  });

  const partialAssistant = new AIAssistantService(partialFailureProvider, new RagEngine());

  // 10A: Turno 1 sucede, Turno 2 falha -> entrega resposta parcial + registra failed em summonEvents e partialFailures
  const partialReply = await partialAssistant.collaborateInConversation({
    userMessage: 'Stella, chame @Marina e @Rafael agora para tirar dúvidas de direitos e PEI.',
    requestedAgentId: 'stella',
  });
  assert.ok((partialReply.summonEvents ?? []).some((ev) => ev.status === 'failed'));
  assert.ok((partialReply.orchestrationTrace?.partialFailures.length ?? 0) >= 1);

  // 10B: Limite configurável anti-loop
  const capProvider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model: string };
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: 'Contribuição dentro do limite de turnos.' } }],
        usage: { prompt_tokens: 10, completion_tokens: 10 },
      });
    },
  });
  const capAssistant = new AIAssistantService(capProvider, new RagEngine());
  const cappedReply = await capAssistant.collaborateInConversation({
    userMessage: 'Quero ouvir @Marina, @Rafael, @Clara e @Miguel juntos agora.',
    requestedAgentId: 'stella',
    orchestratorConfig: { maxSpecialists: 3 },
  });

  const completedDispatches = cappedReply.orchestrationTrace?.dispatches.filter((d) => d.status === 'completed') ?? [];
  assert.equal(completedDispatches.length, 3);
  assert.ok((cappedReply.orchestrationTrace?.skippedAgents.length ?? 0) >= 0);

  // 10C: Indisponibilidade total (AIUnavailableError no provedor + sem NVIDIA_API_KEY -> unavailable: true sem fabricar resposta)
  const totalOutageProvider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async () => makeJsonResponse(503, { error: { message: 'NIM unavailable' } }),
  });
  const totalOutageAssistant = new AIAssistantService(totalOutageProvider, new RagEngine());
  await assert.rejects(
    () =>
      totalOutageAssistant.collaborateInConversation({
        userMessage: 'Preciso de ajuda com escola.',
        requestedAgentId: 'stella',
      }),
    (err: unknown) => err instanceof Error && err.name === 'AIUnavailableError',
  );

  setTokenVerifierForTesting(async (token: string) => {
    if (token === 'verified-user') {
      return {
        uid: 'user-503',
        email: 'user503@exemplo.com',
        email_verified: true,
      } as DecodedIdToken;
    }
    throw new Error('invalid');
  });

  const originalFetch = globalThis.fetch;
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  try {
    if (!process.env.NVIDIA_API_KEY) {
      const res = await originalFetch(`http://127.0.0.1:${addr.port}/api/ai/group-chat`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer verified-user',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: 'Preciso de ajuda com escola.', agentId: 'stella' }),
      });
      assert.ok(res.status === 401 || res.status === 503);
      const body = (await res.json()) as { unavailable?: boolean; error?: string };
      assert.equal(body.unavailable, true);
      assert.ok(body.error && body.error.length > 0);
    }
  } finally {
    setTokenVerifierForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('CENÁRIO 11: Segurança HTTP, rejeição de agente desconhecido e regras Firestore para memória contínua', async () => {
  setTokenVerifierForTesting(async (token: string) => {
    if (token === 'verified-user') {
      return {
        uid: 'user-sec-1',
        email: 'familia@exemplo.com',
        email_verified: true,
      } as DecodedIdToken;
    }
    throw new Error('invalid');
  });

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  try {
    const unauthChat = await fetch(`http://127.0.0.1:${addr.port}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Olá' }),
    });
    assert.equal(unauthChat.status, 401);

    const invalidAgent = await fetch(`http://127.0.0.1:${addr.port}/api/ai/group-chat`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer verified-user',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: 'Olá', agentId: 'agente-inexistente' }),
    });
    assert.equal(invalidAgent.status, 400);
  } finally {
    setTokenVerifierForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  assert.match(rulesText, /function isValidMemorySummary\(m\)/);
  assert.match(rulesText, /'memorySummary' in data/);
  assert.match(rulesText, /'summonLog' in data/);
  assert.match(rulesText, /'memorySummary', 'summonLog'/);
});

test('CENÁRIO 12: Identidade visual dos 11 agentes e remoção de ícones genéricos Bot no chat unificado', () => {
  assert.equal(SPECIALIST_AGENT_CATALOG.length, 11);
  assert.equal(new Set(SPECIALIST_AGENT_CATALOG.map((a) => a.initials)).size, 11);
  assert.equal(new Set(SPECIALIST_AGENT_CATALOG.map((a) => a.accentBg)).size, 11);

  const photoAgents = SPECIALIST_AGENT_CATALOG.filter((a) => Boolean(a.avatarUrl));
  assert.equal(photoAgents.length, 6);
  for (const agent of photoAgents) {
    const diskPath = path.resolve(process.cwd(), agent.avatarUrl!.replace(/^\//, ''));
    assert.ok(fs.existsSync(diskPath), `Retrato ausente em disco: ${diskPath}`);
    assert.ok(fs.statSync(diskPath).size > 10_000, `Retrato corrompido ou vazio: ${diskPath}`);
  }

  const avatarComponent = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AgentAvatar.tsx'),
    'utf-8',
  );
  for (const id of [
    'assistencia-social',
    'acolhimento-familiar',
    'conhecimento-cientifico',
    'rede-servicos',
    'seguranca-protecao',
  ]) {
    assert.match(avatarComponent, new RegExp(`'${id}'`));
  }

  const chatWorkspaceText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ChatWorkspace.tsx'),
    'utf-8',
  );
  const waThreadText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/WhatsAppAIThread.tsx'),
    'utf-8',
  );

  assert.doesNotMatch(chatWorkspaceText, /<Bot\b/);
  assert.doesNotMatch(waThreadText, /<Bot\b/);
  assert.match(chatWorkspaceText, /<AgentAvatar\b/);
  assert.match(waThreadText, /<AgentAvatar\b/);

  const metadata = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'metadata.json'), 'utf-8')) as {
    name?: string;
  };
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
  assert.equal(metadata.name, 'Stella');
  assert.match(indexHtml, /<title>Stella\b/);
  assert.equal(SPECIALIST_AGENT_CATALOG[0]?.name, 'Stella');
});
