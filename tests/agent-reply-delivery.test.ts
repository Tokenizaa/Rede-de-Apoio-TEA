import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import test from 'node:test';
import { createApp } from '../server/app.ts';
import { setTokenVerifierForTesting } from '../server/middleware/auth.ts';
import {
  buildDeterministicMessageId,
  describePersistenceError,
  persistAgentReply,
  persistPrivateAIReply,
  type PersistenceDbAdapter,
} from '../server/services/agentMessagePersistence.ts';
import type { AssistantReply } from '../server/services/aiAssistant.ts';
import {
  buildChatWorkspaceOverlayMessages,
  buildPrivateAIOverlayMessages,
  formatPersistenceWarning,
  mergeWithEphemeralMessages,
} from '../src/utils/agentReplyOverlay.ts';

function mockVerifiedUser() {
  setTokenVerifierForTesting(async (token: string) => {
    if (token !== 'verified-user') {
      throw new Error('invalid token');
    }
    return {
      uid: 'uid_user_1',
      email: 'familia@exemplo.com',
      email_verified: true,
      aud: 'test',
      auth_time: 1,
      exp: 9999999999,
      firebase: { identities: {}, sign_in_provider: 'google.com' },
      iat: 1,
      iss: 'https://securetoken.google.com/test',
      sub: 'uid_user_1',
    };
  });
}

function makeFakeAssistant(reply: Partial<AssistantReply> = {}) {
  const fullReply: AssistantReply = {
    answer: 'Orientação completa da Stella sobre inclusão escolar e direitos.',
    modelUsed: 'nvidia/nemotron-test',
    fallbackUsed: false,
    latencyMs: 120,
    citations: [],
    hasSufficientContext: true,
    specialistsUsed: ['Marina — Educação Inclusiva'],
    respondingAgent: { id: 'stella', name: 'Stella' },
    agentTurns: [
      {
        agentId: 'educacao-inclusiva',
        agentName: 'Marina',
        specialty: 'Educação Inclusiva',
        content: 'Solicite formalmente o PEI e o AEE na escola.',
      },
    ],
    ...reply,
  };
  return {
    chat: async () => fullReply,
    collaborateInConversation: async () => fullReply,
    summarizePublicDiscussion: async () => fullReply,
    prepareConsultationQuestions: async () => fullReply,
  };
}

function createFakeDb(options?: {
  participantUids?: string[];
  existingDocs?: Set<string>;
  failSecondBatch?: boolean;
}) {
  const docs = new Map<string, Record<string, unknown>>();
  const committedBatches: Array<Array<{ op: string; path: string; data?: Record<string, unknown> }>> = [];
  const existingDocs = options?.existingDocs ?? new Set<string>();
  const participantUids = options?.participantUids ?? ['uid_user_1', 'uid_user_2', 'uid_user_2'];

  docs.set('conversations/conv_1', { participantUids, type: 'group' });
  docs.set('conversations/conv_1/members/uid_user_1', { unreadCount: 0, muted: false });
  docs.set('conversations/conv_1/members/uid_user_2', { unreadCount: 0, muted: false });
  docs.set('ai_conversations/ai_1', { ownerUid: 'uid_user_1' });

  let batchCount = 0;

  const makeDocRef = (path: string) => ({
    id: path.split('/').pop()!,
    path,
    async get() {
      const data = docs.get(path);
      return {
        exists: Boolean(data),
        data: () => data,
      };
    },
    collection(sub: string) {
      return makeCollectionRef(`${path}/${sub}`);
    },
  });

  const makeCollectionRef = (colPath: string) => ({
    doc(id?: string) {
      const finalId = id || `auto_${Math.random().toString(36).slice(2, 10)}`;
      return makeDocRef(`${colPath}/${finalId}`);
    },
  });

  const db = {
    collection: (name: string) => makeCollectionRef(name),
    batch: () => {
      const ops: Array<{ op: string; path: string; data?: Record<string, unknown> }> = [];
      return {
        create(ref: { path: string }, data: Record<string, unknown>) {
          ops.push({ op: 'create', path: ref.path, data });
        },
        set(ref: { path: string }, data: Record<string, unknown>) {
          ops.push({ op: 'set', path: ref.path, data });
        },
        update(ref: { path: string }, data: Record<string, unknown>) {
          ops.push({ op: 'update', path: ref.path, data });
        },
        async commit() {
          batchCount += 1;
          if (options?.failSecondBatch && batchCount === 2) {
            throw new Error('Notification batch boom');
          }
          for (const item of ops) {
            if (item.op === 'create' && (existingDocs.has(item.path) || docs.has(item.path))) {
              const err = new Error(`ALREADY_EXISTS: ${item.path}`) as Error & { code: number };
              err.code = 6;
              throw err;
            }
          }
          for (const item of ops) {
            if (item.op === 'create' || item.op === 'set') {
              docs.set(item.path, item.data ?? {});
            } else if (item.op === 'update') {
              docs.set(item.path, { ...(docs.get(item.path) ?? {}), ...(item.data ?? {}) });
            }
          }
          committedBatches.push(ops);
        },
      };
    },
  };

  return {
    db: db as unknown as PersistenceDbAdapter,
    docs,
    committedBatches,
  };
}

test('describePersistenceError maps ADC, NOT_FOUND, PERMISSION_DENIED and hides raw secrets', () => {
  const creds = describePersistenceError(new Error('Could not load the default credentials. private_key=SECRET'));
  assert.equal(creds.code, 'MISSING_CREDENTIALS');
  assert.doesNotMatch(creds.message, /SECRET/);

  const notFound = describePersistenceError(Object.assign(new Error('5 NOT_FOUND: database does not exist'), { code: 5 }));
  assert.equal(notFound.code, 'NOT_FOUND');

  const perm = describePersistenceError(Object.assign(new Error('7 PERMISSION_DENIED'), { code: 7 }));
  assert.equal(perm.code, 'PERMISSION_DENIED');

  const access = describePersistenceError(new Error('Você não tem acesso a esta conversa.'));
  assert.equal(access.code, 'ACCESS_DENIED');
});

test('persistAgentReply uses deterministic idempotent IDs, deduplicates participants, and survives notification batch failure', async () => {
  const fake = createFakeDb({
    participantUids: ['uid_user_1', 'uid_user_2', 'uid_user_2'],
    failSecondBatch: true,
  });

  const saved = await persistAgentReply({
    conversationId: 'conv_1',
    actorUid: 'uid_user_1',
    answer: 'Resposta de teste da Stella',
    respondingAgent: { id: 'stella', name: 'Stella' },
    requestId: 'req-abc-123456',
  }, fake.db);

  assert.equal(saved.length, 1);
  const expectedId = buildDeterministicMessageId('agent', 'req-abc-123456', 0);
  assert.equal(saved[0].id, expectedId);
  assert.equal(saved[0].body, 'Resposta de teste da Stella');
  assert.ok(fake.docs.has(`conversations/conv_1/messages/${expectedId}`), 'Message must remain saved even if notifications fail');
  assert.equal(fake.committedBatches.length, 1, 'First batch committed message + preview independently of notifications');

  // Calling again with same requestId must be idempotent (no duplicate message error)
  const retrySaved = await persistAgentReply({
    conversationId: 'conv_1',
    actorUid: 'uid_user_1',
    answer: 'Resposta de teste da Stella',
    respondingAgent: { id: 'stella', name: 'Stella' },
    requestId: 'req-abc-123456',
  }, fake.db);
  assert.equal(retrySaved[0].id, expectedId);
});

test('persistAgentReply creates one notification per unique participant when notification batch succeeds', async () => {
  const fake = createFakeDb({
    participantUids: ['uid_user_1', 'uid_user_2', 'uid_user_2'],
  });

  const saved = await persistAgentReply({
    conversationId: 'conv_1',
    actorUid: 'uid_user_1',
    answer: 'Resposta para grupo',
    respondingAgent: { id: 'educacao-inclusiva', name: 'Marina' },
    requestId: 'req-uniq-987654',
  }, fake.db);

  assert.equal(saved.length, 1);
  assert.equal(fake.committedBatches.length, 2);
  const notifyOps = fake.committedBatches[1].filter((op) => op.path.startsWith('notifications/'));
  assert.equal(notifyOps.length, 1, 'Duplicate participant UIDs must produce only one notification');
});

test('persistPrivateAIReply returns full message objects with deterministic IDs and idempotent retry', async () => {
  const fake = createFakeDb();
  const saved = await persistPrivateAIReply({
    conversationId: 'ai_1',
    ownerUid: 'uid_user_1',
    answer: 'Orientação privada',
    respondingAgent: { id: 'direitos-legislacao', name: 'Rafael' },
    modelUsed: 'nemotron-test',
    citations: ['Guia de Direitos (Plataforma)'],
    citationIds: ['doc-1'],
    requestId: 'priv-req-000111',
  }, fake.db);

  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, buildDeterministicMessageId('ai', 'priv-req-000111', 0));
  assert.equal(saved[0].content, 'Orientação privada');
  assert.deepEqual(saved[0].citationIds, ['doc-1']);

  const retry = await persistPrivateAIReply({
    conversationId: 'ai_1',
    ownerUid: 'uid_user_1',
    answer: 'Orientação privada',
    respondingAgent: { id: 'direitos-legislacao', name: 'Rafael' },
    requestId: 'priv-req-000111',
  }, fake.db);
  assert.equal(retry[0].id, saved[0].id);
});

test('/api/ai/group-chat returns persisted:true on save and persisted:false + persistenceError + full answer on DB failure', async () => {
  mockVerifiedUser();
  const serverOk = http.createServer(createApp({
    assistantService: makeFakeAssistant(),
    persistAgentReply: async () => [{
      id: 'agent_srv_1',
      agentId: 'stella',
      agentName: 'Stella',
      body: 'Orientação completa da Stella sobre inclusão escolar e direitos.',
      createdAtIso: '2026-12-27T12:00:00.000Z',
    }],
  }));
  const serverFail = http.createServer(createApp({
    assistantService: makeFakeAssistant(),
    persistAgentReply: async () => {
      throw Object.assign(new Error('5 NOT_FOUND'), { code: 5 });
    },
  }));
  const serverEmpty = http.createServer(createApp({
    assistantService: makeFakeAssistant({ answer: '   ' }),
    persistAgentReply: async () => [],
  }));

  await new Promise<void>((resolve) => serverOk.listen(0, '127.0.0.1', () => resolve()));
  await new Promise<void>((resolve) => serverFail.listen(0, '127.0.0.1', () => resolve()));
  await new Promise<void>((resolve) => serverEmpty.listen(0, '127.0.0.1', () => resolve()));

  try {
    const okPort = (serverOk.address() as { port: number }).port;
    const resOk = await fetch(`http://127.0.0.1:${okPort}/api/ai/group-chat`, {
      method: 'POST',
      headers: { Authorization: 'Bearer verified-user', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: 'conv_1',
        clientRequestId: 'req-http-ok-001',
        agentId: 'direitos-legislacao',
        message: 'Como solicitar mediador escolar?',
      }),
    });
    assert.equal(resOk.status, 200);
    const bodyOk = await resOk.json() as {
      persisted: boolean;
      persistenceAttempted: boolean;
      clientRequestId: string;
      persistedAgentMessages: Array<{ id: string; body: string }>;
    };
    assert.equal(bodyOk.persisted, true);
    assert.equal(bodyOk.persistenceAttempted, true);
    assert.equal(bodyOk.clientRequestId, 'req-http-ok-001');
    assert.equal(bodyOk.persistedAgentMessages[0].id, 'agent_srv_1');

    const failPort = (serverFail.address() as { port: number }).port;
    const resFail = await fetch(`http://127.0.0.1:${failPort}/api/ai/group-chat`, {
      method: 'POST',
      headers: { Authorization: 'Bearer verified-user', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: 'conv_1',
        clientRequestId: 'req-http-fail-001',
        agentId: 'stella',
        message: 'Como solicitar mediador escolar?',
      }),
    });
    assert.equal(resFail.status, 200);
    const bodyFail = await resFail.json() as {
      answer: string;
      persisted: boolean;
      persistenceAttempted: boolean;
      persistenceErrorCode: string;
      persistenceError: string;
      persistedAgentMessages: unknown[];
    };
    assert.equal(bodyFail.persisted, false);
    assert.equal(bodyFail.persistenceAttempted, true);
    assert.equal(bodyFail.persistenceErrorCode, 'NOT_FOUND');
    assert.ok(bodyFail.persistenceError.length > 10);
    assert.match(bodyFail.answer, /inclusão escolar/i);
    assert.equal(bodyFail.persistedAgentMessages.length, 0);

    const emptyPort = (serverEmpty.address() as { port: number }).port;
    const resEmpty = await fetch(`http://127.0.0.1:${emptyPort}/api/ai/group-chat`, {
      method: 'POST',
      headers: { Authorization: 'Bearer verified-user', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: 'conv_1',
        agentId: 'stella',
        message: 'Teste vazio',
      }),
    });
    assert.equal(resEmpty.status, 502, 'Server must never return HTTP 200 with an empty AI answer');
  } finally {
    setTokenVerifierForTesting(null);
    await new Promise<void>((resolve) => serverOk.close(() => resolve()));
    await new Promise<void>((resolve) => serverFail.close(() => resolve()));
    await new Promise<void>((resolve) => serverEmpty.close(() => resolve()));
  }
});

test('/api/ai/chat reports honest persistence status when saving private conversation fails', async () => {
  mockVerifiedUser();
  const server = http.createServer(createApp({
    assistantService: makeFakeAssistant(),
    persistPrivateAIReply: async () => {
      throw new Error('Could not load the default credentials');
    },
  }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  try {
    const port = (server.address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/ai/chat`, {
      method: 'POST',
      headers: { Authorization: 'Bearer verified-user', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        aiConversationId: 'ai_1',
        clientRequestId: 'req-priv-fail-001',
        message: 'Preciso de apoio com rotina.',
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json() as {
      answer: string;
      persisted: boolean;
      persistenceErrorCode: string;
      persistenceError: string;
    };
    assert.equal(body.persisted, false);
    assert.equal(body.persistenceErrorCode, 'MISSING_CREDENTIALS');
    assert.ok(body.persistenceError.includes('Credenciais'));
    assert.ok(body.answer.length > 10);
  } finally {
    setTokenVerifierForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Overlay helpers render persisted and ephemeral replies immediately and deduplicate exact Firestore IDs', () => {
  const persistedOverlay = buildChatWorkspaceOverlayMessages({
    clientRequestId: 'req-1',
    requestedAgentId: 'auto',
    persisted: true,
    persistedAgentMessages: [
      { id: 'msg_100', agentId: 'stella', agentName: 'Stella', body: 'Resposta salva' },
    ],
  });
  assert.equal(persistedOverlay.length, 1);
  assert.equal(persistedOverlay[0].id, 'msg_100');
  assert.equal(persistedOverlay[0].ephemeral, undefined);

  const mergedBeforeSnapshot = mergeWithEphemeralMessages<{ id: string }>([{ id: 'user_1' }], persistedOverlay);
  assert.deepEqual(mergedBeforeSnapshot.map((m) => m.id), ['user_1', 'msg_100']);

  const mergedAfterSnapshot = mergeWithEphemeralMessages<{ id: string }>([{ id: 'user_1' }, { id: 'msg_100' }], persistedOverlay);
  assert.deepEqual(mergedAfterSnapshot.map((m) => m.id), ['user_1', 'msg_100']);

  const ephemeralOverlay = buildPrivateAIOverlayMessages({
    clientRequestId: 'req-2',
    answer: 'Resposta exibida sem salvar',
    respondingAgent: { id: 'stella', name: 'Stella' },
    persisted: false,
    persistenceError: 'Banco não encontrado',
  });
  assert.equal(ephemeralOverlay[0].ephemeral, true);
  assert.equal(ephemeralOverlay[0].persistenceError, 'Banco não encontrado');
  assert.match(formatPersistenceWarning('Banco não encontrado'), /não foi salva no histórico permanente/i);
});

test('All 4 chat components consume backend replies directly and never silently rely only on Firestore snapshots', () => {
  const files = [
    'src/components/ChatWorkspace.tsx',
    'src/components/WhatsAppAIThread.tsx',
    'src/components/AIAssistantView.tsx',
    'src/components/RealtimeChat.tsx',
  ];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf-8');
    assert.match(content, /ephemeralMessages/, `${file} must maintain ephemeralMessages overlay`);
    assert.match(content, /mergeWithEphemeralMessages/, `${file} must deduplicate overlay with Firestore snapshots`);
    assert.match(content, /formatPersistenceWarning/, `${file} must surface honest persistence errors`);
    assert.match(content, /clientRequestId/, `${file} must pass clientRequestId for idempotency`);
  }

  const rules = fs.readFileSync('firestore.rules', 'utf-8');
  assert.match(rules, /incoming\(\)\.senderUid == request\.auth\.uid/, 'Clients must never be allowed to spoof another human senderUid');
  assert.match(rules, /agentId in \['helena', 'direitos-legislacao'/, 'agentId must be restricted to the platform allowlist');
  assert.match(fs.readFileSync('src/components/ChatWorkspace.tsx', 'utf-8'), /sendChatMessage\(\{/);
  assert.match(fs.readFileSync('src/components/RealtimeChat.tsx', 'utf-8'), /sendChatMessage\(\{/);
  assert.match(fs.readFileSync('src/components/WhatsAppAIThread.tsx', 'utf-8'), /appendAIMessage\(/);
  assert.match(fs.readFileSync('src/components/AIAssistantView.tsx', 'utf-8'), /appendAIMessage\(/);
});
