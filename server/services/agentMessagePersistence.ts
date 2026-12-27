import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../../src/lib/firebase-admin.ts';

export interface AgentReplyTurn {
  agentId?: string;
  agentName?: string;
  specialty?: string;
  content?: string;
}

export interface PersistedAgentMessage {
  id: string;
  agentId: string;
  agentName: string;
  body: string;
  citationIds?: string[];
  createdAtIso: string;
}

export interface PersistedPrivateAIMessage {
  id: string;
  role: 'assistant';
  content: string;
  modelUsed: string;
  fallbackUsed: boolean;
  citations?: string[];
  citationIds?: string[];
  createdAtIso: string;
}

export interface AgentReplyPersistenceInput {
  conversationId: string;
  actorUid: string;
  answer: string;
  agentTurns?: AgentReplyTurn[];
  respondingAgent?: { id?: string; name?: string };
  citationIds?: string[];
  citationLabels?: string[];
  requestId?: string;
}

export interface PersistenceErrorInfo {
  code: string;
  message: string;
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

function isAlreadyExistsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown; message?: unknown };
  const code = err.code;
  const msg = typeof err.message === 'string' ? err.message : '';
  return code === 6 || code === 'already-exists' || code === 'ALREADY_EXISTS' || /\bALREADY_EXISTS\b/i.test(msg);
}

/**
 * Translates raw Firebase Admin / gRPC / ADC errors into sanitized diagnostic info
 * without leaking credentials, private keys, or stack traces.
 */
export function describePersistenceError(error: unknown): PersistenceErrorInfo {
  const errObj = error && typeof error === 'object' ? error as { code?: unknown; message?: unknown } : {};
  const rawCode = errObj.code;
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');

  if (
    /Could not load the default credentials/i.test(rawMessage)
    || /FIREBASE_SERVICE_ACCOUNT_JSON/i.test(rawMessage)
    || /GOOGLE_APPLICATION_CREDENTIALS/i.test(rawMessage)
    || /credential/i.test(rawMessage) && /missing|not found|invalid|expired/i.test(rawMessage)
  ) {
    return {
      code: 'MISSING_CREDENTIALS',
      message: 'Credenciais do servidor Firebase não estão configuradas para salvar no histórico.',
    };
  }

  if (rawCode === 5 || rawCode === 'not-found' || /\b5 NOT_FOUND\b/i.test(rawMessage) || /\bNOT_FOUND\b/i.test(rawMessage)) {
    return {
      code: 'NOT_FOUND',
      message: 'Banco Firestore ou conversa não encontrados ao salvar a resposta no servidor.',
    };
  }

  if (rawCode === 7 || rawCode === 'permission-denied' || /\bPERMISSION_DENIED\b/i.test(rawMessage)) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'O servidor não possui permissão no Firestore para salvar a resposta.',
    };
  }

  if (rawCode === 16 || rawCode === 'unauthenticated' || /\bUNAUTHENTICATED\b/i.test(rawMessage)) {
    return {
      code: 'UNAUTHENTICATED',
      message: 'Falha de autenticação do servidor junto ao Firestore.',
    };
  }

  if (/não tem acesso a esta conversa/i.test(rawMessage)) {
    return {
      code: 'ACCESS_DENIED',
      message: 'Acesso negado à conversa ao salvar a resposta.',
    };
  }

  if (rawCode === 14 || rawCode === 'unavailable' || /\bUNAVAILABLE\b/i.test(rawMessage)) {
    return {
      code: 'UNAVAILABLE',
      message: 'Banco Firestore temporariamente indisponível ao salvar a resposta.',
    };
  }

  return {
    code: 'PERSISTENCE_FAILED',
    message: 'Não foi possível salvar a resposta no histórico permanente neste momento.',
  };
}

export function buildDeterministicMessageId(prefix: string, requestId: string | undefined, index: number): string | null {
  if (!requestId || !requestId.trim()) return null;
  const hash = crypto
    .createHash('sha256')
    .update(`${prefix}:${requestId.trim()}:${index}`)
    .digest('hex')
    .slice(0, 24);
  return `${prefix}_${hash}`;
}

export interface PersistenceDbAdapter {
  collection: typeof adminDb.collection;
  batch: typeof adminDb.batch;
}

export function resolvePublishTurnsForRoom(input: Pick<AgentReplyPersistenceInput, 'answer' | 'agentTurns' | 'respondingAgent'>): AgentReplyTurn[] {
  const turns = (input.agentTurns ?? [])
    .filter((turn) => typeof turn.content === 'string' && turn.content.trim())
    .slice(0, 12);

  // Internal specialist contributions remain in the orchestration trace. The room receives
  // Stella's synthesis when several specialists contributed, never a dump of raw opinions.
  if (turns.length > 1 && input.answer.trim()) {
    return [{
      agentId: input.respondingAgent?.id || 'stella',
      agentName: input.respondingAgent?.name || 'Stella',
      specialty: 'Coordenação multidisciplinar',
      content: input.answer,
    }];
  }

  if (turns.length > 0) {
    return turns.slice(0, 4);
  }

  if (input.answer.trim()) {
    return [{
      agentId: input.respondingAgent?.id || 'stella',
      agentName: input.respondingAgent?.name || 'Stella',
      content: input.answer,
    }];
  }

  return [];
}

export async function assertConversationParticipant(
  conversationId: string,
  uid: string,
  db: PersistenceDbAdapter = adminDb,
): Promise<{ participantUids: string[] }> {
  const conversationRef = db.collection('conversations').doc(conversationId);
  const memberRef = conversationRef.collection('members').doc(uid);
  const [conversation, member] = await Promise.all([conversationRef.get(), memberRef.get()]);
  const rawParticipants = conversation.exists && Array.isArray(conversation.data()?.participantUids)
    ? (conversation.data()!.participantUids as unknown[])
    : [];
  const participantUids = Array.from(
    new Set(rawParticipants.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))),
  );
  if (!conversation.exists || !member.exists || !participantUids.includes(uid)) {
    throw new Error('Você não tem acesso a esta conversa.');
  }
  return { participantUids };
}

export async function persistAgentReply(
  input: AgentReplyPersistenceInput,
  db: PersistenceDbAdapter = adminDb,
): Promise<PersistedAgentMessage[]> {
  const { participantUids } = await assertConversationParticipant(input.conversationId, input.actorUid, db);

  const conversationRef = db.collection('conversations').doc(input.conversationId);
  const publishTurns = resolvePublishTurnsForRoom(input);
  if (publishTurns.length === 0) return [];

  const citationIds = (input.citationIds ?? []).filter((id) => typeof id === 'string').slice(0, 8);
  const citationSuffix = (input.citationLabels ?? []).filter(Boolean).slice(0, 4);
  const messageBatch = db.batch();
  const persisted: PersistedAgentMessage[] = [];
  const createdAtIso = new Date().toISOString();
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

    const deterministicId = buildDeterministicMessageId('agent', input.requestId, index);
    const messageRef = deterministicId
      ? conversationRef.collection('messages').doc(deterministicId)
      : conversationRef.collection('messages').doc();

    const includeCitations = index === publishTurns.length - 1 && citationIds.length > 0;
    messageBatch.create(messageRef, {
      senderUid: `agent_${agentId}`,
      senderName: agentName,
      body,
      agentId,
      ...(includeCitations ? { citationIds } : {}),
      reactions: [],
      createdAt: FieldValue.serverTimestamp(),
    });
    persisted.push({
      id: messageRef.id,
      agentId,
      agentName,
      body,
      ...(includeCitations ? { citationIds } : {}),
      createdAtIso,
    });
    latestBodyForPreview = body.slice(0, 180);
  }

  if (persisted.length === 0) return [];

  messageBatch.update(conversationRef, {
    lastMessagePreview: latestBodyForPreview,
    lastMessageAt: FieldValue.serverTimestamp(),
  });

  // Commit agent messages and conversation preview FIRST so notification errors
  // can never roll back an already-generated agent reply.
  let wasAlreadyPersisted = false;
  try {
    await messageBatch.commit();
  } catch (error) {
    if (input.requestId && isAlreadyExistsError(error)) {
      wasAlreadyPersisted = true;
    } else {
      throw error;
    }
  }

  // Notifications & unread counters run in an isolated best-effort pass.
  if (!wasAlreadyPersisted) {
    const otherRecipients = participantUids
      .filter((uid) => uid !== input.actorUid)
      .slice(0, 50);

    if (otherRecipients.length > 0) {
      try {
        const memberSnapshots = await Promise.all(
          otherRecipients.map(async (recipientUid) => ({
            recipientUid,
            memberRef: conversationRef.collection('members').doc(recipientUid),
            snap: await conversationRef.collection('members').doc(recipientUid).get(),
          })),
        );
        const notifyBatch = db.batch();
        let writes = 0;

        for (const msg of persisted) {
          for (const { recipientUid, memberRef, snap } of memberSnapshots) {
            if (!snap.exists || snap.data()?.muted === true) continue;
            const notificationRef = db
              .collection('notifications')
              .doc(`agent_${msg.id.slice(0, 36)}_${recipientUid.slice(0, 36)}`);
            notifyBatch.set(notificationRef, {
              recipientUid,
              type: 'message',
              title: `${msg.agentName} respondeu na conversa`.slice(0, 120),
              body: msg.body.slice(0, 300),
              read: false,
              conversationId: input.conversationId,
              messageId: msg.id,
              agentId: msg.agentId,
              senderUid: `agent_${msg.agentId}`,
              senderName: msg.agentName,
              createdAt: FieldValue.serverTimestamp(),
            }, { merge: true });
            notifyBatch.update(memberRef, { unreadCount: FieldValue.increment(1) });
            writes += 2;
          }
        }

        if (writes > 0) {
          await notifyBatch.commit();
        }
      } catch (notifyError) {
        console.error('[agentMessagePersistence] Mensagem salva, mas falha ao criar notificações:', notifyError);
      }
    }
  }

  return persisted;
}

export async function assertPrivateAIConversationOwner(
  conversationId: string,
  uid: string,
  db: PersistenceDbAdapter = adminDb,
): Promise<void> {
  const conversation = await db.collection('ai_conversations').doc(conversationId).get();
  if (!conversation.exists || conversation.data()?.ownerUid !== uid) {
    throw new Error('Você não tem acesso a esta conversa privada com a IA.');
  }
}

export async function persistPrivateAIReply(
  input: {
    conversationId: string;
    ownerUid: string;
    answer: string;
    modelUsed?: string;
    fallbackUsed?: boolean;
    agentTurns?: AgentReplyTurn[];
    respondingAgent?: { id?: string; name?: string };
    citations?: string[];
    citationIds?: string[];
    requestId?: string;
  },
  db: PersistenceDbAdapter = adminDb,
): Promise<PersistedPrivateAIMessage[]> {
  await assertPrivateAIConversationOwner(input.conversationId, input.ownerUid, db);
  const conversationRef = db.collection('ai_conversations').doc(input.conversationId);
  const turns = (input.agentTurns ?? [])
    .filter((turn) => typeof turn.content === 'string' && turn.content.trim())
    .slice(0, 12);
  const publishedTurns = turns.length > 0
    ? turns
    : input.answer.trim()
      ? [{ agentId: input.respondingAgent?.id, agentName: input.respondingAgent?.name || 'Assistente', specialty: '', content: input.answer }]
      : [];

  if (publishedTurns.length === 0) return [];

  const batch = db.batch();
  const persisted: PersistedPrivateAIMessage[] = [];
  const createdAtIso = new Date().toISOString();

  for (let index = 0; index < publishedTurns.length; index += 1) {
    const turn = publishedTurns[index];
    const deterministicId = buildDeterministicMessageId('ai', input.requestId, index);
    const messageRef = deterministicId
      ? conversationRef.collection('messages').doc(deterministicId)
      : conversationRef.collection('messages').doc();
    const modelLabel = [
      turn.agentName,
      turn.specialty,
      input.modelUsed || 'Nemotron',
    ].filter(Boolean).join(' · ').slice(0, 120);
    const content = String(turn.content || input.answer).trim().slice(0, 8000);
    if (!content) continue;

    const includeCitations = index === publishedTurns.length - 1 && Boolean(input.citations?.length);
    const includeCitationIds = index === publishedTurns.length - 1 && Boolean(input.citationIds?.length);
    batch.create(messageRef, {
      role: 'assistant',
      content,
      modelUsed: modelLabel,
      fallbackUsed: Boolean(input.fallbackUsed),
      ...(includeCitations ? { citations: input.citations!.slice(0, 8) } : {}),
      ...(includeCitationIds ? { citationIds: input.citationIds!.slice(0, 8) } : {}),
      createdAt: FieldValue.serverTimestamp(),
    });
    persisted.push({
      id: messageRef.id,
      role: 'assistant',
      content,
      modelUsed: modelLabel,
      fallbackUsed: Boolean(input.fallbackUsed),
      ...(includeCitations ? { citations: input.citations!.slice(0, 8) } : {}),
      ...(includeCitationIds ? { citationIds: input.citationIds!.slice(0, 8) } : {}),
      createdAtIso,
    });
  }

  if (persisted.length === 0) return [];

  batch.update(conversationRef, { updatedAt: FieldValue.serverTimestamp() });
  try {
    await batch.commit();
  } catch (error) {
    if (!(input.requestId && isAlreadyExistsError(error))) {
      throw error;
    }
  }
  return persisted;
}
