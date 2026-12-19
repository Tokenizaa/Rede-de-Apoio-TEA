import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

test('mensagens criam notificações para os demais participantes sem bloquear o envio', () => {
  const service = read('src/services/firestoreService.ts');
  const send = service.slice(service.indexOf('export async function sendChatMessage'), service.indexOf('export async function toggleMessageReaction'));
  assert.match(send, /participantUids/);
  assert.match(send, /uid !== params\.senderUid/);
  assert.match(send, /type: 'message'/);
  assert.match(send, /conversationId: params\.conversationId/);
  assert.match(send, /messageId: msgRef\.id/);
  assert.match(send, /notifyParticipants === false/);
  assert.match(send, /catch \(notificationError\)/);
});

test('regras só permitem notificação de mensagem entre membros com mensagem persistida', () => {
  const rules = read('firestore.rules');
  const section = rules.slice(rules.indexOf('match /notifications/{notifId}'), rules.indexOf('match /ai_conversations/{convId}'));
  assert.match(section, /incoming\(\)\.type == 'message'/);
  assert.match(section, /incoming\(\)\.senderUid == request\.auth\.uid/);
  assert.match(section, /incoming\(\)\.recipientUid in get/);
  assert.match(section, /messages\/\$\(incoming\(\)\.messageId\)/);
  assert.match(section, /\.data\.senderUid == request\.auth\.uid/);
  assert.ok(section.includes('profiles_private/$(incoming().recipientUid)'));
  assert.ok(section.includes('.data.notifyMessages == true'));
});

test('comentários notificam o autor do post e as regras validam o comentário real', () => {
  const service = read('src/services/firestoreService.ts');
  const comment = service.slice(service.indexOf('export async function addPostComment'), service.indexOf('export async function listPostComments'));
  assert.match(comment, /postAuthorUid !== params\.authorUid/);
  assert.match(comment, /type: 'comment'/);
  assert.match(comment, /postId: params\.postId/);
  assert.match(comment, /commentId: commentRef\.id/);
  const rules = read('firestore.rules');
  assert.match(rules, /incoming\(\)\.type == 'comment'/);
  assert.match(rules, /comments\/\$\(incoming\(\)\.commentId\)/);
  assert.match(rules, /\.data\.authorUid == incoming\(\)\.recipientUid/);
  assert.ok(rules.includes('.data.notifyCommunity == true'));
});

test('painel acompanha notificações recentes e abre a conversa correspondente', () => {
  const app = read('src/App.tsx');
  assert.match(app, /where\('recipientUid', '==', uid\),\s*orderBy\('createdAt', 'desc'\),\s*limit\(50\)/);
  assert.match(app, /if \(n\.conversationId\) handleOpenGroupChat\(n\.conversationId\)/);
  assert.match(app, /else if \(n\.postId\) handleSelectTab\('community'\)/);
});

test('índice composto suporta notificações do usuário por data mais recente', () => {
  const indexes = JSON.parse(read('firestore.indexes.json'));
  assert.ok(indexes.indexes.some((index: { collectionGroup: string; fields: Array<{fieldPath: string; order?: string}> }) =>
    index.collectionGroup === 'notifications'
    && index.fields.some((field) => field.fieldPath === 'recipientUid' && field.order === 'ASCENDING')
    && index.fields.some((field) => field.fieldPath === 'createdAt' && field.order === 'DESCENDING')
  ));
});

test('sendChatMessage incrementa unreadCount do destinatário e suporta notificação para respostas de agente e resumo editorial', () => {
  const service = read('src/services/firestoreService.ts');
  const send = service.slice(service.indexOf('export async function sendChatMessage'), service.indexOf('export async function toggleMessageReaction'));
  assert.match(send, /unreadCount:\s*increment\(1\)/);
  assert.match(service, /export async function createSelfAgentReplyNotification/);
  assert.match(service, /export async function createDailyEditorialDigestNotification/);
  assert.match(service, /export async function markAllNotificationsRead/);
  assert.match(service, /export async function markConversationNotificationsRead/);
});

test('regras e App suportam notificações editoriais, resumo diário, contador em Mensagens e marcar todas como lidas', () => {
  const rules = read('firestore.rules');
  const fnSection = rules.slice(rules.indexOf('function isValidNotification'), rules.indexOf('function isValidAIConversation'));
  assert.match(fnSection, /'content'/);

  const profileView = read('src/components/ProfileAndLgpdView.tsx');
  assert.match(profileView, /notifyEditorial/);
  assert.match(profileView, /push com o aplicativo fechado ainda não está habilitado/);

  const app = read('src/App.tsx');
  assert.match(app, /unreadByConversation/);
  assert.match(app, /unreadMessagesCount/);
  assert.match(app, /Marcar todas como lidas/);
  assert.match(app, /createDailyEditorialDigestNotification/);
  assert.match(app, /else if \(n\.contentId\) handleOpenContentItem\(n\.contentId\)/);
});



test('notificações de mensagens percorrem todos os participantes em lotes sem teto de 40', () => {
  const service = read('src/services/firestoreService.ts');
  const send = service.slice(service.indexOf('export async function sendChatMessage'), service.indexOf('export async function toggleMessageReaction'));
  assert.match(send, /for \(let offset = 0; offset < orderedTargets\.length; offset \+= 40\)/);
  assert.match(send, /orderedTargets\.slice\(offset, offset \+ 40\)/);
  assert.doesNotMatch(send, /const recipients = orderedTargets\.slice\(0, 40\)/);
  assert.match(send, /existingNotification\?\.exists\(\)/);
});


test('bootstrap migra preferências ausentes sem sobrescrever opt-outs existentes', () => {
  const service = read('src/services/firestoreService.ts');
  const bootstrap = service.slice(service.indexOf('export async function bootstrapUserAccount'), service.indexOf('export interface SeedPlatformResult'));
  assert.match(bootstrap, /typeof existingPrivate\.notifyCommunity !== 'boolean'/);
  assert.match(bootstrap, /typeof existingPrivate\.notifyMessages !== 'boolean'/);
  assert.match(bootstrap, /typeof existingPrivate\.notifyEvents !== 'boolean'/);
  assert.match(bootstrap, /typeof existingPrivate\.notifyEditorial !== 'boolean'/);
  assert.match(bootstrap, /setDoc\(privRef,[\s\S]*?\{ merge: true \}/);
  assert.match(bootstrap, /privateProfile = \{ \.\.\.existingPrivate, \.\.\.preferencePatch \}/);
});

test('nova publicação distribui notificação e regras validam autoria, destinatário e preferência', () => {
  const service = read('src/services/firestoreService.ts');
  const create = service.slice(service.indexOf('export async function createPost'), service.indexOf('export async function updateOwnPost'));
  assert.match(create, /type: 'publication'/);
  assert.match(create, /recipientUids/);
  assert.match(create, /collection\(db, 'groups', params\.groupId, 'members'\)/);
  assert.match(create, /collection\(db, 'profiles_public'\)/);
  assert.match(create, /onboardingCompleted/);
  assert.match(create, /postId: ref\.id/);
  const rules = read('firestore.rules');
  assert.match(rules, /'publication'/);
  const section = rules.slice(rules.indexOf("incoming\(\)\.type == 'publication'"), rules.indexOf("incoming\(\)\.type == 'moderation'"));
  assert.match(section, /notifyCommunity == true/);
  assert.match(section, /groups\/\$\(incoming\(\)\.groupId\)\/posts/);
  assert.match(section, /incoming\(\)\.senderUid == request\.auth\.uid/);
});

test('listener reinicia baseline ao trocar de conta e reporta falha de assinatura', () => {
  const app = read('src/App.tsx');
  assert.match(app, /notifInitRef\.current = false/);
  assert.match(app, /seenNotifIdsRef\.current\.clear\(\)/);
  assert.match(app, /Falha ao acompanhar notificações em tempo real/);
});


test('regras tratam preferências ausentes de contas antigas como habilitadas e preservam opt-out explícito', () => {
  const rules = read('firestore.rules');
  assert.ok(rules.includes("!('notifyMessages' in get(/databases/$(database)/documents/profiles_private/$(incoming().recipientUid)).data)"));
  assert.ok(rules.includes("!('notifyCommunity' in get(/databases/$(database)/documents/profiles_private/$(incoming().recipientUid)).data)"));
  assert.match(rules, /notifyMessages == true/);
  assert.match(rules, /notifyCommunity == true/);
});


test('regras Firestore não contêm chamadas inválidas ao validar preferências', () => {
  const rules = read('firestore.rules');
  assert.doesNotMatch(rules, /profiles_private\/\$\(incoming\(\)\.recipientUid\)\)\(!\(/);
  assert.ok(rules.includes("(!('notifyMessages' in get("));
  assert.ok(rules.includes("|| get(/databases/$(database)/documents/profiles_private/$(incoming().recipientUid)).data.notifyMessages == true)"));
  assert.ok(rules.includes("(!('notifyCommunity' in get("));
  assert.ok(rules.includes("|| get(/databases/$(database)/documents/profiles_private/$(incoming().recipientUid)).data.notifyCommunity == true)"));
});
