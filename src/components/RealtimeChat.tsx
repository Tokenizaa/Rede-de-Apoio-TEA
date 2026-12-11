import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bot,
  Flag,
  Paperclip,
  Plus,
  Reply,
  Search,
  Send,
  Sparkles,
  ShieldAlert,
  Smile,
  Users,
} from 'lucide-react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  doc,
  updateDoc,
} from 'firebase/firestore';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { ProtectedAttachment } from './ProtectedAttachment';
import { AIAssistantView } from './AIAssistantView';
import {
  blockUser,
  createOrOpenDirectConversation,
  createOrOpenGroupConversation,
  createReport,
  sendChatMessage,
  toggleMessageReaction,
  createAIConversation,
} from '../services/firestoreService';
import type { ActiveTab, AIConversation, ChatMessage, Conversation, PublicProfile, SupportGroup } from '../types/domain';
import type { TypingUser } from '../hooks/useRealtimeSocket';

interface RealtimeChatProps {
  profile: PublicProfile;
  onNavigate: (tab: ActiveTab) => void;
  conversations: Conversation[];
  groups: SupportGroup[];
  directoryUsers: PublicProfile[];
  directoryUsersError: string | null;
  blockedUids: Set<string>;
  onlineUids: string[];
  wsConnected: boolean;
  typingByRoom: Record<string, TypingUser[]>;
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onEmitTyping: (convId: string, isTyping: boolean) => void;
  onEmitMessage: (payload: {
    conversationId: string;
    messageId: string;
    body: string;
    senderName: string;
    createdAt: string;
  }) => void;
}

const CHAT_AGENTS = [
  { id: 'helena', name: 'Helena', specialty: 'Orientadora geral' },
  { id: 'direitos-legislacao', name: 'Marina', specialty: 'Direitos e legislação' },
  { id: 'educacao-inclusiva', name: 'Rafael', specialty: 'Educação inclusiva' },
  { id: 'comunicacao-caa', name: 'Clara', specialty: 'Comunicação e CAA' },
  { id: 'desenvolvimento-aprendizagem', name: 'Miguel', specialty: 'Desenvolvimento' },
  { id: 'saude-terapias', name: 'Beatriz', specialty: 'Saúde e terapias' },
  { id: 'assistencia-social', name: 'Joana', specialty: 'Assistência social' },
  { id: 'acolhimento-familiar', name: 'Lívia', specialty: 'Acolhimento familiar' },
  { id: 'conhecimento-cientifico', name: 'André', specialty: 'Evidências científicas' },
  { id: 'rede-servicos', name: 'Camila', specialty: 'Rede de apoio e serviços' },
  { id: 'seguranca-protecao', name: 'Daniel', specialty: 'Segurança e proteção' },
] as const;

export const RealtimeChat: React.FC<RealtimeChatProps> = ({
  profile,
  onNavigate,
  conversations,
  groups,
  directoryUsers,
  directoryUsersError,
  blockedUids,
  onlineUids,
  wsConnected,
  typingByRoom,
  activeConversationId,
  onSelectConversation,
  onEmitTyping,
  onEmitMessage,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [aiThreads, setAiThreads] = useState<AIConversation[]>([]);
  const [activeAIThreadId, setActiveAIThreadId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [callingAgent, setCallingAgent] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [conversationSearch, setConversationSearch] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [showNewDmModal, setShowNewDmModal] = useState(false);
  const [showAssistant, setShowAssistant] = useState(false);
  const [newDmError, setNewDmError] = useState<string | null>(null);
  const [reportText, setReportText] = useState('');
  const [showReportModal, setShowReportModal] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId],
  );

  const availableDirectUsers = useMemo(
    () => directoryUsers.filter((u) => u.uid !== profile.uid && !blockedUids.has(u.uid)),
    [directoryUsers, profile.uid, blockedUids],
  );

  // AI threads are listed alongside human and group conversations in this same inbox.
  useEffect(() => {
    const aiQuery = query(
      collection(db, 'ai_conversations'),
      where('ownerUid', '==', profile.uid),
      limit(30),
    );
    return onSnapshot(
      aiQuery,
      (snap) => {
        const toMs = (ts: unknown): number =>
          ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function'
            ? (ts as { toMillis: () => number }).toMillis()
            : 0;
        setAiThreads(snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AIConversation, 'id'>) }))
          .sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt)));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'ai_conversations'),
    );
  }, [profile.uid]);

  // Live Firestore subscription for selected conversation messages
  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }

    const msgQuery = query(
      collection(db, 'conversations', activeConversationId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(120),
    );

    const unsub = onSnapshot(
      msgQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        setMessages(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `conversations/${activeConversationId}/messages`);
      },
    );

    // Clear unread counter for current user in conversation member record
    updateDoc(doc(db, 'conversations', activeConversationId, 'members', profile.uid), {
      unreadCount: 0,
    }).catch(() => undefined);

    return unsub;
  }, [activeConversationId, profile.uid]);

  const filteredConversations = useMemo(() => {
    const term = conversationSearch.trim().toLowerCase();
    const items = [
      ...conversations.map((conversation) => ({ kind: 'conversation' as const, item: conversation })),
      ...aiThreads.map((thread) => ({ kind: 'ai' as const, item: thread })),
    ];
    if (!term) return items;
    return items.filter(({ kind, item }) =>
      item.title.toLowerCase().includes(term)
      || (kind === 'conversation' && item.lastMessagePreview.toLowerCase().includes(term)),
    );
  }, [conversations, aiThreads, conversationSearch]);

  const filteredMessages = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return messages.filter((m) => {
      if (blockedUids.has(m.senderUid)) return false;
      if (!q) return true;
      return m.body.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q);
    });
  }, [messages, blockedUids, historySearch]);

  const activeTypers = useMemo(() => {
    if (!activeConversationId) return [];
    return (typingByRoom[activeConversationId] ?? []).filter((u) => u.uid !== profile.uid);
  }, [typingByRoom, activeConversationId, profile.uid]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!activeConversationId) return;
    onEmitTyping(activeConversationId, Boolean(val.trim()));
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      onEmitTyping(activeConversationId, false);
    }, 1800);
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
    const data = await res.json();
    if (res.ok) {
      setAttachmentUrl(data.url);
      setAttachmentName(data.originalName);
    } else {
      setStatusFeedback(data.error || 'Erro ao enviar anexo.');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversationId || (!draft.trim() && !attachmentUrl)) return;
    const bodyText = draft.trim() || `Anexo: ${attachmentName}`;

    const screenRes = await authFetch('/api/moderation/screen', {
      method: 'POST',
      body: JSON.stringify({ text: bodyText }),
    });
    const screen = await screenRes.json();
    if (!screen.allowed) {
      setStatusFeedback(screen.reasons?.[0] || 'Mensagem bloqueada pelas regras da plataforma.');
      return;
    }

    const shouldCallAgent = activeConversation?.type === 'group' && Boolean(selectedAgentId) && Boolean(draft.trim());
    const msgId = await sendChatMessage({
      conversationId: activeConversationId,
      senderUid: profile.uid,
      senderName: profile.displayName,
      body: bodyText,
      replyToId: replyTo?.id,
      replyToPreview: replyTo?.body,
      attachmentUrl: attachmentUrl || undefined,
      attachmentName: attachmentName || undefined,
    });

    onEmitMessage({
      conversationId: activeConversationId,
      messageId: msgId,
      body: bodyText,
      senderName: profile.displayName,
      createdAt: new Date().toISOString(),
    });
    onEmitTyping(activeConversationId, false);

    setDraft('');
    setReplyTo(null);
    setAttachmentUrl('');
    setAttachmentName('');
    setStatusFeedback(screen.emergencyGuidance ?? null);

    if (shouldCallAgent) {
      setCallingAgent(true);
      try {
        const agentResponse = await authFetch('/api/ai/group-chat', {
          method: 'POST',
          body: JSON.stringify({ message: bodyText, agentId: selectedAgentId }),
        });
        const data = await agentResponse.json();
        if (!agentResponse.ok) {
          setStatusFeedback(data.error || 'O agente não conseguiu responder agora. Sua mensagem já foi enviada ao grupo.');
          return;
        }

        const respondingAgentId = data.respondingAgent?.id || selectedAgentId;
        const answerBody = String(data.answer || 'Não foi possível gerar uma resposta completa.');
        const sourceLines = Array.isArray(data.citations)
          ? data.citations.slice(0, 4).map((citation: { title?: string; sourceName?: string }) =>
              citation.title ? `• ${citation.title}${citation.sourceName ? ` — ${citation.sourceName}` : ''}` : '',
            ).filter(Boolean)
          : [];
        const messageBody = sourceLines.length > 0
          ? `${answerBody}\n\nFontes consultadas:\n${sourceLines.join('\n')}`
          : answerBody;
        await sendChatMessage({
          conversationId: activeConversationId,
          senderUid: profile.uid,
          senderName: profile.displayName,
          body: messageBody,
          agentId: respondingAgentId,
        });
        if (data.emergencyGuidance) setStatusFeedback(data.emergencyGuidance);
        else if (data.fallbackUsed) setStatusFeedback('O agente respondeu usando o modelo de contingência.');
      } catch (error) {
        setStatusFeedback(error instanceof Error
          ? `Sua mensagem foi enviada, mas o agente não respondeu: ${error.message}`
          : 'Sua mensagem foi enviada, mas o agente não respondeu.');
      } finally {
        setCallingAgent(false);
      }
    }
  };

  const handleStartDirect = async (target: PublicProfile) => {
    setNewDmError(null);
    try {
      const convId = await createOrOpenDirectConversation({
        myUid: profile.uid,
        myName: profile.displayName,
        otherUid: target.uid,
        otherName: target.displayName,
      });
      onSelectConversation(convId);
      setShowAssistant(false);
      setActiveAIThreadId(null);
      setShowNewDmModal(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setNewDmError(
        message.includes('permission-denied') || message.includes('Missing or insufficient permissions')
          ? 'O Firebase bloqueou a criação da conversa. As regras de segurança do Firestore precisam ser verificadas.'
          : `Não foi possível abrir a conversa: ${message}`,
      );
    }
  };

  const handleOpenGroup = async (group: SupportGroup) => {
    try {
      const conversationId = await createOrOpenGroupConversation({
        groupId: group.id,
        groupName: group.name,
        myUid: profile.uid,
        myName: profile.displayName,
      });
      setShowNewDmModal(false);
      setShowAssistant(false);
      setActiveAIThreadId(null);
      onSelectConversation(conversationId);
    } catch (error) {
      setNewDmError(error instanceof Error
        ? `Não foi possível entrar no grupo: ${error.message}`
        : 'Não foi possível entrar no grupo.');
    }
  };

  const handleStartAIConversation = async (agentId = '') => {
    const agent = CHAT_AGENTS.find((item) => item.id === agentId);
    try {
      const threadId = await createAIConversation(
        profile.uid,
        agent ? `${agent.name} — ${agent.specialty}` : 'Assistente geral',
      );
      setActiveAIThreadId(threadId);
      setSelectedAgentId(agentId);
      setShowAssistant(true);
      setShowNewDmModal(false);
      setNewDmError(null);
      onSelectConversation(null);
    } catch (error) {
      setNewDmError(error instanceof Error
        ? `Não foi possível iniciar a conversa com IA: ${error.message}`
        : 'Não foi possível iniciar a conversa com IA.');
    }
  };

  const handleBlockOther = async () => {
    if (!activeConversation || activeConversation.type !== 'direct') return;
    const otherUid = activeConversation.participantUids.find((id) => id !== profile.uid);
    if (!otherUid) return;
    const otherUser = directoryUsers.find((u) => u.uid === otherUid);
    await blockUser(profile.uid, otherUid, otherUser?.displayName || 'Usuário');
    setStatusFeedback('Usuário bloqueado. Mensagens desse usuário não aparecerão para você.');
  };

  const handleReportConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversationId || reportText.trim().length < 3) return;
    await createReport({
      reporterUid: profile.uid,
      targetType: 'message',
      targetId: activeConversationId,
      reason: reportText,
    });
    setShowReportModal(false);
    setReportText('');
    setStatusFeedback('Conversa denunciada para revisão humana da moderação.');
  };

  const otherParticipantOnline = useMemo(() => {
    if (!activeConversation || activeConversation.type !== 'direct') return false;
    const otherUid = activeConversation.participantUids.find((id) => id !== profile.uid);
    return Boolean(otherUid && onlineUids.includes(otherUid));
  }, [activeConversation, onlineUids, profile.uid]);

  return (
    <div className="bg-[#f0f2f5] dark:bg-[#111b21] border border-[#d8dde1] dark:border-[#26343d] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] h-[min(78vh,860px)] min-h-[620px] shadow-sm">
      {/* Left Conversations List */}
      <aside
        className={`border-b lg:border-b-0 lg:border-r border-[#d8dde1] dark:border-[#26343d] bg-white dark:bg-[#111b21] flex flex-col min-h-0 ${
          activeConversationId || showAssistant ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-[#DDE5E1] dark:border-[#24332D] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Conversas</h2>
            <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
              {wsConnected ? 'Tempo real conectado' : 'Sincronização ativa'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewDmModal(true)}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Nova conversa
          </button>
        </div>

        <div className="px-3 py-2 border-b border-[#e9edef] dark:border-[#26343d]">
          <div className="relative">
            <Search className="w-4 h-4 text-[#667781] absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={conversationSearch} onChange={(e) => setConversationSearch(e.target.value)} placeholder="Pesquisar conversas" className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#f0f2f5] dark:bg-[#202c33] text-sm text-[#3b4a54] dark:text-[#e9edef] placeholder:text-[#667781] outline-none" />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {filteredConversations.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm font-medium">Nenhuma conversa aberta</p>
              <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
                Inicie uma conversa privada com outro responsável ou abra o chat de um grupo de apoio.
              </p>
            </div>
          ) : (
            filteredConversations.map(({ kind, item }) => {
              const isAI = kind === 'ai';
              const conv = isAI ? null : item as Conversation;
              const aiThread = isAI ? item as AIConversation : null;
              const selected = isAI
                ? showAssistant && aiThread?.id === activeAIThreadId
                : !showAssistant && conv?.id === activeConversationId;
              const isOtherOnline = Boolean(conv && conv.type === 'direct'
                && conv.participantUids.some((u) => u !== profile.uid && onlineUids.includes(u)));
              const title = isAI ? aiThread!.title : conv!.title;
              const preview = isAI ? 'Conversa com assistente ou agente especialista' : (conv!.lastMessagePreview || (conv!.type === 'group' ? 'Grupo de apoio' : 'Inicie uma conversa'));
              return (
                <button
                  key={isAI ? `ai:${aiThread!.id}` : conv!.id}
                  type="button"
                  onClick={() => {
                    if (isAI) {
                      setActiveAIThreadId(aiThread!.id);
                      setShowAssistant(true);
                      setSelectedAgentId('');
                      onSelectConversation(null);
                    } else {
                      setShowAssistant(false);
                      setActiveAIThreadId(null);
                      onSelectConversation(conv!.id);
                    }
                  }}
                  className={`w-full text-left px-3 py-3 transition-colors border-b border-[#f0f2f5] dark:border-[#202c33] ${
                    selected ? 'bg-[#f0f2f5] dark:bg-[#2a3942]' : 'hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 shrink-0 rounded-full flex items-center justify-center text-base font-semibold ${isAI ? 'bg-[#F0EDFF] dark:bg-[#211D35] text-[#7562C7]' : 'bg-[#dfe8e5] dark:bg-[#35464f] text-[#31594f] dark:text-[#d7e5df]'}`}>
                      {isAI ? '✦' : title.trim().charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold truncate text-[#111b21] dark:text-[#e9edef]">{title}</span>
                        <span className="text-[11px] text-[#6B7B74] dark:text-[#8496a0] whitespace-nowrap">
                          {isAI ? 'IA' : conv!.type === 'group' ? 'Grupo' : isOtherOnline ? 'Online' : 'Privada'}
                        </span>
                      </div>
                      <p className="text-xs text-[#667781] dark:text-[#8696a0] truncate mt-1">{preview}</p>
                    </div>
                  </div>
                </button>
              );
            })          )}
        </div>
      </aside>

      {/* Right Active Thread */}
      <section
        className={`flex flex-col min-h-0 bg-[#efeae2] dark:bg-[#0b141a] ${
          activeConversationId || showAssistant ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {showAssistant ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowAssistant(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm font-medium"
              >
                Voltar para conversas
              </button>
              <span className="text-xs text-[#6B7B74] dark:text-[#84968F]">Chat privado com IA · histórico preservado</span>
            </div>
            <AIAssistantView
              profile={profile}
              initialAgentId={selectedAgentId}
              embedded
              activeThreadId={activeAIThreadId}
              onActiveThreadChange={setActiveAIThreadId}
              onNavigate={(tab) => {
                if (tab === 'chat') setShowAssistant(false);
                else onNavigate(tab);
              }}
            />
          </div>
        ) : !activeConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <Users className="w-8 h-8 text-[#1E6B5C] dark:text-[#4DB69F]" />
            <h3 className="text-lg font-semibold">Selecione uma conversa</h3>
            <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE] max-w-md">
              Todas as conversas privadas e de grupo são protegidas no servidor e acessíveis apenas aos participantes autorizados.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="p-4 border-b border-[#DDE5E1] dark:border-[#24332D] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectConversation(null)}
                  className="lg:hidden min-h-[40px] px-3 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                >
                  Voltar
                </button>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold truncate">{activeConversation.title}</h3>
                  <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                    {activeConversation.type === 'group'
                      ? 'Chat do grupo · pessoas e agentes sob demanda'
                      : otherParticipantOnline
                        ? 'Online agora'
                        : 'Conversa privada protegida'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#6B7B74] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Buscar no histórico"
                    className="min-h-[36px] pl-8 pr-3 py-1 rounded-lg bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs w-40 sm:w-48"
                  />
                </div>
                {activeConversation.type === 'direct' && (
                  <button
                    type="button"
                    onClick={handleBlockOther}
                    title="Bloquear participante"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-[#DDE5E1] dark:border-[#24332D] text-[#6B7B74] hover:text-red-600"
                  >
                    <Ban className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowReportModal(true)}
                  title="Denunciar conversa"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-[#DDE5E1] dark:border-[#24332D] text-[#6B7B74] hover:text-red-600"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>
            </div>

            {statusFeedback && (
              <div className="mx-4 mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{statusFeedback}</span>
              </div>
            )}

            {/* Messages List */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 space-y-3 bg-[#efeae2] dark:bg-[#0b141a]">
              {filteredMessages.map((msg) => {
                const isAgentReply = Boolean(msg.agentId);
                const agent = CHAT_AGENTS.find((item) => item.id === msg.agentId);
                const isMine = msg.senderUid === profile.uid && !isAgentReply;
                return (
                  <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-2.5 space-y-1.5 ${
                        isMine
                          ? 'bg-[#1E6B5C] text-white'
                          : isAgentReply
                            ? 'bg-[#F0EDFF] dark:bg-[#211D35] text-[#282044] dark:text-[#E9E3FF] border border-[#D9D0FF] dark:border-[#393052]'
                            : 'bg-[#EFF3F1] dark:bg-[#192420] text-[#14201C] dark:text-[#EDF2EF]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4 text-[11px] opacity-80">
                        <span className="font-semibold">{isAgentReply ? <><Bot className="w-3.5 h-3.5 inline mr-1" />{agent?.name || 'Agente IA'} <span className="font-normal">· IA solicitada por {msg.senderName}</span></> : msg.senderName}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            aria-label="Responder mensagem"
                            className="hover:opacity-100 opacity-75"
                          >
                            <Reply className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              toggleMessageReaction(
                                activeConversation.id,
                                msg.id,
                                msg.reactions ?? [],
                                'acolher',
                              )
                            }
                            aria-label="Reagir com acolhimento"
                            className="hover:opacity-100 opacity-75"
                          >
                            <Smile className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {msg.replyToPreview && (
                        <div className="text-xs px-2.5 py-1 rounded-lg bg-black/10 dark:bg-white/10 opacity-90 truncate">
                          Em resposta a: {msg.replyToPreview}
                        </div>
                      )}

                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.body}</p>

                      {msg.attachmentUrl && (
                        <ProtectedAttachment
                          url={msg.attachmentUrl}
                          name={msg.attachmentName}
                          alt={msg.attachmentName || 'Anexo da mensagem'}
                          compact
                        />
                      )}

                      {msg.reactions && msg.reactions.length > 0 && (
                        <div className="text-[11px] opacity-90 pt-0.5">
                          Acolhimentos: {msg.reactions.length}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {activeTypers.length > 0 && (
                <p className="text-xs text-[#6B7B74] dark:text-[#84968F] italic">
                  {activeTypers.map((t) => t.displayName).join(', ')} está digitando...
                </p>
              )}
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSend}
              className="px-4 py-3 border-t border-[#e9edef] dark:border-[#26343d] bg-[#f0f2f5] dark:bg-[#202c33] space-y-2"
            >
              {replyTo && (
                <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#EFF3F1] dark:bg-[#192420] text-xs">
                  <span className="truncate">Respondendo a {replyTo.senderName}: {replyTo.body}</span>
                  <button type="button" onClick={() => setReplyTo(null)} className="underline ml-2">
                    Cancelar
                  </button>
                </div>
              )}
              {activeConversation.type === 'group' && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE]">
                    <Sparkles className="w-4 h-4 text-[#7562C7]" />
                    Responder com agente
                    <select
                      value={selectedAgentId}
                      onChange={(e) => setSelectedAgentId(e.target.value)}
                      disabled={callingAgent}
                      className="min-h-[36px] max-w-[220px] px-2.5 rounded-lg bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#393052] text-xs"
                    >
                      <option value="">Somente pessoas</option>
                      {CHAT_AGENTS.map((agent) => (
                        <option key={agent.id} value={agent.id}>{agent.name} — {agent.specialty}</option>
                      ))}
                    </select>
                  </label>
                  {selectedAgentId && (
                    <span className="text-[11px] text-[#7562C7] dark:text-[#B9AAFF]">
                      A resposta será publicada neste grupo. Só a mensagem enviada será compartilhada com a IA; o histórico anterior não é enviado.
                    </span>
                  )}
                </div>
              )}
              {callingAgent && (
                <p className="text-xs text-[#7562C7] dark:text-[#B9AAFF] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse" /> O agente está preparando uma resposta para o grupo...
                </p>
              )}
              {attachmentName && (
                <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#EFF3F1] dark:bg-[#192420] text-xs">
                  <span>Anexo pronto: {attachmentName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachmentUrl('');
                      setAttachmentName('');
                    }}
                    className="text-red-600"
                  >
                    Remover
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <label className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] cursor-pointer hover:bg-[#EFF3F1] dark:hover:bg-[#192420]">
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
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder="Digite sua mensagem..."
                  className="flex-1 min-h-[44px] px-5 py-2 rounded-full bg-white dark:bg-[#2a3942] border border-transparent text-sm text-[#111b21] dark:text-[#e9edef] placeholder:text-[#667781]"
                />
                <button
                  type="submit"
                  disabled={callingAgent}
                  className="min-h-[44px] min-w-[44px] px-4 py-2 rounded-full bg-[#00a884] hover:bg-[#008f70] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Enviar</span>
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {/* New Direct Chat Modal */}
      {showNewDmModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-semibold">Nova conversa</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleStartAIConversation('')}
                className="min-h-[44px] px-3 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                Assistente geral
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowNewDmModal(false);
                  onNavigate('groups');
                }}
                className="min-h-[44px] px-3 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm font-medium inline-flex items-center justify-center gap-2"
              >
                <Users className="w-4 h-4" />
                Ver grupos
              </button>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#4A5A54] dark:text-[#A3B5AE]">Chamar um agente especialista</p>
              <div className="max-h-52 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CHAT_AGENTS.map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => void handleStartAIConversation(agent.id)}
                    className="text-left p-3 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:border-[#7562C7] hover:bg-[#F6F8F7] dark:hover:bg-[#192420] transition-colors"
                  >
                    <span className="block text-sm font-semibold">{agent.name}</span>
                    <span className="block text-xs text-[#6B7B74] dark:text-[#84968F] mt-0.5">{agent.specialty}</span>
                    <span className="block text-[11px] text-[#7562C7] dark:text-[#B9AAFF] mt-2">Chamar agente →</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#4A5A54] dark:text-[#A3B5AE]">Abrir conversa de grupo</p>
              <div className="max-h-36 overflow-y-auto divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
                {groups.filter((group) => !group.isDemo).length === 0 ? (
                  <p className="py-3 text-xs text-[#6B7B74] dark:text-[#84968F]">Nenhum grupo disponível no momento.</p>
                ) : groups.filter((group) => !group.isDemo).map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => void handleOpenGroup(group)}
                    className="w-full text-left py-2.5 px-2 hover:bg-[#F6F8F7] dark:hover:bg-[#0D1311] flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium truncate">{group.name}</span>
                      <span className="block text-xs text-[#6B7B74] dark:text-[#84968F] truncate">{group.description}</span>
                    </span>
                    <span className="text-xs text-[#1E6B5C] dark:text-[#4DB69F] font-medium shrink-0">Abrir</span>
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs font-semibold text-[#4A5A54] dark:text-[#A3B5AE]">Convidar uma pessoa da comunidade</p>
            {newDmError && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {newDmError}
              </div>
            )}
            <div className="max-h-72 overflow-y-auto divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
              {directoryUsersError ? (
                <p role="alert" className="py-4 text-sm text-red-700 dark:text-red-300">
                  Não foi possível carregar os membros: {directoryUsersError}
                </p>
              ) : availableDirectUsers.length === 0 ? (
                <div className="py-5 text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
                  <p className="font-medium text-[#263A33] dark:text-[#E5EEE9]">Nenhum outro membro disponível.</p>
                  <p className="mt-1">Para iniciar uma conversa privada, outra pessoa precisa criar uma conta, confirmar o e-mail e concluir o cadastro na comunidade.</p>
                </div>
              ) : availableDirectUsers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => handleStartDirect(u)}
                    className="w-full text-left py-3 px-2 hover:bg-[#F6F8F7] dark:hover:bg-[#0D1311] flex items-center justify-between"
                  >
                    <div>
                      <p className="text-sm font-medium">{u.displayName}</p>
                      {u.showCity && u.city && (
                        <p className="text-xs text-[#6B7B74]">{u.city}{u.state ? `, ${u.state}` : ''}</p>
                      )}
                    </div>
                    <span className="text-xs text-[#1E6B5C] dark:text-[#4DB69F] font-medium">
                      Conversar
                    </span>
                  </button>
                ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowNewDmModal(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm"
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
