export function createClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Merges Firestore messages with immediately returned / local-only agent replies.
 * Exact ID matches are always resolved in favor of Firestore, so once the realtime
 * snapshot delivers a persisted reply, the overlay copy disappears with zero duplicates.
 */
export function mergeWithEphemeralMessages<T extends { id: string }>(
  firestoreMessages: T[],
  ephemeralMessages: T[],
): T[] {
  if (ephemeralMessages.length === 0) return firestoreMessages;
  if (firestoreMessages.length === 0) return ephemeralMessages;
  const firestoreIds = new Set(firestoreMessages.map((item) => item.id));
  const pending = ephemeralMessages.filter((item) => !firestoreIds.has(item.id));
  if (pending.length === 0) return firestoreMessages;
  return [...firestoreMessages, ...pending];
}

export interface ReturnedPersistedAgentMessage {
  id: string;
  agentId: string;
  agentName: string;
  body: string;
  citationIds?: string[];
  createdAtIso?: string;
}

export interface ReturnedPersistedPrivateAIMessage {
  id: string;
  role: 'assistant';
  content: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  citations?: string[];
  citationIds?: string[];
  createdAtIso?: string;
}

export interface AgentTurnPayload {
  agentId: string;
  agentName: string;
  specialty?: string;
  content: string;
}

const ALLOWED_FIRESTORE_AGENT_IDS = new Set([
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
  'stella',
]);

export function normalizeAllowedAgentId(raw?: string): string {
  if (!raw || raw === 'auto' || raw === 'orientacao-geral' || raw === 'coordenadora') {
    return 'stella';
  }
  return ALLOWED_FIRESTORE_AGENT_IDS.has(raw) ? raw : 'stella';
}

export function buildChatWorkspaceOverlayMessages(params: {
  clientRequestId: string;
  requestedAgentId: string;
  answer?: string;
  respondingAgent?: { id?: string; name?: string };
  agentTurns?: AgentTurnPayload[];
  persisted?: boolean;
  persistenceError?: string;
  persistedAgentMessages?: ReturnedPersistedAgentMessage[];
}): Array<{
  id: string;
  senderUid: string;
  senderName: string;
  body: string;
  agentId: string;
  citationIds?: string[];
  reactions: string[];
  createdAt: Date;
  ephemeral?: boolean;
  persistenceError?: string;
}> {
  if (params.persistedAgentMessages && params.persistedAgentMessages.length > 0) {
    return params.persistedAgentMessages.map((msg) => ({
      id: msg.id,
      senderUid: `agent_${normalizeAllowedAgentId(msg.agentId)}`,
      senderName: msg.agentName,
      body: msg.body,
      agentId: normalizeAllowedAgentId(msg.agentId),
      ...(msg.citationIds?.length ? { citationIds: msg.citationIds } : {}),
      reactions: [],
      createdAt: msg.createdAtIso ? new Date(msg.createdAtIso) : new Date(),
    }));
  }

  const cleanAnswer = (params.answer ?? '').trim();
  const validTurns = (params.agentTurns ?? []).filter((t) => typeof t.content === 'string' && t.content.trim());
  const publishTurns: AgentTurnPayload[] = validTurns.length > 1 && cleanAnswer
    ? [{
        agentId: params.respondingAgent?.id || 'stella',
        agentName: params.respondingAgent?.name || 'Stella',
        content: cleanAnswer,
      }]
    : validTurns.length > 0
      ? validTurns.slice(0, 4)
      : cleanAnswer
        ? [{
            agentId: params.respondingAgent?.id || params.requestedAgentId,
            agentName: params.respondingAgent?.name || 'Stella',
            content: cleanAnswer,
          }]
        : [];

  return publishTurns.map((turn, idx) => {
    const normalizedAgentId = normalizeAllowedAgentId(turn.agentId);
    const safeReq = params.clientRequestId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'req';
    return {
      id: `agent_${safeReq}_${idx}`,
      senderUid: `agent_${normalizedAgentId}`,
      senderName: turn.agentName || 'Stella',
      body: turn.content.trim(),
      agentId: normalizedAgentId,
      reactions: [],
      createdAt: new Date(),
      ...(params.persisted === false
        ? {
            ephemeral: true,
            persistenceError: params.persistenceError,
          }
        : {}),
    };
  });
}

export function buildPrivateAIOverlayMessages(params: {
  clientRequestId: string;
  answer?: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  respondingAgent?: { id?: string; name?: string };
  agentTurns?: AgentTurnPayload[];
  citations?: Array<{ title?: string; sourceName?: string; docId?: string }>;
  persisted?: boolean;
  persistenceError?: string;
  persistedMessages?: ReturnedPersistedPrivateAIMessage[];
}): Array<{
  id: string;
  role: 'assistant';
  content: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  citations?: string[];
  citationIds?: string[];
  createdAt: Date;
  ephemeral?: boolean;
  persistenceError?: string;
}> {
  if (params.persistedMessages && params.persistedMessages.length > 0) {
    return params.persistedMessages.map((msg) => ({
      id: msg.id,
      role: 'assistant',
      content: msg.content,
      modelUsed: msg.modelUsed,
      fallbackUsed: msg.fallbackUsed,
      ...(msg.citations?.length ? { citations: msg.citations } : {}),
      ...(msg.citationIds?.length ? { citationIds: msg.citationIds } : {}),
      createdAt: msg.createdAtIso ? new Date(msg.createdAtIso) : new Date(),
    }));
  }

  const cleanAnswer = (params.answer ?? '').trim();
  const validTurns = (params.agentTurns ?? []).filter((t) => typeof t.content === 'string' && t.content.trim());
  const publishTurns: AgentTurnPayload[] = validTurns.length > 0
    ? validTurns.slice(0, 12)
    : cleanAnswer
      ? [{
          agentId: params.respondingAgent?.id || 'stella',
          agentName: params.respondingAgent?.name || 'Assistente',
          content: cleanAnswer,
        }]
      : [];

  const citationStrings = (params.citations ?? [])
    .map((c) => (c.title ? `${c.title}${c.sourceName ? ` (${c.sourceName})` : ''}` : ''))
    .filter(Boolean)
    .slice(0, 8);
  const citationIds = (params.citations ?? [])
    .map((c) => c.docId)
    .filter((id): id is string => typeof id === 'string')
    .slice(0, 8);

  return publishTurns.map((turn, idx) => {
    const modelLabel = [turn.agentName, turn.specialty, params.modelUsed || 'Nemotron']
      .filter(Boolean)
      .join(' · ')
      .slice(0, 120);
    const isLast = idx === publishTurns.length - 1;
    return {
      id: `local_ai_${params.clientRequestId}_${idx}`,
      role: 'assistant',
      content: turn.content.trim(),
      modelUsed: modelLabel,
      fallbackUsed: Boolean(params.fallbackUsed),
      ...(isLast && citationStrings.length ? { citations: citationStrings } : {}),
      ...(isLast && citationIds.length ? { citationIds } : {}),
      createdAt: new Date(),
      ...(params.persisted === false
        ? {
            ephemeral: true,
            persistenceError: params.persistenceError,
          }
        : {}),
    };
  });
}

export function formatPersistenceWarning(persistenceError?: string): string {
  const detail = persistenceError?.trim()
    || 'o servidor não conseguiu gravar a resposta no histórico permanente.';
  return `Resposta exibida acima, mas não foi salva no histórico permanente: ${detail}`;
}
