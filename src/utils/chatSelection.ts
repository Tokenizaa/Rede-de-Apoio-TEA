import { buildSpecialistThreadTitle, findSpecialistAgent } from '../constants/agents';
import type { Conversation } from '../types/domain';

export type WorkspaceActiveChat =
  | { type: 'ai' | 'human' | 'group'; id: string; agentId?: string; title?: string }
  | null;

export function resolveCanonicalAgentId(agentId = ''): string {
  return !agentId || agentId === 'helena' || agentId === 'orientacao-geral' ? 'stella' : agentId;
}

export async function startAgentConversationFlow(params: {
  agentId?: string;
  myUid: string;
  myName: string;
  createConversation: (input: {
    myUid: string;
    myName: string;
    title: string;
    agentIds: string[];
    initialPreview: string;
  }) => Promise<string>;
  nowIso?: string;
}): Promise<{
  conversationId: string;
  canonicalAgentId: string;
  title: string;
  optimisticConversation: Conversation;
  nextActive: Exclude<WorkspaceActiveChat, null>;
}> {
  const canonicalAgentId = resolveCanonicalAgentId(params.agentId);
  const agent = findSpecialistAgent(canonicalAgentId);
  const title = agent ? buildSpecialistThreadTitle(agent.id) : 'Stella — Orientação geral';
  const initialPreview = agent
    ? `${agent.name} entrou na conversa (${agent.specialty})`
    : 'Conversa com Stella iniciada';

  const conversationId = await params.createConversation({
    myUid: params.myUid,
    myName: params.myName,
    title,
    agentIds: [canonicalAgentId],
    initialPreview,
  });

  const nowIso = params.nowIso ?? new Date().toISOString();
  const optimisticConversation: Conversation = {
    id: conversationId,
    type: 'group',
    title,
    participantUids: [params.myUid],
    agentIds: [canonicalAgentId],
    createdBy: params.myUid,
    lastMessagePreview: initialPreview,
    lastMessageAt: nowIso,
    createdAt: nowIso,
  };

  return {
    conversationId,
    canonicalAgentId,
    title,
    optimisticConversation,
    nextActive: { type: 'group', id: conversationId, title },
  };
}

export async function startLegacyAIConversationFlow(params: {
  agentId?: string;
  ownerUid: string;
  createAIConversation: (ownerUid: string, title: string) => Promise<string>;
}): Promise<{
  threadId: string;
  canonicalAgentId: string;
  title: string;
  nextActive: { type: 'ai'; id: string; agentId: string };
}> {
  const canonicalAgentId = resolveCanonicalAgentId(params.agentId);
  const title = buildSpecialistThreadTitle(canonicalAgentId);
  const threadId = await params.createAIConversation(params.ownerUid, title);
  return {
    threadId,
    canonicalAgentId,
    title,
    nextActive: { type: 'ai', id: threadId, agentId: canonicalAgentId },
  };
}

/**
 * Resolves the currently active unified conversation, falling back to an
 * optimistic locally-created conversation while Firestore's snapshot catches up.
 */
export function resolveActiveUnifiedConversation(params: {
  active: WorkspaceActiveChat;
  conversations: Conversation[];
  pendingConversations: Record<string, Conversation>;
}): Conversation | null {
  const { active, conversations, pendingConversations } = params;
  if (!active || active.type === 'ai') return null;
  return conversations.find((c) => c.id === active.id) ?? pendingConversations[active.id] ?? null;
}

/**
 * Merges Firestore conversations with optimistic newly-created conversations
 * not yet emitted by the Firestore snapshot listener.
 */
export function mergePendingConversations(
  conversations: Conversation[],
  pendingConversations: Record<string, Conversation>,
): Conversation[] {
  const existingIds = new Set(conversations.map((c) => c.id));
  const missingPending = Object.values(pendingConversations).filter((c) => !existingIds.has(c.id));
  return missingPending.length > 0 ? [...missingPending, ...conversations] : conversations;
}

/**
 * Determines whether an external `activeConversationId` prop update should
 * change the workspace's active chat, ignoring stale prop values right after
 * creating, switching, or closing a conversation locally.
 *
 * `pendingLocalSelection`:
 *   - `undefined`: no pending local sync
 *   - `string`: locally selected conversation ID awaiting parent prop catch-up
 *   - `null`: locally cleared selection awaiting parent prop `null` catch-up
 */
export function computeExternalConversationSync(params: {
  externalId: string | null;
  prevExternalId: string | null;
  pendingLocalSelection: string | null | undefined;
  currentActive: WorkspaceActiveChat;
  conversations: Conversation[];
}): {
  nextActive?: WorkspaceActiveChat;
  nextPrevExternalId: string | null;
  nextPendingLocalSelection: string | null | undefined;
} {
  const { externalId, prevExternalId, pendingLocalSelection, currentActive, conversations } = params;

  if (pendingLocalSelection !== undefined) {
    if (externalId === pendingLocalSelection) {
      return {
        nextPrevExternalId: externalId,
        nextPendingLocalSelection: undefined,
      };
    }
    return {
      nextPrevExternalId: prevExternalId,
      nextPendingLocalSelection: pendingLocalSelection,
    };
  }

  if (!externalId) {
    if (
      prevExternalId
      && currentActive
      && currentActive.type !== 'ai'
      && currentActive.id === prevExternalId
    ) {
      return {
        nextActive: null,
        nextPrevExternalId: null,
        nextPendingLocalSelection: undefined,
      };
    }
    return {
      nextPrevExternalId: null,
      nextPendingLocalSelection: undefined,
    };
  }

  if (externalId === prevExternalId) {
    return {
      nextPrevExternalId: externalId,
      nextPendingLocalSelection: undefined,
    };
  }

  const conv = conversations.find((c) => c.id === externalId);
  if (!conv) {
    return {
      nextPrevExternalId: prevExternalId,
      nextPendingLocalSelection: undefined,
    };
  }

  return {
    nextActive: {
      type: conv.type === 'group' ? 'group' : 'human',
      id: conv.id,
      title: conv.title,
    },
    nextPrevExternalId: externalId,
    nextPendingLocalSelection: undefined,
  };
}
