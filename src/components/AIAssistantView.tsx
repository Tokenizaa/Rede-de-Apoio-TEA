import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Bot,
  ClipboardList,
  ExternalLink,
  Info,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import {
  buildSpecialistThreadTitle,
  findSpecialistAgent,
  inferSpecialistIdFromTitle,
  SPECIALIST_AGENT_CATALOG,
} from '../constants/agents';
import { authFetch, db, handleFirestoreError, OperationType, readApiResponse } from '../lib/firebase';
import {
  buildPrivateAIOverlayMessages,
  createClientRequestId,
  formatPersistenceWarning,
  mergeWithEphemeralMessages,
  type ReturnedPersistedPrivateAIMessage,
} from '../utils/agentReplyOverlay';
import {
  appendAIMessage,
  createAIConversation,
  deleteAIConversation,
} from '../services/firestoreService';
import type {
  ActiveTab,
  AIConversation,
  AIMessage,
  PublicProfile,
  RagCitationItem,
} from '../types/domain';

interface AIAssistantViewProps {
  profile: PublicProfile;
  onNavigate: (tab: ActiveTab) => void;
  initialAgentId?: string;
  embedded?: boolean;
  activeThreadId?: string | null;
  activeThreadTitle?: string;
  onActiveThreadChange?: (threadId: string | null) => void;
  onAgentChange?: (agentId: string) => void;
  onBackToList?: () => void;
  onToggleDetails?: () => void;
  showDetailsToggle?: boolean;
  externalPrepTrigger?: number;
}

const SUGGESTED_PROMPTS = [
  'Quais são os direitos escolares garantidos pela Lei Berenice Piana e LBI?',
  'Como funciona a emissão gratuita da CIPTEA e para que ela serve?',
  'A Comunicação Aumentativa e Alternativa (CAA) atrapalha o desenvolvimento da fala?',
  'Quais grupos da rede ajudam famílias recém-diagnosticadas e na seletividade alimentar?',
];

export const AIAssistantView: React.FC<AIAssistantViewProps> = ({
  profile,
  onNavigate,
  initialAgentId = '',
  embedded = false,
  activeThreadId: controlledThreadId,
  activeThreadTitle,
  onActiveThreadChange,
  onAgentChange,
  onBackToList,
  onToggleDetails,
  showDetailsToggle = false,
  externalPrepTrigger = 0,
}) => {
  const [threads, setThreads] = useState<AIConversation[]>([]);
  const [localActiveThreadId, setLocalActiveThreadId] = useState<string | null>(null);
  const activeThreadId = controlledThreadId !== undefined ? controlledThreadId : localActiveThreadId;
  const activeThreadIdRef = useRef<string | null>(activeThreadId);
  activeThreadIdRef.current = activeThreadId;

  const setActiveThreadId = (threadId: string | null) => {
    if (controlledThreadId === undefined) setLocalActiveThreadId(threadId);
    onActiveThreadChange?.(threadId);
  };

  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [ephemeralMessages, setEphemeralMessages] = useState<AIMessage[]>([]);
  const [lastCitations, setLastCitations] = useState<RagCitationItem[]>([]);
  const [prompt, setPrompt] = useState('');
  const [deepAnalysis, setDeepAnalysis] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState(initialAgentId);
  const [sending, setSending] = useState(false);
  const [serviceNotice, setServiceNotice] = useState<string | null>(null);
  const [emergencyBanner, setEmergencyBanner] = useState<string | null>(null);

  // Consultation prep modal
  const [showPrepModal, setShowPrepModal] = useState(false);
  const [prepSpecialty, setPrepSpecialty] = useState('Neuropediatria');
  const [prepObs, setPrepObs] = useState('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedAgentId(initialAgentId);
  }, [initialAgentId]);

  useEffect(() => {
    if (externalPrepTrigger > 0) {
      setShowPrepModal(true);
    }
  }, [externalPrepTrigger]);

  // Only maintain local thread list listener in standalone (non-embedded) mode
  useEffect(() => {
    if (embedded) return;
    setThreads([]);
    setMessages([]);
    setEphemeralMessages([]);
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
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AIConversation, 'id'>),
          }))
          .filter((t) => t.ownerUid === profile.uid)
          .sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt));
        setThreads(list);
        if (!activeThreadIdRef.current && list.length > 0) {
          setActiveThreadId(list[0].id);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'ai_conversations');
      },
    );
  }, [profile.uid, embedded]);

  useEffect(() => {
    setLastCitations([]);
    setServiceNotice(null);
    setEmergencyBanner(null);

    if (!activeThreadId) {
      setMessages([]);
      setEphemeralMessages([]);
      return;
    }
    setMessages([]);
    setEphemeralMessages([]);
    const q = query(
      collection(db, 'ai_conversations', activeThreadId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(80),
    );
    return onSnapshot(
      q,
      (snap) => {
        const nextMessages = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AIMessage, 'id'>) }));
        setMessages(nextMessages);
        const ids = new Set(nextMessages.map((item) => item.id));
        setEphemeralMessages((prev) => (prev.length === 0 ? prev : prev.filter((item) => !ids.has(item.id))));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `ai_conversations/${activeThreadId}/messages`);
      },
    );
  }, [activeThreadId]);

  const displayedMessages = useMemo(
    () => mergeWithEphemeralMessages(messages, ephemeralMessages),
    [messages, ephemeralMessages],
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [displayedMessages.length, sending]);

  const effectiveAgent = useMemo(
    () =>
      findSpecialistAgent(selectedAgentId)
      ?? findSpecialistAgent(inferSpecialistIdFromTitle(activeThreadTitle)),
    [selectedAgentId, activeThreadTitle],
  );

  const effectiveAgentId = selectedAgentId || inferSpecialistIdFromTitle(activeThreadTitle);

  const quickPrompts = useMemo(() => {
    if (effectiveAgent?.suggestedPrompts?.length) {
      return [...effectiveAgent.suggestedPrompts, ...SUGGESTED_PROMPTS.slice(0, 2)];
    }
    return SUGGESTED_PROMPTS;
  }, [effectiveAgent]);

  const sendQuestion = async (
    textToAsk: string,
    customEndpoint?: { specialty: string; observations: string },
  ) => {
    const clean = textToAsk.trim();
    if (!clean && !customEndpoint) return;

    setSending(true);
    setServiceNotice(null);
    setEmergencyBanner(null);

    try {
      let threadId = activeThreadId;
      if (!threadId) {
        const title = customEndpoint
          ? `Consulta: ${customEndpoint.specialty}`
          : buildSpecialistThreadTitle(effectiveAgentId);
        threadId = await createAIConversation(profile.uid, title);
        setActiveThreadId(threadId);
      }

      const displayUserMsg = customEndpoint
        ? `Organizar dúvidas para consulta com ${customEndpoint.specialty}: ${customEndpoint.observations}`
        : clean;

      await appendAIMessage(threadId, {
        role: 'user',
        content: displayUserMsg,
      });
      // The user message is now safely persisted in Firestore; clear the composer
      // before calling the AI API so a server failure does not leave a sent draft.
      if (!customEndpoint) setPrompt('');

      const clientRequestId = createClientRequestId();
      const historyPayload = displayedMessages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = customEndpoint
        ? await authFetch('/api/ai/prep-consultation', {
            method: 'POST',
            body: JSON.stringify({ ...customEndpoint, aiConversationId: threadId, clientRequestId }),
          })
        : await authFetch('/api/ai/chat', {
            method: 'POST',
            body: JSON.stringify({
              message: clean,
              aiConversationId: threadId,
              clientRequestId,
              history: historyPayload,
              taskKind: deepAnalysis ? 'complex_analysis' : 'general',
              ...(effectiveAgentId ? { agentId: effectiveAgentId } : {}),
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
        persisted?: boolean;
        persistenceError?: string;
        persistedMessages?: ReturnedPersistedPrivateAIMessage[];
        answer: string;
      }>(res);
      if (!res.ok) {
        setServiceNotice(
          data.error
            || 'O assistente NVIDIA Nemotron está temporariamente indisponível. Tente novamente em instantes.',
        );
        return;
      }

      if (data.emergencyGuidance) {
        setEmergencyBanner(data.emergencyGuidance);
      }

      const citations: RagCitationItem[] = Array.isArray(data.citations) ? data.citations : [];
      setLastCitations(citations);

      const overlayMessages = buildPrivateAIOverlayMessages({
        clientRequestId,
        answer: data.answer,
        modelUsed: data.modelUsed,
        fallbackUsed: data.fallbackUsed,
        respondingAgent: data.respondingAgent,
        agentTurns: data.agentTurns,
        citations,
        persisted: data.persisted,
        persistenceError: data.persistenceError,
        persistedMessages: data.persistedMessages,
      });

      if (overlayMessages.length === 0) {
        setServiceNotice('O assistente não retornou texto nesta tentativa. Tente enviar novamente.');
        return;
      }

      let clientSaved = false;
      let clientSaveError: string | undefined;
      let displayOverlay = overlayMessages;

      if (data.persisted !== true) {
        try {
          const savedOverlay = [];
          for (const msg of overlayMessages) {
            const savedId = await appendAIMessage(threadId, {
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
          console.warn('[AIAssistantView] Falha ao salvar resposta da IA via sessão do usuário:', saveErr);
        }
      }

      if (!activeThreadIdRef.current || activeThreadIdRef.current === threadId) {
        setEphemeralMessages((prev) => mergeWithEphemeralMessages(prev, displayOverlay));
      }

      if (data.persisted !== true && !clientSaved) {
        setServiceNotice(formatPersistenceWarning(clientSaveError || data.persistenceError));
      } else if (data.fallbackUsed) {
        setServiceNotice(
          `Resposta entregue pelo modelo de fallback (${data.modelUsed}) para manter o atendimento contínuo.`,
        );
      }

      setPrompt('');
    } catch (err: unknown) {
      setServiceNotice(
        err instanceof Error ? err.message : 'Não foi possível conectar ao assistente neste momento.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleAgentSelectChange = (nextId: string) => {
    setSelectedAgentId(nextId);
    onAgentChange?.(nextId);
  };

  return (
    <div className={embedded ? 'flex-1 flex flex-col min-h-0 h-full' : 'grid grid-cols-1 lg:grid-cols-12 gap-6'}>
      {/* Standalone left sidebar only when NOT embedded inside Mensagens */}
      {!embedded && (
        <aside className="lg:col-span-4 space-y-4">
          <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Conversas com o Assistente</h2>
              <button
                type="button"
                onClick={async () => {
                  const id = await createAIConversation(profile.uid, 'Assistente geral');
                  setActiveThreadId(id);
                  setLastCitations([]);
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#1E6B5C] text-white text-xs font-medium inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Nova
              </button>
            </div>

            <div className="space-y-1 max-h-56 overflow-y-auto">
              {threads.length === 0 ? (
                <p className="text-xs text-[#6B7B74] dark:text-[#84968F] py-2">
                  Suas conversas privadas com a IA ficam isoladas e visíveis apenas para você.
                </p>
              ) : (
                threads.map((t) => (
                  <div key={t.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setActiveThreadId(t.id)}
                      className={`flex-1 min-w-0 text-left px-3 py-2 rounded-xl text-xs font-medium truncate transition-colors ${
                        activeThreadId === t.id
                          ? 'bg-[#EFF3F1] dark:bg-[#192420] text-[#14201C] dark:text-[#EDF2EF]'
                          : 'text-[#4A5A54] dark:text-[#A3B5AE] hover:bg-[#F6F8F7] dark:hover:bg-[#0D1311]'
                      }`}
                    >
                      {t.title}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteAIConversation(t.id);
                        if (activeThreadId === t.id) setActiveThreadId(null);
                      }}
                      aria-label="Excluir conversa"
                      className="p-2 rounded-lg text-[#6B7B74] hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowPrepModal(true)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              <ClipboardList className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
              Organizar dúvidas para consulta
            </button>
          </div>

          <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-4 space-y-2.5 text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
            <div className="flex items-center gap-2 font-semibold text-[#14201C] dark:text-[#EDF2EF]">
              <ShieldCheck className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
              <span>Compromissos de responsabilidade</span>
            </div>
            <p>
              O assistente utiliza NVIDIA Nemotron com busca semântica na Biblioteca Confiável. Ele nunca realiza diagnósticos, não prescreve medicamentos e não substitui médicos, psicólogos ou terapeutas.
            </p>
          </div>
        </aside>
      )}

      {/* Main Assistant Conversation */}
      <section
        className={
          embedded
            ? 'flex-1 flex flex-col min-h-0 bg-white dark:bg-[#111b21]'
            : 'lg:col-span-8 bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl flex flex-col min-h-[600px]'
        }
      >
        {/* Thread Header */}
        <div className="px-4 py-3 border-b border-[#DDE5E1] dark:border-[#24332D] bg-white dark:bg-[#141D1A] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBackToList && (
              <button
                type="button"
                onClick={onBackToList}
                aria-label="Voltar para lista de conversas"
                className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="w-9 h-9 rounded-full bg-[#F0EDFF] dark:bg-[#231E3A] text-[#5B47B0] dark:text-[#C5B8FF] flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate text-[#14201C] dark:text-[#EDF2EF]">
                {effectiveAgent
                  ? `${effectiveAgent.name} · ${effectiveAgent.specialty}`
                  : activeThreadTitle || 'Assistente geral · NVIDIA Nemotron'}
              </h3>
              <p className="text-xs text-[#6B7B74] dark:text-[#84968F] truncate">
                {effectiveAgent
                  ? effectiveAgent.description
                  : 'Orientações com fontes da biblioteca · histórico privado'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowPrepModal(true)}
              className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF3F1] dark:hover:bg-[#192420] whitespace-nowrap"
            >
              <ClipboardList className="w-3.5 h-3.5 text-[#1E6B5C] dark:text-[#4DB69F]" />
              <span className="hidden md:inline">Preparar consulta</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('library')}
              className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF3F1] dark:hover:bg-[#192420] whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#1E6B5C] dark:text-[#4DB69F]" />
              <span className="hidden sm:inline">Biblioteca</span>
            </button>
            {showDetailsToggle && onToggleDetails && (
              <button
                type="button"
                onClick={onToggleDetails}
                aria-label="Detalhes da conversa"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
              >
                <Info className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Message Stream */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 bg-[#F7F9F8] dark:bg-[#0D1311]">
          {displayedMessages.length === 0 && (
            <div className="space-y-4 py-2 max-w-2xl mx-auto">
              <div className="p-4 rounded-2xl bg-[#F4F2FF] dark:bg-[#1D1930] border border-[#E0DAFF] dark:border-[#342D54] space-y-1.5">
                <p className="text-xs font-semibold text-[#533FA3] dark:text-[#C5B8FF]">
                  {effectiveAgent
                    ? `Conversa iniciada com ${effectiveAgent.name} (${effectiveAgent.specialty})`
                    : 'Assistente geral · Coordenação multidisciplinar'}
                </p>
                <p className="text-sm text-[#282044] dark:text-[#E9E3FF] leading-relaxed">
                  {effectiveAgent
                    ? `${effectiveAgent.description} Pergunte o que precisar sobre este tema sem informar nomes completos ou dados identificáveis de crianças.`
                    : 'Pergunte sobre direitos, inclusão escolar, comunicação, benefícios ou peça ajuda para organizar suas dúvidas antes de uma consulta.'}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {quickPrompts.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendQuestion(sp)}
                    className="text-left p-3.5 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] hover:border-[#1E6B5C] text-xs leading-relaxed transition-colors"
                  >
                    {sp}
                  </button>
                ))}
              </div>
            </div>
          )}

          {displayedMessages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] sm:max-w-[78%] rounded-2xl px-4 py-3 space-y-2 ${
                  m.role === 'user'
                    ? 'bg-[#1E6B5C] text-white'
                    : 'bg-[#F4F2FF] dark:bg-[#1D1930] text-[#221B3A] dark:text-[#ECE8FF] border border-[#DFD8FF] dark:border-[#342D54]'
                }`}
              >
                {m.role === 'assistant' && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#533FA3] dark:text-[#C5B8FF]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {m.modelUsed
                        ? m.modelUsed
                        : effectiveAgent
                          ? `${effectiveAgent.name} — ${effectiveAgent.specialty}`
                          : 'Assistente de Apoio'}
                      {m.fallbackUsed ? ' · Contingência ativa' : ''}
                    </span>
                  </div>
                )}
                <p className="text-sm leading-relaxed whitespace-pre-line">{m.content}</p>
                {m.citations && m.citations.length > 0 && (
                  <div className="pt-2 border-t border-[#DFD8FF] dark:border-[#342D54] text-[11px] opacity-85 space-y-1">
                    <p className="font-semibold">Fontes consultadas na biblioteca:</p>
                    {m.citations.map((c, idx) => (
                      <p key={idx}>· {c}</p>
                    ))}
                  </div>
                )}
                {m.ephemeral && (
                  <p
                    title={m.persistenceError || 'Resposta não salva no histórico permanente'}
                    className="text-[10px] font-medium text-amber-700 dark:text-amber-300"
                  >
                    Resposta não salva no histórico permanente
                  </p>
                )}
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex items-start">
              <div className="px-4 py-2.5 rounded-2xl bg-[#F4F2FF] dark:bg-[#1D1930] border border-[#DFD8FF] dark:border-[#342D54] text-xs text-[#533FA3] dark:text-[#C5B8FF]">
                {effectiveAgent
                  ? `${effectiveAgent.name} está consultando a biblioteca e preparando sua resposta...`
                  : 'Consultando a biblioteca e preparando orientação...'}
              </div>
            </div>
          )}

          {lastCitations.length > 0 && (
            <div className="p-3.5 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] space-y-1.5 text-xs">
              <p className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">Links das referências citadas:</p>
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
          <div ref={messagesEndRef} />
        </div>

        {emergencyBanner && (
          <div className="mx-4 mt-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300">
            {emergencyBanner}
          </div>
        )}

        {serviceNotice && (
          <div className="mx-4 mt-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{serviceNotice}</span>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(prompt);
          }}
          className="p-3 sm:p-4 border-t border-[#DDE5E1] dark:border-[#24332D] bg-white dark:bg-[#141D1A] space-y-2.5 shrink-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
              <Sparkles className="w-3.5 h-3.5 text-[#5B47B0] dark:text-[#C5B8FF] shrink-0" />
              <span className="whitespace-nowrap">Especialista:</span>
              <select
                value={effectiveAgentId}
                onChange={(e) => handleAgentSelectChange(e.target.value)}
                disabled={sending}
                className="min-h-[34px] max-w-[230px] px-2.5 rounded-lg bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
              >
                <option value="">Assistente geral · Coordenação</option>
                {SPECIALIST_AGENT_CATALOG.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name} — {agent.specialty}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-[#4A5A54] dark:text-[#A3B5AE] cursor-pointer">
              <input
                type="checkbox"
                checked={deepAnalysis}
                onChange={(e) => setDeepAnalysis(e.target.checked)}
              />
              <span>Análise aprofundada</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                effectiveAgent
                  ? `Escreva sua pergunta para ${effectiveAgent.name} (${effectiveAgent.specialty})...`
                  : 'Escreva sua dúvida sobre TEA, direitos, escola ou biblioteca...'
              }
              className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <button
              type="submit"
              disabled={sending || !prompt.trim()}
              className="min-h-[44px] px-4 sm:px-5 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">{sending ? 'Enviando...' : 'Enviar'}</span>
            </button>
          </div>
        </form>
      </section>

      {showPrepModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setShowPrepModal(false);
              await sendQuestion('', { specialty: prepSpecialty, observations: prepObs });
              setPrepObs('');
            }}
            className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-semibold">Organizar dúvidas para consulta profissional</h3>
            <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
              Descreva situações observadas no dia a dia (sem nomes ou dados sensíveis) para gerar um roteiro claro de perguntas ao especialista.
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
                Gerar roteiro de perguntas
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
