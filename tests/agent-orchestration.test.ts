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
  assert.equal(reply.agentTurns?.[0]?.agentId, 'orientacao-geral');
});
