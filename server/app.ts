import express from 'express';
import dotenv from 'dotenv';
import { requireAdmin, requireAuth, type AuthRequest } from './middleware/auth.ts';
import { createRateLimiter } from './middleware/rateLimit.ts';
import { aiAssistantService, sanitizeConversationMemorySummary } from './services/aiAssistant.ts';
import {
  assertConversationParticipant,
  assertPrivateAIConversationOwner,
  describePersistenceError,
  persistAgentReply as defaultPersistAgentReply,
  persistPrivateAIReply as defaultPersistPrivateAIReply,
  type PersistedAgentMessage,
  type PersistedPrivateAIMessage,
} from './services/agentMessagePersistence.ts';
import { sanitizeText, screenContent } from './services/moderation.ts';
import { aiProviderService } from './services/nvidia/AIProviderService.ts';
import { AIUnavailableError, ProviderRequestError } from './services/nvidia/types.ts';
import { ragEngine } from './services/rag/RagEngine.ts';
import { SPECIALIST_AGENTS } from './services/agents/specialistAgents.ts';
import { SpeechTranscriptionUnavailableError, transcribeAudioBase64 } from './services/speech/transcribe.ts';
import { resolveSafeUpload, saveValidatedBase64Upload } from './services/uploads.ts';
import {
  auditEditorialCatalog,
  generateDailyAgentDraft,
  getResolvedEditorialCatalog,
  publishDueEditorialContents,
} from './services/editorial/editorialService.ts';
import { INITIAL_EDITORIAL_CATALOG } from '../shared/editorialCatalog.ts';

dotenv.config();

function sanitizeClientRequestId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return /^[a-zA-Z0-9_-]{8,128}$/.test(trimmed) ? trimmed : undefined;
}

export interface CreateAppDeps {
  persistAgentReply?: typeof defaultPersistAgentReply;
  persistPrivateAIReply?: typeof defaultPersistPrivateAIReply;
  assistantService?: Pick<typeof aiAssistantService, 'chat' | 'collaborateInConversation' | 'summarizePublicDiscussion' | 'prepareConsultationQuestions'>;
}

export function createApp(deps: CreateAppDeps = {}) {
  const persistAgentReply = deps.persistAgentReply ?? defaultPersistAgentReply;
  const persistPrivateAIReply = deps.persistPrivateAIReply ?? defaultPersistPrivateAIReply;
  const assistant = deps.assistantService ?? aiAssistantService;
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const apiLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 80, keyPrefix: 'api' });
  const aiLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20, keyPrefix: 'ai' });
  const uploadLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 12, keyPrefix: 'upload' });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'stella' });
  });

  app.get('/api/auth/me', requireAuth, apiLimiter, (req: AuthRequest, res) => {
    res.json({
      uid: req.user!.uid,
      email: req.user!.email ?? null,
      emailVerified: Boolean(req.user!.email_verified),
      isAdmin: Boolean(req.isAdmin),
    });
  });

  // Moderation pre-screening endpoint
  app.post('/api/moderation/screen', requireAuth, apiLimiter, (req: AuthRequest, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    if (!text.trim()) {
      res.status(400).json({ error: 'Texto obrigatório para verificação.' });
      return;
    }
    const result = screenContent(text);
    res.json(result);
  });

  // Protected Uploads (images & PDFs)
  app.post('/api/uploads', requireAuth, uploadLimiter, (req: AuthRequest, res) => {
    try {
      const { base64Data, mimeType, fileName } = req.body ?? {};
      if (typeof base64Data !== 'string' || typeof mimeType !== 'string' || typeof fileName !== 'string') {
        res.status(400).json({ error: 'Dados de arquivo inválidos.' });
        return;
      }
      const saved = saveValidatedBase64Upload({
        base64Data,
        mimeType,
        originalName: fileName,
        uploadedByUid: req.user!.uid,
      });
      res.status(201).json(saved);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Falha ao enviar arquivo.' });
    }
  });

  app.get('/api/uploads/:fileId', requireAuth, apiLimiter, (req: AuthRequest, res) => {
    const fileId = Array.isArray(req.params.fileId) ? req.params.fileId[0] : req.params.fileId;
    const resolved = resolveSafeUpload(fileId);
    if (!resolved) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    res.setHeader('Content-Type', resolved.meta.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved.filePath);
  });

  // RAG Search & Ingestion
  app.get('/api/rag/search', requireAuth, apiLimiter, async (req: AuthRequest, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    if (!q.trim()) {
      res.json({ citations: [], hasSufficientContext: false, embeddingProvider: 'lexical-semantic-fallback' });
      return;
    }
    const result = await ragEngine.search(q, 4);
    res.json(result);
  });

  app.get('/api/rag/documents', requireAuth, apiLimiter, (_req: AuthRequest, res) => {
    res.json({ documents: ragEngine.listDocuments() });
  });

  app.post('/api/rag/ingest', requireAdmin, apiLimiter, async (req: AuthRequest, res) => {
    const {
      id,
      title,
      category,
      author,
      agentId,
      isPlatformContent,
      sourceName,
      sourceUrl,
      publishedAt,
      technicalReviewer,
      body,
    } = req.body ?? {};
    if (!id || !title || !category || !author || !sourceName || !publishedAt || !body) {
      res.status(400).json({ error: 'Campos obrigatórios ausentes para indexação na biblioteca.' });
      return;
    }
    const result = await ragEngine.ingestDocument({
      id: sanitizeText(String(id)),
      title: sanitizeText(String(title)),
      category: sanitizeText(String(category)),
      author: sanitizeText(String(author)),
      agentId: typeof agentId === 'string' ? sanitizeText(agentId) : undefined,
      isPlatformContent: typeof isPlatformContent === 'boolean' ? isPlatformContent : true,
      sourceName: sanitizeText(String(sourceName)),
      sourceUrl: typeof sourceUrl === 'string' ? sanitizeText(sourceUrl) : undefined,
      publishedAt: sanitizeText(String(publishedAt)),
      technicalReviewer: typeof technicalReviewer === 'string' ? sanitizeText(technicalReviewer) : undefined,
      body: sanitizeText(String(body)),
    });
    res.status(201).json(result);
  });

  app.delete('/api/rag/documents/:docId', requireAdmin, apiLimiter, (req: AuthRequest, res) => {
    const docId = Array.isArray(req.params.docId) ? req.params.docId[0] : req.params.docId;
    const removed = ragEngine.removeDocument(sanitizeText(String(docId || '')));
    res.json({ ok: true, removed });
  });

  // Central Editorial & Daily Agent Content Production APIs
  app.get('/api/editorial/catalog', requireAuth, apiLimiter, (req: AuthRequest, res) => {
    const includeUnpublished = Boolean(req.isAdmin && req.query.includeUnpublished === 'true');
    const now = new Date();
    ragEngine.syncPublishedCatalog(INITIAL_EDITORIAL_CATALOG, now);
    const items = getResolvedEditorialCatalog({ includeUnpublished, now });
    res.json({
      items,
      serverNowIso: now.toISOString(),
      ...(req.isAdmin ? { audit: auditEditorialCatalog(INITIAL_EDITORIAL_CATALOG) } : {}),
    });
  });

  app.post('/api/editorial/publish-due', requireAuth, apiLimiter, (_req: AuthRequest, res) => {
    const now = new Date();
    const outcome = publishDueEditorialContents(INITIAL_EDITORIAL_CATALOG, now);
    res.json({
      ...outcome,
      serverNowIso: now.toISOString(),
    });
  });

  app.post('/api/editorial/generate-daily', requireAdmin, aiLimiter, async (req: AuthRequest, res) => {
    const { agentId, topic, customInstructions, contentType } = req.body ?? {};
    const requestedAgentId = typeof agentId === 'string' && agentId.trim() ? agentId.trim() : 'stella';
    const isKnown = requestedAgentId === 'stella' || SPECIALIST_AGENTS.some((a) => a.id === requestedAgentId);
    if (!isKnown) {
      res.status(400).json({ error: 'Agente não reconhecido para produção diária.' });
      return;
    }
    try {
      const draft = await generateDailyAgentDraft({
        agentId: requestedAgentId,
        topic: typeof topic === 'string' ? topic : undefined,
        customInstructions: typeof customInstructions === 'string' ? customInstructions : undefined,
        contentType: typeof contentType === 'string' ? (contentType as 'guide' | 'article' | 'material' | 'faq' | 'document' | 'video') : undefined,
      });
      res.status(201).json({ draft });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Falha ao gerar rascunho diário.' });
    }
  });

  app.post('/api/editorial/audit', requireAdmin, apiLimiter, (req: AuthRequest, res) => {
    const candidateItems = Array.isArray(req.body?.items) && req.body.items.length > 0
      ? req.body.items
      : INITIAL_EDITORIAL_CATALOG;
    res.json(auditEditorialCatalog(candidateItems));
  });

  // NVIDIA Nemotron Assistant endpoints
  app.post('/api/ai/chat', requireAuth, aiLimiter, async (req: AuthRequest, res) => {
    const { message, history, taskKind, agentId, collaborative, activeAgentIds, memorySummary, aiConversationId, clientRequestId } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'Digite uma pergunta para o assistente.' });
      return;
    }

    const safeAIConversationId =
      typeof aiConversationId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(aiConversationId.trim())
        ? aiConversationId.trim()
        : undefined;
    if (aiConversationId !== undefined && !safeAIConversationId) {
      res.status(400).json({ error: 'Identificador da conversa privada inválido.' });
      return;
    }
    const safeRequestId = sanitizeClientRequestId(clientRequestId);
    // A geração da resposta não depende do Firestore Admin. O histórico já chega
    // no payload autenticado; a gravação é best-effort para não bloquear a resposta.
    const requestedAgentId = typeof agentId === 'string' && agentId.trim() ? agentId.trim() : undefined;
    const isKnownRequestedAgent = !requestedAgentId
      || requestedAgentId === 'auto'
      || requestedAgentId === 'stella'
      || requestedAgentId === 'helena'
      || requestedAgentId === 'orientacao-geral'
      || SPECIALIST_AGENTS.some((agent) => agent.id === requestedAgentId);
    if (!isKnownRequestedAgent) {
      res.status(400).json({ error: 'Agente especialista não reconhecido.' });
      return;
    }

    const safeActiveAgentIds = Array.isArray(activeAgentIds)
      ? activeAgentIds.filter((id): id is string =>
          typeof id === 'string'
          && (id === 'stella' || id === 'helena' || id === 'orientacao-geral' || SPECIALIST_AGENTS.some((a) => a.id === id)))
      : undefined;

    try {
      const safeHistory = Array.isArray(history)
        ? history
            .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
            .slice(-16)
        : [];
      const safeMemory = sanitizeConversationMemorySummary(memorySummary);
      const resolvedTaskKind = taskKind === 'complex_analysis' ? 'complex_analysis' : 'general';
      const reply = collaborative
        ? await assistant.collaborateInConversation({
            userMessage: message,
            history: safeHistory,
            requestedAgentId,
            activeAgentIds: safeActiveAgentIds,
            taskKind: resolvedTaskKind,
            memorySummary: safeMemory,
          })
        : await assistant.chat({
            userMessage: message,
            history: safeHistory,
            requestedAgentId: requestedAgentId === 'auto' ? undefined : requestedAgentId,
            taskKind: resolvedTaskKind,
            memorySummary: safeMemory,
          });
      if (!reply.answer || !reply.answer.trim()) {
        throw new ProviderRequestError('O modelo retornou uma resposta vazia.', 502, false, reply.modelUsed);
      }

      let persisted = false;
      let persistenceError: string | undefined;
      let persistenceErrorCode: string | undefined;
      let persistedMessages: PersistedPrivateAIMessage[] = [];
      const persistenceAttempted = Boolean(safeAIConversationId);

      if (safeAIConversationId) {
        try {
          persistedMessages = await persistPrivateAIReply({
            conversationId: safeAIConversationId,
            ownerUid: req.user!.uid,
            answer: reply.answer,
            modelUsed: reply.modelUsed,
            fallbackUsed: reply.fallbackUsed,
            agentTurns: reply.agentTurns,
            respondingAgent: reply.respondingAgent,
            citations: (reply.citations ?? []).map((citation) => `${citation.title} (${citation.sourceName})`),
            citationIds: (reply.citations ?? []).map((citation) => citation.docId).filter((id): id is string => typeof id === 'string'),
            requestId: safeRequestId,
          });
          persisted = persistedMessages.length > 0;
        } catch (err) {
          const info = describePersistenceError(err);
          persistenceError = info.message;
          persistenceErrorCode = info.code;
          if (info.code === 'PERMISSION_DENIED' || info.code === 'MISSING_CREDENTIALS') {
            console.warn(`[ai/chat] Gravação via Admin SDK indisponível (${info.code}); cliente autenticado salvará no Firestore.`);
          } else {
            console.error('[ai/chat] Resposta gerada, mas não foi possível salvá-la no histórico:', info.code, err);
          }
        }
      }

      res.json({
        ...reply,
        clientRequestId: safeRequestId,
        persistenceAttempted,
        persisted,
        persistedMessages,
        persistedMessageIds: persistedMessages.map((msg) => msg.id),
        ...(persistenceError ? { persistenceError, persistenceErrorCode } : {}),
      });
    } catch (err: unknown) {
      if (err instanceof AIUnavailableError) {
        res.status(503).json({
          error: err.message,
          unavailable: true,
          attempts: err.attempts,
        });
        return;
      }
      if (err instanceof ProviderRequestError) {
        res.status(err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 502).json({
          error: err.message,
          unavailable: true,
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao processar solicitação de IA.' });
    }
  });

  // Group / unified conversation agent invocation with multi-agent visible collaboration
  app.post('/api/ai/group-chat', requireAuth, aiLimiter, async (req: AuthRequest, res) => {
    const { message, agentId, activeAgentIds, history, collaborative, memorySummary, conversationId, clientRequestId } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim() || message.length > 2400) {
      res.status(400).json({ error: 'A mensagem deve conter entre 1 e 2.400 caracteres.' });
      return;
    }

    const safeConversationId =
      typeof conversationId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(conversationId.trim())
        ? conversationId.trim()
        : undefined;

    if (!safeConversationId) {
      res.status(400).json({ error: 'A conversa precisa ser identificada para registrar a resposta do agente.' });
      return;
    }
    const safeRequestId = sanitizeClientRequestId(clientRequestId);
    // Não consultar o Firestore Admin antes de gerar a resposta: essa dependência
    // fazia a conversa falhar quando o runtime não disponibilizava ADC.
    // O endpoint continua protegido por requireAuth e não lê dados da conversa.
    const requestedAgentId = typeof agentId === 'string' && agentId.trim() ? agentId.trim() : 'stella';
    const isKnownAgent = requestedAgentId === 'auto'
      || requestedAgentId === 'stella'
      || requestedAgentId === 'helena'
      || requestedAgentId === 'orientacao-geral'
      || SPECIALIST_AGENTS.some((agent) => agent.id === requestedAgentId);
    if (!isKnownAgent) {
      res.status(400).json({ error: 'Agente não reconhecido.' });
      return;
    }

    const safeActiveAgentIds = Array.isArray(activeAgentIds)
      ? activeAgentIds.filter((id): id is string =>
          typeof id === 'string'
          && (id === 'stella' || id === 'helena' || id === 'orientacao-geral' || SPECIALIST_AGENTS.some((a) => a.id === id)))
      : undefined;

    const safeHistory = Array.isArray(history)
      ? history
          .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
          .slice(-16)
      : [];
    const safeMemory = sanitizeConversationMemorySummary(memorySummary);

    try {
      const reply = collaborative !== false
        ? await assistant.collaborateInConversation({
            userMessage: message,
            conversationId: safeConversationId,
            history: safeHistory,
            requestedAgentId,
            activeAgentIds: safeActiveAgentIds,
            taskKind: 'general',
            memorySummary: safeMemory,
          })
        : await assistant.chat({
            userMessage: message,
            history: safeHistory,
            requestedAgentId: requestedAgentId === 'auto' ? undefined : requestedAgentId,
            taskKind: 'general',
            memorySummary: safeMemory,
          });
      if (!reply.answer || !reply.answer.trim()) {
        throw new ProviderRequestError('O modelo retornou uma resposta vazia.', 502, false, reply.modelUsed);
      }

      const citationLabels = (reply.citations ?? [])
        .slice(0, 4)
        .map((citation) => citation.title ? `• ${citation.title}${citation.sourceName ? ` — ${citation.sourceName}` : ''}` : '')
        .filter(Boolean);
      let persistedAgentMessages: PersistedAgentMessage[] = [];
      let persisted = false;
      let persistenceError: string | undefined;
      let persistenceErrorCode: string | undefined;

      try {
        persistedAgentMessages = await persistAgentReply({
          conversationId: safeConversationId,
          actorUid: req.user!.uid,
          answer: reply.answer,
          agentTurns: reply.agentTurns,
          respondingAgent: reply.respondingAgent,
          citationIds: (reply.citations ?? []).map((citation) => citation.docId).filter((id): id is string => typeof id === 'string'),
          citationLabels,
          requestId: safeRequestId,
        });
        persisted = persistedAgentMessages.length > 0;
      } catch (err) {
        const info = describePersistenceError(err);
        persistenceError = info.message;
        persistenceErrorCode = info.code;
        if (info.code === 'PERMISSION_DENIED' || info.code === 'MISSING_CREDENTIALS') {
          console.warn(`[ai/group-chat] Gravação via Admin SDK indisponível (${info.code}); cliente autenticado salvará no Firestore.`);
        } else {
          console.error('[ai/group-chat] Resposta gerada, mas não foi possível publicá-la no histórico:', info.code, err);
        }
      }

      res.json({
        ...reply,
        clientRequestId: safeRequestId,
        persistenceAttempted: true,
        persisted,
        persistedAgentMessages,
        ...(persistenceError ? { persistenceError, persistenceErrorCode } : {}),
      });
    } catch (err: unknown) {
      if (err instanceof AIUnavailableError) {
        res.status(503).json({ error: err.message, unavailable: true });
        return;
      }
      if (err instanceof ProviderRequestError) {
        console.error('[ai/group-chat] Falha do provedor de IA:', {
          statusCode: err.statusCode,
          model: err.modelId,
          message: err.message,
        });
        // O erro veio do servidor/provedor, não da requisição do navegador.
        // Não propagar HTTP 400/401/403 do upstream como erro de entrada do cliente.
        res.status(err.statusCode === 503 || err.statusCode === 504 ? 503 : 502).json({
          error: err.message,
          unavailable: true,
        });
        return;
      }
      console.error('[ai/group-chat] Falha inesperada ao executar a Stella:', err);
      res.status(500).json({
        error: 'Falha interna ao consultar a Stella. Tente novamente em instantes.',
      });
    }
  });

  app.post('/api/ai/summarize-discussion', requireAuth, aiLimiter, async (req: AuthRequest, res) => {
    const { title, body, comments } = req.body ?? {};
    if (typeof title !== 'string' || typeof body !== 'string') {
      res.status(400).json({ error: 'Discussão inválida para resumo.' });
      return;
    }
    try {
      const reply = await assistant.summarizePublicDiscussion({
        title,
        body,
        comments: Array.isArray(comments) ? comments.filter((c) => typeof c === 'string') : [],
      });
      res.json(reply);
    } catch (err: unknown) {
      res.status(err instanceof AIUnavailableError ? 503 : 502).json({
        error: err instanceof Error ? err.message : 'Assistente temporariamente indisponível.',
        unavailable: true,
      });
    }
  });

  app.post('/api/ai/prep-consultation', requireAuth, aiLimiter, async (req: AuthRequest, res) => {
    const { specialty, observations, conversationId, aiConversationId, clientRequestId } = req.body ?? {};
    if (typeof specialty !== 'string' || typeof observations !== 'string' || !observations.trim()) {
      res.status(400).json({ error: 'Informe a especialidade e suas observações.' });
      return;
    }
    if (aiConversationId !== undefined && (typeof aiConversationId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(aiConversationId))) {
      res.status(400).json({ error: 'Identificador da conversa privada inválido.' });
      return;
    }
    if (conversationId !== undefined && (typeof conversationId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(conversationId))) {
      res.status(400).json({ error: 'Identificador da conversa compartilhada inválido.' });
      return;
    }
    if (conversationId !== undefined && aiConversationId !== undefined) {
      res.status(400).json({ error: 'Informe apenas uma conversa de destino.' });
      return;
    }
    const safeRequestId = sanitizeClientRequestId(clientRequestId);
    try {
      const reply = await assistant.prepareConsultationQuestions({
        specialty,
        observations,
      });
      if (!reply.answer || !reply.answer.trim()) {
        throw new ProviderRequestError('O modelo retornou uma resposta vazia.', 502, false, reply.modelUsed);
      }

      const persistenceAttempted = Boolean(conversationId || aiConversationId);
      let persisted = false;
      let persistenceError: string | undefined;
      let persistenceErrorCode: string | undefined;
      let persistedAgentMessages: PersistedAgentMessage[] = [];
      let persistedMessages: PersistedPrivateAIMessage[] = [];

      try {
        if (typeof conversationId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)) {
          persistedAgentMessages = await persistAgentReply({
            conversationId,
            actorUid: req.user!.uid,
            answer: reply.answer,
            respondingAgent: reply.respondingAgent,
            requestId: safeRequestId,
          });
          persisted = persistedAgentMessages.length > 0;
        } else if (typeof aiConversationId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(aiConversationId)) {
          persistedMessages = await persistPrivateAIReply({
            conversationId: aiConversationId,
            ownerUid: req.user!.uid,
            answer: reply.answer,
            modelUsed: reply.modelUsed,
            fallbackUsed: reply.fallbackUsed,
            respondingAgent: reply.respondingAgent,
            requestId: safeRequestId,
          });
          persisted = persistedMessages.length > 0;
        }
      } catch (err) {
        const info = describePersistenceError(err);
        persistenceError = info.message;
        persistenceErrorCode = info.code;
        if (info.code === 'PERMISSION_DENIED' || info.code === 'MISSING_CREDENTIALS') {
          console.warn(`[ai/prep-consultation] Gravação via Admin SDK indisponível (${info.code}); cliente autenticado salvará no Firestore.`);
        } else {
          console.error('[ai/prep-consultation] Resposta gerada, mas não foi possível salvá-la:', info.code, err);
        }
      }

      res.json({
        ...reply,
        clientRequestId: safeRequestId,
        persistenceAttempted,
        persisted,
        persistedAgentMessages,
        persistedMessages,
        persistedMessageIds: persistedMessages.map((msg) => msg.id),
        ...(persistenceError ? { persistenceError, persistenceErrorCode } : {}),
      });
    } catch (err: unknown) {
      res.status(err instanceof AIUnavailableError ? 503 : 502).json({
        error: err instanceof Error ? err.message : 'Assistente temporariamente indisponível.',
        unavailable: true,
      });
    }
  });

  app.post('/api/ai/transcribe', requireAuth, aiLimiter, async (req: AuthRequest, res) => {
    const { base64Data, mimeType, language } = req.body ?? {};
    if (typeof base64Data !== 'string' || typeof mimeType !== 'string' || !base64Data.trim()) {
      res.status(400).json({ error: 'Envie um áudio válido para transcrição.' });
      return;
    }

    try {
      const result = await transcribeAudioBase64({
        base64Data,
        mimeType,
        language: typeof language === 'string' ? language : 'pt-BR',
      });
      res.json(result);
    } catch (err: unknown) {
      if (err instanceof SpeechTranscriptionUnavailableError) {
        res.status(err.statusCode).json({
          error: err.message,
          unavailable: true,
        });
        return;
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Não foi possível transcrever este áudio.',
      });
    }
  });

  // Admin NVIDIA Nemotron Console APIs
  app.get('/api/ai/admin/status', requireAdmin, apiLimiter, (_req: AuthRequest, res) => {
    res.json({
      config: aiProviderService.getConfig(),
      health: aiProviderService.getHealthReport(),
    });
  });

  app.put('/api/ai/admin/config', requireAdmin, apiLimiter, (req: AuthRequest, res) => {
    const {
      primaryModel,
      fallbackModel,
      specializedModel,
      enableSpecializedModel,
      timeoutMs,
      maxRetries,
      circuitFailureThreshold,
    } = req.body ?? {};

    const updated = aiProviderService.updateConfig({
      ...(typeof primaryModel === 'string' && primaryModel.trim() ? { primaryModel: primaryModel.trim() } : {}),
      ...(typeof fallbackModel === 'string' && fallbackModel.trim() ? { fallbackModel: fallbackModel.trim() } : {}),
      ...(typeof specializedModel === 'string' && specializedModel.trim()
        ? { specializedModel: specializedModel.trim() }
        : {}),
      ...(typeof enableSpecializedModel === 'boolean' ? { enableSpecializedModel } : {}),
      ...(typeof timeoutMs === 'number' ? { timeoutMs } : {}),
      ...(typeof maxRetries === 'number' && maxRetries >= 0 && maxRetries <= 3 ? { maxRetries } : {}),
      ...(typeof circuitFailureThreshold === 'number' && circuitFailureThreshold >= 1 && circuitFailureThreshold <= 10
        ? { circuitFailureThreshold }
        : {}),
    });

    res.json({
      config: updated,
      health: aiProviderService.getHealthReport(),
    });
  });

  app.post('/api/ai/admin/test', requireAdmin, apiLimiter, async (_req: AuthRequest, res) => {
    const result = await aiProviderService.testConnection();
    res.json({
      testResult: result,
      health: aiProviderService.getHealthReport(),
    });
  });

  app.post('/api/ai/admin/reset-circuit', requireAdmin, apiLimiter, (req: AuthRequest, res) => {
    const modelId = typeof req.body?.modelId === 'string' ? req.body.modelId : undefined;
    aiProviderService.resetCircuit(modelId);
    res.json({
      ok: true,
      health: aiProviderService.getHealthReport(),
    });
  });

  // LGPD structured export packaging endpoint
  app.post('/api/lgpd/export', requireAuth, apiLimiter, (req: AuthRequest, res) => {
    const payload = req.body ?? {};
    res.json({
      exportedAt: new Date().toISOString(),
      uid: req.user!.uid,
      email: req.user!.email ?? null,
      lgpdNotice: 'Exportação gerada em conformidade com o Art. 18 da Lei nº 13.709/2018 (LGPD).',
      data: payload,
    });
  });

  return app;
}
