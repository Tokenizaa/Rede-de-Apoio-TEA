import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Conversation } from '../src/types/domain.js';
import {
  computeExternalConversationSync,
  mergePendingConversations,
  resolveActiveUnifiedConversation,
  startAgentConversationFlow,
  startLegacyAIConversationFlow,
} from '../src/utils/chatSelection.js';
import {
  buildOrderedNotificationTargets,
  chunkNotificationTargets,
  NOTIFICATION_BATCH_SIZE,
} from '../src/utils/notificationBatching.js';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

function makeConv(id: string, title = 'Stella — Orientação geral'): Conversation {
  return {
    id,
    type: 'group',
    title,
    participantUids: ['u1'],
    agentIds: ['stella'],
    createdBy: 'u1',
    lastMessagePreview: 'Conversa com Stella iniciada',
    lastMessageAt: '2026-12-16T12:00:00.000Z',
    createdAt: '2026-12-16T12:00:00.000Z',
  };
}

interface StoredMessage {
  id: string;
  senderUid: string;
  body: string;
  agentId?: string;
}

class InMemoryConversationStore {
  private seq = 0;
  readonly conversations = new Map<string, Conversation>();
  readonly messages = new Map<string, StoredMessage[]>();
  readonly aiThreads = new Map<string, { id: string; ownerUid: string; title: string }>();
  readonly aiMessages = new Map<string, StoredMessage[]>();

  createUnified = async (input: {
    myUid: string;
    myName: string;
    title: string;
    agentIds: string[];
    initialPreview: string;
  }): Promise<string> => {
    this.seq += 1;
    const id = `conv_${this.seq}`;
    const now = `2026-12-16T12:00:0${this.seq}.000Z`;
    this.conversations.set(id, {
      id,
      type: 'group',
      title: input.title,
      participantUids: [input.myUid],
      agentIds: input.agentIds,
      createdBy: input.myUid,
      lastMessagePreview: input.initialPreview,
      lastMessageAt: now,
      createdAt: now,
    });
    this.messages.set(id, []);
    return id;
  };

  createAI = async (ownerUid: string, title: string): Promise<string> => {
    this.seq += 1;
    const id = `ai_${this.seq}`;
    this.aiThreads.set(id, { id, ownerUid, title });
    this.aiMessages.set(id, []);
    return id;
  };

  appendMessage(conversationId: string, msg: Omit<StoredMessage, 'id'>): string {
    const list = this.messages.get(conversationId) ?? [];
    const id = `msg_${list.length + 1}`;
    list.push({ id, ...msg });
    this.messages.set(conversationId, list);
    const conv = this.conversations.get(conversationId);
    if (conv) {
      this.conversations.set(conversationId, { ...conv, lastMessagePreview: msg.body });
    }
    return id;
  }

  getSnapshotConversations(): Conversation[] {
    return Array.from(this.conversations.values());
  }
}

test('resolveActiveUnifiedConversation e mergePendingConversations exibem imediatamente a nova conversa antes do snapshot do Firestore', () => {
  const oldConv = makeConv('conv_old');
  const newConv = makeConv('conv_new');
  const pending = { conv_new: newConv };

  const resolvedBeforeSnapshot = resolveActiveUnifiedConversation({
    active: { type: 'group', id: 'conv_new', title: newConv.title },
    conversations: [oldConv],
    pendingConversations: pending,
  });
  assert.equal(resolvedBeforeSnapshot?.id, 'conv_new');

  const mergedBeforeSnapshot = mergePendingConversations([oldConv], pending);
  assert.deepEqual(
    mergedBeforeSnapshot.map((c) => c.id),
    ['conv_new', 'conv_old'],
  );

  const liveNewConv = { ...newConv, lastMessagePreview: 'Olá Stella' };
  const mergedAfterSnapshot = mergePendingConversations([liveNewConv, oldConv], pending);
  assert.deepEqual(
    mergedAfterSnapshot.map((c) => c.id),
    ['conv_new', 'conv_old'],
  );
  const resolvedAfterSnapshot = resolveActiveUnifiedConversation({
    active: { type: 'group', id: 'conv_new', title: newConv.title },
    conversations: [liveNewConv, oldConv],
    pendingConversations: pending,
  });
  assert.equal(resolvedAfterSnapshot?.lastMessagePreview, 'Olá Stella');
});

test('computeExternalConversationSync não regride uma nova conversa para activeConversationId antigo e aceita abertura externa', () => {
  const oldConv = makeConv('conv_old');
  const newConv = makeConv('conv_new');
  const groupConv = makeConv('gc_grp-1', 'Grupo de Apoio');

  const staleTick = computeExternalConversationSync({
    externalId: 'conv_old',
    prevExternalId: 'conv_new',
    pendingLocalSelection: 'conv_new',
    currentActive: { type: 'group', id: 'conv_new', title: newConv.title },
    conversations: [oldConv, newConv],
  });
  assert.equal(staleTick.nextActive, undefined);
  assert.equal(staleTick.nextPendingLocalSelection, 'conv_new');

  const caughtUpTick = computeExternalConversationSync({
    externalId: 'conv_new',
    prevExternalId: 'conv_new',
    pendingLocalSelection: 'conv_new',
    currentActive: { type: 'group', id: 'conv_new', title: newConv.title },
    conversations: [oldConv, newConv],
  });
  assert.equal(caughtUpTick.nextActive, undefined);
  assert.equal(caughtUpTick.nextPrevExternalId, 'conv_new');
  assert.equal(caughtUpTick.nextPendingLocalSelection, undefined);

  const externalOpen = computeExternalConversationSync({
    externalId: 'gc_grp-1',
    prevExternalId: 'conv_new',
    pendingLocalSelection: undefined,
    currentActive: { type: 'group', id: 'conv_new', title: newConv.title },
    conversations: [oldConv, newConv, groupConv],
  });
  assert.equal(externalOpen.nextActive?.id, 'gc_grp-1');
  assert.equal(externalOpen.nextPrevExternalId, 'gc_grp-1');

  const backStaleTick = computeExternalConversationSync({
    externalId: 'conv_new',
    prevExternalId: null,
    pendingLocalSelection: null,
    currentActive: null,
    conversations: [oldConv, newConv],
  });
  assert.equal(backStaleTick.nextActive, undefined);
  assert.equal(backStaleTick.nextPendingLocalSelection, null);
});

test('cenários de regressão: duas conversas consecutivas com Stella, outro especialista, isolamento, reabertura e reload simulado', async () => {
  const store = new InMemoryConversationStore();
  let pending: Record<string, Conversation> = {};

  // 1. Primeira conversa com Stella + mensagens persistidas
  const stella1 = await startAgentConversationFlow({
    agentId: 'stella',
    myUid: 'u1',
    myName: 'Mãe Teste',
    createConversation: store.createUnified,
  });
  pending = { ...pending, [stella1.conversationId]: stella1.optimisticConversation };
  store.appendMessage(stella1.conversationId, { senderUid: 'u1', body: 'Dúvida sobre rotina matinal' });
  store.appendMessage(stella1.conversationId, { senderUid: 'u1', body: 'Resposta da Stella sobre quadro visual', agentId: 'stella' });

  // 2. Segunda conversa consecutiva com Stella -> deve criar ID distinto e histórico inicial vazio
  const stella2 = await startAgentConversationFlow({
    agentId: 'stella',
    myUid: 'u1',
    myName: 'Mãe Teste',
    createConversation: store.createUnified,
  });
  pending = { ...pending, [stella2.conversationId]: stella2.optimisticConversation };

  assert.notEqual(stella1.conversationId, stella2.conversationId);
  assert.equal(stella2.nextActive.id, stella2.conversationId);
  assert.deepEqual(store.messages.get(stella2.conversationId), []);

  // 3. Conversa com outro agente especialista -> também cria nova conversa isolada
  const marina1 = await startAgentConversationFlow({
    agentId: 'direitos-legislacao',
    myUid: 'u1',
    myName: 'Mãe Teste',
    createConversation: store.createUnified,
  });
  assert.notEqual(marina1.conversationId, stella1.conversationId);
  assert.notEqual(marina1.conversationId, stella2.conversationId);
  assert.equal(marina1.canonicalAgentId, 'direitos-legislacao');
  assert.deepEqual(store.messages.get(marina1.conversationId), []);

  // 4. Criar novas conversas não modifica nem apaga o histórico das anteriores
  assert.equal(store.messages.get(stella1.conversationId)?.length, 2);
  assert.equal(store.conversations.size, 3);

  // 5. Estado selecionado corresponde ao ID da nova conversa mesmo antes do snapshot sincronizar
  const activeBeforeSnapshot = resolveActiveUnifiedConversation({
    active: marina1.nextActive,
    conversations: [store.conversations.get(stella1.conversationId)!],
    pendingConversations: { ...pending, [marina1.conversationId]: marina1.optimisticConversation },
  });
  assert.equal(activeBeforeSnapshot?.id, marina1.conversationId);

  // 6. Simulação de reload e reabertura de conversa antiga recupera histórico preservado sem criar nova
  const afterReloadList = store.getSnapshotConversations();
  assert.deepEqual(
    afterReloadList.map((c) => c.id),
    [stella1.conversationId, stella2.conversationId, marina1.conversationId],
  );
  const reopenedSync = computeExternalConversationSync({
    externalId: stella1.conversationId,
    prevExternalId: marina1.conversationId,
    pendingLocalSelection: undefined,
    currentActive: marina1.nextActive,
    conversations: afterReloadList,
  });
  assert.equal(reopenedSync.nextActive?.id, stella1.conversationId);
  assert.equal(store.conversations.size, 3);
  assert.equal(store.messages.get(stella1.conversationId)?.length, 2);
});

test('paridade no fluxo legado RealtimeChat / ai_conversations: Stella e especialistas sempre geram novos threadIds', async () => {
  const store = new InMemoryConversationStore();

  const t1 = await startLegacyAIConversationFlow({
    agentId: '',
    ownerUid: 'u1',
    createAIConversation: store.createAI,
  });
  const t2 = await startLegacyAIConversationFlow({
    agentId: 'stella',
    ownerUid: 'u1',
    createAIConversation: store.createAI,
  });
  const t3 = await startLegacyAIConversationFlow({
    agentId: 'educacao-inclusiva',
    ownerUid: 'u1',
    createAIConversation: store.createAI,
  });

  assert.equal(new Set([t1.threadId, t2.threadId, t3.threadId]).size, 3);
  assert.equal(t1.canonicalAgentId, 'stella');
  assert.equal(t2.canonicalAgentId, 'stella');
  assert.equal(t3.canonicalAgentId, 'educacao-inclusiva');
  assert.equal(t2.nextActive.id, t2.threadId);
  assert.equal(t3.nextActive.id, t3.threadId);
});

test('notificações com mais de 40 participantes em conversa de grupo mantêm todos os destinatários em lotes completos', () => {
  const ordered = buildOrderedNotificationTargets({
    participantUids: ['u0', ...Array.from({ length: 85 }, (_, i) => `p_${i + 1}`)],
    senderUid: 'u0',
    mentionedUids: ['p_80'],
  });
  assert.equal(ordered.length, 85);
  assert.equal(ordered[0], 'p_80');
  const batches = chunkNotificationTargets(ordered, NOTIFICATION_BATCH_SIZE);
  assert.deepEqual(batches.map((b) => b.length), [40, 40, 5]);
});

test('ChatWorkspace e RealtimeChat sempre criam novas conversas com Stella e agentes sem reutilizar conversas antigas', () => {
  const workspace = read('src/components/ChatWorkspace.tsx');
  const realtime = read('src/components/RealtimeChat.tsx');
  const firestoreService = read('src/services/firestoreService.ts');

  // Proíbe lógica de reutilização em ambas as implementações
  assert.doesNotMatch(workspace, /existingUnified/);
  assert.doesNotMatch(realtime, /existingGeneral/);
  assert.doesNotMatch(realtime, /existingSpecialist/);

  // ChatWorkspace usa startAgentConversationFlow + createUnifiedConversation e seleciona o novo ID imediatamente
  const startAgentSection = workspace.slice(
    workspace.indexOf('const startAgentConversation'),
    workspace.indexOf('const startDirect'),
  );
  assert.match(startAgentSection, /await startAgentConversationFlow\(/);
  assert.match(startAgentSection, /createConversation:\s*createUnifiedConversation/);
  assert.match(startAgentSection, /selectLocalChat\(result\.nextActive\)/);

  // RealtimeChat usa startLegacyAIConversationFlow + createAIConversation e seleciona o novo ID imediatamente
  const handleAiSection = realtime.slice(
    realtime.indexOf('const handleStartAIConversation'),
    realtime.indexOf('const handleStartDirect'),
  );
  assert.match(handleAiSection, /await startLegacyAIConversationFlow\(/);
  assert.match(handleAiSection, /createAIConversation/);
  assert.match(handleAiSection, /selectLocalConversation\(result\.nextActive\)/);

  // createUnifiedConversation e createAIConversation geram novos IDs únicos no Firestore
  const unifiedFn = firestoreService.slice(
    firestoreService.indexOf('export async function createUnifiedConversation'),
    firestoreService.indexOf('export async function ensureConversationMember'),
  );
  assert.match(unifiedFn, /const convRef = doc\(collection\(db, 'conversations'\)\)/);

  const aiConvFn = firestoreService.slice(
    firestoreService.indexOf('export async function createAIConversation'),
    firestoreService.indexOf('export async function appendAIMessage'),
  );
  assert.match(aiConvFn, /const ref = doc\(collection\(db, 'ai_conversations'\)\)/);

  // Isolamento de histórico e memória por conversa nos componentes de thread
  assert.match(workspace, /<UnifiedConversationThread[\s\S]*?key=\{activeHuman\.id\}/);
  assert.match(workspace, /<WhatsAppAIThread[\s\S]*?key=\{active\.id\}/);
  assert.match(realtime, /<AIAssistantView[\s\S]*?key=\{activeConversation\.id\}/);
  assert.match(workspace, /collection\(db, 'conversations', conversation\.id, 'messages'\)/);
  assert.match(workspace, /memorySummary: conversation\.memorySummary/);
});
