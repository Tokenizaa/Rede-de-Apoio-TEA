import assert from 'node:assert/strict';
import test from 'node:test';
import { AIAssistantService } from '../server/services/aiAssistant.ts';

test('modo automático entrega uma única resposta do especialista principal', async () => {
  const ai = {
    generateCompletion: async () => ({
      content: 'Stella: Helena: Para orientar corretamente, preciso saber se a escola é pública ou privada.',
      modelUsed: 'test-model',
      fallbackUsed: false,
    }),
  };
  const rag = {
    search: async () => ({ hasSufficientContext: false, citations: [] }),
  };
  const service = new AIAssistantService(ai as never, rag as never);

  const reply = await service.collaborateInConversation({
    userMessage: 'É preciso que você me oriente sobre o que devo fazer no caso do direito escolar.',
    requestedAgentId: 'auto',
  });

  assert.equal(reply.agentTurns?.length, 1);
  assert.notEqual(reply.agentTurns?.[0]?.agentId, 'stella');
  assert.equal(reply.agentTurns?.[0]?.content.startsWith('Stella:'), false);
  assert.equal(reply.agentTurns?.[0]?.content.startsWith('Helena:'), false);
  assert.equal(reply.answer, reply.agentTurns?.[0]?.content);
});

test('pergunta ampla sem especialidade identificável fica com Stella', async () => {
  const ai = {
    generateCompletion: async () => ({
      content: 'Olá. Qual é a principal dificuldade que você quer resolver primeiro?',
      modelUsed: 'test-model',
      fallbackUsed: false,
    }),
  };
  const rag = {
    search: async () => ({ hasSufficientContext: false, citations: [] }),
  };
  const service = new AIAssistantService(ai as never, rag as never);

  const reply = await service.collaborateInConversation({
    userMessage: 'Preciso de ajuda, não sei por onde começar.',
    requestedAgentId: 'auto',
  });

  assert.equal(reply.agentTurns?.length, 1);
  assert.equal(reply.agentTurns?.[0]?.agentId, 'stella');
});


test('especialista que já participa continua disponível em uma mensagem de acompanhamento', async () => {
  const ai = {
    generateCompletion: async () => ({
      content: 'Para este próximo passo, reúna o registro do pedido anterior e solicite uma resposta formal.',
      modelUsed: 'test-model',
      fallbackUsed: false,
    }),
  };
  const rag = {
    search: async () => ({ hasSufficientContext: false, citations: [] }),
  };
  const service = new AIAssistantService(ai as never, rag as never);

  const reply = await service.collaborateInConversation({
    userMessage: 'E nesse caso, qual é o próximo passo?',
    requestedAgentId: 'auto',
    activeAgentIds: ['stella', 'direitos-legislacao'],
    history: [
      { role: 'user', content: 'A escola não respondeu ao pedido formal.' },
      { role: 'assistant', content: 'Marina explicou como registrar a solicitação.' },
    ],
  });

  assert.equal(reply.agentTurns?.length, 1);
  assert.equal(reply.agentTurns?.[0]?.agentId, 'direitos-legislacao');
});


test('pergunta complexa em conversa com Stella convoca equipe multidisciplinar e sintetiza uma resposta única', async () => {
  const calls: string[] = [];
  const ai = {
    generateCompletion: async (params: { messages: Array<{ role: string; content: string }> }) => {
      const systemPrompt = params.messages[0]?.content ?? '';
      calls.push(systemPrompt);
      if (systemPrompt.includes('TAREFA DE SÍNTESE MULTIDISCIPLINAR')) {
        return {
          content: 'Plano integrado: primeiro alinhe a escola e registre as barreiras. Em paralelo, organize a comunicação acessível e procure a rede de saúde e assistência conforme a necessidade. Esta é a síntese das contribuições.',
          modelUsed: 'test-model',
          fallbackUsed: false,
        };
      }
      return {
        content: 'Contribuição técnica objetiva com análise da especialidade e próximos passos.',
        modelUsed: 'test-model',
        fallbackUsed: false,
      };
    },
  };
  const rag = {
    search: async () => ({ hasSufficientContext: false, citations: [] }),
  };
  const service = new AIAssistantService(ai as never, rag as never);

  const reply = await service.collaborateInConversation({
    userMessage: 'Meu filho autista de 7 anos tem pouca comunicação verbal, sofre muito quando a rotina muda e está tendo crises na escola. A escola não adapta as atividades e ele fica excluído dos colegas. Preciso de um plano integrado que explique os direitos escolares, adaptações no PEI e AEE, comunicação alternativa, estratégias para transições e questões sensoriais, terapias e como acessar a rede pública de saúde e assistência social. O que devemos fazer imediatamente, nos próximos 7 dias e nos próximos 30 dias, quais profissionais precisam atuar juntos e como acompanhar se as medidas estão funcionando?',
    requestedAgentId: 'auto',
    activeAgentIds: ['stella'],
  });

  assert.equal(reply.agentTurns?.length, 3, 'Stella e dois especialistas devem participar');
  assert.ok(reply.agentTurns?.some((turn) => turn.agentId === 'stella'), 'Stella deve coordenar a conversa');
  assert.ok((reply.agentTurns ?? []).filter((turn) => turn.agentId !== 'stella').length >= 2);
  assert.ok(reply.summonedAgentIds?.includes('stella'));
  assert.ok(calls.some((prompt) => prompt.includes('TAREFA DE SÍNTESE MULTIDISCIPLINAR')));
  assert.match(reply.answer, /Plano integrado/);
  assert.match(reply.answer, /síntese das contribuições/);
  assert.equal(reply.respondingAgent.id, 'stella');
});

test('agente selecionado responde sozinho mesmo com outros agentes no roster', async () => {
  const ai = {
    generateCompletion: async () => ({
      content: 'Análise específica da comunicação alternativa e próximos passos.',
      modelUsed: 'test-model',
      fallbackUsed: false,
    }),
  };
  const rag = { search: async () => ({ hasSufficientContext: false, citations: [] }) };
  const service = new AIAssistantService(ai as never, rag as never);

  const reply = await service.collaborateInConversation({
    userMessage: 'Clara, analise esta situação de comunicação.',
    requestedAgentId: 'comunicacao-caa',
    activeAgentIds: ['stella', 'direitos-legislacao', 'saude-terapias'],
  });

  assert.equal(reply.agentTurns?.length, 1);
  assert.equal(reply.agentTurns?.[0]?.agentId, 'comunicacao-caa');
  assert.deepEqual(reply.summonedAgentIds, ['comunicacao-caa']);
});

test('Stella só convoca equipe quando a pessoa pede explicitamente uma atuação conjunta', async () => {
  const ai = {
    generateCompletion: async () => ({
      content: 'Vou organizar a orientação inicial e explicar os próximos passos.',
      modelUsed: 'test-model',
      fallbackUsed: false,
    }),
  };
  const rag = { search: async () => ({ hasSufficientContext: false, citations: [] }) };
  const service = new AIAssistantService(ai as never, rag as never);

  const reply = await service.collaborateInConversation({
    userMessage: 'Stella, preciso de um plano sobre escola, comunicação, saúde e assistência, com prioridades para agora e para os próximos 30 dias.',
    requestedAgentId: 'stella',
    activeAgentIds: ['educacao-inclusiva', 'comunicacao-caa', 'saude-terapias'],
  });

  assert.equal(reply.agentTurns?.length, 1);
  assert.equal(reply.agentTurns?.[0]?.agentId, 'stella');
});

test('opt-out explícito impede convocação automática de outros especialistas', async () => {
  const ai = {
    generateCompletion: async () => ({
      content: 'Vou continuar com você, sem chamar outros especialistas.',
      modelUsed: 'test-model',
      fallbackUsed: false,
    }),
  };
  const rag = {
    search: async () => ({ hasSufficientContext: false, citations: [] }),
  };
  const service = new AIAssistantService(ai as never, rag as never);

  const reply = await service.collaborateInConversation({
    userMessage: 'Quero continuar só com você, não precisa chamar outros agentes. Me ajude com o que fazer sobre a escola e os direitos.',
    requestedAgentId: 'auto',
  });

  assert.equal(reply.agentTurns?.length, 1);
  assert.equal(reply.updatedMemorySummary?.autoSummonMuted, true);
});
