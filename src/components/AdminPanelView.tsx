import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  BadgeCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Cpu,
  FileCheck2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import {
  auditEditorialCatalog,
  EDITORIAL_AGENT_LABELS,
  INITIAL_EDITORIAL_CATALOG,
  isEditorialTransitionAllowed,
  resolveEffectiveEditorialStatus,
  type EditorialAuditReport,
  type EditorialCatalogItem,
  type EditorialStatus,
} from '../../shared/editorialCatalog';
import { SPECIALIST_AGENT_CATALOG } from '../constants/agents';
import { authFetch, db } from '../lib/firebase';
import {
  adminModeratePost,
  adminUpdateUserRole,
  adminVerifyProfessional,
  createEducationalContent,
  listAuditLogs,
  resolveModerationReport,
  seedInitialPlatformExamples,
  syncEditorialCatalogToFirestore,
  updateEditorialContentWorkflow,
  upsertEditorialContent,
} from '../services/firestoreService';
import type {
  CommunityEvent,
  CommunityPost,
  EducationalContent,
  ModerationReport,
  ProfessionalProfile,
  PublicProfile,
  SupportGroup,
  UserRole,
} from '../types/domain';

interface AdminPanelViewProps {
  currentUid: string;
  currentDisplayName: string;
  role: UserRole;
  posts: CommunityPost[];
  groups: SupportGroup[];
  professionals: ProfessionalProfile[];
  contents: EducationalContent[];
  events: CommunityEvent[];
  users: PublicProfile[];
}

interface AdminAIStatusResponse {
  config: {
    providerName: string;
    baseUrl: string;
    primaryModel: string;
    fallbackModel: string;
    specializedModel: string;
    enableSpecializedModel: boolean;
    timeoutMs: number;
    maxRetries: number;
    circuitFailureThreshold: number;
  };
  health: {
    provider: string;
    apiKeyConfigured: boolean;
    activePrimaryModel: string;
    activeFallbackModel: string;
    activeSpecializedModel: string;
    enableSpecializedModel: boolean;
    timeoutMs: number;
    overallStatus: string;
    lastConnectionTest: {
      testedAt: string;
      ok: boolean;
      modelUsed: string;
      latencyMs: number;
      message: string;
    } | null;
    models: Array<{
      modelId: string;
      circuitState: string;
      consecutiveFailures: number;
      totalRequests: number;
      successfulRequests: number;
      failedRequests: number;
      avgLatencyMs: number;
      lastLatencyMs: number | null;
      lastError: string | null;
      promptTokens: number;
      completionTokens: number;
    }>;
    errorRatePercent: number;
    totalTokensUsed: number;
    estimatedCostUsd: number;
    recentEvents: Array<{
      id: string;
      timestamp: string;
      fromModel: string;
      toModel: string | null;
      reason: string;
      latencyMs: number;
      outcome: string;
    }>;
  };
}

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUid,
  currentDisplayName,
  role,
  posts,
  groups,
  professionals,
  contents,
  events,
  users,
}) => {
  const [section, setSection] = useState<'ai' | 'moderation' | 'professionals' | 'library' | 'users' | 'audit'>('ai');
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [roleMap, setRoleMap] = useState<Record<string, UserRole>>({});
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; actorUid: string; action: string; targetPath: string; details?: string }>>([]);
  const [aiStatus, setAiStatus] = useState<AdminAIStatusResponse | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingManualLib, setSavingManualLib] = useState(false);
  const [syncingRag, setSyncingRag] = useState(false);
  const [busyModId, setBusyModId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState(false);

  // Editable AI Router Config
  const [primaryModel, setPrimaryModel] = useState('nvidia/nemotron-3.5-lightning-30b-a3b');
  const [fallbackModel, setFallbackModel] = useState('nvidia/nemotron-3.5-bolt-e4b');
  const [specializedModel, setSpecializedModel] = useState('nvidia/nemotron-3-super-120b-a12b');
  const [enableSpecialized, setEnableSpecialized] = useState(false);
  const [timeoutMs, setTimeoutMs] = useState(30000);

  // New library content form
  const [libTitle, setLibTitle] = useState('');
  const [libCategory, setLibCategory] = useState('Direitos e benefícios');
  const [libAuthor, setLibAuthor] = useState('');
  const [libSource, setLibSource] = useState('');
  const [libReviewer, setLibReviewer] = useState('');
  const [libSummary, setLibSummary] = useState('');
  const [libBody, setLibBody] = useState('');

  // Central Editorial & Daily AI Content Production state
  const [editorialStatusFilter, setEditorialStatusFilter] = useState<'all' | EditorialStatus>('all');
  const [editorialDayFilter, setEditorialDayFilter] = useState<'all' | number>('all');
  const [editorialBusyId, setEditorialBusyId] = useState<string | null>(null);
  const [syncingEditorial, setSyncingEditorial] = useState(false);
  const [auditReport, setAuditReport] = useState<EditorialAuditReport | null>(null);
  const [genAgentId, setGenAgentId] = useState('stella');
  const [genTopic, setGenTopic] = useState('');
  const [genType, setGenType] = useState<EducationalContent['contentType']>('guide');
  const [genNotes, setGenNotes] = useState('');
  const [generatingDraft, setGeneratingDraft] = useState(false);
  const [generatedPreview, setGeneratedPreview] = useState<EditorialCatalogItem | null>(null);

  const isAdmin = role === 'superadmin' || role === 'admin';
  const isModOrAdmin = isAdmin || role === 'moderator';

  const mergedEditorialItems = useMemo(() => {
    const now = new Date();
    const map = new Map<string, EducationalContent>();
    for (const item of INITIAL_EDITORIAL_CATALOG) {
      map.set(item.id, {
        ...item,
        status: resolveEffectiveEditorialStatus(item, now),
      });
    }
    for (const custom of contents) {
      const effective = resolveEffectiveEditorialStatus(
        {
          status: custom.status ?? 'published',
          scheduledFor: custom.scheduledFor,
          requiresEditorialValidation: Boolean(custom.requiresEditorialValidation),
          validationStatus: custom.validationStatus ?? 'validated',
          isOutdated: custom.isOutdated,
        },
        now,
      );
      map.set(custom.id, { ...custom, status: effective });
    }
    return Array.from(map.values()).sort((a, b) => {
      const dayDiff = (a.calendarDay ?? 99) - (b.calendarDay ?? 99);
      if (dayDiff !== 0) return dayDiff;
      return String(a.scheduleSlot || '').localeCompare(String(b.scheduleSlot || ''));
    });
  }, [contents]);

  const filteredEditorialItems = useMemo(() => {
    return mergedEditorialItems.filter((item) => {
      const st = item.status ?? 'published';
      if (editorialStatusFilter !== 'all' && st !== editorialStatusFilter) return false;
      if (editorialDayFilter !== 'all' && item.calendarDay !== editorialDayFilter) return false;
      return true;
    });
  }, [mergedEditorialItems, editorialStatusFilter, editorialDayFilter]);

  const loadAiStatus = async () => {
    if (!isAdmin) return;
    const res = await authFetch('/api/ai/admin/status');
    if (res.ok) {
      const data = (await res.json()) as AdminAIStatusResponse;
      setAiStatus(data);
      setPrimaryModel(data.config.primaryModel);
      setFallbackModel(data.config.fallbackModel);
      setSpecializedModel(data.config.specializedModel);
      setEnableSpecialized(data.config.enableSpecializedModel);
      setTimeoutMs(data.config.timeoutMs);
    }
  };

  useEffect(() => {
    if (!isModOrAdmin) return;
    getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(40)))
      .then((snap) =>
        setReports(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ModerationReport, 'id'>) }))),
      )
      .catch(() => undefined);
    if (isAdmin) {
      getDocs(query(collection(db, 'roles'), limit(100)))
        .then((snap) => {
          const nextMap: Record<string, UserRole> = {};
          snap.docs.forEach((d) => {
            const data = d.data() as { uid?: string; role?: UserRole };
            if (data.uid && data.role) nextMap[data.uid] = data.role;
          });
          setRoleMap(nextMap);
        })
        .catch(() => undefined);
      listAuditLogs().then(setAuditLogs).catch(() => undefined);
    }
    loadAiStatus();
  }, [isModOrAdmin, isAdmin]);

  if (!isModOrAdmin) {
    return (
      <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-8 text-center">
        <p className="text-base font-semibold">Acesso restrito</p>
        <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE] mt-1">
          Apenas moderadores e administradores verificados podem acessar este painel.
        </p>
      </div>
    );
  }

  const notifyInfo = (msg: string) => {
    setFeedbackError(false);
    setFeedback(msg);
  };

  const notifyErr = (err: unknown, fallback: string) => {
    setFeedbackError(true);
    setFeedback(err instanceof Error ? err.message : fallback);
  };

  const handleTestNvidia = async () => {
    setTestingConn(true);
    setFeedback(null);
    setFeedbackError(false);
    try {
      const res = await authFetch('/api/ai/admin/test', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        notifyErr(new Error(data.error || 'Falha no teste de conexão.'), 'Falha no teste de conexão.');
        return;
      }
      setAiStatus((prev) => (prev ? { ...prev, health: data.health } : prev));
      notifyInfo(data.testResult?.message || 'Teste executado.');
    } catch (error) {
      notifyErr(error, 'Erro ao testar conexão NVIDIA.');
    } finally {
      setTestingConn(false);
    }
  };

  const handleResetCircuit = async () => {
    setFeedback(null);
    setFeedbackError(false);
    try {
      const res = await authFetch('/api/ai/admin/reset-circuit', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        notifyErr(new Error(data.error || 'Não foi possível resetar o circuito.'), 'Não foi possível resetar o circuito.');
        return;
      }
      setAiStatus((prev) => (prev ? { ...prev, health: data.health } : prev));
      notifyInfo('Circuit breaker reiniciado para todos os modelos Nemotron.');
    } catch (error) {
      notifyErr(error, 'Erro ao reiniciar circuito.');
    }
  };

  const handleSyncRagLibrary = async () => {
    setSyncingRag(true);
    setFeedback(null);
    setFeedbackError(false);
    try {
      let synced = 0;
      for (const item of contents) {
        const res = await authFetch('/api/rag/ingest', {
          method: 'POST',
          body: JSON.stringify({
            id: item.id,
            title: item.title,
            category: item.category,
            author: item.author,
            sourceName: item.sourceName,
            sourceUrl: item.sourceUrl,
            publishedAt: item.publishedAt,
            technicalReviewer: item.technicalReviewer,
            body: item.body,
          }),
        });
        if (res.ok) synced += 1;
      }
      notifyInfo(`${synced} documento(s) da biblioteca sincronizados no índice RAG.`);
    } catch (error) {
      notifyErr(error, 'Erro ao reindexar biblioteca no RAG.');
    } finally {
      setSyncingRag(false);
    }
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setFeedback(null);
    setFeedbackError(false);
    try {
      const res = await authFetch('/api/ai/admin/config', {
        method: 'PUT',
        body: JSON.stringify({
          primaryModel: primaryModel.trim(),
          fallbackModel: fallbackModel.trim(),
          specializedModel: specializedModel.trim(),
          enableSpecializedModel: enableSpecialized,
          timeoutMs: Number(timeoutMs),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notifyErr(new Error(data.error || 'Erro ao salvar configuração de IA.'), 'Erro ao salvar configuração de IA.');
        return;
      }
      setAiStatus(data);
      notifyInfo('Configuração de roteamento NVIDIA Nemotron aplicada sem reiniciar o código.');
    } catch (error) {
      notifyErr(error, 'Erro ao salvar configuração de IA.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddLibraryAndRag = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = libTitle.trim();
    const cleanCategory = libCategory.trim();
    const cleanAuthor = libAuthor.trim();
    const cleanSource = libSource.trim();
    const cleanReviewer = libReviewer.trim();
    const cleanSummary = libSummary.trim();
    const cleanBody = libBody.trim();

    if (cleanTitle.length < 3 || cleanTitle.length > 180) {
      notifyErr(new Error('Título deve ter entre 3 e 180 caracteres.'), '');
      return;
    }
    if (cleanSummary.length < 10 || cleanSummary.length > 400) {
      notifyErr(new Error('Resumo deve ter entre 10 e 400 caracteres.'), '');
      return;
    }
    if (cleanBody.length < 20 || cleanBody.length > 12000) {
      notifyErr(new Error('Conteúdo deve ter entre 20 e 12000 caracteres.'), '');
      return;
    }
    if (cleanAuthor.length < 2 || cleanSource.length < 2 || cleanCategory.length < 2) {
      notifyErr(new Error('Preencha categoria, autoria e fonte oficial.'), '');
      return;
    }

    setSavingManualLib(true);
    setFeedback(null);
    setFeedbackError(false);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const id = await createEducationalContent({
        title: cleanTitle,
        summary: cleanSummary,
        body: cleanBody,
        category: cleanCategory,
        contentType: 'guide',
        author: cleanAuthor,
        sourceName: cleanSource,
        publishedAt: today,
        technicalReviewer: cleanReviewer || undefined,
        createdByUid: currentUid,
      });
      const ragRes = await authFetch('/api/rag/ingest', {
        method: 'POST',
        body: JSON.stringify({
          id,
          title: cleanTitle,
          category: cleanCategory,
          author: cleanAuthor,
          sourceName: cleanSource,
          publishedAt: today,
          technicalReviewer: cleanReviewer,
          body: cleanBody,
        }),
      });
      setLibTitle('');
      setLibAuthor('');
      setLibSource('');
      setLibReviewer('');
      setLibSummary('');
      setLibBody('');
      notifyInfo(
        ragRes.ok
          ? 'Conteúdo publicado na biblioteca e indexado no RAG.'
          : 'Conteúdo publicado na biblioteca, mas houve falha na indexação RAG imediata.',
      );
    } catch (error) {
      notifyErr(error, 'Não foi possível publicar o conteúdo.');
    } finally {
      setSavingManualLib(false);
    }
  };

  const handleSyncEditorialCatalog = async () => {
    setSyncingEditorial(true);
    setFeedback(null);
    setFeedbackError(false);
    try {
      const res = await syncEditorialCatalogToFirestore(currentUid, INITIAL_EDITORIAL_CATALOG);
      const dueRes = await authFetch('/api/editorial/publish-due', { method: 'POST' });
      const dueData = dueRes.ok ? await dueRes.json() : null;
      notifyInfo(
        `Catálogo editorial sincronizado: ${res.synced} gravado(s) no Firestore (${res.errors} erro(s)). RAG atualizado (${dueData?.syncedRag?.added ?? 0} indexado(s)).`,
      );
    } catch (error) {
      notifyErr(error, 'Erro ao sincronizar catálogo editorial.');
    } finally {
      setSyncingEditorial(false);
    }
  };

  const handlePublishDueNow = async () => {
    setFeedback(null);
    setFeedbackError(false);
    try {
      const res = await authFetch('/api/editorial/publish-due', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        notifyErr(new Error(data.error || 'Erro ao publicar agendados.'), 'Erro ao publicar agendados.');
        return;
      }
      notifyInfo(
        `Publicações programadas processadas: ${data.publishedIds?.length ?? 0} ativo(s), ${data.archivedIds?.length ?? 0} arquivado(s) no RAG.`,
      );
    } catch (error) {
      notifyErr(error, 'Erro ao processar publicações programadas.');
    }
  };

  const handleAuditEditorial = async () => {
    setFeedback(null);
    setFeedbackError(false);
    try {
      const res = await authFetch('/api/editorial/audit', { method: 'POST' });
      if (res.ok) {
        const report = (await res.json()) as EditorialAuditReport;
        setAuditReport(report);
        notifyInfo(
          report.ok
            ? `Auditoria aprovada: ${report.totalCount}/${report.expectedCount} conteúdos distribuídos em ${report.daysCount} dias.`
            : `Auditoria identificou ${report.errors.length} inconsistência(s).`,
        );
      } else {
        const localReport = auditEditorialCatalog();
        setAuditReport(localReport);
      }
    } catch {
      const localReport = auditEditorialCatalog();
      setAuditReport(localReport);
    }
  };

  const handleGenerateDailyDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (genTopic.trim().length < 3) {
      notifyErr(new Error('Informe um tema com pelo menos 3 caracteres.'), '');
      return;
    }
    setGeneratingDraft(true);
    setFeedback(null);
    setFeedbackError(false);
    try {
      const res = await authFetch('/api/editorial/generate-daily', {
        method: 'POST',
        body: JSON.stringify({
          agentId: genAgentId,
          topic: genTopic.trim(),
          contentType: genType,
          customInstructions: genNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.draft) {
        notifyErr(new Error(data.error || 'Não foi possível gerar o rascunho diário.'), '');
        return;
      }
      setGeneratedPreview(data.draft as EditorialCatalogItem);
      notifyInfo('Rascunho diário gerado pelo agente. Revise e salve no fluxo editorial.');
    } catch (error) {
      notifyErr(error, 'Não foi possível gerar o rascunho diário.');
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleSaveGeneratedDraft = async (targetStatus: 'draft' | 'in_review') => {
    if (!generatedPreview) return;
    setEditorialBusyId(generatedPreview.id);
    setFeedback(null);
    setFeedbackError(false);
    try {
      await upsertEditorialContent(currentUid, {
        ...generatedPreview,
        status: targetStatus,
        createdByUid: currentUid,
      });
      notifyInfo(
        `Rascunho "${generatedPreview.title}" salvo no Firestore em estado "${targetStatus === 'in_review' ? 'Em revisão' : 'Rascunho'}".`,
      );
      setGeneratedPreview(null);
      setGenTopic('');
      setGenNotes('');
    } catch (error) {
      notifyErr(error, 'Erro ao salvar rascunho gerado.');
    } finally {
      setEditorialBusyId(null);
    }
  };

  const handleEditorialWorkflowAction = async (
    item: EducationalContent,
    action: 'validate' | EditorialStatus,
  ) => {
    setEditorialBusyId(item.id);
    setFeedback(null);
    try {
      const existsInFirestore = contents.some((c) => c.id === item.id);
      const currentStatus = (item.status ?? 'published') as EditorialStatus;

      if (action === 'validate') {
        const nextFields = {
          ...item,
          validationStatus: 'validated' as const,
          technicalReviewer: item.technicalReviewer || currentDisplayName,
        };
        if (existsInFirestore) {
          await updateEditorialContentWorkflow(item.id, currentUid, {
            validationStatus: 'validated',
            technicalReviewer: nextFields.technicalReviewer,
          });
        } else {
          await upsertEditorialContent(currentUid, {
            ...nextFields,
            isDemo: false,
            createdByUid: currentUid,
          });
        }
        setFeedback(`"${item.title}" marcado como validado por ${nextFields.technicalReviewer}.`);
        return;
      }

      const check = isEditorialTransitionAllowed(currentStatus, action, {
        requiresEditorialValidation: item.requiresEditorialValidation,
        validationStatus: item.validationStatus,
        references: item.references,
        sourceName: item.sourceName,
        technicalReviewer: item.technicalReviewer,
      });
      if (!check.allowed) {
        setFeedback(check.reason || 'Transição editorial não permitida.');
        return;
      }

      const patch: Partial<EducationalContent> = {
        status: action,
        isOutdated: action === 'archived',
        ...(action === 'published' ? { publishedAt: new Date().toISOString().slice(0, 10) } : {}),
      };

      if (existsInFirestore) {
        await updateEditorialContentWorkflow(item.id, currentUid, patch);
      } else {
        await upsertEditorialContent(currentUid, {
          ...item,
          ...patch,
          isDemo: false,
          createdByUid: currentUid,
        });
      }

      if (action === 'published') {
        await authFetch('/api/rag/ingest', {
          method: 'POST',
          body: JSON.stringify({
            id: item.id,
            title: item.title,
            category: item.category,
            author: item.author,
            agentId: item.agentId,
            isPlatformContent: true,
            sourceName: item.sourceName,
            sourceUrl: item.sourceUrl,
            publishedAt: patch.publishedAt || item.publishedAt,
            technicalReviewer: item.technicalReviewer,
            body: `${item.summary}\n\n${item.body}`,
          }),
        });
      } else if (action === 'archived') {
        await authFetch(`/api/rag/documents/${encodeURIComponent(item.id)}`, {
          method: 'DELETE',
        });
      }

      setFeedback(`Status de "${item.title}" atualizado para "${action}".`);
    } finally {
      setEditorialBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Painel administrativo e governança</h2>
        <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
          Monitoramento da plataforma, moderação humana, verificação de profissionais e roteamento NVIDIA Nemotron.
        </p>
      </div>

      {/* Platform Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Famílias', value: users.length },
          { label: 'Grupos', value: groups.length },
          { label: 'Publicações', value: posts.length },
          { label: 'Denúncias abertas', value: reports.filter((r) => r.status === 'open').length },
          { label: 'Biblioteca', value: contents.length },
          { label: 'Eventos', value: events.length },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-4"
          >
            <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">{kpi.label}</p>
            <p className="text-2xl font-semibold tabular-nums mt-1">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5">
        {isAdmin && (
          <button
            type="button"
            onClick={() => setSection('ai')}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap ${
              section === 'ai'
                ? 'bg-[#1E6B5C] text-white'
                : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D]'
            }`}
          >
            IA NVIDIA Nemotron
          </button>
        )}
        <button
          type="button"
          onClick={() => setSection('moderation')}
          className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap ${
            section === 'moderation'
              ? 'bg-[#1E6B5C] text-white'
              : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D]'
          }`}
        >
          Denúncias e moderação
        </button>
        <button
          type="button"
          onClick={() => setSection('professionals')}
          className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap ${
            section === 'professionals'
              ? 'bg-[#1E6B5C] text-white'
              : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D]'
          }`}
        >
          Verificação profissional
        </button>
        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => setSection('library')}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap ${
                section === 'library'
                  ? 'bg-[#1E6B5C] text-white'
                  : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D]'
              }`}
            >
              Central Editorial & Biblioteca RAG
            </button>
            <button
              type="button"
              onClick={() => setSection('users')}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap ${
                section === 'users'
                  ? 'bg-[#1E6B5C] text-white'
                  : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D]'
              }`}
            >
              Perfis de acesso
            </button>
            <button
              type="button"
              onClick={() => setSection('audit')}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap ${
                section === 'audit'
                  ? 'bg-[#1E6B5C] text-white'
                  : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D]'
              }`}
            >
              Auditoria
            </button>
          </>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium ${
            feedbackError
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-[#EFF3F1] dark:bg-[#192420] border-[#DDE5E1] dark:border-[#24332D]'
          }`}
        >
          {feedback}
        </div>
      )}

      {/* Section: NVIDIA Nemotron Health & Config */}
      {section === 'ai' && isAdmin && aiStatus && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                  Saúde do provedor: {aiStatus.health.provider}
                </h3>
                <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                  Credencial NVIDIA_API_KEY: {aiStatus.health.apiKeyConfigured ? 'Configurada no servidor' : 'Pendente de configuração no ambiente'}
                  {' · '}
                  Status: {aiStatus.health.overallStatus}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetCircuit}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] text-xs font-medium"
                >
                  Resetar circuito
                </button>
                <button
                  type="button"
                  onClick={handleTestNvidia}
                  disabled={testingConn}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-xs font-medium inline-flex items-center gap-2"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testingConn ? 'animate-spin' : ''}`} />
                  {testingConn ? 'Testando...' : 'Executar teste de conexão'}
                </button>
              </div>
            </div>

            {aiStatus.health.lastConnectionTest && (
              <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs space-y-1">
                <p className="font-semibold">
                  Último teste ({aiStatus.health.lastConnectionTest.ok ? 'Sucesso' : 'Falha'}) · {aiStatus.health.lastConnectionTest.latencyMs} ms
                </p>
                <p>{aiStatus.health.lastConnectionTest.message}</p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D]">
                <p className="text-xs text-[#6B7B74]">Taxa de erros</p>
                <p className="text-lg font-mono font-semibold tabular-nums mt-0.5">
                  {aiStatus.health.errorRatePercent}%
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D]">
                <p className="text-xs text-[#6B7B74]">Tokens processados</p>
                <p className="text-lg font-mono font-semibold tabular-nums mt-0.5">
                  {aiStatus.health.totalTokensUsed}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D]">
                <p className="text-xs text-[#6B7B74]">Custo estimado (USD)</p>
                <p className="text-lg font-mono font-semibold tabular-nums mt-0.5">
                  ${aiStatus.health.estimatedCostUsd}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DDE5E1] dark:border-[#24332D] text-[#6B7B74]">
                    <th className="py-2 pr-4">Modelo Nemotron</th>
                    <th className="py-2 pr-4">Circuito</th>
                    <th className="py-2 pr-4">Sucessos / Falhas</th>
                    <th className="py-2 pr-4">Latência média</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDE5E1] dark:divide-[#24332D] font-mono tabular-nums">
                  {aiStatus.health.models.map((m) => (
                    <tr key={m.modelId}>
                      <td className="py-2.5 pr-4">{m.modelId}</td>
                      <td className="py-2.5 pr-4">{m.circuitState}</td>
                      <td className="py-2.5 pr-4">
                        {m.successfulRequests} / {m.failedRequests}
                      </td>
                      <td className="py-2.5 pr-4">{m.avgLatencyMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form
            onSubmit={handleSaveAiConfig}
            className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
              Configuração dinâmica de roteamento e fallback
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ai-primary-model" className="block text-xs font-medium mb-1">Modelo principal</label>
                <input
                  id="ai-primary-model"
                  type="text"
                  value={primaryModel}
                  onChange={(e) => setPrimaryModel(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="ai-fallback-model" className="block text-xs font-medium mb-1">Modelo fallback primário</label>
                <input
                  id="ai-fallback-model"
                  type="text"
                  value={fallbackModel}
                  onChange={(e) => setFallbackModel(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="ai-specialized-model" className="block text-xs font-medium mb-1">Modelo especializado opcional</label>
                <input
                  id="ai-specialized-model"
                  type="text"
                  value={specializedModel}
                  onChange={(e) => setSpecializedModel(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="ai-timeout-ms" className="block text-xs font-medium mb-1">Timeout (ms)</label>
                <input
                  id="ai-timeout-ms"
                  type="number"
                  min={2000}
                  max={120000}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] font-mono text-xs"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={enableSpecialized}
                onChange={(e) => setEnableSpecialized(e.target.checked)}
              />
              <span>Ativar modelo especializado (120B) para análises complexas quando disponível</span>
            </label>
            <button
              type="submit"
              disabled={savingConfig}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-xs font-medium"
            >
              {savingConfig ? 'Aplicando...' : 'Salvar configuração de IA'}
            </button>
          </form>

          {aiStatus.health.recentEvents.length > 0 && (
            <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3">
              <h4 className="text-sm font-semibold">Histórico recente de falhas e trocas de modelo</h4>
              <div className="space-y-2 text-xs">
                {aiStatus.health.recentEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D]"
                  >
                    <p className="font-mono">
                      {ev.timestamp} · {ev.fromModel} → {ev.toModel ?? 'Nenhum'} ({ev.outcome})
                    </p>
                    <p className="text-[#4A5A54] dark:text-[#A3B5AE] mt-1">{ev.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Section: Moderation & Reports */}
      {section === 'moderation' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              Fila de denúncias para revisão humana ({reports.length})
            </h3>
            {reports.length === 0 ? (
              <p className="text-xs text-[#6B7B74]">Nenhuma denúncia registrada no momento.</p>
            ) : (
              <div className="divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
                {reports.map((rep) => (
                  <div key={rep.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        Alvo: {rep.targetType} ({rep.targetId}) · Status: {rep.status}
                      </p>
                      <p className="text-[#4A5A54] dark:text-[#A3B5AE]">{rep.reason}</p>
                    </div>
                    {rep.status === 'open' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyModId === rep.id}
                          onClick={async () => {
                            setBusyModId(rep.id);
                            try {
                              await resolveModerationReport({
                                reportId: rep.id,
                                reviewerUid: currentUid,
                                status: 'resolved',
                                resolutionNote: 'Revisado e tratado pela moderação.',
                              });
                              if (rep.targetType === 'post') {
                                await adminModeratePost(rep.targetId, currentUid, 'removed').catch(() => undefined);
                              }
                              setReports((prev) =>
                                prev.map((r) => (r.id === rep.id ? { ...r, status: 'resolved' } : r)),
                              );
                              notifyInfo('Denúncia resolvida.');
                            } catch (error) {
                              notifyErr(error, 'Erro ao resolver denúncia.');
                            } finally {
                              setBusyModId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium disabled:opacity-60"
                        >
                          Remover e resolver
                        </button>
                        <button
                          type="button"
                          disabled={busyModId === rep.id}
                          onClick={async () => {
                            setBusyModId(rep.id);
                            try {
                              await resolveModerationReport({
                                reportId: rep.id,
                                reviewerUid: currentUid,
                                status: 'dismissed',
                                resolutionNote: 'Sem violação às diretrizes.',
                              });
                              setReports((prev) =>
                                prev.map((r) => (r.id === rep.id ? { ...r, status: 'dismissed' } : r)),
                              );
                              notifyInfo('Denúncia arquivada.');
                            } catch (error) {
                              notifyErr(error, 'Erro ao arquivar denúncia.');
                            } finally {
                              setBusyModId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg border border-[#DDE5E1] dark:border-[#24332D] disabled:opacity-60"
                        >
                          Arquivar
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Section: Professionals Verification */}
      {section === 'professionals' && (
        <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <BadgeCheck className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
            Conferência documental de profissionais
          </h3>
          <div className="divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
            {professionals.map((prof) => (
              <div key={prof.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-sm">{prof.name}</p>
                  <p className="text-[#6B7B74]">
                    {prof.specialty} · {prof.councilRegister || 'Sem registro informado'} · Status: {prof.verificationStatus}
                  </p>
                </div>
                {isAdmin && prof.verificationStatus === 'pending' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyModId === prof.id}
                      onClick={async () => {
                        setBusyModId(prof.id);
                        try {
                          await adminVerifyProfessional(prof.id, currentUid, 'verified');
                          notifyInfo(`${prof.name} verificado(a).`);
                        } catch (error) {
                          notifyErr(error, 'Erro ao verificar profissional.');
                        } finally {
                          setBusyModId(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#1E6B5C] text-white font-medium inline-flex items-center gap-1 disabled:opacity-60"
                    >
                      <Check className="w-3.5 h-3.5" /> Verificar
                    </button>
                    <button
                      type="button"
                      disabled={busyModId === prof.id}
                      onClick={async () => {
                        setBusyModId(prof.id);
                        try {
                          await adminVerifyProfessional(prof.id, currentUid, 'rejected');
                          notifyInfo(`Cadastro de ${prof.name} recusado.`);
                        } catch (error) {
                          notifyErr(error, 'Erro ao recusar profissional.');
                        } finally {
                          setBusyModId(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-red-300 text-red-600 inline-flex items-center gap-1 disabled:opacity-60"
                    >
                      <X className="w-3.5 h-3.5" /> Recusar
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Section: Central Editorial & Library + RAG */}
      {section === 'library' && isAdmin && (
        <div className="space-y-6">
          {/* Action bar */}
          <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                  Central Editorial e Produção Diária (57 conteúdos / 19 dias)
                </h3>
                <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                  Publicações programadas às 09:00, 13:00 e 18:00 (horário de Brasília) com validação editorial para temas sensíveis.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={syncingEditorial}
                  onClick={handleSyncEditorialCatalog}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#1E6B5C] text-white text-xs font-medium"
                >
                  {syncingEditorial ? 'Sincronizando...' : 'Sincronizar catálogo (57) no Firestore e RAG'}
                </button>
                <button
                  type="button"
                  onClick={handlePublishDueNow}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                >
                  Publicar agendados vencidos agora
                </button>
                <button
                  type="button"
                  onClick={handleAuditEditorial}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                >
                  Auditar calendário (57/57)
                </button>
              </div>
            </div>

            {auditReport && (
              <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs space-y-1">
                <p className="font-semibold">
                  Auditoria: {auditReport.ok ? 'Aprovada' : 'Com pendências'} · {auditReport.totalCount}/{auditReport.expectedCount} itens · {auditReport.daysCount} dias
                </p>
                {auditReport.errors.length > 0 && (
                  <p className="text-red-600">{auditReport.errors.join(' | ')}</p>
                )}
                {auditReport.warnings.length > 0 && (
                  <p className="text-amber-600">{auditReport.warnings.length} alerta(s) de revisão pendente.</p>
                )}
              </div>
            )}
          </div>

          {/* Daily AI Generator */}
          <form
            onSubmit={handleGenerateDailyDraft}
            className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3"
          >
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
              Gerar rascunho diário com agente especialista
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="gen-agent-id" className="block text-[11px] font-medium mb-1">
                  Agente especialista
                </label>
                <select
                  id="gen-agent-id"
                  value={genAgentId}
                  onChange={(e) => setGenAgentId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
                >
                  {SPECIALIST_AGENT_CATALOG.map((ag) => (
                    <option key={ag.id} value={ag.id}>
                      {ag.name} — {ag.specialty}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="gen-content-type" className="block text-[11px] font-medium mb-1">
                  Formato
                </label>
                <select
                  id="gen-content-type"
                  value={genType}
                  onChange={(e) => setGenType(e.target.value as EducationalContent['contentType'])}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
                >
                  <option value="guide">Guia prático</option>
                  <option value="article">Artigo</option>
                  <option value="material">Material educativo</option>
                  <option value="faq">Perguntas frequentes</option>
                  <option value="document">Documento</option>
                </select>
              </div>
              <div>
                <label htmlFor="gen-topic" className="block text-[11px] font-medium mb-1">
                  Tema do conteúdo
                </label>
                <input
                  id="gen-topic"
                  type="text"
                  value={genTopic}
                  onChange={(e) => setGenTopic(e.target.value)}
                  placeholder="Ex.: Adaptação sensorial no refeitório"
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                />
              </div>
            </div>
            <div>
              <label htmlFor="gen-notes" className="block text-[11px] font-medium mb-1">
                Diretrizes ou enfoque específico (opcional)
              </label>
              <input
                id="gen-notes"
                type="text"
                value={genNotes}
                onChange={(e) => setGenNotes(e.target.value)}
                placeholder="Ex.: Priorizar orientações práticas para escola pública"
                className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={generatingDraft}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1E6B5C] text-white text-xs font-medium"
            >
              {generatingDraft ? 'Gerando rascunho...' : 'Gerar rascunho com IA'}
            </button>

            {generatedPreview && (
              <div className="p-4 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] border border-[#DDE5E1] dark:border-[#24332D] space-y-2 text-xs">
                <p className="font-semibold text-sm">{generatedPreview.title}</p>
                <p className="text-[#4A5A54] dark:text-[#A3B5AE]">{generatedPreview.summary}</p>
                <p className="whitespace-pre-line max-h-40 overflow-y-auto text-[#2C3A35] dark:text-[#D1DDD8]">
                  {generatedPreview.body}
                </p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveGeneratedDraft('draft')}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] font-medium"
                  >
                    Salvar como rascunho
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveGeneratedDraft('in_review')}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1E6B5C] text-white font-medium"
                  >
                    Enviar para revisão editorial
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Editorial Calendar & Status Workflow */}
          <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold">
                Calendário Editorial e Fluxo de Aprovação ({filteredEditorialItems.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Filtrar por estado editorial"
                  value={editorialStatusFilter}
                  onChange={(e) => setEditorialStatusFilter(e.target.value as 'all' | EditorialStatus)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                >
                  <option value="all">Todos os estados</option>
                  <option value="draft">Rascunho</option>
                  <option value="in_review">Em revisão</option>
                  <option value="approved">Aprovado</option>
                  <option value="scheduled">Agendado</option>
                  <option value="published">Publicado</option>
                  <option value="archived">Arquivado</option>
                </select>
                <select
                  aria-label="Filtrar por dia do calendário"
                  value={editorialDayFilter}
                  onChange={(e) =>
                    setEditorialDayFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                >
                  <option value="all">Todos os dias (1 a 19)</option>
                  {Array.from({ length: 19 }, (_, idx) => idx + 1).map((d) => (
                    <option key={d} value={d}>
                      Dia {d} (09:00, 13:00, 18:00)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="divide-y divide-[#DDE5E1] dark:divide-[#24332D] max-h-[540px] overflow-y-auto pr-1">
              {filteredEditorialItems.map((item) => {
                const effStatus = (item.status ?? 'published') as EditorialStatus;
                const agentName = item.agentId ? EDITORIAL_AGENT_LABELS[item.agentId]?.name ?? item.agentId : item.author;
                const needsValidation = Boolean(item.requiresEditorialValidation) && item.validationStatus !== 'validated';
                const isBusy = editorialBusyId === item.id;
                return (
                  <div key={item.id} className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6B7B74] dark:text-[#84968F]">
                        {item.calendarDay && (
                          <span className="font-semibold text-[#1E6B5C] dark:text-[#4DB69F]">
                            Dia {item.calendarDay} · {item.scheduleSlot || '09:00'} BRT
                          </span>
                        )}
                        <span>{agentName}</span>
                        <span>· Status: <strong>{effStatus}</strong></span>
                        {item.requiresEditorialValidation && (
                          <span className={needsValidation ? 'text-amber-600 font-medium' : 'text-emerald-700 dark:text-emerald-400'}>
                            · {needsValidation ? 'Validação pendente' : 'Validado'}
                          </span>
                        )}
                      </div>
                      <p className="font-semibold text-sm truncate">{item.title}</p>
                      <p className="text-[#4A5A54] dark:text-[#A3B5AE] truncate">
                        Fonte: {item.sourceName}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {needsValidation && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleEditorialWorkflowAction(item, 'validate')}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-600 text-white font-medium inline-flex items-center gap-1"
                        >
                          <FileCheck2 className="w-3.5 h-3.5" />
                          Validar
                        </button>
                      )}
                      {effStatus !== 'approved' && effStatus !== 'published' && effStatus !== 'archived' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleEditorialWorkflowAction(item, 'approved')}
                          className="px-2.5 py-1.5 rounded-lg border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                        >
                          Aprovar
                        </button>
                      )}
                      {(effStatus === 'approved' || effStatus === 'draft' || effStatus === 'in_review') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleEditorialWorkflowAction(item, 'published')}
                          className="px-2.5 py-1.5 rounded-lg bg-[#1E6B5C] text-white font-medium inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Publicar
                        </button>
                      )}
                      {effStatus === 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleEditorialWorkflowAction(item, 'scheduled')}
                          className="px-2.5 py-1.5 rounded-lg border border-[#DDE5E1] dark:border-[#24332D]"
                        >
                          Agendar
                        </button>
                      )}
                      {effStatus !== 'archived' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleEditorialWorkflowAction(item, 'archived')}
                          className="px-2.5 py-1.5 rounded-lg border border-red-300 text-red-600 inline-flex items-center gap-1"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          Arquivar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Manual single-item form */}
          <form
            onSubmit={handleAddLibraryAndRag}
            className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-3"
          >
            <h3 className="text-base font-semibold">Publicar conteúdo manual verificado na Biblioteca + Índice RAG</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="lib-title" className="block text-xs font-medium mb-1">
                  Título do material <span className="text-red-600">*</span>
                </label>
                <input
                  id="lib-title"
                  type="text"
                  required
                  value={libTitle}
                  onChange={(e) => setLibTitle(e.target.value)}
                  placeholder="Ex.: Guia prático sobre CIPTEA"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
              <div>
                <label htmlFor="lib-category" className="block text-xs font-medium mb-1">
                  Categoria <span className="text-red-600">*</span>
                </label>
                <input
                  id="lib-category"
                  type="text"
                  required
                  value={libCategory}
                  onChange={(e) => setLibCategory(e.target.value)}
                  placeholder="Ex.: Direitos e Inclusão"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
              <div>
                <label htmlFor="lib-author" className="block text-xs font-medium mb-1">
                  Autoria <span className="text-red-600">*</span>
                </label>
                <input
                  id="lib-author"
                  type="text"
                  required
                  value={libAuthor}
                  onChange={(e) => setLibAuthor(e.target.value)}
                  placeholder="Nome da equipe ou autor(a)"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
              <div>
                <label htmlFor="lib-source" className="block text-xs font-medium mb-1">
                  Fonte oficial <span className="text-red-600">*</span>
                </label>
                <input
                  id="lib-source"
                  type="text"
                  required
                  value={libSource}
                  onChange={(e) => setLibSource(e.target.value)}
                  placeholder="Ex.: Lei 13.977/2020 · Planalto"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="lib-reviewer" className="block text-xs font-medium mb-1">
                Revisão técnica (nome e registro profissional, opcional)
              </label>
              <input
                id="lib-reviewer"
                type="text"
                value={libReviewer}
                onChange={(e) => setLibReviewer(e.target.value)}
                placeholder="Ex.: Dra. Maria Silva · CRP 00/0000"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div>
              <label htmlFor="lib-summary" className="block text-xs font-medium mb-1">
                Resumo curto <span className="text-red-600">*</span>
              </label>
              <input
                id="lib-summary"
                type="text"
                required
                value={libSummary}
                onChange={(e) => setLibSummary(e.target.value)}
                placeholder="Síntese objetiva do material"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div>
              <label htmlFor="lib-body" className="block text-xs font-medium mb-1">
                Texto completo com referências verificáveis <span className="text-red-600">*</span>
              </label>
              <textarea
                id="lib-body"
                rows={4}
                required
                value={libBody}
                onChange={(e) => setLibBody(e.target.value)}
                placeholder="Texto completo com referências verificáveis..."
                className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingManualLib}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-xs font-medium disabled:opacity-60"
              >
                {savingManualLib ? 'Publicando...' : 'Publicar e indexar no RAG'}
              </button>
              <button
                type="button"
                disabled={syncingRag}
                onClick={handleSyncRagLibrary}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420] disabled:opacity-60"
              >
                {syncingRag ? 'Reindexando...' : `Reindexar biblioteca atual (${contents.length})`}
              </button>
              <button
                type="button"
                disabled={syncingEditorial}
                onClick={async () => {
                  setSyncingEditorial(true);
                  setFeedback(null);
                  setFeedbackError(false);
                  try {
                    const res = await seedInitialPlatformExamples(currentUid, currentDisplayName);
                    const errText =
                      res.errors.length > 0
                        ? ` · ${res.errors.length} erro(s): ${res.errors[0].target} (${res.errors[0].message})`
                        : '';
                    notifyInfo(
                      `Exemplos iniciais: ${res.created} criado(s), ${res.skippedExisting} já existente(s)${errText}.`,
                    );
                  } catch (error) {
                    notifyErr(error, 'Erro ao verificar exemplos iniciais.');
                  } finally {
                    setSyncingEditorial(false);
                  }
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420] disabled:opacity-60"
              >
                Verificar/popular exemplos iniciais
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Section: User Roles */}
      {section === 'users' && isAdmin && (
        <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold">Gestão de perfis de acesso ({users.length})</h3>
          <div className="divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
            {users.map((u) => (
              <div key={u.uid} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold">{u.displayName}</p>
                  <p className="font-mono text-[#6B7B74]">{u.uid}</p>
                </div>
                <select
                  value={roleMap[u.uid] ?? 'caregiver'}
                  disabled={busyModId === u.uid}
                  onChange={async (e) => {
                    const nextRole = e.target.value as UserRole;
                    setBusyModId(u.uid);
                    try {
                      await adminUpdateUserRole(u.uid, currentUid, nextRole);
                      setRoleMap((prev) => ({ ...prev, [u.uid]: nextRole }));
                      notifyInfo(`Perfil de ${u.displayName} atualizado.`);
                    } catch (error) {
                      notifyErr(error, 'Erro ao atualizar perfil de acesso.');
                    } finally {
                      setBusyModId(null);
                    }
                  }}
                  className="min-h-[36px] px-3 py-1 rounded-lg bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] disabled:opacity-60"
                >
                  <option value="caregiver">Responsável</option>
                  <option value="professional">Profissional</option>
                  <option value="moderator">Moderador(a)</option>
                  <option value="admin">Administrador(a)</option>
                  <option value="superadmin">Superadministrador(a)</option>
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Section: Audit Logs */}
      {section === 'audit' && isAdmin && (
        <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold">Registros recentes de auditoria ({auditLogs.length})</h3>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-[#6B7B74]">Nenhuma ação administrativa registrada ainda.</p>
          ) : (
            <div className="divide-y divide-[#DDE5E1] dark:divide-[#24332D] text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono font-semibold">{log.action}</p>
                    <p className="text-[#4A5A54] dark:text-[#A3B5AE]">
                      Alvo: {log.targetPath}
                      {log.details ? ` · ${log.details}` : ''}
                    </p>
                  </div>
                  <span className="font-mono text-[#6B7B74]">{log.actorUid.slice(0, 12)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
