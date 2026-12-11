import React, { useEffect, useState } from 'react';
import {
  Activity,
  BadgeCheck,
  Check,
  Cpu,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { authFetch, db } from '../lib/firebase';
import {
  adminModeratePost,
  adminUpdateUserRole,
  adminVerifyProfessional,
  createEducationalContent,
  listAuditLogs,
  resolveModerationReport,
  seedInitialPlatformExamples,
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
  const [feedback, setFeedback] = useState<string | null>(null);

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

  const isAdmin = role === 'superadmin' || role === 'admin';
  const isModOrAdmin = isAdmin || role === 'moderator';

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

  const handleTestNvidia = async () => {
    setTestingConn(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/ai/admin/test', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setAiStatus((prev) => (prev ? { ...prev, health: data.health } : prev));
        setFeedback(data.testResult?.message || 'Teste executado.');
      }
    } finally {
      setTestingConn(false);
    }
  };

  const handleResetCircuit = async () => {
    setFeedback(null);
    const res = await authFetch('/api/ai/admin/reset-circuit', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setAiStatus((prev) => (prev ? { ...prev, health: data.health } : prev));
      setFeedback('Circuit breaker reiniciado para todos os modelos Nemotron.');
    }
  };

  const handleSyncRagLibrary = async () => {
    setFeedback(null);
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
    setFeedback(`${synced} documento(s) da biblioteca sincronizados no índice RAG.`);
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/ai/admin/config', {
        method: 'PUT',
        body: JSON.stringify({
          primaryModel,
          fallbackModel,
          specializedModel,
          enableSpecializedModel: enableSpecialized,
          timeoutMs: Number(timeoutMs),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setAiStatus(data);
        setFeedback('Configuração de roteamento NVIDIA Nemotron aplicada sem reiniciar o código.');
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddLibraryAndRag = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = await createEducationalContent({
      title: libTitle,
      summary: libSummary,
      body: libBody,
      category: libCategory,
      contentType: 'guide',
      author: libAuthor,
      sourceName: libSource,
      publishedAt: new Date().toISOString().slice(0, 10),
      technicalReviewer: libReviewer || undefined,
      createdByUid: currentUid,
    });
    await authFetch('/api/rag/ingest', {
      method: 'POST',
      body: JSON.stringify({
        id,
        title: libTitle,
        category: libCategory,
        author: libAuthor,
        sourceName: libSource,
        publishedAt: new Date().toISOString().slice(0, 10),
        technicalReviewer: libReviewer,
        body: libBody,
      }),
    });
    setLibTitle('');
    setLibAuthor('');
    setLibSource('');
    setLibReviewer('');
    setLibSummary('');
    setLibBody('');
    setFeedback('Conteúdo publicado na biblioteca e indexado no RAG.');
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
              Publicar na Biblioteca RAG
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
        <div className="p-3 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium">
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
                <label className="block text-xs font-medium mb-1">Modelo principal</label>
                <input
                  type="text"
                  value={primaryModel}
                  onChange={(e) => setPrimaryModel(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Modelo fallback primário</label>
                <input
                  type="text"
                  value={fallbackModel}
                  onChange={(e) => setFallbackModel(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Modelo especializado opcional</label>
                <input
                  type="text"
                  value={specializedModel}
                  onChange={(e) => setSpecializedModel(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Timeout (ms)</label>
                <input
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
                          onClick={async () => {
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
                          }}
                          className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium"
                        >
                          Remover e resolver
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await resolveModerationReport({
                              reportId: rep.id,
                              reviewerUid: currentUid,
                              status: 'dismissed',
                              resolutionNote: 'Sem violação às diretrizes.',
                            });
                            setReports((prev) =>
                              prev.map((r) => (r.id === rep.id ? { ...r, status: 'dismissed' } : r)),
                            );
                          }}
                          className="px-3 py-1.5 rounded-lg border border-[#DDE5E1] dark:border-[#24332D]"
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
                      onClick={() => adminVerifyProfessional(prof.id, currentUid, 'verified')}
                      className="px-3 py-1.5 rounded-lg bg-[#1E6B5C] text-white font-medium inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Verificar
                    </button>
                    <button
                      type="button"
                      onClick={() => adminVerifyProfessional(prof.id, currentUid, 'rejected')}
                      className="px-3 py-1.5 rounded-lg border border-red-300 text-red-600 inline-flex items-center gap-1"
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

      {/* Section: Publish to Library + RAG */}
      {section === 'library' && isAdmin && (
        <form
          onSubmit={handleAddLibraryAndRag}
          className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-3"
        >
          <h3 className="text-base font-semibold">Publicar conteúdo verificado na Biblioteca + Índice RAG</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={libTitle}
              onChange={(e) => setLibTitle(e.target.value)}
              placeholder="Título do material"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <input
              type="text"
              required
              value={libCategory}
              onChange={(e) => setLibCategory(e.target.value)}
              placeholder="Categoria"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <input
              type="text"
              required
              value={libAuthor}
              onChange={(e) => setLibAuthor(e.target.value)}
              placeholder="Autoria"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <input
              type="text"
              required
              value={libSource}
              onChange={(e) => setLibSource(e.target.value)}
              placeholder="Fonte oficial (obrigatório)"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
          </div>
          <input
            type="text"
            value={libReviewer}
            onChange={(e) => setLibReviewer(e.target.value)}
            placeholder="Revisão técnica (nome e registro profissional, opcional)"
            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
          />
          <input
            type="text"
            required
            value={libSummary}
            onChange={(e) => setLibSummary(e.target.value)}
            placeholder="Resumo curto"
            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
          />
          <textarea
            rows={4}
            required
            value={libBody}
            onChange={(e) => setLibBody(e.target.value)}
            placeholder="Texto completo com referências verificáveis..."
            className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-xs font-medium"
            >
              Publicar e indexar no RAG
            </button>
            <button
              type="button"
              onClick={handleSyncRagLibrary}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
            >
              Reindexar biblioteca atual ({contents.length})
            </button>
            <button
              type="button"
              onClick={async () => {
                setFeedback(null);
                const res = await seedInitialPlatformExamples(currentUid, currentDisplayName);
                const errText =
                  res.errors.length > 0
                    ? ` · ${res.errors.length} erro(s): ${res.errors[0].target} (${res.errors[0].message})`
                    : '';
                setFeedback(
                  `Exemplos iniciais: ${res.created} criado(s), ${res.skippedExisting} já existente(s)${errText}.`,
                );
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
            >
              Verificar/popular exemplos iniciais
            </button>
          </div>
        </form>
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
                  onChange={async (e) => {
                    const nextRole = e.target.value as UserRole;
                    await adminUpdateUserRole(u.uid, currentUid, nextRole);
                    setRoleMap((prev) => ({ ...prev, [u.uid]: nextRole }));
                    setFeedback(`Perfil de ${u.displayName} atualizado.`);
                  }}
                  className="min-h-[36px] px-3 py-1 rounded-lg bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D]"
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
