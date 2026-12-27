import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Flag,
  Heart,
  ImagePlus,
  MessageSquare,
  Pencil,
  Search,
  Send,
  Share2,
  Sparkles,
  Trash2,
  CornerDownRight,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { ProtectedAttachment } from './ProtectedAttachment';
import {
  addPostComment,
  createPost,
  createReport,
  deleteOwnPost,
  listPostComments,
  togglePostLike,
  toggleSavedPost,
  updateOwnPost,
} from '../services/firestoreService';
import {
  COMMUNITY_CATEGORIES,
  type CommunityPost,
  type PostComment,
  type PublicProfile,
} from '../types/domain';
import { extractMentionedUids } from '../utils/chatPagination';

interface CommunityFeedProps {
  profile: PublicProfile;
  posts: CommunityPost[];
  savedPostIds: Set<string>;
  likedPostIds: Set<string>;
  directoryUsers?: PublicProfile[];
  loading: boolean;
}

export const CommunityFeed: React.FC<CommunityFeedProps> = ({
  profile,
  posts,
  savedPostIds,
  likedPostIds,
  directoryUsers = [],
  loading,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlySaved, setOnlySaved] = useState(false);

  // Composer state
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<string>(COMMUNITY_CATEGORIES[0]);
  const [attachmentUrl, setAttachmentUrl] = useState<string>('');
  const [attachmentName, setAttachmentName] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [composerFeedback, setComposerFeedback] = useState<{ type: 'error' | 'success' | 'warning'; text: string } | null>(null);

  // Comments & Replies
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({});
  const [commentDraft, setCommentDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<PostComment | null>(null);
  const [commentBusy, setCommentBusy] = useState(false);

  // Report Modal
  const [reportTarget, setReportTarget] = useState<CommunityPost | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportSent, setReportSent] = useState<string | null>(null);

  // AI Discussion Summary
  const [aiSummary, setAiSummary] = useState<{ postId: string; answer: string; modelUsed: string; fallbackUsed: boolean } | null>(null);
  const [summarizingId, setSummarizingId] = useState<string | null>(null);

  const [localLiked, setLocalLiked] = useState<Set<string>>(new Set(likedPostIds));
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [editingPost, setEditingPost] = useState<CommunityPost | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editCategory, setEditCategory] = useState<string>(COMMUNITY_CATEGORIES[0]);
  const [editBusy, setEditBusy] = useState(false);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);

  useEffect(() => {
    setLocalLiked(new Set(likedPostIds));
  }, [likedPostIds]);

  const handleToggleLike = async (post: CommunityPost) => {
    const wasLiked = localLiked.has(post.id);
    setLocalLiked((prev) => {
      const next = new Set(prev);
      if (wasLiked) next.delete(post.id);
      else next.add(post.id);
      return next;
    });
    try {
      await togglePostLike(post.id, profile.uid, post.likesCount, profile.displayName);
    } catch {
      setLocalLiked((prev) => {
        const next = new Set(prev);
        if (wasLiked) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      setShareToast('Não foi possível registrar seu apoio agora.');
      setTimeout(() => setShareToast(null), 3000);
    }
  };

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((p) => {
      if (p.moderationStatus === 'removed') return false;
      if (onlySaved && !savedPostIds.has(p.id)) return false;
      if (selectedCategory !== 'Todas' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [posts, selectedCategory, searchQuery, onlySaved, savedPostIds]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setComposerFeedback(null);
    try {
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
      if (!res.ok) throw new Error(data.error || 'Falha ao enviar anexo.');
      setAttachmentUrl(data.url);
      setAttachmentName(data.originalName);
    } catch (err: unknown) {
      setComposerFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao anexar arquivo.',
      });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const deriveTitleFromBody = (rawBody: string): string => {
    const firstLine = rawBody
      .trim()
      .split(/\r?\n/)[0]
      .replace(/\s+/g, ' ')
      .trim();
    if (!firstLine) return 'Compartilhamento na comunidade';
    if (firstLine.length <= 80) {
      return firstLine.length >= 3 ? firstLine : 'Compartilhamento na comunidade';
    }
    const clipped = firstLine.slice(0, 77).replace(/\s+\S*$/, '').trim();
    return (clipped.length >= 3 ? clipped : firstLine.slice(0, 77)) + '...';
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBody = body.trim();
    if (cleanBody.length < 5) {
      setComposerFeedback({
        type: 'error',
        text: 'Escreva pelo menos algumas palavras para compartilhar com a comunidade.',
      });
      return;
    }
    const effectiveTitle = title.trim().length >= 3 ? title.trim().slice(0, 160) : deriveTitleFromBody(cleanBody);

    setPublishing(true);
    setComposerFeedback(null);
    try {
      const screenRes = await authFetch('/api/moderation/screen', {
        method: 'POST',
        body: JSON.stringify({ text: `${effectiveTitle}\n${cleanBody}` }),
      });
      const screen = await screenRes.json();
      if (!screen.allowed) {
        setComposerFeedback({
          type: 'error',
          text: screen.reasons?.[0] || 'Conteúdo bloqueado pelas regras de segurança e LGPD.',
        });
        setPublishing(false);
        return;
      }

      await createPost({
        authorUid: profile.uid,
        authorName: profile.displayName,
        authorAvatar: profile.avatarUrl,
        category,
        title: effectiveTitle,
        body: cleanBody,
        attachmentUrl: attachmentUrl || undefined,
        attachmentName: attachmentName || undefined,
      });

      setTitle('');
      setBody('');
      setAttachmentUrl('');
      setAttachmentName('');
      setComposerFeedback(
        screen.emergencyGuidance
          ? { type: 'warning', text: `Publicado. ${screen.emergencyGuidance}` }
          : { type: 'success', text: 'Compartilhado com a comunidade.' },
      );
    } catch (err: unknown) {
      setComposerFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível compartilhar agora.',
      });
    } finally {
      setPublishing(false);
    }
  };

  const openComments = async (postId: string) => {
    if (expandedPostId === postId) {
      setExpandedPostId(null);
      return;
    }
    setExpandedPostId(postId);
    try {
      const loaded = await listPostComments(postId);
      setCommentsByPost((prev) => ({ ...prev, [postId]: loaded }));
    } catch {
      setShareToast('Não foi possível carregar os comentários agora.');
      setTimeout(() => setShareToast(null), 3000);
    }
  };

  const handleAddComment = async (post: CommunityPost) => {
    const cleanComment = commentDraft.trim();
    if (!cleanComment) return;
    setCommentBusy(true);
    try {
      const screenRes = await authFetch('/api/moderation/screen', {
        method: 'POST',
        body: JSON.stringify({ text: cleanComment }),
      });
      const screen = await screenRes.json();
      if (!screenRes.ok || !screen.allowed) {
        setComposerFeedback({ type: 'error', text: screen.reasons?.[0] || screen.error || 'Comentário não permitido.' });
        return;
      }
      const mentionedUids = extractMentionedUids(cleanComment, directoryUsers, profile.uid);
      await addPostComment({
        postId: post.id,
        authorUid: profile.uid,
        authorName: profile.displayName,
        body: cleanComment,
        parentCommentId: replyingTo?.id,
        currentCommentsCount: post.commentsCount,
        mentionedUids,
      });
      setCommentDraft('');
      setReplyingTo(null);
      const refreshed = await listPostComments(post.id);
      setCommentsByPost((prev) => ({ ...prev, [post.id]: refreshed }));
    } catch (err: unknown) {
      setComposerFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível enviar o comentário agora.',
      });
    } finally {
      setCommentBusy(false);
    }
  };

  const handleSummarize = async (post: CommunityPost) => {
    setSummarizingId(post.id);
    try {
      const comments = commentsByPost[post.id] ?? (await listPostComments(post.id));
      const res = await authFetch('/api/ai/summarize-discussion', {
        method: 'POST',
        body: JSON.stringify({
          title: post.title,
          body: post.body,
          comments: comments.map((c) => `${c.authorName}: ${c.body}`),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setComposerFeedback({ type: 'warning', text: data.error || 'Assistente indisponível no momento.' });
        return;
      }
      setAiSummary({
        postId: post.id,
        answer: data.answer,
        modelUsed: data.modelUsed,
        fallbackUsed: Boolean(data.fallbackUsed),
      });
    } catch {
      setComposerFeedback({ type: 'warning', text: 'Não foi possível resumir a discussão agora.' });
    } finally {
      setSummarizingId(null);
    }
  };

  const handleInternalShare = (post: CommunityPost) => {
    const shareText = `Discussão na Stella: "${post.title}" — categoria ${post.category}`;
    navigator.clipboard?.writeText(shareText).catch(() => undefined);
    setShareToast('Referência da conversa copiada para compartilhar.');
    setTimeout(() => setShareToast(null), 3000);
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReason = reportReason.trim();
    if (!reportTarget || cleanReason.length < 3 || cleanReason.length > 500) {
      setShareToast('Descreva o motivo da denúncia com pelo menos 3 caracteres.');
      setTimeout(() => setShareToast(null), 3000);
      return;
    }
    setReportBusy(true);
    try {
      await createReport({
        reporterUid: profile.uid,
        targetType: 'post',
        targetId: reportTarget.id,
        reason: cleanReason,
      });
      setReportTarget(null);
      setReportReason('');
      setReportSent('Denúncia registrada para revisão da moderação humana.');
      setTimeout(() => setReportSent(null), 4000);
    } catch (err: unknown) {
      setShareToast(err instanceof Error ? err.message : 'Erro ao registrar denúncia.');
      setTimeout(() => setShareToast(null), 3000);
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Simplified Composer Card */}
      <form
        onSubmit={handlePublish}
        className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 sm:p-6 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#14201C] dark:text-[#EDF2EF]">
            O que você gostaria de compartilhar?
          </h2>
          <select
            aria-label="Tema da publicação"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
          >
            {COMMUNITY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <textarea
          rows={3}
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Conte uma vivência, peça ajuda ou troque ideias com outras famílias (evite dados pessoais de crianças)."
          className="w-full p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm resize-y"
        />

        <input
          type="text"
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Assunto curto (opcional)"
          className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
        />

        {attachmentName && (
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] text-xs">
            <span>Anexo pronto: {attachmentName}</span>
            <button
              type="button"
              onClick={() => {
                setAttachmentUrl('');
                setAttachmentName('');
              }}
              className="text-red-600 dark:text-red-400 font-medium"
            >
              Remover
            </button>
          </div>
        )}

        {composerFeedback && (
          <div
            className={`p-3 rounded-xl text-xs border ${
              composerFeedback.type === 'error'
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                : composerFeedback.type === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {composerFeedback.text}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-2 cursor-pointer hover:bg-[#EFF3F1] dark:hover:bg-[#192420]">
            <ImagePlus className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
            <span>{uploading ? 'Enviando...' : 'Anexar foto ou PDF'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={handleFileUpload}
              className="sr-only"
            />
          </label>

          <button
            type="submit"
            disabled={publishing || uploading}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
            <span>{publishing ? 'Compartilhando...' : 'Compartilhar'}</span>
          </button>
        </div>
      </form>

      {/* Search & Filters */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#6B7B74] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar conversas, relatos ou temas..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlySaved((v) => !v)}
            className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              onlySaved
                ? 'bg-[#1E6B5C] text-white border-[#1E6B5C]'
                : 'bg-white dark:bg-[#141D1A] border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            <span>Salvos ({savedPostIds.size})</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {['Todas', ...COMMUNITY_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === cat
                  ? 'bg-[#1E6B5C] text-white'
                  : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-[#4A5A54] dark:text-[#A3B5AE] hover:text-[#14201C] dark:hover:text-[#EDF2EF]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {shareToast && (
        <div className="p-3 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium">
          {shareToast}
        </div>
      )}
      {reportSent && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
          {reportSent}
        </div>
      )}

      {/* Feed List */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-44 rounded-2xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] animate-pulse"
            />
          ))}
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-8 text-center space-y-2">
          <p className="text-base font-medium">Nenhuma publicação encontrada neste filtro</p>
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
            Tente limpar a pesquisa ou inaugure uma nova conversa acima.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPosts.map((post) => {
            const isLiked = localLiked.has(post.id);
            const isSaved = savedPostIds.has(post.id);
            const isExpanded = expandedPostId === post.id;
            const comments = commentsByPost[post.id] ?? [];

            return (
              <article
                key={post.id}
                className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 sm:p-6 space-y-4"
              >
                {/* Clean zero-pill metadata lead-in */}
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7B74] dark:text-[#84968F]">
                      <span className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">{post.authorName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{post.category}</span>
                      {post.isDemo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Exemplo inicial da rede</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-lg font-semibold text-[#14201C] dark:text-[#EDF2EF]">{post.title}</h3>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {post.authorUid === profile.uid && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPost(post);
                            setEditTitle(post.title);
                            setEditBody(post.body);
                            setEditCategory(post.category);
                          }}
                          aria-label="Editar publicação"
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#6B7B74] hover:text-[#1E6B5C] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingPostId === post.id}
                          onClick={async () => {
                            setDeletingPostId(post.id);
                            try {
                              await deleteOwnPost(post.id);
                            } catch (err: unknown) {
                              setShareToast(err instanceof Error ? err.message : 'Não foi possível excluir a publicação.');
                              setTimeout(() => setShareToast(null), 3000);
                            } finally {
                              setDeletingPostId(null);
                            }
                          }}
                          aria-label="Excluir publicação"
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#6B7B74] hover:text-red-600 hover:bg-[#EFF3F1] dark:hover:bg-[#192420] disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setReportTarget(post)}
                      aria-label="Denunciar publicação"
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#6B7B74] hover:text-red-600 hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <p className="text-sm sm:text-[15px] text-[#2C3A35] dark:text-[#D1DDD8] leading-relaxed whitespace-pre-line">
                  {post.body}
                </p>

                {post.attachmentUrl && (
                  <div className="rounded-xl overflow-hidden border border-[#DDE5E1] dark:border-[#24332D] bg-[#F6F8F7] dark:bg-[#0D1311]">
                    <ProtectedAttachment
                      url={post.attachmentUrl}
                      name={post.attachmentName}
                      alt={post.attachmentName || post.title}
                    />
                  </div>
                )}

                {aiSummary?.postId === post.id && (
                  <div className="p-4 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] border border-[#DDE5E1] dark:border-[#24332D] space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
                      <span className="font-semibold text-[#1E6B5C] dark:text-[#4DB69F]">
                        Resumo da discussão ({aiSummary.modelUsed})
                      </span>
                      {aiSummary.fallbackUsed && <span>Modelo fallback ativo</span>}
                    </div>
                    <p className="text-sm leading-relaxed whitespace-pre-line">{aiSummary.answer}</p>
                  </div>
                )}

                {/* Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#DDE5E1] dark:border-[#24332D]">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleLike(post)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors tabular-nums ${
                        isLiked
                          ? 'bg-[#1E6B5C]/10 text-[#1E6B5C] dark:text-[#4DB69F]'
                          : 'text-[#4A5A54] dark:text-[#A3B5AE] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                      <span>Apoiar ({post.likesCount})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openComments(post.id)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] inline-flex items-center gap-1.5 tabular-nums"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>Comentários ({post.commentsCount})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleInternalShare(post)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] inline-flex items-center gap-1.5"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>Compartilhar</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleSummarize(post)}
                      disabled={summarizingId === post.id}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium text-[#1E6B5C] dark:text-[#4DB69F] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>{summarizingId === post.id ? 'Resumindo...' : 'Resumir com IA'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void toggleSavedPost(profile.uid, post).catch(() => {
                          setShareToast('Não foi possível atualizar os salvos.');
                          setTimeout(() => setShareToast(null), 3000);
                        });
                      }}
                      aria-label={isSaved ? 'Remover dos salvos' : 'Salvar publicação'}
                      className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors ${
                        isSaved
                          ? 'text-[#1E6B5C] dark:text-[#4DB69F] bg-[#1E6B5C]/10'
                          : 'text-[#4A5A54] dark:text-[#A3B5AE] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]'
                      }`}
                    >
                      <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Threaded Comments */}
                {isExpanded && (
                  <div className="pt-4 border-t border-[#DDE5E1] dark:border-[#24332D] space-y-4">
                    {comments.length === 0 ? (
                      <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                        Nenhum comentário ainda. Deixe uma palavra de acolhimento.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {comments.map((c) => (
                          <div
                            key={c.id}
                            className={`p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] space-y-1 ${
                              c.parentCommentId ? 'ml-6' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs text-[#6B7B74] dark:text-[#84968F]">
                              <span className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                                {c.parentCommentId && <CornerDownRight className="w-3.5 h-3.5 inline mr-1" />}
                                {c.authorName}
                              </span>
                              <button
                                type="button"
                                onClick={() => setReplyingTo(c)}
                                className="text-[#1E6B5C] dark:text-[#4DB69F] hover:underline"
                              >
                                Responder
                              </button>
                            </div>
                            <p className="text-sm text-[#2C3A35] dark:text-[#D1DDD8]">{c.body}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {replyingTo && (
                      <div className="flex items-center justify-between text-xs px-3 py-1.5 rounded-lg bg-[#EFF3F1] dark:bg-[#192420]">
                        <span>Respondendo a {replyingTo.authorName}</span>
                        <button type="button" onClick={() => setReplyingTo(null)} className="underline">
                          Cancelar
                        </button>
                      </div>
                    )}

                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={1500}
                        value={commentDraft}
                        onChange={(e) => setCommentDraft(e.target.value)}
                        placeholder="Escreva um comentário respeitoso..."
                        className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                      />
                      <button
                        type="button"
                        disabled={commentBusy}
                        onClick={() => handleAddComment(post)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium"
                      >
                        Enviar
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {reportTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReportTarget(null)}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-modal-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleReportSubmit}
            className="max-w-md w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4"
          >
            <h3 id="report-modal-title" className="text-lg font-semibold">Denunciar publicação</h3>
            <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
              Descreva o motivo. Nossa equipe humana de moderação analisará com sigilo.
            </p>
            <div>
              <label htmlFor="report-reason" className="block text-xs font-medium mb-1">
                Motivo da denúncia <span className="text-red-600">*</span>
              </label>
              <textarea
                id="report-reason"
                required
                rows={3}
                maxLength={500}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Ex.: Exposição de dados de criança, ofensa ou recomendação médica perigosa..."
                className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-medium disabled:opacity-60"
              >
                {reportBusy ? 'Enviando...' : 'Enviar denúncia'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingPost && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const cleanTitle = editTitle.trim();
              const cleanBody = editBody.trim();
              if (cleanTitle.length < 3 || cleanTitle.length > 160 || cleanBody.length < 5 || cleanBody.length > 4000) {
                setComposerFeedback({
                  type: 'error',
                  text: 'Título deve ter 3-160 caracteres e texto 5-4000 caracteres.',
                });
                return;
              }
              setEditBusy(true);
              try {
                const screenRes = await authFetch('/api/moderation/screen', {
                  method: 'POST',
                  body: JSON.stringify({ text: `${cleanTitle}\n${cleanBody}` }),
                });
                const screen = await screenRes.json();
                if (!screenRes.ok || !screen.allowed) {
                  setComposerFeedback({
                    type: 'error',
                    text: screen.reasons?.[0] || screen.error || 'Conteúdo bloqueado pelas diretrizes.',
                  });
                  return;
                }
                await updateOwnPost(editingPost.id, {
                  title: cleanTitle,
                  body: cleanBody,
                  category: editCategory,
                });
                setEditingPost(null);
              } catch (err: unknown) {
                setComposerFeedback({
                  type: 'error',
                  text: err instanceof Error ? err.message : 'Erro ao salvar edição.',
                });
              } finally {
                setEditBusy(false);
              }
            }}
            className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-3"
          >
            <h3 className="text-lg font-semibold">Editar publicação</h3>
            <select
              value={editCategory}
              onChange={(e) => setEditCategory(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
            >
              {COMMUNITY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              minLength={3}
              maxLength={160}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <textarea
              required
              rows={4}
              minLength={5}
              maxLength={4000}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPost(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={editBusy}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium disabled:opacity-60"
              >
                {editBusy ? 'Salvando...' : 'Salvar edição'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
