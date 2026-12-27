import assert from 'node:assert/strict';
import test from 'node:test';
import { AIAssistantService } from '../server/services/aiAssistant.ts';
import { loadModularStellaDocs } from '../server/services/agents/agentDocLoader.ts';
import { reviewCollaboration } from '../server/services/agents/orchestrator.ts';

function makeMockRag() {
  return {
    search: async () => ({ hasSufficientContext: false, citations: [] }),
  };
}

function makeInspectingAI(handlers?: {
  onCall?: (agentLabel: string, systemPrompt: string, callIndex: number) => Promise<{
    content: string;
    modelUsed?: string;
    fallbackUsed?: boolean;
  }>;
}) {
  let callIndex = 0;
  const calls: Array<{ label: string; system: string; callIndex: number }> = [];

  const detectLabel = (system: string): string => {
    if (system.includes('TAREFA DE SÍNTESE REAL')) return 'stella-synthesis';
    const match = system.match(/Você é ([A-Za-zÀ-ú]+), agente de IA fictício/);
    if (match) return match[1];
    if (system.includes('Você é Stella')) return 'Stella';
    return 'unknown';
  };

  return {
    calls,
    client: {
      generateCompletion: async ({ messages }: { messages: Array<{ role: string; content: string }> }) => {
        const system = messages[0]?.content ?? '';
        const label = detectLabel(system);
        const idx = callIndex;
        callIndex += 1;
        calls.push({ label, system, callIndex: idx });

        if (handlers?.onCall) {
          const custom = await handlers.onCall(label, system, idx);
          return {
            content: custom.content,
            modelUsed: custom.modelUsed ?? 'nvidia/nemotron-test',
            fallbackUsed: custom.fallbackUsed ?? false,
          };
        }
        return {
          content: `[${label}] Contribuição técnica objetiva com foco na minha especialidade.`,
          modelUsed: 'nvidia/nemotron-test',
          fallbackUsed: false,
        };
      },
    },
  };
}

test('documentação modular inspirada em Paperclip carrega AGENTS, SOUL, HEARTBEAT, TOOLS e SKILLS', () => {
  const docs = loadModularStellaDocs();
  assert.ok(docs.agents.includes('Stella'));
  assert.ok(docs.soul.length > 80);
  assert.ok(docs.heartbeat.includes('Cobertura de domínios'));
  assert.ok(docs.tools.includes('RAG'));
  assert.ok(docs.skills['triagem-intencao']);
  assert.ok(docs.skills['sintese-multidisciplinar']);
  assert.ok(docs.skills['plano-crise-escolar']);
});

// Acceptance Case 1
test('Caso de aceitação 1: criança de 7 anos, fala limitada, rotina, crises e exclusão escolar aciona equipe multidisciplinar', async () => {
  const mock = makeInspectingAI({
    onCall: async (label) => {
      if (label === 'stella-synthesis') {
        return {
          content: 'Síntese integrada: alinhe ajustes sensoriais e previsibilidade de rotina, introduza apoio visual/CAA sem pressão, exija PEI/AEE por escrito e documente episódios para garantir participação escolar.',
        };
      }
      return {
        content: `Contribuição prática de ${label}: recomendações específicas dentro da competência, separando fato e hipótese a confirmar.`,
      };
    },
  });
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);

  const reply = await service.collaborateInConversation({
    conversationId: 'case-1-school-caa',
    requestedAgentId: 'auto',
    userMessage:
      'Meu filho tem 7 anos, fala limitada, sofre com mudanças de rotina, tem crises na escola e está sendo excluído de atividades sem adaptações. O que devemos fazer?',
  });

  const consulted = reply.orchestrationTrace?.dispatches
    .filter((d) => d.status === 'completed')
    .map((d) => d.agentId) ?? [];

  assert.ok(consulted.includes('comunicacao-caa'), 'Clara (CAA) deve ser consultada');
  assert.ok(consulted.includes('educacao-inclusiva'), 'Rafael (Educação) deve ser consultado');
  assert.ok(consulted.includes('desenvolvimento-aprendizagem'), 'Miguel (Rotina/Sensorial) deve ser consultado');
  assert.ok(consulted.includes('direitos-legislacao'), 'Marina (Direitos) deve ser consultada');
  assert.ok(consulted.length >= 4);
  assert.equal(reply.orchestrationTrace?.synthesisStatus, 'synthesized');
  assert.equal(reply.respondingAgent.id, 'stella');
  assert.ok(reply.answer.includes('Síntese integrada'));
  assert.equal(reply.orchestrationTrace?.complexity, 'multidisciplinary');
});

// Acceptance Case 2
test('Caso de aceitação 2: família baixa renda em Porto Alegre/RS buscando BPC/LOAS, SUS, CRAS/UBS e recursos', async () => {
  const mock = makeInspectingAI({
    onCall: async (label, system) => {
      if (label === 'stella-synthesis') {
        assert.ok(system.includes('Porto Alegre/RS'), 'Síntese deve preservar contexto regional');
        return {
          content: 'Síntese para Porto Alegre/RS: organize primeiro CadÚnico no CRAS e avaliação no SUS (UBS/CER/CAPSi); elegibilidade ao BPC/LOAS depende de análise oficial do INSS. Em caso de negativa, há caminhos de recurso administrativo e Defensoria.',
        };
      }
      return {
        content: `Contribuição de ${label}: a elegibilidade depende de avaliação oficial e não há garantia automática de concessão.`,
      };
    },
  });
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);

  const reply = await service.collaborateInConversation({
    conversationId: 'case-2-poa-bpc-sus',
    requestedAgentId: 'auto',
    userMessage:
      'Somos uma família de baixa renda em Porto Alegre/RS e precisamos de ajuda com BPC/LOAS, atendimento multidisciplinar pelo SUS, CRAS, UBS, inclusão escolar, documentos e como recorrer em caso de negativa.',
  });

  const trace = reply.orchestrationTrace!;
  const consulted = trace.dispatches.filter((d) => d.status === 'completed').map((d) => d.agentId);

  assert.equal(trace.regionalContext, 'Porto Alegre/RS');
  assert.ok(consulted.includes('assistencia-social'), 'Joana (BPC/CRAS) deve ser consultada');
  assert.ok(consulted.includes('saude-terapias'), 'Beatriz (SUS) deve ser consultada');
  assert.ok(consulted.includes('direitos-legislacao'), 'Marina (recursos/direitos) deve ser consultada');
  assert.ok(consulted.includes('educacao-inclusiva'), 'Rafael (inclusão escolar) deve ser consultado');
  assert.ok(consulted.length >= 4);
  assert.equal(trace.synthesisStatus, 'synthesized');
  assert.ok(reply.answer.includes('análise oficial'));
});

// Acceptance Case 3
test('Caso de aceitação 3: plano integrado para crise escolar grave quando escola sugere deixar criança em casa', async () => {
  const mock = makeInspectingAI({
    onCall: async (label, system) => {
      if (label === 'stella-synthesis') {
        assert.ok(system.includes('Imediato (hoje / 24–48h)'), 'Skill plano-crise-escolar deve ser carregada');
        assert.ok(system.includes('Próximos 7 dias'));
        assert.ok(system.includes('Próximos 30 dias'));
        return {
          content: 'Plano integrado: Imediato (24–48h) registrar formalmente e recusar afastamento informal; 7 dias reunião com ata, PEI/AEE e ajustes sensoriais; 30 dias revisar indicadores de episódios e acionar órgãos oficiais se necessário.',
        };
      }
      return {
        content: `Orientação de ${label}: registrar episódios, responsáveis, documentos e sinais de alerta.`,
      };
    },
  });
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);

  const reply = await service.collaborateInConversation({
    conversationId: 'case-3-school-crisis',
    requestedAgentId: 'auto',
    userMessage:
      'A escola sugeriu manter meu filho em casa por causa de crises graves na sala de aula. Preciso de um plano integrado imediato, para 7 dias e 30 dias com responsáveis, documentos, sinais de alerta e indicadores.',
  });

  const trace = reply.orchestrationTrace!;
  assert.ok(trace.selectedAgents.some((a) => a.agentId === 'educacao-inclusiva'));
  assert.ok(trace.selectedAgents.some((a) => a.agentId === 'direitos-legislacao'));
  assert.equal(trace.synthesisStatus, 'synthesized');
  assert.ok(reply.answer.includes('24–48h'));
  assert.ok(reply.answer.includes('7 dias'));
  assert.ok(reply.answer.includes('30 dias'));
});

// 12 Additional Required Tests
test('1. Pergunta simples fica apenas com Stella', async () => {
  const mock = makeInspectingAI();
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    userMessage: 'Oi, estou um pouco perdido, por onde posso começar?',
    requestedAgentId: 'auto',
  });
  assert.equal(reply.orchestrationTrace?.mode, 'single_stella');
  assert.equal(mock.calls.length, 1);
  assert.equal(reply.respondingAgent.id, 'stella');
});

test('2. Consulta complexa aciona 3 ou mais competências sem trava em 1-2', async () => {
  const mock = makeInspectingAI();
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    userMessage:
      'Quero entender como organizar CAA em casa, exigir PEI na escola, solicitar BPC/LOAS no CRAS e preparar perguntas para terapia ocupacional no SUS.',
    requestedAgentId: 'auto',
  });
  const completedCount = reply.orchestrationTrace?.dispatches.filter((d) => d.status === 'completed').length ?? 0;
  assert.ok(completedCount >= 4, `Esperado >= 4 especialistas, obtido ${completedCount}`);
});

test('3. Consulta de especialista único usa apenas o especialista pertinente', async () => {
  const mock = makeInspectingAI();
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    userMessage: 'O que é uma prancha de comunicação alternativa CAA?',
    requestedAgentId: 'auto',
  });
  assert.equal(reply.orchestrationTrace?.mode, 'single_specialist');
  assert.equal(reply.respondingAgent.id, 'comunicacao-caa');
  assert.equal(mock.calls.length, 1);
});

test('4. Convocação explícita via @menção aciona os especialistas solicitados', async () => {
  const mock = makeInspectingAI();
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    userMessage: 'Quero ouvir @Marina e @Clara sobre essa dúvida.',
    requestedAgentId: 'auto',
  });
  const consulted = reply.summonedAgentIds ?? [];
  assert.ok(consulted.includes('direitos-legislacao'));
  assert.ok(consulted.includes('comunicacao-caa'));
});

test('5. Falha parcial de um especialista não derruba atendimento nem o lista como consultado', async () => {
  const mock = makeInspectingAI({
    onCall: async (label) => {
      if (label === 'Joana') {
        throw new Error('Falha transitória do provedor para Joana');
      }
      if (label === 'stella-synthesis') {
        return { content: 'Síntese parcial entregue com transparência sobre a indisponibilidade de Joana.' };
      }
      return { content: `Resposta válida de ${label}.` };
    },
  });
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    userMessage: 'Preciso de orientação sobre BPC/LOAS no CRAS, direitos legais e inclusão escolar.',
    requestedAgentId: 'auto',
  });

  const trace = reply.orchestrationTrace!;
  const failedJoana = trace.partialFailures.find((f) => f.agentId === 'assistencia-social');
  assert.ok(failedJoana, 'Joana deve constar em partialFailures');
  assert.equal(reply.summonedAgentIds?.includes('assistencia-social'), false, 'Agente falho não deve constar em summonedAgentIds');
  assert.equal(trace.synthesisStatus, 'synthesized');
  assert.ok(reply.summonEvents?.some((ev) => ev.agentId === 'assistencia-social' && ev.status === 'failed'));
});

test('6. Timeout por especialista é isolado e registrado corretamente no trace', async () => {
  const mock = makeInspectingAI({
    onCall: async (label) => {
      if (label === 'Beatriz') {
        await new Promise((resolve) => setTimeout(resolve, 120));
        return { content: 'Tarde demais' };
      }
      if (label === 'stella-synthesis') {
        return { content: 'Síntese entregue informando o timeout de Beatriz.' };
      }
      return { content: `Resposta rápida de ${label}.` };
    },
  });
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    userMessage: 'Preciso de BPC/LOAS no CRAS, terapias no SUS e direitos escolares.',
    requestedAgentId: 'auto',
    orchestratorConfig: { specialistTimeoutMs: 40, synthesisTimeoutMs: 500 },
  });

  const trace = reply.orchestrationTrace!;
  const beatrizDispatch = trace.dispatches.find((d) => d.agentId === 'saude-terapias');
  assert.equal(beatrizDispatch?.status, 'timeout');
  assert.ok(trace.partialFailures.some((f) => f.agentId === 'saude-terapias' && f.status === 'timeout'));
  assert.equal(reply.summonedAgentIds?.includes('saude-terapias'), false);
});

test('7. Uso de modelo fallback é preservado e propagado na resposta e trace', async () => {
  const mock = makeInspectingAI({
    onCall: async (label) => ({
      content: `Resposta de ${label}.`,
      modelUsed: 'fallback-nemotron',
      fallbackUsed: label === 'Marina',
    }),
  });
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    userMessage: 'Quero saber direitos escolares e como organizar PEI e adaptações.',
    requestedAgentId: 'auto',
  });
  assert.equal(reply.fallbackUsed, true);
  assert.equal(reply.orchestrationTrace?.fallbackUsed, true);
});

test('8. Mesmo especialista nunca é consultado duas vezes no mesmo turno', async () => {
  const mock = makeInspectingAI();
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    userMessage: 'Chame @Marina, @Marina e também fale sobre direitos, LBI, plano de saúde e escola.',
    requestedAgentId: 'auto',
  });
  const dispatchIds = reply.orchestrationTrace?.dispatches.map((d) => d.agentId) ?? [];
  assert.equal(new Set(dispatchIds).size, dispatchIds.length);
  assert.equal(mock.calls.filter((c) => c.label === 'Marina').length, 1);
});

test('9. Histórico é preservado e passado para especialistas e síntese', async () => {
  const seenPrompts: string[] = [];
  const mock = {
    generateCompletion: async ({ messages }: { messages: Array<{ role: string; content: string }> }) => {
      seenPrompts.push(messages.map((m) => m.content).join('\n'));
      return { content: 'Continuidade preservada.', modelUsed: 'test-model', fallbackUsed: false };
    },
  };
  const service = new AIAssistantService(mock as never, makeMockRag() as never);
  await service.collaborateInConversation({
    userMessage: 'E sobre a reunião de sexta com a escola e o direito ao apoio?',
    requestedAgentId: 'auto',
    history: [
      { role: 'user', content: 'Meu filho estuda em escola municipal de Curitiba.' },
      { role: 'assistant', content: 'Anotado: escola municipal em Curitiba.' },
    ],
  });
  assert.ok(seenPrompts.length >= 2);
  assert.ok(seenPrompts.every((p) => p.includes('escola municipal de Curitiba')));
});

test('10. Isolamento entre conversas distintas preserva conversationId e fingerprint sem PII', async () => {
  const mock = makeInspectingAI();
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const replyA = await service.collaborateInConversation({
    conversationId: 'conv-alpha',
    requestedAgentId: 'auto',
    userMessage: 'Dúvida sobre escola e PEI para uma criança em São Paulo.',
  });
  const replyB = await service.collaborateInConversation({
    conversationId: 'conv-beta',
    requestedAgentId: 'auto',
    userMessage: 'Dúvida sobre BPC/LOAS e CRAS para baixa renda.',
  });
  assert.equal(replyA.orchestrationTrace?.conversationId, 'conv-alpha');
  assert.equal(replyB.orchestrationTrace?.conversationId, 'conv-beta');
  assert.notEqual(replyA.orchestrationTrace?.runId, replyB.orchestrationTrace?.runId);
  assert.notEqual(replyA.orchestrationTrace?.questionFingerprint, replyB.orchestrationTrace?.questionFingerprint);
  assert.equal(JSON.stringify(replyA.orchestrationTrace).includes('São Paulo'), true);
});

test('11. Revisor detecta divergências entre especialistas e síntese recebe alerta explícito', async () => {
  const review = reviewCollaboration({
    intent: {
      objective: 'Crise escolar',
      complexity: 'multidisciplinary',
      requiredDomains: ['educacao', 'direitos'],
      candidateAgentIds: ['educacao-inclusiva', 'direitos-legislacao'],
      riskSignals: { immediateSafety: false, schoolExclusionRisk: true, serviceDenialRisk: false, caregiverOverload: false },
      historySignals: {
        isOngoingConversation: false,
        hasActiveSpecialist: false,
        activeSpecialistIds: [],
        userOptedOut: false,
        isTeamOverview: false,
        explicitlySummonedIds: [],
      },
      needsTimelinePlan: true,
      recommendedSpecialistCount: 2,
      shouldUseStellaOnly: false,
      rationaleByAgentId: {},
    },
    contributions: [
      {
        agentId: 'educacao-inclusiva',
        agentName: 'Rafael',
        specialty: 'Educação inclusiva',
        content: 'Em último caso pode deixar em casa por dois dias enquanto ajustam a sala.',
        completion: { content: '', modelUsed: 'm', fallbackUsed: false, latencyMs: 10, promptTokens: 1, completionTokens: 1 },
        latencyMs: 10,
      },
      {
        agentId: 'direitos-legislacao',
        agentName: 'Marina',
        specialty: 'Direitos e legislação',
        content: 'É preciso garantir acesso e permanência na escola com adaptação; não deve ficar em casa sem base legal.',
        completion: { content: '', modelUsed: 'm', fallbackUsed: false, latencyMs: 12, promptTokens: 1, completionTokens: 1 },
        latencyMs: 12,
      },
    ],
    records: [],
  });

  assert.ok(review.divergences.length >= 1, 'Deve detectar divergência sobre afastamento vs permanência');
});


test('Stella convocada diretamente coordena especialistas quando a pergunta cruza domínios', async () => {
  const mock = makeInspectingAI();
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    conversationId: 'group-stella-multidisciplinary',
    requestedAgentId: 'stella',
    activeAgentIds: ['stella', 'direitos-legislacao', 'educacao-inclusiva'],
    userMessage: 'Stella, meu filho tem pouca comunicação verbal, crises por mudanças de rotina na escola, falta de adaptações e precisamos organizar direitos, CAA, saúde e assistência social. Faça um plano integrado com prioridades.',
  });

  const trace = reply.orchestrationTrace;
  assert.ok(trace, 'A execução precisa devolver rastreabilidade do orquestrador ativo');
  assert.equal(trace.mode, 'multidisciplinary');
  assert.ok(trace.dispatches.filter((item) => item.status === 'completed').length >= 3);
  assert.equal(reply.respondingAgent.id, 'stella');
  assert.equal(trace.synthesisStatus, 'synthesized');
  assert.ok(mock.calls.some((call) => call.label === 'stella-synthesis'));
});

test('Stella não convoca especialistas em uma pergunta simples só porque eles estão no grupo', async () => {
  const mock = makeInspectingAI();
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    conversationId: 'group-stella-silent',
    requestedAgentId: 'stella',
    activeAgentIds: ['stella', 'direitos-legislacao', 'educacao-inclusiva', 'comunicacao-caa'],
    userMessage: 'Oi, tudo bem?',
  });

  assert.equal(reply.orchestrationTrace?.mode, 'single_stella');
  assert.equal(reply.orchestrationTrace?.dispatches.length, 1);
  assert.equal(reply.orchestrationTrace?.dispatches[0]?.agentId, 'stella');
  assert.equal(mock.calls.length, 1);
});

test('12. Síntese não é simples concatenação: usa chamada dedicada e fallback determinístico deduplica', async () => {
  const duplicateText = 'Solicite por escrito o Plano Educacional Individualizado e guarde o protocolo da reunião com a coordenação.';
  const mock = makeInspectingAI({
    onCall: async (label) => {
      if (label === 'stella-synthesis') {
        throw new Error('Falha simulada na chamada de síntese');
      }
      return { content: `${duplicateText} Foco específico em ${label}.` };
    },
  });
  const service = new AIAssistantService(mock.client as never, makeMockRag() as never);
  const reply = await service.collaborateInConversation({
    userMessage: 'Preciso de orientação sobre direitos escolares, PEI e inclusão na escola.',
    requestedAgentId: 'auto',
  });

  assert.equal(reply.orchestrationTrace?.synthesisStatus, 'fallback_deterministic');
  const occurrences = reply.answer.split('Solicite por escrito o Plano Educacional Individualizado').length - 1;
  assert.equal(occurrences, 1, 'Fallback determinístico deve deduplicar frases repetidas em vez de concatenar');
  assert.ok(reply.answer.includes('Síntese das orientações'));
});
