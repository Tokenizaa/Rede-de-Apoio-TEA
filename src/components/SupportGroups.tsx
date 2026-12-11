import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Flag,
  Lock,
  MessageCircle,
  Plus,
  Send,
  Shield,
  Users,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { authFetch, db } from '../lib/firebase';
import {
  createOrOpenGroupConversation,
  createPost,
  createReport,
  createSupportGroup,
  joinSupportGroup,
  listGroupMembers,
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
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newRules, setNewRules] = useState('');
  const [newCategory, setNewCategory] = useState<string>(COMMUNITY_CATEGORIES[0]);
  const [newVisibility, setNewVisibility] = useState<'public' | 'private' | 'closed'>('public');

  const myMembership = members.find((m) => m.uid === profile.uid);
  const isGroupMod =
    myMembership?.status === 'approved' &&
    (myMembership.role === 'admin' || myMembership.role === 'moderator');

  useEffect(() => {
    if (!selectedGroup) {
      setMembers([]);
      setGroupPosts([]);
      return;
    }

    listGroupMembers(selectedGroup.id).then(setMembers).catch(() => setMembers([]));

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
    return unsub;
  }, [selectedGroup]);

  const handleJoin = async (grp: SupportGroup) => {
    setFeedback(null);
    const status = await joinSupportGroup(grp, profile.uid, profile.displayName);
    const updated = await listGroupMembers(grp.id);
    setMembers(updated);
    setFeedback(
      status === 'approved'
        ? `Você entrou no grupo "${grp.name}".`
        : 'Solicitação enviada. Aguarde aprovação de um administrador do grupo.',
    );
  };

  const handleApproveMember = async (member: GroupMember) => {
    if (!selectedGroup) return;
    await updateGroupMemberStatus(
      selectedGroup,
      member.uid,
      'approved',
      member.role,
      member.status === 'pending',
    );
    setMembers(await listGroupMembers(selectedGroup.id));
  };

  const handlePromoteMod = async (member: GroupMember) => {
    if (!selectedGroup) return;
    const nextRole = member.role === 'moderator' ? 'member' : 'moderator';
    await updateGroupMemberStatus(selectedGroup, member.uid, 'approved', nextRole, false);
    setMembers(await listGroupMembers(selectedGroup.id));
  };

  const handlePostInGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup || !postTitle.trim() || !postBody.trim()) return;
    const screenRes = await authFetch('/api/moderation/screen', {
      method: 'POST',
      body: JSON.stringify({ text: `${postTitle}\n${postBody}` }),
    });
    const screen = await screenRes.json();
    if (!screen.allowed) {
      setFeedback(screen.reasons?.[0] || 'Conteúdo não permitido.');
      return;
    }
    await createPost({
      authorUid: profile.uid,
      authorName: profile.displayName,
      category: selectedGroup.category,
      groupId: selectedGroup.id,
      title: postTitle,
      body: postBody,
    });
    setPostTitle('');
    setPostBody('');
    setFeedback('Publicação enviada no grupo.');
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = await createSupportGroup({
      name: newName,
      description: newDesc,
      rules: newRules,
      category: newCategory,
      visibility: newVisibility,
      creatorUid: profile.uid,
      creatorName: profile.displayName,
    });
    setShowCreateModal(false);
    setNewName('');
    setNewDesc('');
    setNewRules('');
    setFeedback(`Grupo criado com sucesso (${id}).`);
  };

  const handleOpenChat = async (grp: SupportGroup) => {
    try {
      const convId = await createOrOpenGroupConversation({
        groupId: grp.id,
        groupName: grp.name,
        myUid: profile.uid,
        myName: profile.displayName,
      });
      onOpenGroupChat(convId);
    } catch (error) {
      setFeedback(error instanceof Error
        ? `Não foi possível abrir o chat do grupo: ${error.message}`
        : 'Não foi possível abrir o chat do grupo. Verifique sua participação e tente novamente.');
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
        <div className="p-3 rounded-xl bg-[#EFF3F1] dark:bg-[#192420] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium">
          {feedback}
        </div>
      )}

      {!selectedGroup ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {groups.map((grp) => (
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
                    onClick={() => handleJoin(selectedGroup)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-2"
                  >
                    <Users className="w-4 h-4" />
                    {selectedGroup.visibility === 'public' ? 'Participar do grupo' : 'Solicitar participação'}
                  </button>
                ) : myMembership.status === 'pending' ? (
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-400 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40">
                    Solicitação pendente de aprovação
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleOpenChat(selectedGroup)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-2"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Conversar no chat do grupo
                  </button>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    await createReport({
                      reporterUid: profile.uid,
                      targetType: 'group',
                      targetId: selectedGroup.id,
                      reason: 'Solicitação de revisão de grupo pela comunidade.',
                    });
                    setFeedback('Denúncia registrada para revisão da moderação.');
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 text-[#6B7B74] hover:text-red-600"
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
                  <input
                    type="text"
                    required
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    placeholder="Assunto da conversa"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                  />
                  <textarea
                    rows={3}
                    required
                    value={postBody}
                    onChange={(e) => setPostBody(e.target.value)}
                    placeholder="Compartilhe com os membros do grupo..."
                    className="w-full p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1E6B5C] text-white text-xs font-medium inline-flex items-center gap-1.5"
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
                    {isGroupMod && m.uid !== profile.uid && (
                      <div className="flex items-center gap-1.5">
                        {m.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => handleApproveMember(m)}
                            className="px-2.5 py-1 rounded-lg bg-[#1E6B5C] text-white font-medium"
                          >
                            Aprovar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handlePromoteMod(m)}
                            className="px-2.5 py-1 rounded-lg border border-[#DDE5E1] dark:border-[#24332D]"
                          >
                            {m.role === 'moderator' ? 'Remover mod' : 'Moderar'}
                          </button>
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
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateGroup}
            className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-semibold">Criar novo grupo de apoio</h3>
            <input
              type="text"
              required
              minLength={3}
              maxLength={100}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nome do grupo"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
              >
                {COMMUNITY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={newVisibility}
                onChange={(e) => setNewVisibility(e.target.value as 'public' | 'private' | 'closed')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
              >
                <option value="public">Público (entrada livre)</option>
                <option value="private">Privado (com aprovação)</option>
                <option value="closed">Fechado (moderado)</option>
              </select>
            </div>
            <textarea
              required
              rows={3}
              minLength={5}
              maxLength={600}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Propósito do grupo e quem se beneficia dele"
              className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <textarea
              rows={2}
              maxLength={1000}
              value={newRules}
              onChange={(e) => setNewRules(e.target.value)}
              placeholder="Regras de acolhimento e segurança (opcional)"
              className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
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
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                Criar grupo
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
