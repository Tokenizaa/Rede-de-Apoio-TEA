import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  BookOpen,
  Bot,
  CheckCircle2,
  Copy,
  ClipboardList,
  Flag,
  Inbox,
  Info,
  MessageSquare,
  Paperclip,
  Plus,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Smile,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  buildSpecialistThreadTitle,
  findSpecialistAgent,
  inferSpecialistIdFromTitle,
  SPECIALIST_AGENT_CATALOG,
} from '../constants/agents';
import { authFetch, db, handleFirestoreError, OperationType, readApiResponse } from '../lib/firebase';
import {
  buildChatWorkspaceOverlayMessages,
  createClientRequestId,
  formatPersistenceWarning,
  mergeWithEphemeralMessages,
  type ReturnedPersistedAgentMessage,
} from '../utils/agentReplyOverlay';
import {
  blockUser,
  createAIConversation,
  createOrOpenDirectConversation,
  createOrOpenGroupConversation,
  createReport,
  deleteAIConversation,
  sendChatMessage,
} from '../services/firestoreService';
import type {
  ActiveTab,
  AIConversation,
  ChatMessage,
  Conversation,
  PublicProfile,
  SupportGroup,
} from '../types/domain';
import { startLegacyAIConversationFlow } from '../utils/chatSelection';
import { AIAssistantView } from './AIAssistantView';
import { ProtectedAttachment } from './ProtectedAttachment';

export type InboxFilter = 'all' | 'ai' | 'direct' | 'group';

// Unified conversation type as specified in requirements
type ActiveConversation =
  | { type: 'human'; id: string }
  | { type: 'group'; id: string }
  | { type: 'ai'; id: string; agentId?: string }
  | null;

interface RealtimeChatProps {
  profile: PublicProfile;
  onNavigate: (tab: ActiveTab) => void;
  conversations: Conversation[];
  groups: SupportGroup[];
  directoryUsers: PublicProfile[];
  directoryUsersError: string | null;
  blockedUids: Set<string>;
  syncActive: boolean;
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
}

function toMillis(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'string' || typeof ts === 'number') {
    const parsed = new Date(ts).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function formatShortTime(ts: unknown): string {
  const ms = toMillis(ts);
  if (!ms) return '';
  const date = new Date(ms);
  const now = new Date();
  const isSameDay =
    date.getDate() === now.getDate()
    && date.getMonth() === now.getMonth()
    && date.getFullYear() === now.getFullYear();
  if (isSameDay) {
    return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

export const RealtimeChat: React.FC<RealtimeChatProps> = ({
  profile,
  onNavigate,
  conversations,
  groups,
  directoryUsers,
  directoryUsersError,
  blockedUids,
  syncActive,
  activeConversationId,
  onSelectConversation,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [ephemeralMessages, setEphemeralMessages] = useState<ChatMessage[]>([]);
  const activeHumanConvIdRef = useRef<string | null>(null);
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const [confirmDeleteMessageId, setConfirmDeleteMessageId] = useState<string | null>(null);
  const [aiThreads, setAiThreads] = useState<AIConversation[]>([]);

  // Unified conversation state - single source of truth
  const [activeConversation, setActiveConversation] = useState<ActiveConversation>(() => {
    if (activeConversationId) {
      const conv = conversations.find((c) => c.id === activeConversationId);
      if (conv) {
        return { type: conv.type === 'group' ? 'group' : 'human', id: conv.id };
      }
    }
    return null;
  });

  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('all');
  const [conversationSearch, setConversationSearch] = useState('');
  const [historySearch, setHistorySearch] = useState('');

  const [draft, setDraft] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [callingAgent, setCallingAgent] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const [showNewModal, setShowNewModal] = useState(false);
  const [newModalSearch, setNewModalSearch] = useState('');
  const [newModalError, setNewModalError] = useState<string | null>(null);
  const [creatingChat, setCreatingChat] = useState(false);

  const [showDetailsDrawer, setShowDetailsDrawer] = useState(false);
  const [prepTrigger, setPrepTrigger] = useState(0);

  const [showReportModal, setShowReportModal] = useState(false);
  const [reportText, setReportText] = useState('');

  const prevExternalIdRef = useRef<string | null>(activeConversationId);
  const pendingLocalSelectionRef = useRef<string | null | undefined>(undefined);

  const selectLocalConversation = (next: ActiveConversation) => {
    const parentId = next && next.type !== 'ai' ? next.id : null;
    pendingLocalSelectionRef.current = parentId;
    prevExternalIdRef.current = parentId;
    onSelectConversation(parentId);
    setActiveConversation(next);
  };

  // Sync with external activeConversationId (e.g., from SupportGroups)
  useEffect(() => {
    if (pendingLocalSelectionRef.current !== undefined) {
      if (activeConversationId === pendingLocalSelectionRef.current) {
        prevExternalIdRef.current = activeConversationId;
        pendingLocalSelectionRef.current = undefined;
      }
      return;
    }

    if (activeConversationId) {
      if (activeConversationId !== prevExternalIdRef.current) {
        const conv = conversations.find((c) => c.id === activeConversationId);
        if (conv) {
          prevExternalIdRef.current = activeConversationId;
          setActiveConversation({ type: conv.type === 'group' ? 'group' : 'human', id: conv.id });
        }
      }
    } else if (
      prevExternalIdRef.current
      && (activeConversation?.type === 'human' || activeConversation?.type === 'group')
    ) {
      prevExternalIdRef.current = null;
      setActiveConversation(null);
    } else {
      prevExternalIdRef.current = null;
    }
  }, [activeConversationId, conversations, activeConversation]);

  const activeHumanConversation = useMemo(
    () => {
      if (activeConversation?.type !== 'human' && activeConversation?.type !== 'group') return null;
      return conversations.find((c) => c.id === activeConversation.id) ?? null;
    },
    [conversations, activeConversation],
  );

  const activeAIThread = useMemo(
    () => {
      if (activeConversation?.type !== 'ai') return null;
      return aiThreads.find((t) => t.id === activeConversation.id) ?? null;
    },
    [aiThreads, activeConversation],
  );

  const activeAIProfile = useMemo(
    () => {
      if (activeConversation?.type !== 'ai') return null;
      return (
        findSpecialistAgent(activeConversation.agentId ?? '')
        ?? findSpecialistAgent(inferSpecialistIdFromTitle(activeAIThread?.title))
      );
    },
    [activeConversation, activeAIThread?.title],
  );

  const availableDirectUsers = useMemo(
    () => directoryUsers.filter((u) => u.uid !== profile.uid && !blockedUids.has(u.uid)),
    [directoryUsers, profile.uid, blockedUids],
  );

  const activeDirectPartner = useMemo(() => {
    if (!activeHumanConversation || activeHumanConversation.type !== 'direct') return null;
    const otherUid = activeHumanConversation.participantUids.find((id) => id !== profile.uid);
    if (!otherUid) return null;
    return directoryUsers.find((u) => u.uid === otherUid) ?? null;
  }, [activeHumanConversation, directoryUsers, profile.uid]);

  const activeGroupMeta = useMemo(() => {
    if (!activeHumanConversation || activeHumanConversation.type !== 'group' || !activeHumanConversation.groupId) return null;
    return groups.find((g) => g.id === activeHumanConversation.groupId) ?? null;
  }, [activeHumanConversation, groups]);

  // Real-time listener for user's AI & specialist threads
  useEffect(() => {
    setAiThreads([]);
    const aiQuery = query(
      collection(db, 'ai_conversations'),
      where('ownerUid', '==', profile.uid),
      limit(40),
    );
    return onSnapshot(
      aiQuery,
      (snap) => {
        setAiThreads(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<AIConversation, 'id'>) }))
            .filter((t) => t.ownerUid === profile.uid)
            .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt)),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'ai_conversations'),
    );
  }, [profile.uid]);

  // Real-time listener for active human DM or group conversation messages
  useEffect(() => {
    activeHumanConvIdRef.current = activeHumanConversation?.id ?? null;
    setEphemeralMessages([]);
    if (!activeHumanConversation) {
      setMessages([]);
      return;
    }

    const msgQuery = query(
      collection(db, 'conversations', activeHumanConversation.id, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(120),
    );

    const unsub = onSnapshot(
      msgQuery,
      (snap) => {
        const nextMessages = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        setMessages(nextMessages);
        const ids = new Set(nextMessages.map((item) => item.id));
        setEphemeralMessages((prev) => (prev.length === 0 ? prev : prev.filter((item) => !ids.has(item.id))));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `conversations/${activeHumanConversation.id}/messages`),
    );

    updateDoc(doc(db, 'conversations', activeHumanConversation.id, 'members', profile.uid), {
      unreadCount: 0,
    }).catch(() => undefined);

    return unsub;
  }, [activeHumanConversation, profile.uid]);

  // Keep the latest messages visible without pulling users away when they are reading history.
  useEffect(() => {
    const container = messageListRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceFromBottom < 220) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, ephemeralMessages.length]);

  const handleDeleteMessage = async (messageId: string) => {
    if (!activeHumanConversation) return;
    try {
      await deleteDoc(doc(db, 'conversations', activeHumanConversation.id, 'messages', messageId));
      setConfirmDeleteMessageId(null);
      setStatusFeedback('Mensagem excluída.');
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Não foi possível excluir a mensagem.');
    }
  };

  // Unified list combining human DMs, support groups, general AI, and 11 specialist threads
  const unifiedInboxItems = useMemo(() => {
    const humanItems = conversations.map((conversation) => ({
      kind: 'conversation' as const,
      id: conversation.id,
      sortMs: toMillis(conversation.lastMessageAt) || toMillis(conversation.createdAt),
      item: conversation,
    }));

    const aiItems = aiThreads.map((thread) => ({
      kind: 'ai' as const,
      id: `ai:${thread.id}`,
      sortMs: toMillis(thread.updatedAt) || toMillis(thread.createdAt),
      item: thread,
    }));

    const combined = [...humanItems, ...aiItems].sort((a, b) => b.sortMs - a.sortMs);
    const term = conversationSearch.trim().toLowerCase();

    return combined.filter((entry) => {
      if (inboxFilter === 'ai' && entry.kind !== 'ai') return false;
      if (inboxFilter === 'direct' && (entry.kind !== 'conversation' || entry.item.type !== 'direct')) return false;
      if (inboxFilter === 'group' && (entry.kind !== 'conversation' || entry.item.type !== 'group')) return false;

      if (!term) return true;
      if (entry.kind === 'ai') {
        return entry.item.title.toLowerCase().includes(term);
      }
      return (
        entry.item.title.toLowerCase().includes(term)
        || entry.item.lastMessagePreview.toLowerCase().includes(term)
      );
    });
  }, [conversations, aiThreads, conversationSearch, inboxFilter]);

  const counts = useMemo(() => {
    const direct = conversations.filter((c) => c.type === 'direct').length;
    const group = conversations.filter((c) => c.type === 'group').length;
    const ai = aiThreads.length;
    return { all: direct + group + ai, ai, direct, group };
  }, [conversations, aiThreads]);

  const filteredMessages = useMemo(() => {
    const combined = mergeWithEphemeralMessages(messages, ephemeralMessages);
    const q = historySearch.trim().toLowerCase();
    return combined.filter((m) => {
      if (blockedUids.has(m.senderUid)) return false;
      if (!q) return true;
      return m.body.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q);
    });
  }, [messages, ephemeralMessages, blockedUids, historySearch]);

  const modalFilteredUsers = useMemo(() => {
    const q = newModalSearch.trim().toLowerCase();
    if (!q) return availableDirectUsers;
    return availableDirectUsers.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q)
        || (u.city && u.city.toLowerCase().includes(q)),
    );
  }, [availableDirectUsers, newModalSearch]);

  const modalFilteredGroups = useMemo(() => {
    const q = newModalSearch.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(q)
        || g.category.toLowerCase().includes(q)
        || g.description.toLowerCase().includes(q),
    );
  }, [groups, newModalSearch]);

  const openAIThread = (thread: AIConversation) => {
    const inferredAgent = inferSpecialistIdFromTitle(thread.title);
    selectLocalConversation({ type: 'ai', id: thread.id, agentId: inferredAgent });
    setSelectedAgentId(inferredAgent);
    setShowNewModal(false);
    setNewModalError(null);
  };

  const handleStartAIConversation = async (agentId = '') => {
    setNewModalError(null);
    setCreatingChat(true);
    try {
      const result = await startLegacyAIConversationFlow({
        agentId,
        ownerUid: profile.uid,
        createAIConversation,
      });
      selectLocalConversation(result.nextActive);
      setSelectedAgentId(result.canonicalAgentId);
      setShowNewModal(false);
    } catch (error) {
      setNewModalError(
        error instanceof Error
          ? `Não foi possível iniciar a conversa com IA: ${error.message}`
          : 'Não foi possível iniciar a conversa com IA.',
      );
    } finally {
      setCreatingChat(false);
    }
  };

  const handleStartDirect = async (target: PublicProfile) => {
    setNewModalError(null);
    setCreatingChat(true);
    try {
      const convId = await createOrOpenDirectConversation({
        myUid: profile.uid,
        myName: profile.displayName,
        otherUid: target.uid,
        otherName: target.displayName,
      });
      selectLocalConversation({ type: 'human', id: convId });
      setShowNewModal(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setNewModalError(
        message.includes('permission-denied') || message.includes('Missing or insufficient permissions')
          ? 'Permissão insuficiente no Firestore para abrir conversa privada. Verifique as regras e tente novamente.'
          : `Não foi possível abrir a conversa: ${message}`,
      );
    } finally {
      setCreatingChat(false);
    }
  };

  const handleOpenGroup = async (group: SupportGroup) => {
    setNewModalError(null);
    setCreatingChat(true);
    try {
      const conversationId = await createOrOpenGroupConversation({
        groupId: group.id,
        groupName: group.name,
        myUid: profile.uid,
        myName: profile.displayName,
      });
      selectLocalConversation({ type: 'group', id: conversationId });
      setShowNewModal(false);
      setStatusFeedback(null);
    } catch (error) {
      const msg = error instanceof Error
        ? error.message
        : 'Não foi possível entrar no chat deste grupo.';
      setNewModalError(msg);
      if (!showNewModal) {
        setStatusFeedback(msg);
      }
    } finally {
      setCreatingChat(false);
    }
  };

  const handleAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    const base64Data = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const res = await authFetch('/api/uploads', {
      method: 'POST',
      body: JSON.stringify({
        base64Data,
        mimeType: file.type,
        fileName: file.name,
      }),
    });
    const data = await readApiResponse<{ url?: string; originalName?: string; error?: string }>(res);
    if (res.ok) {
      setAttachmentUrl(data.url);
      setAttachmentName(data.originalName);
    } else {
      setStatusFeedback(data.error || 'Erro ao enviar anexo.');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeHumanConversation || (!draft.trim() && !attachmentUrl)) return;
    const bodyText = draft.trim() || `Anexo: ${attachmentName}`;

    const screenRes = await authFetch('/api/moderation/screen', {
      method: 'POST',
      body: JSON.stringify({ text: bodyText }),
    });
    let screen: { allowed?: boolean; reasons?: string[]; emergencyGuidance?: string };
    try {
      screen = await readApiResponse(screenRes);
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Não foi possível verificar a mensagem no servidor.');
      return;
    }
    if (!screenRes.ok) {
      setStatusFeedback('Não foi possível verificar a mensagem. Tente novamente.');
      return;
    }
    if (!screen.allowed) {
      setStatusFeedback(screen.reasons?.[0] || 'Mensagem bloqueada pelas regras da plataforma.');
      return;
    }

    const shouldCallAgent = activeHumanConversation?.type === 'group' && Boolean(selectedAgentId) && Boolean(draft.trim());
    await sendChatMessage({
      conversationId: activeHumanConversation?.id ?? '',
      senderUid: profile.uid,
      senderName: profile.displayName,
      body: bodyText,
      replyToId: replyTo?.id,
      replyToPreview: replyTo?.body,
      attachmentUrl: attachmentUrl || undefined,
      attachmentName: attachmentName || undefined,
    });

    setDraft('');
    setReplyTo(null);
    setAttachmentUrl('');
    setAttachmentName('');
    setStatusFeedback(screen.emergencyGuidance ?? null);

    if (shouldCallAgent && activeHumanConversation) {
      const convIdAtStart = activeHumanConversation.id;
      const clientRequestId = createClientRequestId();
      const historyPayload = mergeWithEphemeralMessages(messages, ephemeralMessages).slice(-16).map((m) => ({
        role: (m.agentId ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.agentId
          ? `${findSpecialistAgent(m.agentId)?.name || 'Agente'}: ${m.body}`
          : `${m.senderName}: ${m.body}`,
      }));

      setCallingAgent(true);
      try {
        const agentResponse = await authFetch('/api/ai/group-chat', {
          method: 'POST',
          body: JSON.stringify({
            message: bodyText,
            conversationId: convIdAtStart,
            clientRequestId,
            agentId: selectedAgentId,
            history: historyPayload,
            collaborative: true,
          }),
        });
        const data = await readApiResponse<{
          error?: string;
          answer?: string;
          citations?: Array<{ title?: string; sourceName?: string }>;
          respondingAgent?: { id?: string; name?: string };
          agentTurns?: Array<{ agentId: string; agentName: string; specialty: string; content: string }>;
          emergencyGuidance?: string;
          fallbackUsed?: boolean;
          persisted?: boolean;
          persistenceError?: string;
          persistedAgentMessages?: ReturnedPersistedAgentMessage[];
        }>(agentResponse);
        if (!agentResponse.ok) {
          setStatusFeedback(data.error || 'O agente não conseguiu responder agora. Sua mensagem já foi enviada ao grupo.');
          return;
        }

        const overlayMessages = buildChatWorkspaceOverlayMessages({
          clientRequestId,
          requestedAgentId: selectedAgentId,
          answer: data.answer,
          respondingAgent: data.respondingAgent,
          agentTurns: data.agentTurns,
          persisted: data.persisted,
          persistenceError: data.persistenceError,
          persistedAgentMessages: data.persistedAgentMessages,
        });

        if (overlayMessages.length === 0) {
          setStatusFeedback('O agente não retornou texto nesta tentativa. Tente novamente.');
          return;
        }

        let clientSaved = false;
        let clientSaveError: string | undefined;
        let displayOverlay = overlayMessages;

        if (data.persisted !== true) {
          try {
            const savedOverlay = [];
            for (const msg of overlayMessages) {
              const savedId = await sendChatMessage({
                conversationId: convIdAtStart,
                senderUid: profile.uid,
                senderName: profile.displayName,
                body: msg.body.slice(0, 8000),
                agentId: msg.agentId,
                messageId: msg.id,
                notifyParticipants: true,
              });
              savedOverlay.push({
                ...msg,
                id: savedId,
                senderUid: profile.uid,
                senderName: profile.displayName,
                ephemeral: undefined,
                persistenceError: undefined,
              });
            }
            displayOverlay = savedOverlay;
            clientSaved = savedOverlay.length > 0;
          } catch (saveErr) {
            clientSaveError = saveErr instanceof Error ? saveErr.message : data.persistenceError;
            console.warn('[RealtimeChat] Falha ao salvar resposta do agente via sessão do usuário:', saveErr);
          }
        }

        if (activeHumanConvIdRef.current === convIdAtStart) {
          setEphemeralMessages((prev) => mergeWithEphemeralMessages(prev, displayOverlay));
        }

        if (data.persisted !== true && !clientSaved) {
          setStatusFeedback(formatPersistenceWarning(clientSaveError || data.persistenceError));
        } else if (data.emergencyGuidance) {
          setStatusFeedback(data.emergencyGuidance);
        } else if (data.fallbackUsed) {
          setStatusFeedback('O agente respondeu usando o modelo de contingência.');
        }
      } catch (error) {
        setStatusFeedback(error instanceof Error
          ? `Sua mensagem foi enviada, mas o agente não respondeu: ${error.message}`
          : 'Sua mensagem foi enviada, mas o agente não respondeu.');
      } finally {
        setCallingAgent(false);
      }
    }
  };

  const handleBlockOther = async () => {
    if (!activeHumanConversation || activeHumanConversation.type !== 'direct') return;
    const otherUid = activeHumanConversation.participantUids.find((id) => id !== profile.uid);
    if (!otherUid) return;
    const otherUser = directoryUsers.find((u) => u.uid === otherUid);
    await blockUser(profile.uid, otherUid, otherUser?.displayName || 'Usuário');
    setStatusFeedback('Usuário bloqueado. Mensagens desse usuário não aparecerão para você.');
  };

  const handleReportConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeHumanConversation || reportText.trim().length < 3) return;
    await createReport({
      reporterUid: profile.uid,
      targetType: 'message',
      targetId: activeHumanConversation.id,
      reason: reportText,
    });
    setShowReportModal(false);
    setReportText('');
    setStatusFeedback('Conversa denunciada para revisão humana da moderação.');
  };

  const handleDeleteCurrentAIThread = async () => {
    if (!activeAIThread) return;
    const idToDelete = activeAIThread.id;
    await deleteAIConversation(idToDelete);
    selectLocalConversation(null);
    setShowDetailsDrawer(false);
  };

  const hasActiveThread = Boolean(activeConversation);

  const renderDetailsContent = () => {
    if (activeConversation?.type === 'ai') {
      return (
        <div className="p-4 space-y-5 text-xs">
          <div className="text-center space-y-2 pt-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#F0EDFF] dark:bg-[#231E3A] text-[#5B47B0] dark:text-[#C5B8FF] flex items-center justify-center">
              <Bot className="w-7 h-7" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                {activeAIProfile ? activeAIProfile.name : 'Assistente geral'}
              </h4>
              <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                {activeAIProfile ? activeAIProfile.specialty : 'Coordenação multidisciplinar'}
              </p>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] space-y-1.5 text-[#4A5A54] dark:text-[#A3B5AE]">
            <p className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">Sobre este atendimento</p>
            <p className="leading-relaxed">
              {activeAIProfile
                ? activeAIProfile.description
                : 'Roteia perguntas entre os 11 agentes especialistas da plataforma com citações da Biblioteca Confiável.'}
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">Ações rápidas</p>
            <button
              type="button"
              onClick={() => {
                setPrepTrigger((n) => n + 1);
                setShowDetailsDrawer(false);
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] flex items-center gap-2 font-medium text-left"
            >
              <ClipboardList className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F] shrink-0" />
              <span>Organizar dúvidas para consulta</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('library')}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] flex items-center gap-2 font-medium text-left"
            >
              <BookOpen className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F] shrink-0" />
              <span>Abrir Biblioteca Confiável</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowDetailsDrawer(false);
                setShowNewModal(true);
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] flex items-center gap-2 font-medium text-left"
            >
              <Sparkles className="w-4 h-4 text-[#5B47B0] dark:text-[#C5B8FF] shrink-0" />
              <span>Trocar agente ou conversa</span>
            </button>
            {activeAIThread && (
              <button
                type="button"
                onClick={() => void handleDeleteCurrentAIThread()}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2 font-medium text-left"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Excluir este histórico de IA</span>
              </button>
            )}
          </div>

          <div className="pt-3 border-t border-[#DDE5E1] dark:border-[#24332D] space-y-2 text-[#4A5A54] dark:text-[#A3B5AE]">
            <div className="flex justify-between gap-2">
              <span>Privacidade</span>
              <span className="font-medium text-[#14201C] dark:text-[#EDF2EF]">Isolada na conta</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Base documental</span>
              <span className="font-medium text-[#14201C] dark:text-[#EDF2EF]">RAG + Nemotron</span>
            </div>
            <p className="text-[11px] leading-relaxed pt-1">
              Orientações educativas não substituem acompanhamento médico, psicológico ou terapêutico.
            </p>
          </div>
        </div>
      );
    }

    if (activeHumanConversation) {
      const isGroup = activeHumanConversation.type === 'group';
      return (
        <div className="p-4 space-y-5 text-xs">
          <div className="text-center space-y-2 pt-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#E7F3F0] dark:bg-[#193029] text-[#1E6B5C] dark:text-[#4DB69F] flex items-center justify-center text-lg font-semibold">
              {isGroup ? <Users className="w-6 h-6" /> : activeHumanConversation.title.trim().charAt(0).toUpperCase()}
            </div>
            <div>
              <h4 className="text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF] break-words">
                {activeHumanConversation.title}
              </h4>
              <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                {isGroup
                  ? activeGroupMeta?.category || 'Grupo de apoio temático'
                  : activeDirectPartner?.showCity && activeDirectPartner.city
                    ? `${activeDirectPartner.city}${activeDirectPartner.state ? `, ${activeDirectPartner.state}` : ''}`
                    : 'Conversa privada 1:1'}
              </p>
            </div>
          </div>

          {isGroup && activeGroupMeta && (
            <div className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] space-y-2 text-[#4A5A54] dark:text-[#A3B5AE]">
              <p className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">Sobre o grupo</p>
              <p className="leading-relaxed">{activeGroupMeta.description}</p>
              {activeGroupMeta.rules && (
                <p className="text-[11px] pt-1 border-t border-[#DDE5E1] dark:border-[#24332D]">
                  Regras: {activeGroupMeta.rules}
                </p>
              )}
            </div>
          )}

          {!isGroup && activeDirectPartner?.bio && (
            <div className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] space-y-1 text-[#4A5A54] dark:text-[#A3B5AE]">
              <p className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">Apresentação</p>
              <p className="leading-relaxed">{activeDirectPartner.bio}</p>
            </div>
          )}

          <div className="pt-2 border-t border-[#DDE5E1] dark:border-[#24332D] space-y-2 text-[#4A5A54] dark:text-[#A3B5AE]">
            <div className="flex justify-between gap-2">
              <span>Participantes</span>
              <span className="font-medium text-[#14201C] dark:text-[#EDF2EF] tabular-nums">
                {activeGroupMeta?.memberCount ?? activeHumanConversation.participantUids.length}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Proteção</span>
              <span className="font-medium text-[#14201C] dark:text-[#EDF2EF]">
                {isGroup ? 'Membros aprovados' : 'Restrita aos participantes'}
              </span>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#DDE5E1] dark:border-[#24332D]">
            {isGroup && (
              <button
                type="button"
                onClick={() => onNavigate('groups')}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] flex items-center gap-2 font-medium text-left"
              >
                <Users className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                <span>Ver página do grupo</span>
              </button>
            )}
            {!isGroup && (
              <button
                type="button"
                onClick={() => void handleBlockOther()}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-red-50 dark:hover:bg-red-950/30 text-red-700 dark:text-red-300 flex items-center gap-2 font-medium text-left"
              >
                <Ban className="w-4 h-4" />
                <span>Bloquear participante</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowDetailsDrawer(false);
                setShowReportModal(true);
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-red-50 dark:hover:bg-red-950/30 text-red-700 dark:text-red-300 flex items-center gap-2 font-medium text-left"
            >
              <Flag className="w-4 h-4" />
              <span>Denunciar conversa</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="p-6 text-center text-xs text-[#6B7B74] dark:text-[#84968F] space-y-2">
        <Info className="w-6 h-6 mx-auto opacity-70" />
        <p>Selecione uma conversa para visualizar detalhes e ações.</p>
      </div>
    );
  };

  return (
    <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl overflow-hidden flex h-[calc(100dvh-6.75rem)] lg:h-[calc(100dvh-4.75rem)] min-h-[560px] shadow-xs">
      {/* Pane 2: Unified Conversation List */}
      <aside
        className={`w-full lg:w-[320px] xl:w-[330px] shrink-0 border-r border-[#DDE5E1] dark:border-[#24332D] bg-white dark:bg-[#141D1A] flex-col min-h-0 ${
          hasActiveThread ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-3.5 border-b border-[#DDE5E1] dark:border-[#24332D] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#14201C] dark:text-[#EDF2EF] truncate">
              Mensagens
            </h2>
            <p className="text-[11px] text-[#6B7B74] dark:text-[#84968F]">
              {syncActive ? 'Sincronização em tempo real' : 'Modo offline (cache local)'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setNewModalError(null);
              setShowNewModal(true);
            }}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Nova conversa
          </button>
        </div>

        <div className="px-3 py-2.5 border-b border-[#DDE5E1] dark:border-[#24332D] space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 text-[#6B7B74] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={conversationSearch}
              onChange={(e) => setConversationSearch(e.target.value)}
              placeholder="Buscar conversas, pessoas ou agentes"
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs text-[#14201C] dark:text-[#EDF2EF] placeholder:text-[#6B7B74] outline-none focus:border-[#1E6B5C]"
            />
          </div>

          {/* Filter strip for mobile/tablet (< xl) */}
          <div className="xl:hidden grid grid-cols-4 gap-1 bg-[#F6F8F7] dark:bg-[#0D1311] p-1 rounded-xl border border-[#DDE5E1] dark:border-[#24332D]">
            {(
              [
                { id: 'all' as InboxFilter, label: 'Todas' },
                { id: 'ai' as InboxFilter, label: 'IA' },
                { id: 'direct' as InboxFilter, label: 'Pessoas' },
                { id: 'group' as InboxFilter, label: 'Grupos' },
              ]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setInboxFilter(tab.id)}
                className={`min-h-[30px] rounded-lg text-[11px] font-medium transition-colors ${
                  inboxFilter === tab.id
                    ? 'bg-white dark:bg-[#192420] text-[#1E6B5C] dark:text-[#7CE0C9] shadow-2xs'
                    : 'text-[#6B7B74] dark:text-[#84968F]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#EFF3F1] dark:divide-[#1D2A25]">
          {unifiedInboxItems.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm font-medium text-[#14201C] dark:text-[#EDF2EF]">
                Nenhuma conversa encontrada
              </p>
              <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
                Clique em <strong>Nova conversa</strong> para falar com o Assistente geral, chamar um dos 11 agentes especialistas, conversar com outro responsável ou entrar em um grupo.
              </p>
            </div>
          ) : (
            unifiedInboxItems.map((entry) => {
              const isAI = entry.kind === 'ai';
              const aiThread = isAI ? entry.item : null;
              const conv = isAI ? null : entry.item;

              const selected = isAI
                ? activeConversation?.type === 'ai' && aiThread?.id === activeConversation.id
                : activeConversation?.type !== 'ai' && conv?.id === activeConversation?.id;

              const inferredAgent = isAI ? findSpecialistAgent(inferSpecialistIdFromTitle(aiThread!.title)) : null;
              const title = isAI ? aiThread!.title : conv!.title;
              const timeLabel = formatShortTime(isAI ? aiThread!.updatedAt : conv!.lastMessageAt);
              const kindLabel = isAI
                ? inferredAgent
                  ? 'Especialista'
                  : 'IA geral'
                : conv!.type === 'group'
                  ? 'Grupo'
                  : 'Privada';

              const preview = isAI
                ? inferredAgent
                  ? inferredAgent.specialty
                  : 'Assistente com biblioteca confiável'
                : conv!.lastMessagePreview || (conv!.type === 'group' ? 'Sala do grupo' : 'Inicie a conversa');

              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    if (isAI && aiThread) {
                      openAIThread(aiThread);
                    } else if (conv) {
                      selectLocalConversation({ type: conv.type === 'group' ? 'group' : 'human', id: conv.id });
                    }
                  }}
                  className={`w-full text-left px-3.5 py-3 transition-colors ${
                    selected
                      ? 'bg-[#EFF6F4] dark:bg-[#192B25] border-l-2 border-l-[#1E6B5C]'
                      : 'hover:bg-[#F6F8F7] dark:hover:bg-[#192420]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-sm font-semibold ${
                        isAI
                          ? 'bg-[#F0EDFF] dark:bg-[#231E3A] text-[#5B47B0] dark:text-[#C5B8FF]'
                          : conv!.type === 'group'
                            ? 'bg-[#E7F3F0] dark:bg-[#193029] text-[#1E6B5C] dark:text-[#4DB69F]'
                            : 'bg-[#E9EFEA] dark:bg-[#24332D] text-[#28473E] dark:text-[#CDE0D8]'
                      }`}
                    >
                      {isAI ? (
                        <Sparkles className="w-4 h-4" />
                      ) : conv!.type === 'group' ? (
                        <Users className="w-4 h-4" />
                      ) : (
                        title.trim().charAt(0).toUpperCase()
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold truncate text-[#14201C] dark:text-[#EDF2EF]">
                          {title}
                        </span>
                        {timeLabel && (
                          <span className="text-[11px] text-[#6B7B74] dark:text-[#84968F] tabular-nums shrink-0">
                            {timeLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE] truncate">
                        {preview}
                      </p>
                      <p className="text-[11px] font-medium text-[#1E6B5C] dark:text-[#7CE0C9]">
                        {kindLabel}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Pane 3: Active Thread (AI/Specialist OR Human/Group) */}
      <section
        className={`flex-1 min-w-0 flex-col min-h-0 bg-[#F7F9F8] dark:bg-[#0D1311] ${
          hasActiveThread ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {activeConversation?.type === 'ai' ? (
          <AIAssistantView
            key={activeConversation.id}
            profile={profile}
            embedded
            activeThreadId={activeConversation.id}
            activeThreadTitle={activeAIThread?.title}
            initialAgentId={activeConversation.agentId ?? ''}
            onAgentChange={setSelectedAgentId}
            onActiveThreadChange={(id) => {
              if (id) {
                selectLocalConversation(
                  activeConversation?.type === 'ai' ? { ...activeConversation, id } : null,
                );
              } else {
                selectLocalConversation(null);
              }
            }}
            onBackToList={() => {
              selectLocalConversation(null);
            }}
            onToggleDetails={() => setShowDetailsDrawer((v) => !v)}
            showDetailsToggle
            externalPrepTrigger={prepTrigger}
            onNavigate={(tab) => {
              if (tab === 'chat') {
                selectLocalConversation(null);
              } else {
                onNavigate(tab);
              }
            }}
          />
        ) : !activeHumanConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#E7F3F0] dark:bg-[#193029] text-[#1E6B5C] dark:text-[#4DB69F] flex items-center justify-center">
              <MessageSquare className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-md">
              <h3 className="text-lg font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                Central unificada de conversas
              </h3>
              <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
                Escolha uma conversa na lista ao lado ou inicie um novo atendimento com o Assistente geral, um dos 11 agentes especialistas, outro responsável ou grupo de apoio.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setNewModalError(null);
                setShowNewModal(true);
              }}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Iniciar nova conversa
            </button>
          </div>
        ) : (
          <>
            {/* Human / Group Thread Header */}
            <div className="px-4 py-3 border-b border-[#DDE5E1] dark:border-[#24332D] bg-white dark:bg-[#141D1A] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => selectLocalConversation(null)}
                  aria-label="Voltar para lista de conversas"
                  className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold truncate text-[#14201C] dark:text-[#EDF2EF]">
                    {activeHumanConversation?.title}
                  </h3>
                  <p className="text-xs text-[#6B7B74] dark:text-[#84968F] truncate">
                    {activeHumanConversation?.type === 'group'
                      ? `${activeHumanConversation.participantUids.length} participantes · Grupo de apoio`
                      : 'Conversa privada · mensagens em tempo real'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <div className="relative hidden sm:block">
                  <Search className="w-3.5 h-3.5 text-[#6B7B74] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Buscar na conversa"
                    className="min-h-[38px] pl-8 pr-3 py-1 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs w-36 md:w-44"
                  />
                </div>
                {activeHumanConversation?.type === 'direct' && (
                  <button
                    type="button"
                    onClick={() => void handleBlockOther()}
                    title="Bloquear participante"
                    aria-label="Bloquear participante"
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-[#6B7B74] hover:text-red-600"
                  >
                    <Ban className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowReportModal(true)}
                  title="Denunciar conversa"
                  aria-label="Denunciar conversa"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-[#6B7B74] hover:text-red-600"
                >
                  <Flag className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowDetailsDrawer((v) => !v)}
                  title="Detalhes da conversa"
                  aria-label="Detalhes da conversa"
                  className="2xl:hidden min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-[#4A5A54] dark:text-[#A3B5AE] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                >
                  <Info className="w-4 h-4" />
                </button>
              </div>
            </div>

            {statusFeedback && (
              <div className="mx-4 mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2 shrink-0">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{statusFeedback}</span>
              </div>
            )}

            {/* Message Stream */}
            <div ref={messageListRef} className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-3">
              {filteredMessages.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#6B7B74] dark:text-[#84968F]">
                  Nenhuma mensagem ainda nesta sala. Envie a primeira mensagem abaixo.
                </div>
              ) : (
                filteredMessages.map((msg) => {
                  const isAgentReply = Boolean(msg.agentId);
                  const agent = findSpecialistAgent(msg.agentId);
                  const isMine = msg.senderUid === profile.uid && !isAgentReply;
                  return (
                    <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[88%] sm:max-w-[75%] rounded-2xl px-4 py-2.5 space-y-1.5 ${
                          isMine
                            ? 'bg-[#1E6B5C] text-white'
                            : isAgentReply
                              ? 'bg-[#F0EDFF] dark:bg-[#211D35] text-[#282044] dark:text-[#E9E3FF] border border-[#D9D0FF] dark:border-[#393052]'
                              : 'bg-white dark:bg-[#141D1A] text-[#14201C] dark:text-[#EDF2EF] border border-[#DDE5E1] dark:border-[#24332D]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 text-[11px] opacity-85">
                          <span className="font-semibold">
                            {isAgentReply ? (
                              <>
                                <Bot className="w-3.5 h-3.5 inline mr-1" />
                                {agent?.name || 'Agente IA'}
                                <span className="font-normal"> · solicitada por {msg.senderName}</span>
                              </>
                            ) : (
                              msg.senderName
                            )}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setReplyTo(msg)}
                              aria-label="Responder mensagem"
                              className="hover:opacity-100 opacity-75"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            {isMine && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteMessageId(msg.id)}
                                  aria-label="Excluir minha mensagem"
                                  title="Excluir mensagem"
                                  className="hover:text-red-500 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(msg.body).then(
                                      () => setStatusFeedback('Mensagem copiada.'),
                                      () => setStatusFeedback('Não foi possível copiar a mensagem neste navegador.'),
                                    );
                                  }}
                                  aria-label="Copiar mensagem"
                                  title="Copiar mensagem"
                                  className="hover:opacity-100 opacity-75"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {msg.replyToPreview && (
                          <div className="text-xs px-2.5 py-1 rounded-lg bg-black/10 dark:bg-white/10 opacity-90 truncate">
                            Em resposta a: {msg.replyToPreview}
                          </div>
                        )}
                        {confirmDeleteMessageId === msg.id && (
                          <div className="flex items-center justify-between gap-3 rounded-lg bg-red-50 dark:bg-red-950/40 px-2.5 py-2 text-xs text-red-800 dark:text-red-200">
                            <span>Excluir esta mensagem?</span>
                            <span className="flex items-center gap-2 shrink-0">
                              <button type="button" onClick={() => setConfirmDeleteMessageId(null)} className="underline">Cancelar</button>
                              <button type="button" onClick={() => void handleDeleteMessage(msg.id)} className="font-semibold">Excluir</button>
                            </span>
                          </div>
                        )}

                        <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{msg.body}</p>
                        <div className="flex items-center justify-end gap-1.5 text-[10px] opacity-65 tabular-nums">
                          {msg.ephemeral && (
                            <span
                              title={msg.persistenceError || 'Resposta não salva no histórico permanente'}
                              className="text-amber-700 dark:text-amber-300 font-medium opacity-100"
                            >
                              Não salvo no histórico ·
                            </span>
                          )}
                          <span>{formatShortTime(msg.createdAt)}</span>
                          {isMine && <CheckCircle2 className="w-3 h-3" aria-label="Mensagem enviada" />}
                        </div>

                        {msg.attachmentUrl && (
                          <ProtectedAttachment
                            url={msg.attachmentUrl}
                            name={msg.attachmentName}
                            alt={msg.attachmentName || 'Anexo da mensagem'}
                            compact
                          />
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSend}
              className="px-4 py-3 border-t border-[#DDE5E1] dark:border-[#24332D] bg-white dark:bg-[#141D1A] space-y-2 shrink-0"
            >
              {replyTo && (
                <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#EFF3F1] dark:bg-[#192420] text-xs">
                  <span className="truncate">Respondendo a {replyTo.senderName}: {replyTo.body}</span>
                  <button type="button" onClick={() => setReplyTo(null)} className="underline ml-2">
                    Cancelar
                  </button>
                </div>
              )}

              {activeHumanConversation?.type === 'group' && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE]">
                    <Sparkles className="w-4 h-4 text-[#5B47B0] dark:text-[#C5B8FF]" />
                    Responder com agente
                    <select
                      value={selectedAgentId}
                      onChange={(e) => setSelectedAgentId(e.target.value)}
                      disabled={callingAgent}
                      className="min-h-[34px] max-w-[230px] px-2.5 rounded-lg bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#393052] text-xs"
                    >
                      <option value="">Somente pessoas</option>
                      {SPECIALIST_AGENT_CATALOG.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name} — {agent.specialty}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedAgentId && (
                    <span className="text-[11px] text-[#5B47B0] dark:text-[#C5B8FF]">
                      Apenas a mensagem atual é enviada ao agente selecionado.
                    </span>
                  )}
                </div>
              )}

              {callingAgent && (
                <p className="text-xs text-[#5B47B0] dark:text-[#C5B8FF] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse" /> O agente está preparando uma resposta para o grupo...
                </p>
              )}

              {attachmentName && (
                <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#EFF3F1] dark:bg-[#192420] text-xs">
                  <span className="truncate">Anexo pronto: {attachmentName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachmentUrl('');
                      setAttachmentName('');
                    }}
                    className="text-red-600 ml-2 shrink-0"
                  >
                    Remover
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <label className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] cursor-pointer hover:bg-[#EFF3F1] dark:hover:bg-[#192420] shrink-0">
                  <Paperclip className="w-4 h-4 text-[#4A5A54] dark:text-[#A3B5AE]" />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={handleAttachment}
                    className="sr-only"
                  />
                </label>
                <input
                  type="text"
                  maxLength={2000}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !callingAgent) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                  placeholder="Digite uma mensagem..."
                  aria-label="Mensagem"
                  className="flex-1 min-h-[44px] px-4 py-2 rounded-full bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm text-[#14201C] dark:text-[#EDF2EF] placeholder:text-[#6B7B74] focus:outline-none focus:ring-2 focus:ring-[#1E6B5C]/20"
                />
                <button
                  type="submit"
                  disabled={callingAgent || (!draft.trim() && !attachmentUrl)}
                  className="min-h-[44px] min-w-[44px] px-4 sm:px-5 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Enviar</span>
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {/* Pane 4 (2xl+): Contextual Details Sidebar — matches reference layout */}
      {hasActiveThread && (
        <aside className="hidden 2xl:flex 2xl:w-72 shrink-0 flex-col border-l border-[#DDE5E1] dark:border-[#24332D] bg-white dark:bg-[#141D1A] overflow-y-auto">
          <div className="px-4 py-3.5 border-b border-[#DDE5E1] dark:border-[#24332D]">
            <h3 className="text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF]">Detalhes</h3>
          </div>
          {renderDetailsContent()}
        </aside>
      )}

      {/* Tablet / Mobile Details Drawer */}
      {showDetailsDrawer && hasActiveThread && (
        <div className="2xl:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-xs bg-white dark:bg-[#141D1A] h-full border-l border-[#DDE5E1] dark:border-[#24332D] flex flex-col">
            <div className="px-4 py-3.5 border-b border-[#DDE5E1] dark:border-[#24332D] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF]">Detalhes</h3>
              <button
                type="button"
                onClick={() => setShowDetailsDrawer(false)}
                aria-label="Fechar detalhes"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderDetailsContent()}</div>
          </div>
        </div>
      )}

      {/* Modal: Nova conversa (all 4 flows stay inside Mensagens) */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="nova-conversa-title"
            className="max-w-2xl w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 sm:p-6 space-y-4 max-h-[90vh] flex flex-col shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 shrink-0">
              <div>
                <h3 id="nova-conversa-title" className="text-lg font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                  Nova conversa
                </h3>
                <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
                  Tudo acontece dentro de Mensagens: inicie ou retome conversas com IA, especialistas, membros ou grupos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                aria-label="Fechar modal"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {newModalError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 shrink-0"
              >
                {newModalError}
              </div>
            )}

            <div className="relative shrink-0">
              <Search className="w-4 h-4 text-[#6B7B74] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={newModalSearch}
                onChange={(e) => setNewModalSearch(e.target.value)}
                placeholder="Filtrar pessoas ou grupos..."
                className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-5 pr-1">
              {/* 1. Assistente geral */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#4A5A54] dark:text-[#A3B5AE]">
                  1. Assistente geral
                </p>
                <button
                  type="button"
                  disabled={creatingChat}
                  onClick={() => void handleStartAIConversation('')}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] disabled:opacity-60 text-white text-sm font-medium flex items-center justify-between gap-3 transition-colors"
                >
                  <span className="flex items-center gap-2.5 text-left">
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span>
                      <span className="block font-semibold">Assistente geral · NVIDIA Nemotron</span>
                      <span className="block text-[11px] opacity-90">
                        Abre ou retoma sua conversa principal com roteamento inteligente e Biblioteca
                      </span>
                    </span>
                  </span>
                  <span className="text-xs font-semibold shrink-0">Abrir →</span>
                </button>
              </div>

              {/* 2. 11 Agentes especialistas */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#4A5A54] dark:text-[#A3B5AE]">
                  2. Chamar agente especialista ({SPECIALIST_AGENT_CATALOG.length} disponíveis)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {SPECIALIST_AGENT_CATALOG.map((agent) => {
                    const hasExisting = aiThreads.some(
                      (t) => inferSpecialistIdFromTitle(t.title) === agent.id,
                    );
                    return (
                      <div
                        key={agent.id}
                        className="p-3 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] bg-[#FAFBFB] dark:bg-[#101815] flex flex-col justify-between gap-2.5"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                              {agent.name}
                            </span>
                            {hasExisting && (
                              <span className="text-[10px] font-medium text-[#1E6B5C] dark:text-[#4DB69F] inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" /> Histórico ativo
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-medium text-[#5B47B0] dark:text-[#C5B8FF]">
                            {agent.specialty}
                          </p>
                          <p className="text-[11px] text-[#4A5A54] dark:text-[#A3B5AE] mt-1 leading-relaxed">
                            {agent.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={creatingChat}
                          onClick={() => void handleStartAIConversation(agent.id)}
                          className="w-full min-h-[38px] px-3 rounded-lg bg-[#F0EDFF] dark:bg-[#231E3A] hover:bg-[#E4DEFF] dark:hover:bg-[#2F284D] text-[#4A359E] dark:text-[#D7CEFF] text-xs font-semibold transition-colors"
                        >
                          {hasExisting ? 'Retomar com agente →' : 'Chamar agente →'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 3. Convidar uma pessoa */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#4A5A54] dark:text-[#A3B5AE]">
                  3. Convidar uma pessoa da comunidade
                </p>
                <div className="rounded-xl border border-[#DDE5E1] dark:border-[#24332D] divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
                  {directoryUsersError ? (
                    <p role="alert" className="p-3 text-xs text-red-700 dark:text-red-300">
                      Não foi possível carregar os membros: {directoryUsersError}
                    </p>
                  ) : modalFilteredUsers.length === 0 ? (
                    <div className="p-3.5 text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
                      <p className="font-medium text-[#14201C] dark:text-[#EDF2EF]">
                        Nenhum membro disponível para nova conversa.
                      </p>
                      <p className="mt-1">
                        Para conversar diretamente, a outra pessoa precisa concluir o cadastro com e-mail verificado.
                      </p>
                    </div>
                  ) : (
                    modalFilteredUsers.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        disabled={creatingChat}
                        onClick={() => void handleStartDirect(u)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[#F6F8F7] dark:hover:bg-[#0D1311] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#14201C] dark:text-[#EDF2EF] truncate">
                            {u.displayName}
                          </p>
                          {u.showCity && u.city && (
                            <p className="text-xs text-[#6B7B74]">
                              {u.city}{u.state ? `, ${u.state}` : ''}
                            </p>
                          )}
                        </div>
                        <span className="text-xs text-[#1E6B5C] dark:text-[#4DB69F] font-semibold inline-flex items-center gap-1 shrink-0">
                          <UserPlus className="w-3.5 h-3.5" /> Convidar
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              {/* 4. Grupos de apoio (abre dentro de Mensagens) */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#4A5A54] dark:text-[#A3B5AE]">
                  4. Abrir conversa de grupo de apoio
                </p>
                <div className="rounded-xl border border-[#DDE5E1] dark:border-[#24332D] divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
                  {modalFilteredGroups.length === 0 ? (
                    <p className="p-3.5 text-xs text-[#6B7B74] dark:text-[#84968F]">
                      Nenhum grupo disponível no momento.
                    </p>
                  ) : (
                    modalFilteredGroups.map((group) => (
                      <button
                        key={group.id}
                        type="button"
                        disabled={creatingChat}
                        onClick={() => void handleOpenGroup(group)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[#F6F8F7] dark:hover:bg-[#0D1311] flex items-center justify-between gap-3"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-[#14201C] dark:text-[#EDF2EF] truncate">
                            {group.name}
                          </span>
                          <span className="block text-xs text-[#6B7B74] dark:text-[#84968F] truncate">
                            {group.category} · {group.visibility === 'public' ? 'Entrada aberta' : 'Mediante aprovação'}
                          </span>
                        </span>
                        <span className="text-xs text-[#1E6B5C] dark:text-[#4DB69F] font-semibold shrink-0">
                          Abrir chat →
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-[#DDE5E1] dark:border-[#24332D] shrink-0">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm font-medium"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {showReportModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleReportConversation}
            className="max-w-md w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-semibold">Denunciar conversa</h3>
            <textarea
              required
              rows={3}
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              placeholder="Descreva o ocorrido para a equipe de moderação..."
              className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-medium"
              >
                Enviar denúncia
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
