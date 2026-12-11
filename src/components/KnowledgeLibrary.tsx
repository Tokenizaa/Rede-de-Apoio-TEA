import React, { useMemo, useState } from 'react';
import { BookOpen, Bookmark, ExternalLink, Search, ShieldCheck } from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { toggleLibraryFavorite } from '../services/firestoreService';
import type { EducationalContent, PublicProfile, RagCitationItem } from '../types/domain';

interface KnowledgeLibraryProps {
  profile: PublicProfile;
  contents: EducationalContent[];
  favoriteIds: Set<string>;
}

const TYPE_LABELS: Record<EducationalContent['contentType'], string> = {
  article: 'Artigo',
  guide: 'Guia prático',
  material: 'Material educativo',
  video: 'Vídeo',
  document: 'Documento',
  faq: 'Perguntas frequentes',
};

export const KnowledgeLibrary: React.FC<KnowledgeLibraryProps> = ({
  profile,
  contents,
  favoriteIds,
}) => {
  const [searchText, setSearchText] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('todos');
  const [categoryFilter, setCategoryFilter] = useState<string>('todas');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<EducationalContent | null>(null);
  const [ragResults, setRagResults] = useState<RagCitationItem[] | null>(null);
  const [searchingSemantic, setSearchingSemantic] = useState(false);

  const availableCategories = useMemo(
    () => Array.from(new Set(contents.map((c) => c.category))).sort(),
    [contents],
  );

  const filteredContents = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return contents.filter((c) => {
      if (onlyFavorites && !favoriteIds.has(c.id)) return false;
      if (typeFilter !== 'todos' && c.contentType !== typeFilter) return false;
      if (categoryFilter !== 'todas' && c.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.sourceName.toLowerCase().includes(q)
      );
    });
  }, [contents, searchText, typeFilter, categoryFilter, onlyFavorites, favoriteIds]);

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchText.trim()) {
      setRagResults(null);
      return;
    }
    setSearchingSemantic(true);
    try {
      const res = await authFetch(`/api/rag/search?q=${encodeURIComponent(searchText.trim())}`);
      const data = await res.json();
      setRagResults(data.citations ?? []);
    } finally {
      setSearchingSemantic(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold">Biblioteca de conhecimento confiável</h2>
        <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
          Guias, legislação brasileira, materiais educativos e perguntas frequentes com fonte identificável e revisão técnica.
        </p>
      </div>

      {/* Search Bar + Semantic RAG Lookup */}
      <form onSubmit={handleSemanticSearch} className="flex flex-col sm:flex-row gap-3">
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
        <select
          aria-label="Filtrar por tema"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
        >
          <option value="todas">Todos os temas</option>
          {availableCategories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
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
              {ragResults.map((cit) => (
                <div
                  key={cit.docId}
                  className="p-3.5 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] space-y-1"
                >
                  <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                    {cit.category} · {cit.sourceName}
                  </p>
                  <p className="text-sm font-semibold">{cit.title}</p>
                  <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">{cit.excerpt}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {filteredContents.map((item) => {
          const isFav = favoriteIds.has(item.id);
          return (
            <article
              key={item.id}
              className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl overflow-hidden flex flex-col justify-between"
            >
              {item.imageUrl && (
                <div className="h-44 w-full bg-[#DCE6E1] dark:bg-[#192420]">
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                    className="w-full h-full object-cover"
                  />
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
                  <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                    Fonte: {item.sourceName}
                    {item.technicalReviewer ? ` · Revisão técnica: ${item.technicalReviewer}` : ''}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[#DDE5E1] dark:border-[#24332D]">
                  <button
                    type="button"
                    onClick={() => setSelectedArticle(item)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] hover:bg-[#E2EBE6] dark:hover:bg-[#22312B] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <BookOpen className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                    Ler conteúdo completo
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleLibraryFavorite(profile.uid, item)}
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

      {selectedArticle && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-2xl w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="text-xs text-[#6B7B74] dark:text-[#84968F]">
              {TYPE_LABELS[selectedArticle.contentType]} · {selectedArticle.category} · {selectedArticle.publishedAt}
            </div>
            <h3 className="text-xl font-semibold">{selectedArticle.title}</h3>
            <div className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs space-y-1">
              <p><strong>Autoria:</strong> {selectedArticle.author}</p>
              <p><strong>Fonte oficial/referência:</strong> {selectedArticle.sourceName}</p>
              {selectedArticle.technicalReviewer && (
                <p className="inline-flex items-center gap-1 text-[#1E6B5C] dark:text-[#4DB69F]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Revisão técnica: {selectedArticle.technicalReviewer}</span>
                </p>
              )}
            </div>
            <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-line text-[#2C3A35] dark:text-[#D1DDD8]">
              {selectedArticle.body}
            </p>
            {selectedArticle.references && selectedArticle.references.length > 0 && (
              <div className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs space-y-1">
                <p className="font-semibold">Referências documentais:</p>
                {selectedArticle.references.map((refItem, idx) => (
                  <p key={idx} className="text-[#4A5A54] dark:text-[#A3B5AE]">
                    · {refItem}
                  </p>
                ))}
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
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedArticle(null)}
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
