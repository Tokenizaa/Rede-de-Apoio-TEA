export const VALID_FIRESTORE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export interface DirectConversationInput {
  myUid: string;
  myName: string;
  otherUid: string;
  otherName: string;
}

export interface DirectConversationPayload {
  conversationId: string;
  pairIds: [string, string];
  conversation: {
    type: 'direct';
    title: string;
    participantUids: [string, string];
    createdBy: string;
    lastMessagePreview: string;
  };
  myMember: {
    uid: string;
    displayName: string;
    unreadCount: 0;
  };
  otherMember: {
    uid: string;
    displayName: string;
    unreadCount: 0;
  };
}

export function sanitizeParticipantDisplayName(value: string | null | undefined): string {
  const cleaned = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Participante';
  return cleaned.slice(0, 80);
}

export function buildDirectConversationId(uidA: string, uidB: string): {
  conversationId: string;
  pairIds: [string, string];
} {
  const cleanA = (uidA ?? '').trim();
  const cleanB = (uidB ?? '').trim();

  if (!VALID_FIRESTORE_ID_REGEX.test(cleanA) || !VALID_FIRESTORE_ID_REGEX.test(cleanB)) {
    throw new Error('Identificador de participante inválido para conversa direta.');
  }
  if (cleanA === cleanB) {
    throw new Error('Não é possível iniciar uma conversa consigo mesmo.');
  }

  const sorted = [cleanA, cleanB].sort() as [string, string];
  return {
    conversationId: `dm_${sorted[0].slice(0, 20)}_${sorted[1].slice(0, 20)}`,
    pairIds: sorted,
  };
}

export function buildDirectConversationPayload(
  params: DirectConversationInput,
): DirectConversationPayload {
  const myUid = (params.myUid ?? '').trim();
  const otherUid = (params.otherUid ?? '').trim();
  const { conversationId, pairIds } = buildDirectConversationId(myUid, otherUid);

  const safeMyName = sanitizeParticipantDisplayName(params.myName);
  const safeOtherName = sanitizeParticipantDisplayName(params.otherName);
  const title = `${safeMyName} & ${safeOtherName}`.slice(0, 120);

  return {
    conversationId,
    pairIds,
    conversation: {
      type: 'direct',
      title,
      participantUids: pairIds,
      createdBy: myUid,
      lastMessagePreview: 'Conversa iniciada',
    },
    myMember: {
      uid: myUid,
      displayName: safeMyName,
      unreadCount: 0,
    },
    otherMember: {
      uid: otherUid,
      displayName: safeOtherName,
      unreadCount: 0,
    },
  };
}

export function matchesDirectConversation(
  data: { type?: unknown; participantUids?: unknown } | undefined,
  myUid: string,
  otherUid: string,
): boolean {
  if (!data || data.type !== 'direct' || !Array.isArray(data.participantUids)) {
    return false;
  }
  return (
    data.participantUids.length === 2
    && data.participantUids.includes(myUid)
    && data.participantUids.includes(otherUid)
  );
}
