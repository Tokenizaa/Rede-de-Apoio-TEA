import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  BookOpen,
  ClipboardList,
  ExternalLink,
  Flag,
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
  Users,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { ProtectedAttachment } from './ProtectedAttachment';
import {
  appendAIMessage,
  blockUser,
  createAIConversation,
  createOrOpenDirectConversation,
  createReport,
  deleteAIConversation,
  sendChatMessage,
  toggleMessageReaction,
} from '../services/firestoreService';
import type {
  AIConversation,
  AIMessage,
  ChatMessage,
  Conversation,
  PublicProfile,
  RagCitationItem,
} from '../types/domain';

interface ConversationsHubProps {
  profile: PublicProfile;
  conversations: Conversation[];
  directoryUsers: PublicProfile[];
  blockedUids: Set<string>;
  realtimeConnected: boolean;
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onOpenDiscoverGroups: () => void;
  onOpenDiscoverLibrary: () => void;
}

const SUGGESTED_PROMPTS = [
  'Quais são os direitos escolares garantidos pela Lei Berenice Piana e LBI?',
  'Como funciona a emissão gratuita da CIPTEA e para que ela serve?',
  'A Comunicação Aumentativa e Alternativa (CAA) atrapalha o desenvolvimento da fala?',
  'Como organizar uma primeira conversa com a escola sobre adaptações sensoriais?',
];

export const ConversationsHub: React.FC<ConversationsHubProps> = ({
  profile,
  conversations,
  directoryUsers,
  blockedUids,
  realtimeConnected,
  activeConversationId,
  onSelectConversation,
  onOpenDiscoverGroups,
  onOpenDiscoverLibrary,
}) => {
  const [filterKind, setFilterKind] = useState<'all' | 'assistant' | 'direct' | 'group'>('all');
  const [selectedKind, setSelectedKind] = useState<'assistant' | 'conversation'>(() =>
    activeConversationId ? 'conversation' : 'assistant',
  );
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(() => Boolean(activeConversationId));

  // Human / group chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [showNewDmModal, setShowNewDmModal] = useState(false);
  const [reportText, setReportText] = useState('');
  const [showReportModal, setShowReportModal] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  // Assistant state (strictly isolated in ai_conversations)
  const [aiThreads, setAiThreads] = useState<AIConversation[]>([]);
  const [activeAiThreadId, setActiveAiThreadId] = useState<string | null>(null);
  const [aiMessages, setAiMessages] = useState<AIMessage[]>([]);
  const [lastCitations, setLastCitations] = useState<RagCitationItem[]>([]);
  const [aiPrompt, setAiPrompt] = useState('');
  const [deepAnalysis, setDeepAnalysis] = useState(false);
  const [aiSending, setAiSending] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiEmergencyBanner, setAiEmergencyBanner] = useState<string | null>(null);
  const [showPrepModal, setShowPrepModal] = useState(false);
  const [prepSpecialty, setPrepSpecialty] = useState('Neuropediatria');
  const [prepObs, setPrepObs] = useState('');

  useEffect(() => {
    if (activeConversationId) {
      setSelectedKind('conversation');
      setMobileShowThread(true);
    }
  }, [activeConversationId]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId],
  );

  // Live Firestore subscription for selected human/group conversation
  useEffect(() => {
    if (!activeConversationId || selectedKind !== 'conversation') {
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
        setMessages(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ChatMessage, 'id'>),
          })),
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `conversations/${activeConversationId}/messages`);
      },
    );

    updateDoc(doc(db, 'conversations', activeConversationId, 'members', profile.uid), {
      unreadCount: 0,
    }).catch(() => undefined);

    return unsub;
  }, [activeConversationId, selectedKind, profile.uid]);

  // Live Firestore subscription for private AI threads
  useEffect(() => {
    const q = query(
      collection(db, 'ai_conversations'),
      where('ownerUid', '==', profile.uid),
      limit(20),
    );
    const toMs = (ts: unknown): number =>
      ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function'
        ? (ts as { toMillis: () => number }).toMillis()
        : 0;
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AIConversation, 'id'>) }))
          .sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt));
        setAiThreads(list);
        if (!activeAiThreadId && list.length > 0) {
          setActiveAiThreadId(list[0].id);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'ai_conversations');
      },
    );
  }, [profile.uid]);

  // Live Firestore subscription for selected AI thread messages
  useEffect(() => {
    if (!activeAiThreadId) {
      setAiMessages([]);
      return;
    }
    const q = query(
      collection(db, 'ai_conversations', activeAiThreadId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(60),
    );
    return onSnapshot(
      q,
      (snap) => {
        setAiMessages(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AIMessage, 'id'>) })),
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `ai_conversations/${activeAiThreadId}/messages`);
      },
    );
  }, [activeAiThreadId]);

  const filteredConversations = useMemo(() => {
    if (filterKind === 'assistant') return [];
    if (filterKind === 'direct') return conversations.filter((c) => c.type === 'direct');
    if (filterKind === 'group') return conversations.filter((c) => c.type === 'group');
    return conversations;
  }, [conversations, filterKind]);

  const filteredMessages = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return messages.filter((m) => {
      if (blockedUids.has(m.senderUid)) return false;
      if (!q) return true;
      return m.body.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q);
    });
  }, [messages, blockedUids, historySearch]);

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

  const handleSendHumanMessage = async (e: React.FormEvent) => {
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

    await sendChatMessage({
      conversationId: activeConversationId,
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
  };

  const handleStartDirect = async (target: PublicProfile) => {
    const convId = await createOrOpenDirectConversation({
      myUid: profile.uid,
      myName: profile.displayName,
      otherUid: target.uid,
      otherName: target.displayName,
    });
    onSelectConversation(convId);
    setSelectedKind('conversation');
    setMobileShowThread(true);
    setShowNewDmModal(false);
  };

  const handleBlockOther = async () => {
    if (!activeConversation || activeConversation.type !== 'direct') return;
    const otherUid = activeConversation.participantUids.find((id) => id !== profile.uid);
    if (!otherUid) return;
    const otherUser = directoryUsers.find((u) => u.uid === otherUid);
    await blockUser(profile.uid, otherUid, otherUser?.displayName || 'Usuário');
    setStatusFeedback('Participante bloqueado. Mensagens dessa pessoa não aparecerão para você.');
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
    setStatusFeedback('Conversa encaminhada para revisão da moderação.');
  };

  const sendAiQuestion = async (
    textToAsk: string,
    customEndpoint?: { specialty: string; observations: string },
  ) => {
    const clean = textToAsk.trim();
    if (!clean && !customEndpoint) return;

    setAiSending(true);
    setAiNotice(null);
    setAiEmergencyBanner(null);

    try {
      let threadId = activeAiThreadId;
      if (!threadId) {
        threadId = await createAIConversation(
          profile.uid,
          customEndpoint ? `Consulta: ${customEndpoint.specialty}` : clean.slice(0, 60),
        );
        setActiveAiThreadId(threadId);
      }

      const displayUserMsg = customEndpoint
        ? `Organizar dúvidas para consulta com ${customEndpoint.specialty}: ${customEndpoint.observations}`
        : clean;

      await appendAIMessage(threadId, {
        role: 'user',
        content: displayUserMsg,
      });

      const historyPayload = aiMessages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = customEndpoint
        ? await authFetch('/api/ai/prep-consultation', {
            method: 'POST',
            body: JSON.stringify(customEndpoint),
          })
        : await authFetch('/api/ai/chat', {
            method: 'POST',
            body: JSON.stringify({
              message: clean,
              history: historyPayload,
              taskKind: deepAnalysis ? 'complex_analysis' : 'general',
            }),
          });

      const data = await res.json();
      if (!res.ok) {
        setAiNotice(
          data.error || 'O assistente está temporariamente indisponível. Tente novamente em instantes.',
        );
        return;
      }

      if (data.fallbackUsed) {
        setAiNotice(
          `Resposta entregue com modelo alternativo (${data.modelUsed}) para manter o apoio disponível.`,
        );
      }
      if (data.emergencyGuidance) {
        setAiEmergencyBanner(data.emergencyGuidance);
      }

      const citations: RagCitationItem[] = Array.isArray(data.citations) ? data.citations : [];
      setLastCitations(citations);

      await appendAIMessage(threadId, {
        role: 'assistant',
        content: data.answer,
        modelUsed: data.modelUsed,
        fallbackUsed: Boolean(data.fallbackUsed),
        citations: citations.map((c) => `${c.title} (${c.sourceName})`),
      });

      setAiPrompt('');
    } catch (err: unknown) {
      setAiNotice(
        err instanceof Error ? err.message : 'Não foi possível conectar ao assistente agora.',
      );
    } finally {
      setAiSending(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[640px]">
      {/* Left Unified Conversations Sidebar */}
      <aside
        className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#DDE5E1] dark:border-[#24332D] flex flex-col ${
          mobileShowThread ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-[#DDE5E1] dark:border-[#24332D] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Conversas</h2>
              <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                {realtimeConnected ? 'Sincronização em tempo real ativa' : 'Sem conexão com a internet'}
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

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {[
              { id: 'all' as const, label: 'Todas' },
              { id: 'assistant' as const, label: 'Assistente' },
              { id: 'direct' as const, label: 'Pessoas' },
              { id: 'group' as const, label: 'Grupos' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterKind(tab.id)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  filterKind === tab.id
                    ? 'bg-[#1E6B5C] text-white'
                    : 'bg-[#F6F8F7] dark:bg-[#0D1311] text-[#4A5A54] dark:text-[#A3B5AE] hover:text-[#14201C] dark:hover:text-[#EDF2EF]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
          {/* Integrated Assistente de Apoio Entry */}
          {(filterKind === 'all' || filterKind === 'assistant') && (
            <button
              type="button"
              onClick={() => {
                setSelectedKind('assistant');
                onSelectConversation(null);
                setMobileShowThread(true);
              }}
              className={`w-full text-left p-4 transition-colors ${
                selectedKind === 'assistant'
                  ? 'bg-[#EFF3F1] dark:bg-[#192420]'
                  : 'hover:bg-[#F6F8F7] dark:hover:bg-[#0D1311]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold inline-flex items-center gap-2 text-[#14201C] dark:text-[#EDF2EF]">
                  <Sparkles className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                  Assistente de Apoio
                </span>
                <span className="text-[11px] text-[#1E6B5C] dark:text-[#4DB69F] font-medium whitespace-nowrap">
                  Orientação
                </span>
              </div>
              <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE] truncate mt-1">
                Dúvidas sobre direitos, escola e biblioteca confiável
              </p>
            </button>
          )}

          {/* People & Group Chats */}
          {filteredConversations.map((conv) => {
            const selected = selectedKind === 'conversation' && conv.id === activeConversationId;
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => {
                  setSelectedKind('conversation');
                  onSelectConversation(conv.id);
                  setMobileShowThread(true);
                }}
                className={`w-full text-left p-4 transition-colors ${
                  selected
                    ? 'bg-[#EFF3F1] dark:bg-[#192420]'
                    : 'hover:bg-[#F6F8F7] dark:hover:bg-[#0D1311]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold truncate">{conv.title}</span>
                  <span className="text-[11px] text-[#6B7B74] dark:text-[#84968F] whitespace-nowrap">
                    {conv.type === 'group' ? 'Grupo' : 'Pessoa'}
                  </span>
                </div>
                <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE] truncate mt-1">
                  {conv.lastMessagePreview}
                </p>
              </button>
            );
          })}

          {filterKind !== 'assistant' && filteredConversations.length === 0 && (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm font-medium">
                {filterKind === 'group'
                  ? 'Nenhum grupo aberto nas conversas'
                  : filterKind === 'direct'
                    ? 'Nenhuma conversa com pessoas ainda'
                    : 'Nenhuma conversa com pessoas ou grupos'}
              </p>
              <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
                Converse em particular com outro responsável ou entre em um grupo de apoio temático.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowNewDmModal(true)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                >
                  Conversar com alguém
                </button>
                <button
                  type="button"
                  onClick={onOpenDiscoverGroups}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                >
                  Encontrar um grupo
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Right Unified Thread Canvas */}
      <section
        className={`lg:col-span-8 flex flex-col ${
          mobileShowThread ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {selectedKind === 'assistant' ? (
          <>
            {/* Assistant Thread Header */}
            <div className="p-4 border-b border-[#DDE5E1] dark:border-[#24332D] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="lg:hidden min-h-[40px] px-3 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                >
                  Voltar
                </button>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold flex items-center gap-1.5 truncate">
                    <Sparkles className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F] shrink-0" />
                    Assistente de Apoio
                  </h3>
                  <p className="text-xs text-[#6B7B74] dark:text-[#84968F] truncate">
                    Baseado na biblioteca confiável · Não realiza diagnósticos
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {aiThreads.length > 0 && (
                  <select
                    aria-label="Histórico com o assistente"
                    value={activeAiThreadId ?? ''}
                    onChange={(e) => setActiveAiThreadId(e.target.value || null)}
                    className="min-h-[36px] max-w-[160px] px-2.5 py-1 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                  >
                    {aiThreads.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const id = await createAIConversation(profile.uid, 'Nova orientação');
                    setActiveAiThreadId(id);
                    setLastCitations([]);
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nova
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrepModal(true)}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-[#1E6B5C] dark:text-[#4DB69F]" />
                  Preparar consulta
                </button>
                <button
                  type="button"
                  onClick={onOpenDiscoverLibrary}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Biblioteca
                </button>
                {activeAiThreadId && (
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteAIConversation(activeAiThreadId);
                      setActiveAiThreadId(null);
                    }}
                    aria-label="Excluir conversa com assistente"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-[#6B7B74] hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Assistant Messages Area */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 max-h-[430px]">
              {aiMessages.length === 0 && (
                <div className="space-y-4 py-2">
                  <div className="p-4 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs text-[#4A5A54] dark:text-[#A3B5AE] space-y-1">
                    <p className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                      Espaço privado de orientação
                    </p>
                    <p>
                      Suas conversas com o assistente ficam isoladas apenas para você e não acessam suas conversas com outras pessoas. Ele apoia com informações sobre direitos, inclusão escolar e termos técnicos, sem substituir profissionais.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SUGGESTED_PROMPTS.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => sendAiQuestion(sp)}
                        className="text-left p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] hover:border-[#1E6B5C] text-xs leading-relaxed transition-colors"
                      >
                        {sp}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {aiMessages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 space-y-2 ${
                      m.role === 'user'
                        ? 'bg-[#1E6B5C] text-white'
                        : 'bg-[#EFF3F1] dark:bg-[#192420] text-[#14201C] dark:text-[#EDF2EF]'
                    }`}
                  >
                    <p className="text-sm leading-relaxed whitespace-pre-line">{m.content}</p>
                    {m.citations && m.citations.length > 0 && (
                      <div className="pt-2 border-t border-[#DDE5E1] dark:border-[#24332D] text-[11px] text-[#4A5A54] dark:text-[#A3B5AE] space-y-1">
                        <p className="font-semibold">Fontes consultadas:</p>
                        {m.citations.map((c, idx) => (
                          <p key={idx}>· {c}</p>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {lastCitations.length > 0 && (
                <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] space-y-1.5 text-xs">
                  <p className="font-semibold">Referências recomendadas:</p>
                  {lastCitations.map((c) => (
                    <div key={c.docId} className="flex items-center justify-between gap-2">
                      <span className="truncate">{c.title}</span>
                      {c.sourceUrl && (
                        <a
                          href={c.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#1E6B5C] dark:text-[#4DB69F] inline-flex items-center gap-1 shrink-0 hover:underline"
                        >
                          Fonte <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {aiEmergencyBanner && (
              <div className="mx-4 mb-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300">
                {aiEmergencyBanner}
              </div>
            )}

            {aiNotice && (
              <div className="mx-4 mb-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiNotice}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendAiQuestion(aiPrompt);
              }}
              className="p-4 border-t border-[#DDE5E1] dark:border-[#24332D] space-y-2"
            >
              <label className="flex items-center gap-2 text-xs text-[#4A5A54] dark:text-[#A3B5AE] cursor-pointer">
                <input
                  type="checkbox"
                  checked={deepAnalysis}
                  onChange={(e) => setDeepAnalysis(e.target.checked)}
                />
                <span>Solicitar explicação mais detalhada</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Pergunte sobre direitos, escola ou rotina..."
                  className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
                <button
                  type="submit"
                  disabled={aiSending}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">{aiSending ? 'Enviando...' : 'Enviar'}</span>
                </button>
              </div>
            </form>
          </>
        ) : !activeConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <Users className="w-8 h-8 text-[#1E6B5C] dark:text-[#4DB69F]" />
            <h3 className="text-lg font-semibold">Selecione uma conversa</h3>
            <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE] max-w-md">
              Escolha o Assistente de Apoio, uma conversa privada ou um grupo na coluna ao lado.
            </p>
          </div>
        ) : (
          <>
            {/* Human / Group Thread Header */}
            <div className="p-4 border-b border-[#DDE5E1] dark:border-[#24332D] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="lg:hidden min-h-[40px] px-3 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                >
                  Voltar
                </button>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold truncate">{activeConversation.title}</h3>
                  <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                    {activeConversation.type === 'group' ? 'Chat do grupo' : 'Conversa privada'}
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
                    placeholder="Buscar na conversa"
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

            {/* Human / Group Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[430px]">
              {filteredMessages.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <MessageSquare className="w-7 h-7 text-[#6B7B74] mx-auto" />
                  <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
                    Nenhuma mensagem ainda. Escreva abaixo para iniciar a conversa.
                  </p>
                </div>
              ) : (
                filteredMessages.map((msg) => {
                  const isMine = msg.senderUid === profile.uid;
                  return (
                    <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-2.5 space-y-1.5 ${
                          isMine
                            ? 'bg-[#1E6B5C] text-white'
                            : 'bg-[#EFF3F1] dark:bg-[#192420] text-[#14201C] dark:text-[#EDF2EF]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 text-[11px] opacity-80">
                          <span className="font-semibold">{msg.senderName}</span>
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
                })
              )}
            </div>

            {/* Human / Group Composer */}
            <form
              onSubmit={handleSendHumanMessage}
              className="p-4 border-t border-[#DDE5E1] dark:border-[#24332D] space-y-2"
            >
              {replyTo && (
                <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#EFF3F1] dark:bg-[#192420] text-xs">
                  <span className="truncate">
                    Respondendo a {replyTo.senderName}: {replyTo.body}
                  </span>
                  <button type="button" onClick={() => setReplyTo(null)} className="underline ml-2">
                    Cancelar
                  </button>
                </div>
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
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Escreva sua mensagem..."
                  className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-1.5"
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
            <h3 className="text-lg font-semibold">Conversar com alguém</h3>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
              {directoryUsers.filter((u) => u.uid !== profile.uid && !blockedUids.has(u.uid)).length === 0 ? (
                <p className="py-6 text-xs text-center text-[#6B7B74]">
                  Nenhum outro membro disponível no momento.
                </p>
              ) : (
                directoryUsers
                  .filter((u) => u.uid !== profile.uid && !blockedUids.has(u.uid))
                  .map((u) => (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => handleStartDirect(u)}
                      className="w-full text-left py-3 px-2 hover:bg-[#F6F8F7] dark:hover:bg-[#0D1311] flex items-center justify-between"
                    >
                      <div>
                        <p className="text-sm font-medium">{u.displayName}</p>
                        {u.showCity && u.city && (
                          <p className="text-xs text-[#6B7B74]">
                            {u.city}
                            {u.state ? `, ${u.state}` : ''}
                          </p>
                        )}
                      </div>
                      <span className="text-xs text-[#1E6B5C] dark:text-[#4DB69F] font-medium">
                        Conversar
                      </span>
                    </button>
                  ))
              )}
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

      {/* Report Modal */}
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
              placeholder="Descreva o ocorrido para a moderação..."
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

      {/* Consultation Prep Modal */}
      {showPrepModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setShowPrepModal(false);
              await sendAiQuestion('', { specialty: prepSpecialty, observations: prepObs });
              setPrepObs('');
            }}
            className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-semibold">Organizar dúvidas para consulta</h3>
            <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
              Descreva situações do cotidiano (sem nomes ou dados sensíveis) para montar uma lista objetiva de perguntas ao especialista.
            </p>
            <select
              value={prepSpecialty}
              onChange={(e) => setPrepSpecialty(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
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
              placeholder="Ex.: Dificuldade com barulhos no refeitório escolar e dúvidas sobre adaptações sensoriais..."
              className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPrepModal(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium"
              >
                Gerar roteiro
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
