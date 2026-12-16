import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  CheckSquare,
  ExternalLink,
  FileDown,
  Link2,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  EDITORIAL_AGENT_LABELS,
  INITIAL_EDITORIAL_CATALOG,
  resolveEffectiveEditorialStatus,
  type EditorialCatalogItem,
} from '../../shared/editorialCatalog';
import { authFetch } from '../lib/firebase';
import { toggleLibraryFavorite } from '../services/firestoreService';
import type { EducationalContent, PublicProfile, RagCitationItem } from '../types/domain';
import {
  exportBatchContentsToPdf,
  exportSingleContentToPdf,
  loadImageAsDataUrl,
} from '../utils/pdfExport';

interface KnowledgeLibraryProps {
  profile: PublicProfile;
  contents: EducationalContent[];
  favoriteIds: Set<string>;
  selectedContentId?: string | null;
  onClearSelectedContent?: () => void;
}

const TYPE_LABELS: Record<EducationalContent['contentType'], string> = {
  article: 'Artigo',
  guide: 'Guia prático',
  material: 'Material educativo',
  video: 'Vídeo',
  document: 'Documento',
  faq: 'Perguntas frequentes',
};

function catalogItemToEducationalContent(
  item: EditorialCatalogItem,
  effectiveStatus: EducationalContent['status'],
): EducationalContent {
  return {
    id: item.id,
    title: item.title,
    summary: item.summary,
    body: item.body,
    category: item.category,
    contentType: item.contentType,
    author: item.author,
    agentId: item.agentId,
    collaborativeAgents: item.collaborativeAgents,
    themes: item.themes,
    sourceName: item.sourceName,
    sourceUrl: item.sourceUrl,
    publishedAt: item.publishedAt,
    scheduledFor: item.scheduledFor,
    scheduleSlot: item.scheduleSlot,
    calendarDay: item.calendarDay,
    status: effectiveStatus,
    requiresEditorialValidation: item.requiresEditorialValidation,
    validationStatus: item.validationStatus,
    technicalReviewer: item.technicalReviewer,
    references: item.references,
    relatedContentIds: item.relatedContentIds,
    imageUrl: item.imageUrl,
    expandedImageUrl: item.expandedImageUrl,
    editorialNote: item.editorialNote,
    isOutdated: item.isOutdated,
    isDemo: item.isDemo,
    createdByUid: item.createdByUid,
  };
}

export const KnowledgeLibrary: React.FC<KnowledgeLibraryProps> = ({
  profile,
  contents,
  favoriteIds,
  selectedContentId,
  onClearSelectedContent,
}) => {
  const [searchText, setSearchText] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('todos');
  const [categoryFilter, setCategoryFilter] = useState<string>('todas');
  const [agentFilter, setAgentFilter] = useState<string>('todos');
  const [themeFilter, setThemeFilter] = useState<string>('todos');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<EducationalContent | null>(null);
  const [selectedForBatch, setSelectedForBatch] = useState<Set<string>>(new Set());
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [exportingBatch, setExportingBatch] = useState(false);
  const [ragResults, setRagResults] = useState<RagCitationItem[] | null>(null);
  const [searchingSemantic, setSearchingSemantic] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const mergedContents = useMemo(() => {
    const now = new Date();
    const byId = new Map<string, EducationalContent>();

    // 1. Catalog items published or due by Brasília schedule
    for (const catItem of INITIAL_EDITORIAL_CATALOG) {
      const effectiveStatus = resolveEffectiveEditorialStatus(catItem, now);
      if (effectiveStatus === 'published' && !catItem.isOutdated) {
        byId.set(catItem.id, catalogItemToEducationalContent(catItem, effectiveStatus));
      }
    }

    // 2. Firestore records override catalog entries by ID (or add custom admin entries)
    for (const docItem of contents) {
      if (docItem.isOutdated || docItem.status === 'archived') {
        byId.delete(docItem.id);
        continue;
      }
      if (docItem.status && docItem.status !== 'published') {
        const eff = resolveEffectiveEditorialStatus(
          {
            status: docItem.status,
            scheduledFor: docItem.scheduledFor,
            requiresEditorialValidation: Boolean(docItem.requiresEditorialValidation),
            validationStatus: docItem.validationStatus ?? 'validated',
            isOutdated: docItem.isOutdated,
          },
          now,
        );
        if (eff !== 'published') {
          byId.delete(docItem.id);
          continue;
        }
      }
      byId.set(docItem.id, docItem);
    }

    return Array.from(byId.values()).sort((a, b) =>
      String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')),
    );
  }, [contents]);

  useEffect(() => {
    if (!selectedContentId) return;
    const matched = mergedContents.find((c) => c.id === selectedContentId);
    if (matched) {
      setSelectedArticle(matched);
      return;
    }
    const fallbackCatalog = INITIAL_EDITORIAL_CATALOG.find((c) => c.id === selectedContentId);
    if (fallbackCatalog) {
      setSelectedArticle(catalogItemToEducationalContent(fallbackCatalog, fallbackCatalog.status));
    }
  }, [selectedContentId, mergedContents]);

  const availableCategories = useMemo(
    () => Array.from(new Set(mergedContents.map((c) => c.category))).sort(),
    [mergedContents],
  );

  const availableThemes = useMemo(() => {
    const set = new Set<string>();
    mergedContents.forEach((c) => {
      c.themes?.forEach((t) => {
        if (t.trim()) set.add(t.trim());
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [mergedContents]);

  const filteredContents = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return mergedContents.filter((c) => {
      if (onlyFavorites && !favoriteIds.has(c.id)) return false;
      if (typeFilter !== 'todos' && c.contentType !== typeFilter) return false;
      if (categoryFilter !== 'todas' && c.category !== categoryFilter) return false;
      if (agentFilter !== 'todos') {
        const matchesPrimary = c.agentId === agentFilter;
        const matchesCollab = c.collaborativeAgents?.includes(agentFilter);
        if (!matchesPrimary && !matchesCollab) return false;
      }
      if (themeFilter !== 'todos' && !(c.themes ?? []).includes(themeFilter)) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.sourceName.toLowerCase().includes(q) ||
        c.author.toLowerCase().includes(q) ||
        (c.themes ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [mergedContents, searchText, typeFilter, categoryFilter, agentFilter, themeFilter, onlyFavorites, favoriteIds]);

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchText.trim()) {
      setRagResults(null);
      return;
    }
    setSearchingSemantic(true);
    setActionError(null);
    try {
      const res = await authFetch(`/api/rag/search?q=${encodeURIComponent(searchText.trim())}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível consultar a busca semântica agora.');
      }
      setRagResults(data.citations ?? []);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao executar busca semântica.');
    } finally {
      setSearchingSemantic(false);
    }
  };

  const toggleBatchSelection = (id: string) => {
    setSelectedForBatch((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportSingle = async (item: EducationalContent) => {
    setExportingId(item.id);
    setActionError(null);
    try {
      const relatedTitles = (item.relatedContentIds ?? [])
        .map((relId) => mergedContents.find((c) => c.id === relId)?.title)
        .filter((t): t is string => Boolean(t));

      let coverDataUrl: string | null = null;
      const candidateCover = item.imageUrl;
      if (candidateCover && /\.(jpe?g|png|webp)(\?.*)?$/i.test(candidateCover)) {
        coverDataUrl = await loadImageAsDataUrl(candidateCover, (url) => fetch(url));
      }

      exportSingleContentToPdf(item, {
        relatedTitles,
        coverDataUrl,
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Não foi possível gerar o PDF agora.');
    } finally {
      setExportingId(null);
    }
  };

  const handleExportBatch = async () => {
    const selectedItems = mergedContents.filter((c) => selectedForBatch.has(c.id));
    if (selectedItems.length === 0) return;
    setExportingBatch(true);
    setActionError(null);
    try {
      exportBatchContentsToPdf(selectedItems);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Não foi possível gerar a coletânea em PDF.');
    } finally {
      setExportingBatch(false);
    }
  };

  const closeModal = () => {
    setSelectedArticle(null);
    onClearSelectedContent?.();
  };

  const relatedArticles = useMemo(() => {
    if (!selectedArticle?.relatedContentIds?.length) return [];
    return selectedArticle.relatedContentIds
      .map((relId) => mergedContents.find((c) => c.id === relId))
      .filter((item): item is EducationalContent => Boolean(item));
  }, [selectedArticle, mergedContents]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold">Biblioteca de conhecimento confiável</h2>
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
            {mergedContents.length} conteúdos produzidos pelos agentes da Stella com fonte identificável, validação editorial e exportação em PDF.
          </p>
        </div>

        {selectedForBatch.size > 0 && (
          <div className="flex items-center gap-2 bg-[#E9F5F1] dark:bg-[#192B25] border border-[#1E6B5C]/30 rounded-xl px-3 py-2">
            <button
              type="button"
              disabled={exportingBatch}
              onClick={() => void handleExportBatch()}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1E6B5C] hover:bg-[#175549] text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <FileDown className="w-3.5 h-3.5" />
              {exportingBatch ? 'Gerando PDF...' : `Exportar selecionados (${selectedForBatch.size})`}
            </button>
            <button
              type="button"
              onClick={() => setSelectedForBatch(new Set())}
              className="text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE] hover:underline px-1.5"
            >
              Limpar seleção
            </button>
          </div>
        )}
      </div>

      {/* Search Bar + Semantic RAG Lookup + Multi-filters */}
      <form onSubmit={handleSemanticSearch} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#6B7B74] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                if (!e.target.value.trim()) setRagResults(null);
              }}
              placeholder="Buscar por tema (ex.: CIPTEA, PEI escolar, BPC/LOAS, comunicação alternativa)..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={searchingSemantic}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-xs font-medium whitespace-nowrap"
          >
            {searchingSemantic ? 'Buscando...' : 'Busca semântica'}
          </button>
          <button
            type="button"
            onClick={() => setOnlyFavorites((v) => !v)}
            className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
              onlyFavorites
                ? 'bg-[#1E6B5C] text-white border-[#1E6B5C]'
                : 'bg-white dark:bg-[#141D1A] border-[#DDE5E1] dark:border-[#24332D]'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            Favoritos ({favoriteIds.size})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            aria-label="Filtrar por agente"
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
          >
            <option value="todos">Todos os agentes autores</option>
            {Object.entries(EDITORIAL_AGENT_LABELS).map(([id, meta]) => (
              <option key={id} value={id}>
                {meta.name} — {meta.role}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
          >
            <option value="todas">Todas as categorias</option>
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por tema"
            value={themeFilter}
            onChange={(e) => setThemeFilter(e.target.value)}
            className="min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
          >
            <option value="todos">Todos os temas específicos</option>
            {availableThemes.map((theme) => (
              <option key={theme} value={theme}>
                {theme}
              </option>
            ))}
          </select>
        </div>
      </form>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setTypeFilter('todos')}
          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
            typeFilter === 'todos'
              ? 'bg-[#1E6B5C] text-white'
              : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D]'
          }`}
        >
          Todos os formatos
        </button>
        {Object.entries(TYPE_LABELS).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTypeFilter(key)}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              typeFilter === key
                ? 'bg-[#1E6B5C] text-white'
                : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {actionError}
        </div>
      )}

      {ragResults && (
        <div className="bg-[#EFF3F1] dark:bg-[#192420] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Trechos recuperados na base verificada ({ragResults.length})</h3>
            <button type="button" onClick={() => setRagResults(null)} className="text-xs underline">
              Limpar busca semântica
            </button>
          </div>
          {ragResults.length === 0 ? (
            <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
              Nenhuma fonte verificada atingiu relevância suficiente para essa consulta.
            </p>
          ) : (
            <div className="space-y-2.5">
              {ragResults.map((cit) => {
                const libraryMatch = mergedContents.find((c) => c.id === cit.docId);
                return (
                  <div
                    key={cit.docId}
                    className="p-3.5 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] space-y-1.5"
                  >
                    <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                      {cit.category} · {cit.sourceName}
                    </p>
                    <p className="text-sm font-semibold">{cit.title}</p>
                    <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">{cit.excerpt}</p>
                    {libraryMatch && (
                      <button
                        type="button"
                        onClick={() => setSelectedArticle(libraryMatch)}
                        className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#1E6B5C] dark:text-[#4DB69F] hover:underline"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        Abrir material completo na Biblioteca
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {filteredContents.length === 0 ? (
        <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-8 text-center space-y-2">
          <p className="text-sm font-semibold">Nenhum conteúdo corresponde aos filtros selecionados.</p>
          <button
            type="button"
            onClick={() => {
              setSearchText('');
              setTypeFilter('todos');
              setCategoryFilter('todas');
              setAgentFilter('todos');
              setThemeFilter('todos');
              setOnlyFavorites(false);
            }}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#1E6B5C] text-white text-xs font-medium"
          >
            Restaurar filtros
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredContents.map((item) => {
            const isFav = favoriteIds.has(item.id);
            const isChecked = selectedForBatch.has(item.id);
            const agentMeta = item.agentId ? EDITORIAL_AGENT_LABELS[item.agentId] : undefined;
            return (
              <article
                key={item.id}
                className={`bg-white dark:bg-[#141D1A] border rounded-2xl overflow-hidden flex flex-col justify-between transition-colors ${
                  isChecked
                    ? 'border-[#1E6B5C] ring-1 ring-[#1E6B5C]/30'
                    : 'border-[#DDE5E1] dark:border-[#24332D]'
                }`}
              >
                {item.imageUrl && (
                  <div className="h-44 w-full bg-[#DCE6E1] dark:bg-[#192420] relative">
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => toggleBatchSelection(item.id)}
                      aria-label={isChecked ? `Desmarcar ${item.title}` : `Selecionar ${item.title} para coletânea PDF`}
                      className="absolute top-2.5 right-2.5 w-8 h-8 rounded-lg bg-white/95 dark:bg-[#141D1A]/95 border border-[#DDE5E1] dark:border-[#24332D] flex items-center justify-center text-[#1E6B5C] dark:text-[#4DB69F] shadow-xs"
                    >
                      {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                    </button>
                  </div>
                )}
                <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7B74] dark:text-[#84968F]">
                      <span>{TYPE_LABELS[item.contentType]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.publishedAt}</span>
                    </div>
                    <h3 className="text-lg font-semibold leading-snug">{item.title}</h3>
                    <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
                      {item.summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7B74] dark:text-[#84968F]">
                      {agentMeta && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E9F5F1] dark:bg-[#193029] text-[#1E6B5C] dark:text-[#4DB69F] font-medium">
                          <Sparkles className="w-3 h-3" />
                          {agentMeta.name}
                        </span>
                      )}
                      {item.validationStatus === 'validated' && (
                        <span className="inline-flex items-center gap-1 text-[#1E6B5C] dark:text-[#4DB69F]">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Validado editorialmente
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                      Fonte: {item.sourceName}
                      {item.technicalReviewer ? ` · Revisão: ${item.technicalReviewer}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#DDE5E1] dark:border-[#24332D]">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedArticle(item)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] hover:bg-[#E2EBE6] dark:hover:bg-[#22312B] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <BookOpen className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                        Ler completo
                      </button>
                      <button
                        type="button"
                        disabled={exportingId === item.id}
                        onClick={() => void handleExportSingle(item)}
                        aria-label={`Baixar PDF de ${item.title}`}
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <FileDown className="w-3.5 h-3.5 text-[#1E6B5C] dark:text-[#4DB69F]" />
                        {exportingId === item.id ? 'Gerando...' : 'Baixar PDF'}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        void toggleLibraryFavorite(profile.uid, item).catch(() => {
                          setActionError('Não foi possível atualizar seus favoritos agora.');
                        });
                      }}
                      aria-label="Favoritar conteúdo"
                      className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl ${
                        isFav
                          ? 'text-[#1E6B5C] dark:text-[#4DB69F] bg-[#1E6B5C]/10'
                          : 'text-[#6B7B74] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]'
                      }`}
                    >
                      <Bookmark className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {selectedArticle && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selectedArticle.title}
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7B74] dark:text-[#84968F]">
              <span>
                {TYPE_LABELS[selectedArticle.contentType]} · {selectedArticle.category} · {selectedArticle.publishedAt}
              </span>
              {selectedArticle.validationStatus === 'validated' && (
                <span className="inline-flex items-center gap-1 text-[#1E6B5C] dark:text-[#4DB69F] font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Validado editorialmente
                </span>
              )}
            </div>

            <h3 className="text-xl font-semibold leading-snug">{selectedArticle.title}</h3>

            {(selectedArticle.expandedImageUrl || selectedArticle.imageUrl) && (
              <div className="aspect-video w-full rounded-xl overflow-hidden bg-[#DCE6E1] dark:bg-[#192420]">
                <img
                  src={selectedArticle.expandedImageUrl || selectedArticle.imageUrl}
                  alt={selectedArticle.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs space-y-1">
              <p><strong>Autoria:</strong> {selectedArticle.author}</p>
              <p><strong>Fonte oficial/referência:</strong> {selectedArticle.sourceName}</p>
              {selectedArticle.technicalReviewer && (
                <p className="inline-flex items-center gap-1 text-[#1E6B5C] dark:text-[#4DB69F]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Revisão técnica: {selectedArticle.technicalReviewer}</span>
                </p>
              )}
              {selectedArticle.themes && selectedArticle.themes.length > 0 && (
                <p className="text-[#4A5A54] dark:text-[#A3B5AE]">
                  <strong>Temas:</strong> {selectedArticle.themes.join(', ')}
                </p>
              )}
            </div>

            <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-line text-[#2C3A35] dark:text-[#D1DDD8]">
              {selectedArticle.body}
            </p>

            {selectedArticle.references && selectedArticle.references.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs space-y-1">
                <p className="font-semibold">Referências documentais:</p>
                {selectedArticle.references.map((refItem, idx) => (
                  <p key={idx} className="text-[#4A5A54] dark:text-[#A3B5AE]">
                    · {refItem}
                  </p>
                ))}
              </div>
            )}

            {relatedArticles.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] border border-[#DDE5E1] dark:border-[#24332D] space-y-2">
                <p className="text-xs font-semibold flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#1E6B5C] dark:text-[#4DB69F]" />
                  Conteúdos relacionados na Biblioteca
                </p>
                <div className="flex flex-wrap gap-2">
                  {relatedArticles.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => setSelectedArticle(rel)}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium text-[#1E6B5C] dark:text-[#4DB69F] hover:underline text-left"
                    >
                      {rel.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedArticle.sourceUrl && (
              <a
                href={selectedArticle.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E6B5C] dark:text-[#4DB69F] hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Consultar documento original da fonte
              </a>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DDE5E1] dark:border-[#24332D]">
              <button
                type="button"
                disabled={exportingId === selectedArticle.id}
                onClick={() => void handleExportSingle(selectedArticle)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] text-xs font-medium inline-flex items-center gap-1.5"
              >
                <FileDown className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                {exportingId === selectedArticle.id ? 'Gerando PDF...' : 'Baixar este conteúdo em PDF'}
              </button>

              <button
                type="button"
                onClick={closeModal}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium"
              >
                Fechar leitura
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
