import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ClipboardList,
  ExternalLink,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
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
  onActiveThreadChange?: (threadId: string | null) => void;
}

const SPECIALIST_AGENTS = [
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
];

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
  onActiveThreadChange,
}) => {
  const [threads, setThreads] = useState<AIConversation[]>([]);
  const [localActiveThreadId, setLocalActiveThreadId] = useState<string | null>(null);
  const activeThreadId = controlledThreadId !== undefined ? controlledThreadId : localActiveThreadId;
  const setActiveThreadId = (threadId: string | null) => {
    if (controlledThreadId === undefined) setLocalActiveThreadId(threadId);
    onActiveThreadChange?.(threadId);
  };
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [lastCitations, setLastCitations] = useState<RagCitationItem[]>([]);
  const [prompt, setPrompt] = useState('');
  const [deepAnalysis, setDeepAnalysis] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState(initialAgentId);
  const [sending, setSending] = useState(false);
  const [serviceNotice, setServiceNotice] = useState<string | null>(null);
  const [emergencyBanner, setEmergencyBanner] = useState<string | null>(null);

  // Consultation prep tool
  const [showPrepModal, setShowPrepModal] = useState(false);
  const [prepSpecialty, setPrepSpecialty] = useState('Neuropediatria');
  const [prepObs, setPrepObs] = useState('');

  useEffect(() => {
    setSelectedAgentId(initialAgentId);
  }, [initialAgentId]);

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
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AIConversation, 'id'>),
          }))
          .sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt));
        setThreads(list);
        if (!activeThreadId && list.length > 0) {
          setActiveThreadId(list[0].id);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'ai_conversations');
      },
    );
  }, [profile.uid]);

  useEffect(() => {
    if (!activeThreadId) {
      setMessages([]);
      return;
    }
    setMessages([]);
    const q = query(
      collection(db, 'ai_conversations', activeThreadId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(60),
    );
    return onSnapshot(
      q,
      (snap) => {
        setMessages(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AIMessage, 'id'>) })),
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `ai_conversations/${activeThreadId}/messages`);
      },
    );
  }, [activeThreadId]);

  const sendQuestion = async (textToAsk: string, customEndpoint?: { specialty: string; observations: string }) => {
    const clean = textToAsk.trim();
    if (!clean && !customEndpoint) return;

    setSending(true);
    setServiceNotice(null);
    setEmergencyBanner(null);

    try {
      let threadId = activeThreadId;
      if (!threadId) {
        threadId = await createAIConversation(
          profile.uid,
          customEndpoint ? `Consulta: ${customEndpoint.specialty}` : clean.slice(0, 60),
        );
        setActiveThreadId(threadId);
      }

      const displayUserMsg = customEndpoint
        ? `Organizar dúvidas para consulta com ${customEndpoint.specialty}: ${customEndpoint.observations}`
        : clean;

      await appendAIMessage(threadId, {
        role: 'user',
        content: displayUserMsg,
      });

      const historyPayload = messages.slice(-6).map((m) => ({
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
              ...(selectedAgentId ? { agentId: selectedAgentId } : {}),
            }),
          });

      const data = await res.json();
      if (!res.ok) {
        setServiceNotice(
          data.error || 'O assistente NVIDIA Nemotron está temporariamente indisponível. Tente novamente em instantes.',
        );
        return;
      }

      if (data.fallbackUsed) {
        setServiceNotice(
          `Resposta entregue pelo modelo de fallback (${data.modelUsed}) para manter o atendimento contínuo.`,
        );
      }
      if (data.emergencyGuidance) {
        setEmergencyBanner(data.emergencyGuidance);
      }

      const citations: RagCitationItem[] = Array.isArray(data.citations) ? data.citations : [];
      setLastCitations(citations);

      await appendAIMessage(threadId, {
        role: 'assistant',
        content: data.answer,
        modelUsed: data.modelUsed,
        fallbackUsed: Boolean(data.fallbackUsed),
        citations: citations.map((c) => `${c.title} (${c.sourceName})`),
        specialistsUsed: Array.isArray(data.specialistsUsed) ? data.specialistsUsed.slice(0, 3) : [],
      });

      setPrompt('');
    } catch (err: unknown) {
      setServiceNotice(
        err instanceof Error ? err.message : 'Não foi possível conectar ao assistente neste momento.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Sidebar: Threads & Safety Boundaries */}
      {!embedded && <aside className="lg:col-span-4 space-y-4">
        <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Conversas com o Assistente</h2>
            <button
              type="button"
              onClick={async () => {
                const id = await createAIConversation(profile.uid, 'Nova orientação');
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
          <p>
            Seus dados pessoais são minimizados antes da chamada e mensagens privadas de outros usuários nunca são acessadas pela IA.
          </p>
        </div>
      </aside>}

      {/* Main Assistant Conversation */}
      <section className={`${embedded ? 'lg:col-span-12' : 'lg:col-span-8'} bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl flex flex-col min-h-[600px]`}>
        <div className="p-5 border-b border-[#DDE5E1] dark:border-[#24332D] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
              Assistente de Apoio e Orientação (NVIDIA Nemotron)
            </h3>
            <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
              Respostas fundamentadas em legislação brasileira e materiais revisados da biblioteca.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('library')}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Abrir biblioteca
          </button>
        </div>

        <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[450px]">
          {messages.length === 0 && (
            <div className="space-y-4 py-4">
              <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
                Pergunte sobre direitos, inclusão escolar, termos técnicos ou peça ajuda para organizar suas dúvidas antes de uma consulta. Exemplos para começar:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {SUGGESTED_PROMPTS.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => sendQuestion(sp)}
                    className="text-left p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] hover:border-[#1E6B5C] text-xs leading-relaxed transition-colors"
                  >
                    {sp}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-2xl p-4 space-y-2 ${
                  m.role === 'user'
                    ? 'bg-[#1E6B5C] text-white'
                    : 'bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D]'
                }`}
              >
                <p className="text-sm leading-relaxed whitespace-pre-line">{m.content}</p>
                {m.role === 'assistant' && m.specialistsUsed && m.specialistsUsed.length > 0 && (
                  <p className="text-[11px] text-[#6B7B74] dark:text-[#84968F]">
                    Áreas consultadas: {m.specialistsUsed.join(' · ')}
                  </p>
                )}
                {m.role === 'assistant' && m.modelUsed && (
                  <p className="text-[11px] text-[#6B7B74] dark:text-[#84968F]">
                    Modelo: {m.modelUsed}
                    {m.fallbackUsed ? ' · Fallback acionado' : ''}
                  </p>
                )}
                {m.citations && m.citations.length > 0 && (
                  <div className="pt-2 border-t border-[#DDE5E1] dark:border-[#24332D] text-[11px] text-[#4A5A54] dark:text-[#A3B5AE] space-y-1">
                    <p className="font-semibold">Fontes consultadas na biblioteca:</p>
                    {m.citations.map((c, idx) => (
                      <p key={idx}>· {c}</p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {lastCitations.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] border border-[#DDE5E1] dark:border-[#24332D] space-y-1.5 text-xs">
              <p className="font-semibold">Links das referências citadas:</p>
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

        {emergencyBanner && (
          <div className="mx-5 mb-3 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300">
            {emergencyBanner}
          </div>
        )}

        {serviceNotice && (
          <div className="mx-5 mb-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{serviceNotice}</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(prompt);
          }}
          className="p-4 border-t border-[#DDE5E1] dark:border-[#24332D] space-y-2"
        >
          <label className="flex flex-wrap items-center gap-2 text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
            <Sparkles className="w-4 h-4 text-[#7562C7]" />
            Agente especialista
            <select
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value)}
              disabled={sending}
              className="min-h-[36px] max-w-full px-3 rounded-lg bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#393052] text-xs"
            >
              <option value="">Assistente geral · Nemotron</option>
              {SPECIALIST_AGENTS.map((agent) => (
                <option key={agent.id} value={agent.id}>{agent.name} — {agent.specialty}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-[#4A5A54] dark:text-[#A3B5AE] cursor-pointer">
            <input
              type="checkbox"
              checked={deepAnalysis}
              onChange={(e) => setDeepAnalysis(e.target.checked)}
            />
            <span>Modo análise aprofundada (usa modelo especializado quando habilitado na administração)</span>
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Escreva sua dúvida sobre TEA, direitos, escola ou biblioteca..."
              className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <button
              type="submit"
              disabled={sending}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              <span>{sending ? 'Consultando...' : 'Perguntar'}</span>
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
