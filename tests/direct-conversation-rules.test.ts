import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildDirectConversationId,
  buildDirectConversationPayload,
  matchesDirectConversation,
  sanitizeParticipantDisplayName,
  VALID_FIRESTORE_ID_REGEX,
} from '../src/services/directConversationHelper.ts';

const REPORTED_MY_UID = 'H5E89j4YifSaqWb3KQqsrwjROkD2';
const REPORTED_OTHER_UID = 'wBwcmJr1ZaOmEPCi26bB';
const REPORTED_CONV_ID = 'dm_H5E89j4YifSaqWb3KQqs_wBwcmJr1ZaOmEPCi26bB';

test('deterministic direct conversation ID matches reported path symmetrically', () => {
  const forward = buildDirectConversationId(REPORTED_MY_UID, REPORTED_OTHER_UID);
  const reverse = buildDirectConversationId(REPORTED_OTHER_UID, REPORTED_MY_UID);

  assert.equal(forward.conversationId, REPORTED_CONV_ID);
  assert.equal(reverse.conversationId, REPORTED_CONV_ID);
  assert.deepEqual(forward.pairIds, [REPORTED_MY_UID, REPORTED_OTHER_UID]);
  assert.deepEqual(reverse.pairIds, [REPORTED_MY_UID, REPORTED_OTHER_UID]);
  assert.equal(VALID_FIRESTORE_ID_REGEX.test(forward.conversationId), true);
});

test('atomic direct conversation payload satisfies all Firestore rule schema constraints', () => {
  const payload = buildDirectConversationPayload({
    myUid: REPORTED_MY_UID,
    myName: '   Responsável   Teste   ',
    otherUid: REPORTED_OTHER_UID,
    otherName: 'Maria Silva',
  });

  assert.equal(payload.conversationId, REPORTED_CONV_ID);
  assert.equal(payload.conversation.type, 'direct');
  assert.deepEqual(payload.conversation.participantUids, [REPORTED_MY_UID, REPORTED_OTHER_UID]);
  assert.equal(payload.conversation.createdBy, REPORTED_MY_UID);
  assert.equal('groupId' in payload.conversation, false);
  assert.ok(payload.conversation.title.length >= 1 && payload.conversation.title.length <= 120);
  assert.equal(payload.myMember.uid, REPORTED_MY_UID);
  assert.equal(payload.myMember.displayName, 'Responsável Teste');
  assert.equal(payload.myMember.unreadCount, 0);
  assert.equal(payload.otherMember.uid, REPORTED_OTHER_UID);
  assert.equal(payload.otherMember.displayName, 'Maria Silva');
  assert.equal(payload.otherMember.unreadCount, 0);
});

test('sanitizes empty, whitespace-only, and oversized display names and titles', () => {
  assert.equal(sanitizeParticipantDisplayName(''), 'Participante');
  assert.equal(sanitizeParticipantDisplayName('   \n\t  '), 'Participante');
  assert.equal(sanitizeParticipantDisplayName('A'.repeat(120)).length, 80);

  const payload = buildDirectConversationPayload({
    myUid: REPORTED_MY_UID,
    myName: 'N'.repeat(100),
    otherUid: REPORTED_OTHER_UID,
    otherName: 'M'.repeat(100),
  });
  assert.equal(payload.myMember.displayName.length, 80);
  assert.equal(payload.otherMember.displayName.length, 80);
  assert.equal(payload.conversation.title.length, 120);
});

test('rejects self-conversations and malformed Firestore UIDs', () => {
  assert.throws(() => buildDirectConversationId(REPORTED_MY_UID, REPORTED_MY_UID));
  assert.throws(() => buildDirectConversationId('', REPORTED_OTHER_UID));
  assert.throws(() => buildDirectConversationId('bad/uid', REPORTED_OTHER_UID));
  assert.throws(() => buildDirectConversationId('uid with space', REPORTED_OTHER_UID));
});

test('matchesDirectConversation enforces strictly two participants and direct type', () => {
  assert.equal(
    matchesDirectConversation({ type: 'direct', participantUids: [REPORTED_MY_UID, REPORTED_OTHER_UID] }, REPORTED_MY_UID, REPORTED_OTHER_UID),
    true,
  );
  assert.equal(
    matchesDirectConversation({ type: 'group', participantUids: [REPORTED_MY_UID, REPORTED_OTHER_UID] }, REPORTED_MY_UID, REPORTED_OTHER_UID),
    false,
  );
  assert.equal(
    matchesDirectConversation({ type: 'direct', participantUids: [REPORTED_MY_UID, REPORTED_OTHER_UID, 'third'] }, REPORTED_MY_UID, REPORTED_OTHER_UID),
    false,
  );
  assert.equal(
    matchesDirectConversation({ type: 'direct', participantUids: [REPORTED_MY_UID, 'other'] }, REPORTED_MY_UID, REPORTED_OTHER_UID),
    false,
  );
});

test('firestore.rules hardens direct conversation creation and atomic member batching', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  const service = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firestoreService.ts'), 'utf-8');

  // Strict direct conversation invariants in firestore.rules
  assert.match(rules, /data\.type != 'direct' \|\| \(/);
  assert.match(rules, /data\.participantUids\.size\(\) == 2/);
  assert.match(rules, /data\.participantUids\[0\] != data\.participantUids\[1\]/);
  assert.match(rules, /!\('groupId' in data\)/);

  // Atomic batch compatibility via existsAfter / getAfter + co-participant membership check
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/conversations\/\$\(conversationId\)\)/);
  assert.match(rules, /&& uid in getAfter\(\/databases\/\$\(database\)\/documents\/conversations\/\$\(conversationId\)\)\.data\.participantUids/);
  assert.match(rules, /&& request\.auth\.uid in getAfter\(\/databases\/\$\(database\)\/documents\/conversations\/\$\(conversationId\)\)\.data\.participantUids;/);

  // No open authenticated wildcard access
  assert.match(rules, /allow read, write: if false;/);
  assert.equal(/match \/conversations\/\{conversationId\}[\s\S]*allow read, write: if isSignedIn\(\)/.test(rules), false);

  // Client service uses atomic writeBatch and OperationType tracking
  assert.match(service, /const batch = writeBatch\(db\);/);
  assert.match(service, /batch\.set\(convRef,/);
  assert.match(service, /batch\.set\(myMemberRef,/);
  assert.match(service, /batch\.set\(otherMemberRef,/);
  assert.match(service, /await batch\.commit\(\);/);
  assert.match(service, /handleFirestoreError\(error, OperationType\.CREATE,/);
});

test('simulated rule evaluator enforces direct creation, reads, and blocks unauthorized access', () => {
  type AuthCtx = { uid: string; emailVerified: boolean } | null;
  type ConvDoc = {
    type: 'direct' | 'group';
    title: string;
    groupId?: string;
    participantUids: string[];
    createdBy: string;
    lastMessagePreview: string;
  };
  type MemberDoc = { uid: string; displayName: string; unreadCount: number };

  const isValidId = (id: string) => VALID_FIRESTORE_ID_REGEX.test(id);
  const canCreateDirectBatch = (auth: AuthCtx, convId: string, conv: ConvDoc, members: MemberDoc[]) => {
    if (!auth || !auth.emailVerified || !isValidId(convId)) return false;
    if (conv.type !== 'direct') return false;
    if ('groupId' in conv && conv.groupId !== undefined) return false;
    if (conv.participantUids.length !== 2) return false;
    if (!isValidId(conv.participantUids[0]) || !isValidId(conv.participantUids[1])) return false;
    if (conv.participantUids[0] === conv.participantUids[1]) return false;
    if (conv.createdBy !== auth.uid || !conv.participantUids.includes(auth.uid)) return false;
    if (conv.title.length < 1 || conv.title.length > 120) return false;
    for (const m of members) {
      if (!isValidId(m.uid) || m.displayName.length < 1 || m.displayName.length > 80 || m.unreadCount < 0) return false;
      if (!conv.participantUids.includes(m.uid)) return false;
    }
    return true;
  };
  const canReadConv = (auth: AuthCtx, conv: ConvDoc) =>
    Boolean(auth && auth.emailVerified && conv.participantUids.includes(auth.uid));

  const valid = buildDirectConversationPayload({
    myUid: REPORTED_MY_UID,
    myName: 'Usuário A',
    otherUid: REPORTED_OTHER_UID,
    otherName: 'Usuário B',
  });

  // Valid creation by participant A
  assert.equal(
    canCreateDirectBatch(
      { uid: REPORTED_MY_UID, emailVerified: true },
      valid.conversationId,
      valid.conversation,
      [valid.myMember, valid.otherMember],
    ),
    true,
  );
  // Both participants can read
  assert.equal(canReadConv({ uid: REPORTED_MY_UID, emailVerified: true }, valid.conversation), true);
  assert.equal(canReadConv({ uid: REPORTED_OTHER_UID, emailVerified: true }, valid.conversation), true);
  // Third party cannot read
  assert.equal(canReadConv({ uid: 'thirdUser123456', emailVerified: true }, valid.conversation), false);
  // Unverified email blocked
  assert.equal(
    canCreateDirectBatch(
      { uid: REPORTED_MY_UID, emailVerified: false },
      valid.conversationId,
      valid.conversation,
      [valid.myMember, valid.otherMember],
    ),
    false,
  );
  // Impersonation blocked (createdBy != auth.uid)
  assert.equal(
    canCreateDirectBatch(
      { uid: 'intruder12345', emailVerified: true },
      valid.conversationId,
      valid.conversation,
      [valid.myMember, valid.otherMember],
    ),
    false,
  );
  // Arbitrary third-party member blocked
  assert.equal(
    canCreateDirectBatch(
      { uid: REPORTED_MY_UID, emailVerified: true },
      valid.conversationId,
      valid.conversation,
      [valid.myMember, { uid: 'thirdParty999', displayName: 'Intruso', unreadCount: 0 }],
    ),
    false,
  );
  // Direct conversation with groupId or 3 participants blocked
  assert.equal(
    canCreateDirectBatch(
      { uid: REPORTED_MY_UID, emailVerified: true },
      valid.conversationId,
      { ...valid.conversation, groupId: 'grp-fake' },
      [valid.myMember, valid.otherMember],
    ),
    false,
  );
  assert.equal(
    canCreateDirectBatch(
      { uid: REPORTED_MY_UID, emailVerified: true },
      valid.conversationId,
      { ...valid.conversation, participantUids: [REPORTED_MY_UID, REPORTED_OTHER_UID, 'extra'] },
      [valid.myMember, valid.otherMember],
    ),
    false,
  );
});


test('agent messages require authenticated participant or owner and cannot spoof other human users', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  const clientService = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firestoreService.ts'), 'utf-8');
  const persistence = fs.readFileSync(path.resolve(process.cwd(), 'server/services/agentMessagePersistence.ts'), 'utf-8');
  const app = fs.readFileSync(path.resolve(process.cwd(), 'server/app.ts'), 'utf-8');

  // Room messages: authenticated room member only, strict allowlist, senderUid must equal caller
  assert.match(rules, /isValidChatMessage\(incoming\(\)\)[\s\S]*?incoming\(\)\.senderUid == request\.auth\.uid/);
  assert.match(rules, /request\.auth\.uid in get\(\/databases\/\$\(database\)\/documents\/conversations\/\$\(conversationId\)\)\.data\.participantUids/);
  assert.match(rules, /agentId in \['helena', 'direitos-legislacao'/);
  // Private AI messages: authenticated conversation owner only, strict schema validation
  const privateAIMessageRules = rules.slice(rules.indexOf('match /ai_conversations/{convId}'));
  assert.match(privateAIMessageRules, /get\(\/databases\/\$\(database\)\/documents\/ai_conversations\/\$\(convId\)\)\.data\.ownerUid == request\.auth\.uid[\s\S]*?isValidAIMessage\(incoming\(\)\)/);
  assert.match(clientService, /agentId\?: string;/);
  assert.match(clientService, /messageId\?: string;/);
  assert.match(persistence, /assertPrivateAIConversationOwner/);
  assert.match(persistence, /persistPrivateAIReply/);
  assert.match(app, /await persistPrivateAIReply\(/);
  assert.match(persistence, /import \{ adminDb \} from '\.\.\/\.\.\/src\/lib\/firebase-admin\.ts'/);
  assert.match(persistence, /batch\.create\(messageRef/);
  assert.match(persistence, /senderUid: `agent_\$\{agentId\}`/);
  assert.match(persistence, /assertConversationParticipant\(input\.conversationId, input\.actorUid/);
  assert.match(app, /await persistAgentReply\(/);
});
