import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flag,
  Lock,
  LogOut,
  MessageCircle,
  Plus,
  Send,
  Shield,
  UserMinus,
  Users,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { authFetch, db } from '../lib/firebase';
import {
  createOrOpenGroupConversation,
  createPost,
  createReport,
  createSupportGroup,
  GENERAL_COMMUNITY_GROUP_ID,
  joinSupportGroup,
  leaveSupportGroup,
  listGroupMembers,
  rejectGroupMember,
  updateGroupMemberStatus,
} from '../services/firestoreService';
import {
  COMMUNITY_CATEGORIES,
  type CommunityPost,
  type GroupMember,
  type PublicProfile,
  type SupportGroup,
} from '../types/domain';

interface SupportGroupsProps {
  profile: PublicProfile;
  groups: SupportGroup[];
  onOpenGroupChat: (conversationId: string) => void;
}

export const SupportGroups: React.FC<SupportGroupsProps> = ({
  profile,
  groups,
  onOpenGroupChat,
}) => {
  const [selectedGroup, setSelectedGroup] = useState<SupportGroup | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [groupPosts, setGroupPosts] = useState<CommunityPost[]>([]);
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newRules, setNewRules] = useState('');
  const [newCategory, setNewCategory] = useState<string>(COMMUNITY_CATEGORIES[0]);
  const [newVisibility, setNewVisibility] = useState<'public' | 'private' | 'closed'>('public');

  const sortedGroups = useMemo(() => {
    return [...groups].sort((a, b) => {
      if (a.id === GENERAL_COMMUNITY_GROUP_ID) return -1;
      if (b.id === GENERAL_COMMUNITY_GROUP_ID) return 1;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }, [groups]);

  const myMembership = members.find((m) => m.uid === profile.uid);
  const isGroupMod =
    myMembership?.status === 'approved' &&
    (myMembership.role === 'admin' || myMembership.role === 'moderator');

  const refreshMembers = async (grp: SupportGroup) => {
    const isCreator = grp.creatorUid === profile.uid;
    const initial = await listGroupMembers(grp.id, isCreator);
    const amMod = initial.some(
      (m) => m.uid === profile.uid && m.status === 'approved' && (m.role === 'admin' || m.role === 'moderator'),
    );
    if (!isCreator && amMod) {
      return listGroupMembers(grp.id, true);
    }
    return initial;
  };

  useEffect(() => {
    if (!selectedGroup) {
      setMembers([]);
      setGroupPosts([]);
      return;
    }

    let cancelled = false;
    refreshMembers(selectedGroup)
      .then((loaded) => {
        if (!cancelled) setMembers(loaded);
      })
      .catch(() => {
        if (!cancelled) setMembers([]);
      });

    const q = query(
      collection(db, 'groups', selectedGroup.id, 'posts'),
      where('groupId', '==', selectedGroup.id),
      limit(40),
    );
    const toMs = (ts: unknown): number =>
      ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function'
        ? (ts as { toMillis: () => number }).toMillis()
        : 0;
    const unsub = onSnapshot(
      q,
      (snap) => {
        setGroupPosts(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<CommunityPost, 'id'>) }))
            .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt)),
        );
      },
      () => {
        setGroupPosts([]);
      },
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [selectedGroup, profile.uid]);

  const handleJoin = async (grp: SupportGroup) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const status = await joinSupportGroup(grp, profile.uid, profile.displayName);
      setMembers(await refreshMembers(grp));
      setFeedback({
        type: 'info',
        text:
          status === 'approved'
            ? `Você entrou no grupo "${grp.name}".`
            : 'Solicitação enviada. Aguarde aprovação de um administrador do grupo.',
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível entrar no grupo agora.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleLeaveGroup = async (grp: SupportGroup) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      await leaveSupportGroup(grp, profile.uid);
      setMembers(await listGroupMembers(grp.id, false).catch(() => []));
      setFeedback({ type: 'info', text: `Você saiu do grupo "${grp.name}".` });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível sair do grupo agora.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleApproveMember = async (member: GroupMember) => {
    if (!selectedGroup) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await updateGroupMemberStatus(
        selectedGroup,
        member.uid,
        'approved',
        member.role,
        member.status === 'pending',
        profile.uid,
        profile.displayName,
      );
      setMembers(await refreshMembers(selectedGroup));
      setFeedback({ type: 'info', text: `${member.displayName} foi aprovado(a) no grupo.` });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível aprovar participante.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRejectOrRemoveMember = async (member: GroupMember) => {
    if (!selectedGroup) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await rejectGroupMember(
        selectedGroup,
        member.uid,
        member.status === 'approved',
        profile.uid,
        profile.displayName,
      );
      setMembers(await refreshMembers(selectedGroup));
      setFeedback({
        type: 'info',
        text:
          member.status === 'pending'
            ? `Solicitação de ${member.displayName} recusada.`
            : `${member.displayName} foi removido(a) do grupo.`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível atualizar a participação.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handlePromoteMod = async (member: GroupMember) => {
    if (!selectedGroup) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const nextRole = member.role === 'moderator' ? 'member' : 'moderator';
      await updateGroupMemberStatus(
        selectedGroup,
        member.uid,
        'approved',
        nextRole,
        false,
        profile.uid,
        profile.displayName,
      );
      setMembers(await refreshMembers(selectedGroup));
      setFeedback({
        type: 'info',
        text:
          nextRole === 'moderator'
            ? `${member.displayName} agora é moderador(a) do grupo.`
            : `${member.displayName} retornou para participante.`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível alterar o papel do participante.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handlePostInGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    const cleanTitle = postTitle.trim();
    const cleanBody = postBody.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 160) {
      setFeedback({ type: 'error', text: 'O assunto deve ter entre 3 e 160 caracteres.' });
      return;
    }
    if (cleanBody.length < 5 || cleanBody.length > 4000) {
      setFeedback({ type: 'error', text: 'O texto da publicação deve ter entre 5 e 4000 caracteres.' });
      return;
    }

    setBusyAction(true);
    setFeedback(null);
    try {
      const screenRes = await authFetch('/api/moderation/screen', {
        method: 'POST',
        body: JSON.stringify({ text: `${cleanTitle}\n${cleanBody}` }),
      });
      const screen = await screenRes.json();
      if (!screenRes.ok || !screen.allowed) {
        setFeedback({ type: 'error', text: screen.reasons?.[0] || screen.error || 'Conteúdo não permitido.' });
        return;
      }
      await createPost({
        authorUid: profile.uid,
        authorName: profile.displayName,
        category: selectedGroup.category,
        groupId: selectedGroup.id,
        title: cleanTitle,
        body: cleanBody,
      });
      setPostTitle('');
      setPostBody('');
      setFeedback({ type: 'info', text: 'Publicação enviada no grupo.' });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível enviar a publicação.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    const cleanDesc = newDesc.trim();
    const cleanRules = newRules.trim();
    if (cleanName.length < 3 || cleanName.length > 100) {
      setFeedback({ type: 'error', text: 'O nome do grupo deve ter entre 3 e 100 caracteres.' });
      return;
    }
    if (cleanDesc.length < 5 || cleanDesc.length > 600) {
      setFeedback({ type: 'error', text: 'A descrição do grupo deve ter entre 5 e 600 caracteres.' });
      return;
    }

    setBusyAction(true);
    setFeedback(null);
    try {
      const id = await createSupportGroup({
        name: cleanName,
        description: cleanDesc,
        rules: cleanRules.slice(0, 1000),
        category: newCategory,
        visibility: newVisibility,
        creatorUid: profile.uid,
        creatorName: profile.displayName,
      });
      setShowCreateModal(false);
      setNewName('');
      setNewDesc('');
      setNewRules('');
      setFeedback({ type: 'info', text: `Grupo criado com sucesso (${id}).` });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível criar o grupo agora.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleOpenChat = async (grp: SupportGroup) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const convId = await createOrOpenGroupConversation({
        groupId: grp.id,
        groupName: grp.name,
        myUid: profile.uid,
        myName: profile.displayName,
      });
      onOpenGroupChat(convId);
    } catch (error) {
      setFeedback({
        type: 'error',
        text:
          error instanceof Error
            ? `Não foi possível abrir o chat do grupo: ${error.message}`
            : 'Não foi possível abrir o chat do grupo. Verifique sua participação e tente novamente.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const visibilityLabel = (v: SupportGroup['visibility']) =>
    v === 'public' ? 'Público' : v === 'private' ? 'Privado (aprovação)' : 'Fechado';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Grupos de apoio temáticos</h2>
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
            Espaços organizados por faixa etária, comunicação, alimentação, escola e acolhimento familiar.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Criar grupo
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium ${
            feedback.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-[#EFF3F1] dark:bg-[#192420] border-[#DDE5E1] dark:border-[#24332D]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {!selectedGroup ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sortedGroups.map((grp) => (
            <div
              key={grp.id}
              className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs text-[#6B7B74] dark:text-[#84968F]">
                  <span>{grp.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{visibilityLabel(grp.visibility)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{grp.memberCount} participantes</span>
                </div>
                <h3 className="text-base font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                  {grp.name}
                </h3>
                <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
                  {grp.description}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedGroup(grp)}
                className="min-h-[40px] w-full px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] text-xs font-semibold transition-colors"
              >
                Abrir grupo
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setSelectedGroup(null)}
                  className="text-xs font-medium text-[#1E6B5C] dark:text-[#4DB69F] hover:underline mb-2"
                >
                  Voltar para todos os grupos
                </button>
                <div className="flex items-center gap-2 text-xs text-[#6B7B74] dark:text-[#84968F]">
                  <span>{selectedGroup.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{visibilityLabel(selectedGroup.visibility)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{selectedGroup.memberCount} participantes</span>
                </div>
                <h3 className="text-2xl font-semibold">{selectedGroup.name}</h3>
                <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
                  {selectedGroup.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!myMembership ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handleJoin(selectedGroup)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-60"
                  >
                    <Users className="w-4 h-4" />
                    {selectedGroup.visibility === 'public' ? 'Participar do grupo' : 'Solicitar participação'}
                  </button>
                ) : myMembership.status === 'pending' ? (
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-400 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40">
                    Solicitação pendente de aprovação
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleOpenChat(selectedGroup)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-60"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Conversar no chat do grupo
                    </button>
                    {(selectedGroup.creatorUid !== profile.uid || selectedGroup.id === GENERAL_COMMUNITY_GROUP_ID) && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleLeaveGroup(selectedGroup)}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 text-[#4A5A54] dark:text-[#A3B5AE] hover:text-red-600 disabled:opacity-60"
                      >
                        <LogOut className="w-4 h-4" />
                        Sair do grupo
                      </button>
                    )}
                  </>
                )}

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={async () => {
                    setBusyAction(true);
                    try {
                      await createReport({
                        reporterUid: profile.uid,
                        targetType: 'group',
                        targetId: selectedGroup.id,
                        reason: 'Solicitação de revisão de grupo pela comunidade.',
                      });
                      setFeedback({ type: 'info', text: 'Denúncia registrada para revisão da moderação.' });
                    } catch (error) {
                      setFeedback({
                        type: 'error',
                        text: error instanceof Error ? error.message : 'Não foi possível enviar a denúncia.',
                      });
                    } finally {
                      setBusyAction(false);
                    }
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 text-[#6B7B74] hover:text-red-600 disabled:opacity-60"
                >
                  <Flag className="w-4 h-4" />
                  Denunciar
                </button>
              </div>
            </div>

            {selectedGroup.rules && (
              <div className="p-4 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs text-[#4A5A54] dark:text-[#A3B5AE] space-y-1">
                <p className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">Regras de convivência</p>
                <p>{selectedGroup.rules}</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-4">
              {myMembership?.status === 'approved' ? (
                <form
                  onSubmit={handlePostInGroup}
                  className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3"
                >
                  <h4 className="text-sm font-semibold">Nova publicação neste grupo</h4>
                  <div>
                    <label htmlFor="group-post-title" className="block text-xs font-medium mb-1">
                      Assunto da conversa <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="group-post-title"
                      type="text"
                      required
                      minLength={3}
                      maxLength={160}
                      value={postTitle}
                      onChange={(e) => setPostTitle(e.target.value)}
                      placeholder="Ex.: Dúvidas sobre adaptação escolar"
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="group-post-body" className="block text-xs font-medium mb-1">
                      Mensagem <span className="text-red-600">*</span>
                    </label>
                    <textarea
                      id="group-post-body"
                      rows={3}
                      required
                      minLength={5}
                      maxLength={4000}
                      value={postBody}
                      onChange={(e) => setPostBody(e.target.value)}
                      placeholder="Compartilhe com os membros do grupo..."
                      className="w-full p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1E6B5C] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Publicar no grupo
                    </button>
                  </div>
                </form>
              ) : (
                selectedGroup.visibility !== 'public' && (
                  <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 flex items-center gap-3 text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
                    <Lock className="w-5 h-5 shrink-0" />
                    <span>Este grupo é restrito. Solicite participação para visualizar e publicar conversas.</span>
                  </div>
                )
              )}

              {groupPosts.map((gp) => (
                <article
                  key={gp.id}
                  className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-2"
                >
                  <div className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                    <span className="font-semibold text-[#14201C] dark:text-[#EDF2EF]">{gp.authorName}</span>
                    <span className="mx-1.5">·</span>
                    <span>{gp.category}</span>
                  </div>
                  <h4 className="text-base font-semibold">{gp.title}</h4>
                  <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE] whitespace-pre-line">{gp.body}</p>
                </article>
              ))}
            </div>

            <aside className="lg:col-span-4 bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-4 h-fit">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">Participantes ({members.length})</h4>
                {isGroupMod && <Shield className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />}
              </div>
              <div className="divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
                {members.map((m) => (
                  <div key={m.uid} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{m.displayName}</p>
                      <p className="text-[#6B7B74] dark:text-[#84968F]">
                        {m.role === 'admin' ? 'Admin' : m.role === 'moderator' ? 'Moderador(a)' : 'Participante'}
                        {' · '}
                        {m.status === 'approved' ? 'Ativo' : 'Pendente'}
                      </p>
                    </div>
                    {isGroupMod && m.uid !== profile.uid && m.role !== 'admin' && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {m.status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => handleApproveMember(m)}
                              className="px-2.5 py-1 rounded-lg bg-[#1E6B5C] text-white font-medium disabled:opacity-60"
                            >
                              Aprovar
                            </button>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => handleRejectOrRemoveMember(m)}
                              className="px-2 py-1 rounded-lg border border-red-300 text-red-600 font-medium disabled:opacity-60"
                            >
                              Recusar
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => handlePromoteMod(m)}
                              className="px-2.5 py-1 rounded-lg border border-[#DDE5E1] dark:border-[#24332D] disabled:opacity-60"
                            >
                              {m.role === 'moderator' ? 'Remover mod' : 'Moderar'}
                            </button>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => handleRejectOrRemoveMember(m)}
                              aria-label={`Remover ${m.displayName}`}
                              className="p-1 rounded-lg border border-red-300 text-red-600 disabled:opacity-60"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </aside>
          </div>
        </div>
      )}

      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-group-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateGroup}
            className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h3 id="create-group-title" className="text-lg font-semibold">Criar novo grupo de apoio</h3>
            <div>
              <label htmlFor="group-name" className="block text-xs font-medium mb-1">
                Nome do grupo <span className="text-red-600">*</span>
              </label>
              <input
                id="group-name"
                type="text"
                required
                minLength={3}
                maxLength={100}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex.: Famílias na Primeira Infância"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="group-category" className="block text-xs font-medium mb-1">
                  Tema principal
                </label>
                <select
                  id="group-category"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                >
                  {COMMUNITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="group-visibility" className="block text-xs font-medium mb-1">
                  Acesso
                </label>
                <select
                  id="group-visibility"
                  value={newVisibility}
                  onChange={(e) => setNewVisibility(e.target.value as 'public' | 'private' | 'closed')}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                >
                  <option value="public">Público (entrada livre)</option>
                  <option value="private">Privado (com aprovação)</option>
                  <option value="closed">Fechado (moderado)</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="group-desc" className="block text-xs font-medium mb-1">
                Propósito do grupo <span className="text-red-600">*</span>
              </label>
              <textarea
                id="group-desc"
                required
                rows={3}
                minLength={5}
                maxLength={600}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Descreva quem se beneficia deste grupo"
                className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div>
              <label htmlFor="group-rules" className="block text-xs font-medium mb-1">
                Regras de acolhimento e segurança (opcional)
              </label>
              <textarea
                id="group-rules"
                rows={2}
                maxLength={1000}
                value={newRules}
                onChange={(e) => setNewRules(e.target.value)}
                placeholder="Ex.: Respeito mútuo e sem exposição de dados infantis"
                className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                {busyAction ? 'Criando...' : 'Criar grupo'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
