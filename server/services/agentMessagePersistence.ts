import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../../src/lib/firebase-admin.ts';

export interface AgentReplyTurn {
  agentId?: string;
  agentName?: string;
  specialty?: string;
  content?: string;
}

export interface AgentReplyPersistenceInput {
  conversationId: string;
  actorUid: string;
  answer: string;
  agentTurns?: AgentReplyTurn[];
  respondingAgent?: { id?: string; name?: string };
  citationIds?: string[];
  citationLabels?: string[];
}

const ALLOWED_AGENT_IDS = new Set([
  'stella',
  'helena',
  'direitos-legislacao',
  'educacao-inclusiva',
  'comunicacao-caa',
  'desenvolvimento-aprendizagem',
  'saude-terapias',
  'assistencia-social',
  'acolhimento-familiar',
  'conhecimento-cientifico',
  'rede-servicos',
  'seguranca-protecao',
]);

function canonicalAgentId(value?: string): string {
  if (value === 'orientacao-geral' || value === 'helena') return 'stella';
  return value && ALLOWED_AGENT_IDS.has(value) ? value : 'stella';
}

export async function assertConversationParticipant(conversationId: string, uid: string): Promise<void> {
  const conversationRef = adminDb.collection('conversations').doc(conversationId);
  const memberRef = conversationRef.collection('members').doc(uid);
  const [conversation, member] = await Promise.all([conversationRef.get(), memberRef.get()]);
  const participantUids = conversation.exists && Array.isArray(conversation.data()?.participantUids)
    ? conversation.data()!.participantUids as string[]
    : [];
  if (!conversation.exists || !member.exists || !participantUids.includes(uid)) {
    throw new Error('Você não tem acesso a esta conversa.');
  }
}

export async function persistAgentReply(input: AgentReplyPersistenceInput): Promise<Array<{ id: string; agentId: string; agentName: string }>> {
  await assertConversationParticipant(input.conversationId, input.actorUid);

  const conversationRef = adminDb.collection('conversations').doc(input.conversationId);
  const conversation = await conversationRef.get();
  const participantUids = (conversation.data()?.participantUids as string[] | undefined) ?? [];
  const turns = (input.agentTurns ?? [])
    .filter((turn) => typeof turn.content === 'string' && turn.content.trim())
    .slice(0, 12);

  // Internal specialist contributions remain in the orchestration trace. The room receives
  // Stella's synthesis when several specialists contributed, never a dump of raw opinions.
  const publishTurns: AgentReplyTurn[] = turns.length > 1 && input.answer.trim()
    ? [{
        agentId: input.respondingAgent?.id || 'stella',
        agentName: input.respondingAgent?.name || 'Stella',
        specialty: 'Coordenação multidisciplinar',
        content: input.answer,
      }]
    : turns.length > 0
      ? turns.slice(0, 4)
      : [{
          agentId: input.respondingAgent?.id || 'stella',
          agentName: input.respondingAgent?.name || 'Stella',
          content: input.answer,
        }];

  const citationIds = (input.citationIds ?? []).filter((id) => typeof id === 'string').slice(0, 8);
  const citationSuffix = (input.citationLabels ?? []).filter(Boolean).slice(0, 4);
  const batch = adminDb.batch();
  const persisted: Array<{ id: string; agentId: string; agentName: string }> = [];
  let latestBodyForPreview = '';

  for (let index = 0; index < publishTurns.length; index += 1) {
    const turn = publishTurns[index];
    const agentId = canonicalAgentId(turn.agentId);
    const agentName = (turn.agentName || 'Stella').trim().slice(0, 80) || 'Stella';
    let body = String(turn.content || input.answer || '').trim().slice(0, 7600);
    if (index === publishTurns.length - 1 && citationSuffix.length > 0) {
      body = `${body}\n\nFontes consultadas:\n${citationSuffix.join('\n')}`.slice(0, 8000);
    }
    if (!body) continue;

    const messageRef = conversationRef.collection('messages').doc();
    batch.create(messageRef, {
      senderUid: `agent_${agentId}`,
      senderName: agentName,
      body,
      agentId,
      ...(index === publishTurns.length - 1 && citationIds.length > 0 ? { citationIds } : {}),
      reactions: [],
      createdAt: FieldValue.serverTimestamp(),
    });
    persisted.push({ id: messageRef.id, agentId, agentName });
    latestBodyForPreview = body.slice(0, 180);

    for (const recipientUid of participantUids.slice(0, 50)) {
      if (recipientUid === input.actorUid) continue;
      const memberRef = conversationRef.collection('members').doc(recipientUid);
      const notificationRef = adminDb.collection('notifications').doc(`agent_${messageRef.id.slice(0, 36)}_${recipientUid.slice(0, 36)}`);
      const member = await memberRef.get();
      if (!member.exists || member.data()?.muted === true) continue;
      batch.create(notificationRef, {
        recipientUid,
        type: 'message',
        title: `${agentName} respondeu na conversa`.slice(0, 120),
        body: body.slice(0, 300),
        read: false,
        conversationId: input.conversationId,
        messageId: messageRef.id,
        agentId,
        senderUid: `agent_${agentId}`,
        senderName: agentName,
        createdAt: FieldValue.serverTimestamp(),
      });
      batch.update(memberRef, { unreadCount: FieldValue.increment(1) });
    }
  }

  const latest = persisted[persisted.length - 1];
  if (latest) {
    batch.update(conversationRef, {
      lastMessagePreview: latestBodyForPreview,
      lastMessageAt: FieldValue.serverTimestamp(),
    });
  }

  if (persisted.length > 0) await batch.commit();
  return persisted;
}


export async function assertPrivateAIConversationOwner(conversationId: string, uid: string): Promise<void> {
  const conversation = await adminDb.collection('ai_conversations').doc(conversationId).get();
  if (!conversation.exists || conversation.data()?.ownerUid !== uid) {
    throw new Error('Você não tem acesso a esta conversa privada com a IA.');
  }
}

export async function persistPrivateAIReply(input: {
  conversationId: string;
  ownerUid: string;
  answer: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  agentTurns?: AgentReplyTurn[];
  respondingAgent?: { id?: string; name?: string };
  citations?: string[];
  citationIds?: string[];
}): Promise<string[]> {
  await assertPrivateAIConversationOwner(input.conversationId, input.ownerUid);
  const conversationRef = adminDb.collection('ai_conversations').doc(input.conversationId);
  const turns = (input.agentTurns ?? [])
    .filter((turn) => typeof turn.content === 'string' && turn.content.trim())
    .slice(0, 12);
  const publishedTurns = turns.length > 0
    ? turns
    : [{ agentId: input.respondingAgent?.id, agentName: input.respondingAgent?.name || 'Assistente', specialty: '', content: input.answer }];
  const batch = adminDb.batch();
  const messageIds: string[] = [];

  for (let index = 0; index < publishedTurns.length; index += 1) {
    const turn = publishedTurns[index];
    const messageRef = conversationRef.collection('messages').doc();
    const modelLabel = [
      turn.agentName,
      turn.specialty,
      input.modelUsed || 'Nemotron',
    ].filter(Boolean).join(' · ').slice(0, 120);
    batch.create(messageRef, {
      role: 'assistant',
      content: String(turn.content || input.answer).trim().slice(0, 8000),
      modelUsed: modelLabel,
      fallbackUsed: Boolean(input.fallbackUsed),
      ...(index === publishedTurns.length - 1 && input.citations?.length
        ? { citations: input.citations.slice(0, 8) }
        : {}),
      ...(index === publishedTurns.length - 1 && input.citationIds?.length
        ? { citationIds: input.citationIds.slice(0, 8) }
        : {}),
      createdAt: FieldValue.serverTimestamp(),
    });
    messageIds.push(messageRef.id);
  }

  batch.update(conversationRef, { updatedAt: FieldValue.serverTimestamp() });
  await batch.commit();
  return messageIds;
}
