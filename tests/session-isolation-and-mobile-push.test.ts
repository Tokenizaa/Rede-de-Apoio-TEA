import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

test('App limpa o estado da sessão ao sair ou trocar de conta e isola views por UID', () => {
  const app = read('src/App.tsx');

  // State reset on logout (A -> null) or account switch (A -> B) without wiping cold-launch deep links (null -> A)
  assert.match(app, /const prevAuthUidRef = useRef<string \| null>\(null\);/);
  assert.match(app, /const resetUserSessionState = \(\) => \{/);
  assert.match(app, /setConversations\(\[\]\);/);
  assert.match(app, /setActiveConversationId\(null\);/);
  assert.match(app, /setNotifications\(\[\]\);/);
  assert.match(app, /if \(prevUid !== null\)\s*\{\s*resetUserSessionState\(\);\s*\}/);

  // Listeners and render strictly gated on matching publicProfile.uid === firebaseUser.uid
  assert.match(app, /!publicProfile \|\| publicProfile\.uid !== firebaseUser\.uid/);
  assert.match(app, /participantUids\.includes\(uid\)/);
  assert.match(app, /n\.recipientUid === uid/);

  // Views keyed by publicProfile.uid so local React state never bleeds across users
  assert.match(app, /<ChatWorkspace\s+key=\{publicProfile\.uid\}/);
  assert.match(app, /<ProfileAndLgpdView\s+key=\{publicProfile\.uid\}/);
  assert.match(app, /onSignOut=\{handleSignOut\}/);
});

test('componentes de chat limpam threads ao mudar profile.uid e filtram ownerUid', () => {
  const chatWorkspace = read('src/components/ChatWorkspace.tsx');
  assert.match(chatWorkspace, /ownerUid === profile\.uid/);
  assert.match(chatWorkspace, /participantUids\.includes\(profile\.uid\)/);

  const aiView = read('src/components/AIAssistantView.tsx');
  assert.match(aiView, /ownerUid === profile\.uid/);

  const realtimeChat = read('src/components/RealtimeChat.tsx');
  assert.match(realtimeChat, /ownerUid === profile\.uid/);
});

test('firestore.rules bloqueia leitura, listagem, escrita e update via docs de membro órfãos', () => {
  const rules = read('firestore.rules');
  const membersSection = rules.slice(
    rules.indexOf('match /members/{uid}'),
    rules.indexOf('match /messages/{messageId}'),
  );
  const messagesSection = rules.slice(
    rules.indexOf('match /messages/{messageId}'),
    rules.indexOf('match /blocked_users/{blockId}'),
  );

  const parentParticipantGuard =
    /exists\(\/databases\/\$\(database\)\/documents\/conversations\/\$\(conversationId\)\)\s*&&\s*request\.auth\.uid in get\(\/databases\/\$\(database\)\/documents\/conversations\/\$\(conversationId\)\)\.data\.participantUids/g;

  // members: get (other member), list, and update must all verify active participantUids
  const memberGuards = membersSection.match(parentParticipantGuard) ?? [];
  assert.ok(memberGuards.length >= 3, `esperava >= 3 guardas em members, encontrou ${memberGuards.length}`);

  // messages: get, list, create, and update must all verify active participantUids
  const messageGuards = messagesSection.match(parentParticipantGuard) ?? [];
  assert.ok(messageGuards.length >= 4, `esperava >= 4 guardas em messages, encontrou ${messageGuards.length}`);
});

test('perfil exibe botão visível de Sair da conta conectado a handleSignOut', () => {
  const profileView = read('src/components/ProfileAndLgpdView.tsx');
  assert.match(profileView, /onSignOut\?:\s*\(\) => Promise<void> \| void;/);
  assert.match(profileView, /Sair da conta/);
  assert.match(profileView, /Encerrar sessão/);
  assert.match(profileView, /handleSignOutClick/);

  const app = read('src/App.tsx');
  assert.match(app, /const handleSignOut = async \(\) => \{/);
  assert.match(app, /resetUserSessionState\(\);\s*await logOut\(\);/);
  assert.match(app, /onClick=\{\(\) => void handleSignOut\(\)\}/);
});

test('notificações móveis usam Service Worker registration.showNotification e handlers push/click', () => {
  const sw = read('public/push-sw.js');
  assert.match(sw, /self\.addEventListener\('push'/);
  assert.match(sw, /self\.registration\.showNotification/);
  assert.match(sw, /self\.addEventListener\('notificationclick'/);
  assert.match(sw, /type:\s*'NOTIFICATION_CLICK'/);
  assert.match(sw, /self\.clients\.openWindow/);

  const viteConfig = read('vite.config.ts');
  assert.match(viteConfig, /'push-sw\.js'/);
  assert.match(viteConfig, /importScripts:\s*\['\/push-sw\.js'\]/);

  const helper = read('src/utils/mobileNotifications.ts');
  assert.match(helper, /navigator\.serviceWorker\.ready/);
  assert.match(helper, /registration\.showNotification/);
  assert.match(helper, /iosNeedsInstall/);

  const app = read('src/App.tsx');
  assert.match(app, /showDeviceNotification\(/);
  assert.doesNotMatch(app, /new Notification\(/);
  assert.match(app, /payload\.type !== 'NOTIFICATION_CLICK'/);

  const profileView = read('src/components/ProfileAndLgpdView.tsx');
  assert.match(profileView, /Testar notificação neste dispositivo/);
  assert.match(profileView, /Adicionar à Tela de Início/);
  assert.match(profileView, /push com o aplicativo fechado ainda não está habilitado/);
});
