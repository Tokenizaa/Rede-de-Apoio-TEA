import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  AudioLines,
  BookOpen,
  ClipboardList,
  Copy,
  FileDown,
  Info,
  Mic,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  collection,
  endBefore,
  getDocs,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { INITIAL_EDITORIAL_CATALOG } from '../../shared/editorialCatalog';
import { findSpecialistAgent, findSpecialistAgentByName, SPECIALIST_AGENT_CATALOG } from '../constants/agents';
import { authFetch, db, handleFirestoreError, OperationType, readApiResponse } from '../lib/firebase';
import {
  appendAIMessage,
  deleteAIConversation,
  promoteLegacyAIThreadToUnifiedConversation,
  saveAIConversationMemory,
} from '../services/firestoreService';
import { CHAT_PAGE_SIZE, mergeChronologicalMessages } from '../utils/chatPagination';
import {
  buildPrivateAIOverlayMessages,
  createClientRequestId,
  formatPersistenceWarning,
  mergeWithEphemeralMessages,
  type ReturnedPersistedPrivateAIMessage,
} from '../utils/agentReplyOverlay';
import type {
  ActiveTab,
  AIMessage,
  ConversationMemorySummary,
  PublicProfile,
  RagCitationItem,
} from '../types/domain';
import {
  exportConversationToPdf,
  isImageAttachment,
  loadImageAsDataUrl,
  type PdfConversationMessage,
} from '../utils/pdfExport';
import { buildVoiceMessageBody, useVoiceComposer, type VoiceSendPayload } from '../hooks/useVoiceComposer';
import { AgentAvatar } from './AgentAvatar';
import { AssistantMessageContent } from './AssistantMessageContent';
import { ProtectedAttachment } from './ProtectedAttachment';
import { SpeakMessageButton, VoiceRecorderBar } from './VoiceRecorderBar';

interface Props {
  profile: PublicProfile;
  threadId: string;
  threadTitle?: string;
  agentId?: string;
  threadMemorySummary?: ConversationMemorySummary;
  threadSummonLog?: string[];
  directoryUsers: PublicProfile[];
  blockedUids: Set<string>;
  onBack: () => void;
  onNavigate: (tab: ActiveTab) => void;
  onOpenContent?: (contentId: string) => void;
  onPromotedToUnified: (conversationId: string) => void;
  onDeletedThread: () => void;
}

function timestamp(value: unknown): string {
  if (!value || typeof value !== 'object' || !('toDate' in value) || typeof (value as { toDate?: unknown }).toDate !== 'function') {
    return '';
  }
  return (value as { toDate: () => Date }).toDate().toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function extractAgentHeader(modelUsed?: string, fallbackName?: string): { name: string; model?: string } {
  if (!modelUsed) return { name: fallbackName || 'Stella · Orientação geral' };
  const parts = modelUsed.split(' · ').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return {
      name: parts.slice(0, parts.length - 1).join(' · '),
      model: parts[parts.length - 1],
    };
  }
  return { name: fallbackName || 'Stella', model: modelUsed };
}

export const WhatsAppAIThread: React.FC<Props> = ({
  profile,
  threadId,
  threadTitle,
  agentId,
  threadMemorySummary,
  threadSummonLog,
  directoryUsers,
  blockedUids,
  onBack,
  onNavigate,
  onOpenContent,
  onPromotedToUnified,
  onDeletedThread,
}) => {
  const [olderMessages, setOlderMessages] = useState<AIMessage[]>([]);
  const [liveTailMessages, setLiveTailMessages] = useState<AIMessage[]>([]);
  const [ephemeralMessages, setEphemeralMessages] = useState<AIMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pendingNewMessages, setPendingNewMessages] = useState(0);
  const [draft, setDraft] = useState('');
  const [activeAgentId, setActiveAgentId] = useState<string>(agentId || 'auto');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [emergency, setEmergency] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteSearch, setInviteSearch] = useState('');
  const [inviting, setInviting] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [prepOpen, setPrepOpen] = useState(false);
  const [prepSpecialty, setPrepSpecialty] = useState('Neuropediatria');
  const [prepObs, setPrepObs] = useState('');
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfRangeMode, setPdfRangeMode] = useState<'all' | 'range'>('all');
  const [pdfStartIndex, setPdfStartIndex] = useState(1);
  const [pdfEndIndex, setPdfEndIndex] = useState(1);
  const [exportingPdf, setExportingPdf] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const innerListRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const tailFirstDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const olderCursorDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const initialScrollDoneRef = useRef(false);
  const isNearBottomRef = useRef(true);
  const prevTailLastIdRef = useRef<string | null>(null);

  const activeThreadIdRef = useRef(threadId);
  useEffect(() => {
    activeThreadIdRef.current = threadId;
  }, [threadId]);

  const messages = useMemo(
    () => mergeWithEphemeralMessages(mergeChronologicalMessages(olderMessages, liveTailMessages), ephemeralMessages),
    [olderMessages, liveTailMessages, ephemeralMessages],
  );

  useEffect(() => {
    setActiveAgentId(agentId || 'auto');
  }, [agentId, threadId]);

  useEffect(() => {
    setOlderMessages([]);
    setLiveTailMessages([]);
    setEphemeralMessages([]);
    setHasMoreOlder(false);
    setPendingNewMessages(0);
    tailFirstDocRef.current = null;
    olderCursorDocRef.current = null;
    initialScrollDoneRef.current = false;
    isNearBottomRef.current = true;
    prevTailLastIdRef.current = null;

    const q = query(
      collection(db, 'ai_conversations', threadId, 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(CHAT_PAGE_SIZE),
    );
    return onSnapshot(
      q,
      (snap) => {
        const nextTail = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AIMessage));
        tailFirstDocRef.current = snap.docs[0] ?? null;
        if (!olderCursorDocRef.current) {
          setHasMoreOlder(snap.docs.length >= CHAT_PAGE_SIZE);
        }
        const newLast = nextTail[nextTail.length - 1];
        const tailChanged = Boolean(newLast && newLast.id !== prevTailLastIdRef.current);
        prevTailLastIdRef.current = newLast?.id ?? null;

        setLiveTailMessages(nextTail);
        const tailIds = new Set(nextTail.map((item) => item.id));
        setEphemeralMessages((prev) => (prev.length === 0 ? prev : prev.filter((item) => !tailIds.has(item.id))));

        if (!initialScrollDoneRef.current) {
          requestAnimationFrame(() => {
            const el = scrollContainerRef.current;
            if (el) el.scrollTop = el.scrollHeight;
            initialScrollDoneRef.current = true;
            isNearBottomRef.current = true;
          });
        } else if (tailChanged) {
          if (isNearBottomRef.current || newLast?.role === 'user') {
            requestAnimationFrame(() => {
              const el = scrollContainerRef.current;
              if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
            });
            setPendingNewMessages(0);
          } else {
            setPendingNewMessages((prev) => prev + 1);
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `ai_conversations/${threadId}/messages`),
    );
  }, [threadId]);

  useEffect(() => {
    if (sending && isNearBottomRef.current) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [sending]);

  useEffect(() => {
    const inner = innerListRef.current;
    if (!inner || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const el = scrollContainerRef.current;
      if (el && isNearBottomRef.current && initialScrollDoneRef.current) {
        el.scrollTop = el.scrollHeight;
      }
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [threadId]);

  const loadOlderMessages = async () => {
    const cursor = olderCursorDocRef.current ?? tailFirstDocRef.current;
    if (!cursor || loadingOlder) return;
    const el = scrollContainerRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    const prevScrollTop = el?.scrollTop ?? 0;

    setLoadingOlder(true);
    try {
      const olderSnap = await getDocs(
        query(
          collection(db, 'ai_conversations', threadId, 'messages'),
          orderBy('createdAt', 'asc'),
          endBefore(cursor),
          limitToLast(CHAT_PAGE_SIZE),
        ),
      );
      if (olderSnap.empty) {
        setHasMoreOlder(false);
        return;
      }
      const fetched = olderSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AIMessage));
      olderCursorDocRef.current = olderSnap.docs[0] ?? null;
      setHasMoreOlder(olderSnap.docs.length >= CHAT_PAGE_SIZE);
      setOlderMessages((prev) => mergeChronologicalMessages(fetched, prev));
      requestAnimationFrame(() => {
        if (el) {
          el.scrollTop = prevScrollTop + (el.scrollHeight - prevScrollHeight);
        }
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível carregar mensagens anteriores.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleContainerScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 140;
    isNearBottomRef.current = near;
    if (near && pendingNewMessages > 0) {
      setPendingNewMessages(0);
    }
  };

  const scrollToLatest = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    isNearBottomRef.current = true;
    setPendingNewMessages(0);
  };

  const activeAgent = findSpecialistAgent(activeAgentId === 'auto' ? agentId || 'stella' : activeAgentId);

  const filteredMessages = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => m.content.toLowerCase().includes(q));
  }, [messages, searchTerm]);

  const invitableUsers = useMemo(() => {
    const q = inviteSearch.trim().toLowerCase();
    return directoryUsers.filter(
      (u) =>
        u.uid !== profile.uid
        && !blockedUids.has(u.uid)
        && (!q || u.displayName.toLowerCase().includes(q)),
    );
  }, [directoryUsers, profile.uid, blockedUids, inviteSearch]);

  const send = async (
    event?: React.FormEvent,
    customPrep?: { specialty: string; observations: string },
    voicePayload?: VoiceSendPayload,
  ) => {
    event?.preventDefault();
    const clean = customPrep
      ? `Organizar dúvidas para consulta com ${customPrep.specialty}: ${customPrep.observations.trim()}`
      : voicePayload
        ? voicePayload.transcript.trim()
        : draft.trim();
    const displayUserContent = voicePayload
      ? buildVoiceMessageBody(voicePayload.transcript, voicePayload.durationSec)
      : clean;

    if ((!displayUserContent && !voicePayload) || sending) return;

    setSending(true);
    setNotice('');
    setEmergency('');
    try {
      await appendAIMessage(threadId, {
        role: 'user',
        content: displayUserContent || '🎤 Mensagem de voz',
        attachmentUrl: voicePayload?.attachmentUrl,
        attachmentName: voicePayload?.attachmentName,
      });
      if (!customPrep && !voicePayload) setDraft('');

      if (voicePayload && !clean) {
        setNotice('Áudio enviado. Nenhuma fala audível foi transcrita para gerar resposta automática.');
        return;
      }

      const threadIdAtStart = threadId;
      const clientRequestId = createClientRequestId();
      const history = messages.slice(-16).map((m) => ({ role: m.role, content: m.content }));
      const response = customPrep
        ? await authFetch('/api/ai/prep-consultation', {
            method: 'POST',
            body: JSON.stringify({ ...customPrep, aiConversationId: threadIdAtStart, clientRequestId }),
          })
        : await authFetch('/api/ai/chat', {
            method: 'POST',
            body: JSON.stringify({
              message: clean,
              aiConversationId: threadIdAtStart,
              clientRequestId,
              history,
              taskKind: 'general',
              collaborative: true,
              agentId: activeAgentId || 'auto',
              activeAgentIds: activeAgentId && activeAgentId !== 'auto' ? [activeAgentId] : ['stella'],
              memorySummary: threadMemorySummary,
            }),
          });

      const data = await readApiResponse<{
        error?: string;
        fallbackUsed?: boolean;
        modelUsed?: string;
        emergencyGuidance?: string;
        citations?: RagCitationItem[];
        respondingAgent?: { id?: string; name?: string };
        agentTurns?: Array<{ agentId: string; agentName: string; specialty: string; content: string }>;
        updatedMemorySummary?: ConversationMemorySummary;
        summonEvents?: Array<{ agentName: string; status: string; reason: string; timestamp: string }>;
        persisted?: boolean;
        persistenceError?: string;
        persistedMessages?: ReturnedPersistedPrivateAIMessage[];
        answer: string;
      }>(response);

      if (!response.ok) {
        setNotice(data.error || 'O assistente está temporariamente indisponível.');
        return;
      }
      if (data.emergencyGuidance) setEmergency(data.emergencyGuidance);

      const overlayMessages = buildPrivateAIOverlayMessages({
        clientRequestId,
        answer: data.answer,
        modelUsed: data.modelUsed,
        fallbackUsed: data.fallbackUsed,
        respondingAgent: data.respondingAgent,
        agentTurns: data.agentTurns,
        citations: data.citations,
        persisted: data.persisted,
        persistenceError: data.persistenceError,
        persistedMessages: data.persistedMessages,
      });

      if (overlayMessages.length === 0) {
        setNotice('O assistente não retornou texto nesta tentativa. Tente enviar novamente.');
        return;
      }

      let clientSaved = false;
      let clientSaveError: string | undefined;
      let displayOverlay = overlayMessages;

      if (data.persisted !== true) {
        try {
          const savedOverlay = [];
          for (const msg of overlayMessages) {
            const savedId = await appendAIMessage(threadIdAtStart, {
              role: 'assistant',
              content: msg.content,
              modelUsed: msg.modelUsed,
              fallbackUsed: msg.fallbackUsed,
              citations: msg.citations,
              citationIds: msg.citationIds,
              messageId: msg.id,
            });
            savedOverlay.push({
              ...msg,
              id: savedId,
              ephemeral: undefined,
              persistenceError: undefined,
            });
          }
          displayOverlay = savedOverlay;
          clientSaved = savedOverlay.length > 0;
        } catch (saveErr) {
          clientSaveError = saveErr instanceof Error ? saveErr.message : data.persistenceError;
          console.warn('[WhatsAppAIThread] Falha ao salvar resposta da IA via sessão do usuário:', saveErr);
        }
      }

      if (activeThreadIdRef.current === threadIdAtStart) {
        setEphemeralMessages((prev) => mergeWithEphemeralMessages(prev, displayOverlay));
        requestAnimationFrame(() => {
          const el = scrollContainerRef.current;
          if (el && isNearBottomRef.current) {
            el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
          }
        });
      }

      if (data.updatedMemorySummary || data.summonEvents?.length) {
        const newLogEntries = (data.summonEvents ?? []).map(
          (ev) => `${ev.agentName} (${ev.status}): ${ev.reason}`,
        );
        try {
          await saveAIConversationMemory({
            convId: threadIdAtStart,
            memorySummary: data.updatedMemorySummary,
            existingSummonLog: threadSummonLog,
            newSummonEntries: newLogEntries,
          });
        } catch (memoryError) {
          console.warn('[WhatsAppAIThread] Resposta exibida, mas falha ao salvar memória:', memoryError);
        }
      }

      if (data.updatedMemorySummary?.autoSummonMuted && activeAgentId === 'auto') {
        setActiveAgentId(data.respondingAgent?.id || 'stella');
      }

      if (data.persisted !== true && !clientSaved) {
        setNotice(formatPersistenceWarning(clientSaveError || data.persistenceError));
      } else if (data.fallbackUsed) {
        setNotice(`Resposta entregue por um modelo alternativo (${data.modelUsed || 'fallback'}).`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível conectar ao assistente.');
    } finally {
      setSending(false);
    }
  };

  const voice = useVoiceComposer({
    onDictatedTranscript: (text) => {
      setDraft((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    },
    onVoiceMessageReady: async (payload) => {
      await send(undefined, undefined, payload);
    },
    onError: (msg) => setNotice(msg),
  });

  const handleInviteHuman = async (target: PublicProfile) => {
    setInviting(true);
    setNotice('');
    try {
      const seedAgent = activeAgentId && activeAgentId !== 'auto' ? activeAgentId : agentId || 'stella';
      const baseTitle = threadTitle || activeAgent?.name || 'Conversa de apoio';
      const newConvId = await promoteLegacyAIThreadToUnifiedConversation({
        myUid: profile.uid,
        myName: profile.displayName,
        title: `${baseTitle} · ${target.displayName}`.slice(0, 120),
        agentIds: [seedAgent],
        invitees: [{ uid: target.uid, displayName: target.displayName }],
        recentMessages: messages.map((m) => ({
          role: m.role,
          content: m.content,
          agentId: seedAgent,
        })),
      });
      setInviteOpen(false);
      onPromotedToUnified(newConvId);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível convidar participante.');
    } finally {
      setInviting(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#EFEAE2] dark:bg-[#0B141A] relative">
      <header className="h-[62px] shrink-0 px-3 sm:px-4 flex items-center gap-2.5 bg-[#F0F2F5] dark:bg-[#202C33] border-b border-[#DDE3E7] dark:border-[#34434B]">
        <button
          type="button"
          onClick={onBack}
          aria-label="Voltar para conversas"
          className="lg:hidden min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#54656D] dark:text-[#AEBAC1] hover:bg-black/5"
        >
          <ArrowLeft size={20} />
        </button>
        <AgentAvatar agentId={activeAgent?.id || 'stella'} size="md" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-[15px] text-[#111B21] dark:text-[#E9EDEF] truncate">
            {activeAgent ? activeAgent.name : threadTitle || 'Stella · Assistente de apoio'}
          </p>
          <p className="text-[12px] text-[#667781] dark:text-[#AEBAC1] truncate">
            {activeAgent ? activeAgent.specialty : 'Coordenação multidisciplinar'} · histórico privado
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setPdfRangeMode('all');
              setPdfStartIndex(1);
              setPdfEndIndex(Math.max(1, messages.length));
              setPdfModalOpen(true);
            }}
            aria-label="Exportar PDF"
            title="Exportar conversa em PDF"
            className="min-h-[40px] min-w-[40px] rounded-full text-[#54656D] dark:text-[#AEBAC1] hover:bg-black/5 flex items-center justify-center"
          >
            <FileDown size={18} />
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Pesquisar na conversa"
            title="Pesquisar na conversa"
            className="min-h-[40px] min-w-[40px] rounded-full text-[#54656D] dark:text-[#AEBAC1] hover:bg-black/5 flex items-center justify-center"
          >
            <Search size={18} />
          </button>
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            aria-label="Convidar pessoa para esta conversa"
            title="Convidar pessoa para esta conversa"
            className="min-h-[40px] px-2.5 rounded-full text-[#008069] dark:text-[#4DB69F] hover:bg-black/5 flex items-center gap-1.5 text-xs font-medium"
          >
            <UserPlus size={18} />
            <span className="hidden sm:inline">Convidar pessoa</span>
          </button>
          <button
            type="button"
            onClick={() => setDetailsOpen((v) => !v)}
            aria-label="Detalhes da conversa"
            title="Detalhes da conversa"
            className="min-h-[40px] min-w-[40px] rounded-full text-[#54656D] dark:text-[#AEBAC1] hover:bg-black/5 flex items-center justify-center"
          >
            <Info size={18} />
          </button>
        </div>
      </header>

      {searchOpen && (
        <div className="h-12 shrink-0 px-4 flex items-center gap-2 bg-white dark:bg-[#202C33] border-b border-[#DDE3E7] dark:border-[#34434B]">
          <Search size={16} className="text-[#667781]" />
          <input
            autoFocus
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Pesquisar nesta conversa"
            className="flex-1 min-w-0 text-sm bg-transparent outline-none text-[#111B21] dark:text-[#E9EDEF]"
          />
          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              setSearchOpen(false);
            }}
            aria-label="Fechar pesquisa"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#667781]"
          >
            <X size={18} />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 relative flex flex-col">
        <div
          ref={scrollContainerRef}
          onScroll={handleContainerScroll}
          className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4"
          style={{
            backgroundImage: 'radial-gradient(rgba(80,70,55,.055) .7px, transparent .7px)',
            backgroundSize: '18px 18px',
          }}
        >
          <div ref={innerListRef} className="space-y-2.5">
            {hasMoreOlder && (
              <div className="flex justify-center pb-1">
                <button
                  type="button"
                  onClick={() => void loadOlderMessages()}
                  disabled={loadingOlder}
                  className="min-h-[36px] px-4 rounded-full bg-white/95 dark:bg-[#202C33] border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium text-[#008069] dark:text-[#4DB69F] shadow-xs hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942] disabled:opacity-50"
                >
                  {loadingOlder ? 'Carregando mensagens anteriores...' : 'Carregar mensagens anteriores'}
                </button>
              </div>
            )}
            {!messages.length && (
          <div className="max-w-lg mx-auto mt-6 space-y-3">
            <div className="px-5 py-4 rounded-xl bg-[#FFF7D6] dark:bg-[#182229] text-center shadow-xs">
              <p className="text-[13px] leading-5 text-[#54656D] dark:text-[#C5CDD2]">
                {activeAgent
                  ? `Conversa com ${activeAgent.name} (${activeAgent.specialty}). Você pode chamar outros especialistas mencionando @Nome ou pelo seletor abaixo, e também convidar outra pessoa da comunidade.`
                  : 'Esta conversa é privada até você convidar alguém. Envie sua dúvida abaixo.'}
              </p>
            </div>
            {activeAgent?.suggestedPrompts?.length ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeAgent.suggestedPrompts.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setDraft(sp)}
                    className="p-3 text-left rounded-xl bg-white dark:bg-[#202C33] border border-[#DDE3E7] dark:border-[#34434B] text-xs text-[#111B21] dark:text-[#E9EDEF] hover:border-[#00A884] transition-colors"
                  >
                    {sp}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}

        {filteredMessages.map((message) => {
          const isUser = message.role === 'user';
          const headerInfo = extractAgentHeader(message.modelUsed, activeAgent?.name);
          const firstName = headerInfo.name.split(' · ')[0]?.trim();
          const msgAgent = findSpecialistAgentByName(firstName) ?? activeAgent;
          return (
            <div key={message.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`group max-w-[88%] sm:max-w-[70%] rounded-xl px-3 py-2 shadow-[0_1px_1px_rgba(0,0,0,.12)] ${
                  isUser
                    ? 'bg-[#D9FDD3] dark:bg-[#005C4B] text-[#111B21] dark:text-[#E9EDEF] rounded-tr-xs'
                    : 'bg-white dark:bg-[#202C33] text-[#111B21] dark:text-[#E9EDEF] rounded-tl-xs'
                }`}
              >
                {!isUser && (
                  <div className="flex items-center justify-between gap-3 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <AgentAvatar agentId={msgAgent?.id || 'stella'} size="xs" />
                      <p className="text-[11px] font-semibold text-[#008069] dark:text-[#53BDEB] truncate">
                        {headerInfo.name}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <SpeakMessageButton text={message.content} />
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(message.content).then(
                            () => setNotice('Mensagem copiada.'),
                            () => undefined,
                          );
                        }}
                        aria-label="Copiar mensagem"
                        className="opacity-70 hover:opacity-100 text-[#667781] dark:text-[#AEBAC1]"
                      >
                        <Copy size={13} />
                      </button>
                    </div>
                  </div>
                )}
                <AssistantMessageContent content={message.content} />
                {message.attachmentUrl && (
                  <ProtectedAttachment
                    url={message.attachmentUrl}
                    name={message.attachmentName}
                    alt={message.attachmentName || 'Mensagem de voz'}
                    compact
                  />
                )}
                <div className="flex justify-end items-center gap-1.5 mt-1">
                  {message.ephemeral && (
                    <span
                      title={message.persistenceError || 'Resposta não salva no histórico permanente'}
                      className="text-[10px] font-medium text-amber-700 dark:text-amber-300"
                    >
                      Não salvo no histórico ·
                    </span>
                  )}
                  {message.fallbackUsed && <span className="text-[10px] text-[#667781] dark:text-[#AEBAC1]">alternativo ·</span>}
                  <span className="text-[10px] text-[#667781] dark:text-[#AEBAC1] tabular-nums">
                    {timestamp(message.createdAt)}
                  </span>
                </div>
                {message.citations?.length ? (
                  <details className="mt-1.5 pt-1 border-t border-black/10 dark:border-white/10 text-[11px] text-[#54656D] dark:text-[#B4C0C6]">
                    <summary className="cursor-pointer font-medium">Fontes consultadas ({message.citations.length})</summary>
                    <div className="pt-1 space-y-1">
                      {message.citations.map((citation, index) => {
                        const explicitId = message.citationIds?.[index];
                        const matchedCatalog =
                          (explicitId ? INITIAL_EDITORIAL_CATALOG.find((c) => c.id === explicitId) : undefined) ??
                          INITIAL_EDITORIAL_CATALOG.find((c) =>
                            citation.toLowerCase().includes(c.title.toLowerCase()),
                          );
                        const targetId = explicitId || matchedCatalog?.id;
                        return targetId && onOpenContent ? (
                          <button
                            key={index}
                            type="button"
                            onClick={() => onOpenContent(targetId)}
                            className="block text-left text-[#008069] dark:text-[#4DB69F] hover:underline"
                          >
                            · {citation} (abrir na Biblioteca)
                          </button>
                        ) : (
                          <p key={index}>· {citation}</p>
                        );
                      })}
                    </div>
                  </details>
                ) : null}
              </div>
            </div>
          );
        })}

            {sending && (
              <div className="flex justify-start">
                <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#202C33] text-[12px] text-[#667781] dark:text-[#AEBAC1] shadow-xs">
                  Consultando biblioteca e preparando resposta…
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>
        </div>
        {pendingNewMessages > 0 && (
          <button
            type="button"
            onClick={scrollToLatest}
            className="absolute bottom-3 right-4 z-10 min-h-[36px] px-3.5 rounded-full bg-[#008069] hover:bg-[#006B58] text-white text-xs font-semibold shadow-lg inline-flex items-center gap-1.5"
          >
            <ArrowDown size={14} />
            <span>Novas mensagens ({pendingNewMessages})</span>
          </button>
        )}
      </div>

      {emergency && (
        <div className="px-4 py-2 bg-[#FCE8E6] text-[#8A1C13] text-xs">{emergency}</div>
      )}
      {notice && (
        <div className="px-4 py-2 bg-[#FFF4CE] dark:bg-amber-950/50 text-[#6B5100] dark:text-amber-200 text-xs flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="underline shrink-0">Fechar</button>
        </div>
      )}

      <form
        onSubmit={(e) => void send(e)}
        className="shrink-0 px-3 sm:px-5 py-2.5 bg-[#F0F2F5] dark:bg-[#202C33] border-t border-[#DDE3E7] dark:border-[#34434B] space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-[#54656D] dark:text-[#AEBAC1]">
            <Sparkles size={14} className="text-[#008069] dark:text-[#4DB69F] shrink-0" />
            <span className="whitespace-nowrap">Chamar agente:</span>
            <select
              value={activeAgentId}
              onChange={(e) => setActiveAgentId(e.target.value)}
              disabled={sending}
              className="h-8 max-w-[230px] px-2 rounded-lg bg-white dark:bg-[#2A3942] border border-[#DDE3E7] dark:border-[#34434B] text-xs text-[#111B21] dark:text-[#E9EDEF]"
            >
              <option value="auto">Automático · Equipe multidisciplinar</option>
              {SPECIALIST_AGENT_CATALOG.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} — {item.specialty}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={voice.toggleDictation}
              disabled={sending || (voice.mode !== 'idle' && voice.mode !== 'dictating')}
              aria-label={voice.mode === 'dictating' ? 'Concluir ditado por voz' : 'Ditar consulta por voz'}
              title="Falar para escrever sua dúvida no campo de texto"
              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                voice.mode === 'dictating'
                  ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-700 dark:text-red-200'
                  : 'bg-white dark:bg-[#2A3942] border-[#DDE3E7] dark:border-[#34434B] text-[#111B21] dark:text-[#E9EDEF]'
              }`}
            >
              <AudioLines size={14} className={voice.mode === 'dictating' ? 'text-red-600' : 'text-[#008069] dark:text-[#4DB69F]'} />
              <span className="hidden sm:inline">{voice.mode === 'dictating' ? 'Parar ditado' : 'Falar consulta'}</span>
              <span className="sm:hidden">{voice.mode === 'dictating' ? 'Parar' : 'Falar'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPrepOpen(true)}
              className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#2A3942] border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium text-[#111B21] dark:text-[#E9EDEF] inline-flex items-center gap-1.5"
            >
              <ClipboardList size={14} className="text-[#008069] dark:text-[#4DB69F]" />
              <span>Preparar consulta</span>
            </button>
          </div>
        </div>

        <VoiceRecorderBar
          mode={voice.mode}
          durationSec={voice.durationSec}
          livePreview={voice.livePreview}
          onCancel={voice.cancelVoice}
          onTranscribeToDraft={voice.stopAndTranscribeToDraft}
          onSendVoice={voice.stopAndSendVoice}
        />

        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            placeholder="Digite ou grave uma mensagem por voz (use @Nome)..."
            className="flex-1 min-w-0 resize-none max-h-28 min-h-[44px] px-4 py-2.5 rounded-2xl bg-white dark:bg-[#2A3942] text-[14px] text-[#111B21] dark:text-[#E9EDEF] outline-none placeholder:text-[#667781] dark:placeholder:text-[#8696A0]"
          />
          {draft.trim() ? (
            <button
              type="submit"
              disabled={sending || voice.mode !== 'idle'}
              aria-label="Enviar mensagem"
              className="w-11 h-11 shrink-0 rounded-full bg-[#00A884] hover:bg-[#008F72] disabled:opacity-40 text-white flex items-center justify-center transition-colors"
            >
              <Send size={18} />
            </button>
          ) : (
            <button
              type="button"
              onClick={voice.startVoiceRecording}
              disabled={sending || voice.mode !== 'idle'}
              aria-label="Gravar mensagem de voz"
              title="Gravar áudio e consultar por voz"
              className="w-11 h-11 shrink-0 rounded-full bg-[#00A884] hover:bg-[#008F72] disabled:opacity-40 text-white flex items-center justify-center transition-colors"
            >
              <Mic size={19} />
            </button>
          )}
        </div>
      </form>

      {detailsOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex justify-end" onClick={() => setDetailsOpen(false)}>
          <div
            className="w-full max-w-xs bg-white dark:bg-[#202C33] h-full p-5 space-y-4 overflow-y-auto shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#111B21] dark:text-[#E9EDEF]">Detalhes da conversa</h3>
              <button type="button" onClick={() => setDetailsOpen(false)} aria-label="Fechar detalhes">
                <X size={18} />
              </button>
            </div>
            <div className="flex items-center gap-2.5">
              <AgentAvatar agentId={activeAgent?.id || 'stella'} size="md" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#111B21] dark:text-[#E9EDEF] truncate">
                  {activeAgent?.name || 'Stella'}
                </p>
                <p className="text-xs text-[#667781] dark:text-[#AEBAC1] truncate">
                  {activeAgent?.specialty || 'Orientação geral'}
                </p>
              </div>
            </div>
            <p className="text-xs text-[#54656D] dark:text-[#AEBAC1] leading-relaxed">
              {activeAgent?.description || 'Atendimento educativo com apoio dos agentes especialistas e Biblioteca Confiável.'}
            </p>
            {threadMemorySummary?.mainGoal && (
              <div className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#111B21] border border-[#DDE3E7] dark:border-[#34434B] text-xs space-y-2">
                <p className="font-semibold text-[#111B21] dark:text-[#E9EDEF]">Contexto e continuidade</p>
                <p className="text-[#54656D] dark:text-[#AEBAC1]">
                  <strong>Foco:</strong> {threadMemorySummary.mainGoal}
                </p>
                {threadMemorySummary.nextSteps?.length ? (
                  <div>
                    <p className="font-medium text-[#008069] dark:text-[#4DB69F]">Próximos passos:</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-[#54656D] dark:text-[#AEBAC1]">
                      {threadMemorySummary.nextSteps.slice(-3).map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
            <div className="space-y-2 pt-2 border-t border-[#DDE3E7] dark:border-[#34434B]">
              <button
                type="button"
                onClick={() => {
                  setDetailsOpen(false);
                  setPdfRangeMode('all');
                  setPdfStartIndex(1);
                  setPdfEndIndex(Math.max(1, messages.length));
                  setPdfModalOpen(true);
                }}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium flex items-center gap-2 hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942]"
              >
                <FileDown size={16} className="text-[#008069] dark:text-[#4DB69F]" />
                <span>Exportar conversa em PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetailsOpen(false);
                  setInviteOpen(true);
                }}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium flex items-center gap-2 hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942]"
              >
                <UserPlus size={16} className="text-[#008069] dark:text-[#4DB69F]" />
                <span>Convidar pessoa para esta conversa</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium flex items-center gap-2 hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942]"
              >
                <BookOpen size={16} className="text-[#008069] dark:text-[#4DB69F]" />
                <span>Abrir Biblioteca Confiável</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteAIConversation(threadId);
                  setDetailsOpen(false);
                  onDeletedThread();
                }}
                className="w-full min-h-[44px] px-3 rounded-xl border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs font-medium flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <Trash2 size={16} />
                <span>Excluir este histórico privado</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {inviteOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setInviteOpen(false)}>
          <div
            className="w-full sm:max-w-md bg-white dark:bg-[#202C33] rounded-t-2xl sm:rounded-2xl p-5 space-y-3 shadow-xl max-h-[85dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#111B21] dark:text-[#E9EDEF]">Convidar pessoa para a conversa</h3>
                <p className="text-xs text-[#667781] dark:text-[#AEBAC1]">
                  Transforma este atendimento em uma sala compartilhada com o histórico recente preservado.
                </p>
              </div>
              <button type="button" onClick={() => setInviteOpen(false)} aria-label="Fechar">
                <X size={20} />
              </button>
            </div>
            <input
              autoFocus
              value={inviteSearch}
              onChange={(e) => setInviteSearch(e.target.value)}
              placeholder="Buscar membro verificado..."
              className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#2A3942] text-sm outline-none"
            />
            <div className="flex-1 overflow-y-auto divide-y divide-[#EFF3F1] dark:divide-[#2F3D45]">
              {invitableUsers.length === 0 ? (
                <p className="py-4 text-xs text-center text-[#667781] dark:text-[#AEBAC1]">
                  Nenhum membro disponível encontrado.
                </p>
              ) : (
                invitableUsers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    disabled={inviting}
                    onClick={() => void handleInviteHuman(u)}
                    className="w-full min-h-[48px] px-3 py-2 text-left flex items-center justify-between hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942]"
                  >
                    <span className="text-sm font-medium text-[#111B21] dark:text-[#E9EDEF] truncate">{u.displayName}</span>
                    <span className="text-xs font-semibold text-[#008069] dark:text-[#4DB69F] shrink-0">Convidar</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {prepOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" onClick={() => setPrepOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPrepOpen(false);
              void send(undefined, { specialty: prepSpecialty, observations: prepObs });
              setPrepObs('');
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#202C33] rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-semibold text-[#111B21] dark:text-[#E9EDEF]">Organizar dúvidas para consulta</h3>
            <select
              value={prepSpecialty}
              onChange={(e) => setPrepSpecialty(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#2A3942] text-sm"
            >
              <option value="Neuropediatria">Neuropediatria</option>
              <option value="Pediatria">Pediatria</option>
              <option value="Fonoaudiologia">Fonoaudiologia</option>
              <option value="Terapia Ocupacional">Terapia Ocupacional</option>
              <option value="Psicologia">Psicologia</option>
              <option value="Reunião Escolar / PEI">Reunião Escolar / PEI</option>
            </select>
            <textarea
              required
              rows={4}
              value={prepObs}
              onChange={(e) => setPrepObs(e.target.value)}
              placeholder="Descreva observações do dia a dia sem citar nomes ou dados identificáveis..."
              className="w-full p-3 rounded-xl bg-[#F0F2F5] dark:bg-[#2A3942] text-sm outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPrepOpen(false)} className="min-h-[40px] px-4 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-sm">
                Cancelar
              </button>
              <button type="submit" className="min-h-[40px] px-4 rounded-xl bg-[#00A884] text-white text-sm font-medium">
                Gerar roteiro
              </button>
            </div>
          </form>
        </div>
      )}
      {pdfModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" onClick={() => setPdfModalOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Exportar conversa em PDF"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#202C33] rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#111B21] dark:text-[#E9EDEF]">Exportar conversa em PDF</h3>
              <button type="button" onClick={() => setPdfModalOpen(false)} aria-label="Fechar">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[#667781] dark:text-[#AEBAC1]">
              Inclui identificação dos participantes e agentes, datas, horários, anexos e referências citadas.
            </p>
            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="ai-pdf-range"
                  checked={pdfRangeMode === 'all'}
                  onChange={() => setPdfRangeMode('all')}
                />
                <span>Conversa inteira ({messages.length} mensagens)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="ai-pdf-range"
                  checked={pdfRangeMode === 'range'}
                  onChange={() => setPdfRangeMode('range')}
                />
                <span>Intervalo de mensagens</span>
              </label>
            </div>
            {pdfRangeMode === 'range' && (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="block text-[#667781] dark:text-[#AEBAC1]">Da mensagem nº</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, messages.length)}
                    value={pdfStartIndex}
                    onChange={(e) => setPdfStartIndex(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#2A3942]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[#667781] dark:text-[#AEBAC1]">Até a mensagem nº</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, messages.length)}
                    value={pdfEndIndex}
                    onChange={(e) => setPdfEndIndex(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#2A3942]"
                  />
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={exportingPdf || messages.length === 0}
                onClick={async () => {
                  setExportingPdf(true);
                  try {
                    const startIdx = pdfRangeMode === 'range' ? Math.max(0, pdfStartIndex - 1) : 0;
                    const endIdx = pdfRangeMode === 'range' ? Math.min(messages.length - 1, Math.max(startIdx, pdfEndIndex - 1)) : messages.length - 1;
                    const pdfMessages: PdfConversationMessage[] = await Promise.all(
                      messages.map(async (m, idx) => {
                        const isSelected = idx >= startIdx && idx <= endIdx;
                        const headerInfo = extractAgentHeader(m.modelUsed, activeAgent?.name);
                        const imageDataUrl =
                          isSelected && m.attachmentUrl && isImageAttachment(m.attachmentUrl, m.attachmentName)
                            ? await loadImageAsDataUrl(m.attachmentUrl, authFetch)
                            : null;
                        return {
                          id: m.id,
                          senderName: m.role === 'user' ? profile.displayName : headerInfo.name,
                          isAgent: m.role === 'assistant',
                          agentLabel: m.role === 'assistant' ? headerInfo.name : undefined,
                          timestampLabel: timestamp(m.createdAt),
                          body: m.content,
                          citations: m.citations,
                          attachmentUrl: m.attachmentUrl,
                          attachmentName: m.attachmentName,
                          imageDataUrl,
                        };
                      }),
                    );
                    exportConversationToPdf({
                      conversationTitle: threadTitle || activeAgent?.name || 'Conversa Stella',
                      participants: [profile.displayName, activeAgent?.name || 'Stella'],
                      messages: pdfMessages,
                      range: pdfRangeMode === 'range' ? { startIndex: startIdx, endIndex: endIdx } : undefined,
                    });
                    setPdfModalOpen(false);
                    setNotice('PDF da conversa gerado e baixado.');
                  } finally {
                    setExportingPdf(false);
                  }
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#00A884] text-white text-sm font-medium disabled:opacity-50"
              >
                {exportingPdf ? 'Gerando PDF...' : 'Baixar PDF'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
