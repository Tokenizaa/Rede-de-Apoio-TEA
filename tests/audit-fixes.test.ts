import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CHAT_PAGE_SIZE,
  applyAtMentionReplacement,
  extractMentionedUids,
  findActiveAtMentionQuery,
  mergeChronologicalMessages,
} from '../src/utils/chatPagination.js';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

test('chatPagination mescla mensagens antigas e novas sem duplicatas mantendo ordem cronológica', () => {
  assert.equal(CHAT_PAGE_SIZE, 45);
  const older = [
    { id: 'm1', body: 'Primeira' },
    { id: 'm2', body: 'Segunda' },
    { id: 'm3', body: 'Terceira (sobreposta)' },
  ];
  const liveTail = [
    { id: 'm3', body: 'Terceira (atualizada)' },
    { id: 'm4', body: 'Quarta' },
  ];
  const merged = mergeChronologicalMessages(older, liveTail);
  assert.deepEqual(
    merged.map((m) => m.id),
    ['m1', 'm2', 'm3', 'm4'],
  );
  assert.equal(merged[2]?.body, 'Terceira (atualizada)');
});

test('chatPagination detecta consulta @mencao, aplica substituição e extrai UIDs mencionados', () => {
  const input = 'Olá @ana, pode ajudar?';
  const match = findActiveAtMentionQuery(input, 8);
  assert.ok(match);
  assert.equal(match.query, 'ana');

  const replaced = applyAtMentionReplacement(input, match, 'Ana Silva');
  assert.equal(replaced.nextText, 'Olá @Ana Silva , pode ajudar?');
  assert.ok(replaced.nextCaret > 4);

  const uids = extractMentionedUids(
    'Bom dia @Ana Silva e @João! Veja com @Carlos.',
    [
      { uid: 'u1', displayName: 'Ana Silva' },
      { uid: 'u2', displayName: 'João Pedro' },
      { uid: 'u3', displayName: 'Carlos Souza' },
    ],
    'u3', // excludeUid
  );
  assert.deepEqual(uids.sort(), ['u1', 'u2']);
});

test('firestoreService exporta utilitários de Comunidade Geral, silenciamento, saída de grupo e denúncias', () => {
  const service = read('src/services/firestoreService.ts');
  assert.match(service, /export const GENERAL_COMMUNITY_GROUP_ID = 'grp-comunidade-geral'/);
  assert.match(service, /export const GENERAL_COMMUNITY_CONVERSATION_ID = 'gc_grp-comunidade-geral'/);
  assert.match(service, /export async function ensureGeneralCommunityGroup/);
  assert.match(service, /export async function leaveSupportGroup/);
  assert.match(service, /export async function rejectGroupMember/);
  assert.match(service, /export async function setConversationMuted/);
  assert.match(service, /export async function syncModeratorReportNotifications/);
  assert.match(service, /export async function listGroupMembers\(groupId: string, includePending = false\)/);
});

test('firestore.rules remove bypass isDemo em educational_contents e protege membros de grupos privados', () => {
  const rules = read('firestore.rules');
  const eduSection = rules.slice(
    rules.indexOf('match /educational_contents/{contentId}'),
    rules.indexOf('match /library_favorites/{favId}'),
  );
  assert.doesNotMatch(eduSection, /incoming\(\)\.isDemo == true/);
  assert.match(eduSection, /isModeratorOrAdmin\(\)/);

  const groupMembersSection = rules.slice(
    rules.indexOf('match /groups/{groupId}'),
    rules.indexOf('match /posts/{postId}', rules.indexOf('match /groups/{groupId}')),
  );
  assert.match(groupMembersSection, /allow get: if isValidId\(uid\) && isVerified\(\) && \(/);
  assert.match(groupMembersSection, /resource\.data\.status == 'pending'/);
  assert.match(groupMembersSection, /existing\(\)\.role != 'admin'/);
  assert.match(groupMembersSection, /existsAfter\(/);
  assert.match(groupMembersSection, /getAfter\(/);
});

test('firestore.rules suporta silenciamento, saída de conversa de grupo, escala até 500 e notificações completas', () => {
  const rules = read('firestore.rules');

  assert.match(rules, /data\.type == 'group' && 'groupId' in data\) \? data\.participantUids\.size\(\) <= 500 : data\.participantUids\.size\(\) <= 50/);

  const convMemberFn = rules.slice(
    rules.indexOf('function isValidConversationMember'),
    rules.indexOf('function isValidChatMessage'),
  );
  assert.match(convMemberFn, /'muted'/);
  assert.match(convMemberFn, /data\.muted is bool/);

  const convSection = rules.slice(
    rules.indexOf('match /conversations/{conversationId}'),
    rules.indexOf('match /blocked_users/{blockId}'),
  );
  assert.match(convSection, /!\(request\.auth\.uid in incoming\(\)\.participantUids\)/);
  assert.match(convSection, /hasOnly\(\['unreadCount', 'muted'\]\)/);

  const notifFn = rules.slice(
    rules.indexOf('function isValidNotification'),
    rules.indexOf('function isValidAIConversation'),
  );
  assert.match(notifFn, /'groupId'/);
  assert.match(notifFn, /'eventId'/);

  const notifSection = rules.slice(
    rules.indexOf('match /notifications/{notifId}'),
    rules.indexOf('match /ai_conversations/{convId}'),
  );
  assert.match(notifSection, /incoming\(\)\.type == 'group'/);
  assert.match(notifSection, /incoming\(\)\.type == 'moderation'/);
  assert.match(notifSection, /reactions\/\$\(request\.auth\.uid\)/);
});

test('firestore.indexes.json corresponde às consultas reais de conversations, groups, posts, reports e notifications', () => {
  const indexes = JSON.parse(read('firestore.indexes.json')) as {
    indexes: Array<{ collectionGroup: string; fields: Array<{ fieldPath: string; order?: string; arrayConfig?: string }> }>;
  };
  const hasIndex = (cg: string, f1: string, f2: string) =>
    indexes.indexes.some(
      (idx) =>
        idx.collectionGroup === cg &&
        idx.fields.some((f) => f.fieldPath === f1) &&
        idx.fields.some((f) => f.fieldPath === f2),
    );

  assert.ok(hasIndex('conversations', 'participantUids', 'lastMessageAt'));
  assert.ok(hasIndex('groups', 'visibility', 'createdAt'));
  assert.ok(hasIndex('posts', 'moderationStatus', 'createdAt'));
  assert.ok(hasIndex('reports', 'status', 'createdAt'));
  assert.ok(hasIndex('notifications', 'recipientUid', 'createdAt'));
});
