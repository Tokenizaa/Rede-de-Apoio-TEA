import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  AudioLines,
  Ban,
  BellOff,
  BellRing,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  FileDown,
  Flag,
  Info,
  MessageCircle,
  Mic,
  Paperclip,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  endBefore,
  getDocs,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { INITIAL_EDITORIAL_CATALOG } from '../../shared/editorialCatalog';
import {
  buildSpecialistThreadTitle,
  findSpecialistAgent,
  inferSpecialistIdFromTitle,
  SPECIALIST_AGENT_CATALOG,
} from '../constants/agents';
import { authFetch, db, handleFirestoreError, OperationType, readApiResponse } from '../lib/firebase';
import {
  addParticipantToConversation,
  blockUser,
  createOrOpenDirectConversation,
  createOrOpenGroupConversation,
  createReport,
  createUnifiedConversation,
  ensureConversationMember,
  saveConversationMemory,
  sendChatMessage,
  setConversationMuted,
  updateConversationAgents,
} from '../services/firestoreService';
import type {
  ActiveTab,
  AIConversation,
  ChatMessage,
  Conversation,
  ConversationMemorySummary,
  PublicProfile,
  RagCitationItem,
  SupportGroup,
} from '../types/domain';
import {
  applyAtMentionReplacement,
  CHAT_PAGE_SIZE,
  extractMentionedUids,
  findActiveAtMentionQuery,
  mergeChronologicalMessages,
  normalizeMentionToken,
  type ActiveAtMentionMatch,
} from '../utils/chatPagination';
import {
  buildChatWorkspaceOverlayMessages,
  createClientRequestId,
  formatPersistenceWarning,
  mergeWithEphemeralMessages,
  type ReturnedPersistedAgentMessage,
} from '../utils/agentReplyOverlay';
import {
  exportConversationToPdf,
  isImageAttachment,
  loadImageAsDataUrl,
  type PdfConversationMessage,
} from '../utils/pdfExport';
import { buildVoiceMessageBody, useVoiceComposer, type VoiceSendPayload } from '../hooks/useVoiceComposer';
import { AgentAvatar } from './AgentAvatar';
import { AssistantMessageContent } from './AssistantMessageContent';
import { ProtectedAttachment } from './ProtectedAttachment';
import { SpeakMessageButton, VoiceRecorderBar } from './VoiceRecorderBar';
import { WhatsAppAIThread } from './WhatsAppAIThread';

type ActiveChat = { type: 'ai' | 'human' | 'group'; id: string; agentId?: string; title?: string } | null;
type NewMode = 'agents' | 'people' | 'groups' | 'mixed';
type InboxFilter = 'all' | 'agents' | 'people' | 'groups';

const QUICK_EMOJIS = ['❤️', '👍', '🤗', '🙏', '👏', '✨', '😊', '💬'];

interface Props {
  profile: PublicProfile;
  onNavigate: (tab: ActiveTab) => void;
  onOpenContent?: (contentId: string) => void;
  conversations: Conversation[];
  groups: SupportGroup[];
  directoryUsers: PublicProfile[];
  directoryUsersError: string | null;
  blockedUids: Set<string>;
  syncActive: boolean;
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  unreadByConversation?: Record<string, number>;
  onClearUnreadForConversation?: (conversationId: string) => void;
  onThreadOpenChange?: (isOpen: boolean) => void;
}

function millis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return new Date(value).getTime() || 0;
  }
  return 0;
}

function timeLabel(value: unknown): string {
  const ms = millis(value);
  if (!ms) return '';
  const date = new Date(ms);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function resolveExplicitAgentMentionIds(text: string): string[] {
  const normalized = text.toLocaleLowerCase('pt-BR').normalize('NFD').split('')
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code < 0x300 || code > 0x36f;
    }).join('');
  const aliases: Record<string, string> = {
    stella: 'stella', helena: 'stella', marina: 'direitos-legislacao',
    rafael: 'educacao-inclusiva', clara: 'comunicacao-caa',
    miguel: 'desenvolvimento-aprendizagem', beatriz: 'saude-terapias',
    joana: 'assistencia-social', livia: 'acolhimento-familiar',
    andre: 'conhecimento-cientifico', camila: 'rede-servicos',
    daniel: 'seguranca-protecao',
  };
  const tokens = normalized.match(/@[a-z]+/g) ?? [];
  return Array.from(new Set(tokens.map((token) => aliases[token.slice(1)]).filter(Boolean)));
}

function detectExplicitAgentMention(text: string): boolean {
  if (resolveExplicitAgentMentionIds(text).length > 0) return true;
  const normalized = text.toLocaleLowerCase('pt-BR').normalize('NFD').split('')
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code < 0x300 || code > 0x36f;
    }).join('');
  const summonVerbs = ['chamar ', 'chame ', 'convidar ', 'convide ', 'falar com ', 'ouvir ', 'convoque ', 'traga ', 'inclua '];
  const names = ['stella', 'helena', 'marina', 'rafael', 'clara', 'miguel', 'beatriz', 'joana', 'livia', 'andre', 'camila', 'daniel'];
  return summonVerbs.some((verb) => names.some((name) => normalized.includes(`${verb}${name}`)));
}

export const ChatWorkspace: React.FC<Props> = ({
  profile,
  onNavigate,
  onOpenContent,
  conversations,
  groups,
  directoryUsers,
  directoryUsersError,
  blockedUids,
  syncActive,
  activeConversationId,
  onSelectConversation,
  unreadByConversation,
  onClearUnreadForConversation,
  onThreadOpenChange,
}) => {
  const [threads, setThreads] = useState<AIConversation[]>([]);
  const [active, setActive] = useState<ActiveChat>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [notice, setNotice] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [newMode, setNewMode] = useState<NewMode>('agents');
  const [newSearch, setNewSearch] = useState('');
  const [creating, setCreating] = useState(false);

  // Mixed conversation creation state
  const [mixedTitle, setMixedTitle] = useState('');
  const [mixedUserUids, setMixedUserUids] = useState<string[]>([]);
  const [mixedAgentIds, setMixedAgentIds] = useState<string[]>(['stella']);

  useEffect(() => {
    setThreads([]);
    setActive(null);
    const q = query(collection(db, 'ai_conversations'), where('ownerUid', '==', profile.uid), limit(50));
    return onSnapshot(
      q,
      (snap) =>
        setThreads(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as AIConversation))
            .filter((t) => t.ownerUid === profile.uid)
            .sort((a, b) => millis(b.updatedAt) - millis(a.updatedAt)),
        ),
      (err) => handleFirestoreError(err, OperationType.LIST, 'ai_conversations'),
    );
  }, [profile.uid]);

  useEffect(() => {
    if (!activeConversationId) return;
    const conv = conversations.find(
      (c) => c.id === activeConversationId && Array.isArray(c.participantUids) && c.participantUids.includes(profile.uid),
    );
    if (conv) {
      setActive({ type: conv.type === 'group' ? 'group' : 'human', id: conv.id, title: conv.title });
    }
  }, [activeConversationId, conversations, profile.uid]);

  useEffect(() => {
    if (active?.type === 'human' || active?.type === 'group') {
      onSelectConversation(active.id);
    } else if (!active || active.type === 'ai') {
      onSelectConversation(null);
    }
    onThreadOpenChange?.(Boolean(active));
  }, [active, onSelectConversation, onThreadOpenChange]);

  const activeHuman = active && active.type !== 'ai'
    ? conversations.find(
        (c) => c.id === active.id && Array.isArray(c.participantUids) && c.participantUids.includes(profile.uid),
      ) ?? null
    : null;
  const activeThread = active?.type === 'ai'
    ? threads.find((t) => t.id === active.id && t.ownerUid === profile.uid) ?? null
    : null;
  const legacyAgentId = active?.type === 'ai'
    ? active.agentId || inferSpecialistIdFromTitle(activeThread?.title)
    : '';

  const visibleConversations = useMemo(() => {
    const unified = conversations
      .filter((c) => {
        if (!Array.isArray(c.participantUids) || !c.participantUids.includes(profile.uid)) return false;
        if (c.type === 'direct' && c.participantUids.length === 2) {
          const otherUid = c.participantUids.find((uid) => uid !== profile.uid);
          if (otherUid && blockedUids.has(otherUid)) return false;
        }
        return true;
      })
      .map((c) => {
        const hasAgents = Boolean(c.agentIds?.length);
        const isOnlySelfAndAgents = c.participantUids.length === 1 && hasAgents && !c.groupId;
        const peopleCount = c.participantUids.length;
        const agentsCount = c.agentIds?.length ?? 0;

        let kindSummary = c.type === 'group' ? 'Grupo' : 'Privada';
        if (c.groupId) {
          kindSummary = `Grupo de apoio · ${peopleCount} pessoas${agentsCount ? ` · ${agentsCount} agentes` : ''}`;
        } else if (isOnlySelfAndAgents) {
          const firstAgent = findSpecialistAgent(c.agentIds?.[0]);
          kindSummary = agentsCount > 1
            ? `${agentsCount} agentes especialistas`
            : firstAgent?.specialty || 'Agente especialista';
        } else if (hasAgents || peopleCount > 2) {
          kindSummary = `Compartilhada · ${peopleCount} pessoas${agentsCount ? ` · ${agentsCount} agentes` : ''}`;
        }

        return {
          kind: 'human' as const,
          id: c.id,
          title: c.title,
          preview: c.lastMessagePreview,
          kindSummary,
          isAgentFocused: isOnlySelfAndAgents || hasAgents,
          isGroupItem: c.type === 'group' && !isOnlySelfAndAgents,
          isDirectItem: c.type === 'direct' || peopleCount >= 2,
          updated: c.lastMessageAt || c.createdAt,
          item: c,
        };
      });

    const legacyAi = threads.map((t) => {
      const inferred = findSpecialistAgent(inferSpecialistIdFromTitle(t.title));
      return {
        kind: 'ai' as const,
        id: t.id,
        title: t.title,
        preview: inferred?.specialty || 'Orientação com IA e Biblioteca',
        kindSummary: inferred ? 'Especialista · Histórico privado' : 'Assistente geral · Histórico privado',
        isAgentFocused: true,
        isGroupItem: false,
        isDirectItem: false,
        updated: t.updatedAt || t.createdAt,
        item: t,
      };
    });

    const combined = [...unified, ...legacyAi].sort((a, b) => millis(b.updated) - millis(a.updated));
    const term = search.trim().toLowerCase();

    return combined.filter((entry) => {
      const matchesTerm =
        !term
        || entry.title.toLowerCase().includes(term)
        || entry.preview.toLowerCase().includes(term)
        || entry.kindSummary.toLowerCase().includes(term);
      if (!matchesTerm) return false;
      if (filter === 'agents') return entry.isAgentFocused;
      if (filter === 'people') return entry.isDirectItem;
      if (filter === 'groups') return entry.isGroupItem;
      return true;
    });
  }, [conversations, threads, search, blockedUids, profile.uid, filter]);

  const startAgentConversation = async (agentId = '') => {
    setCreating(true);
    setNotice('');
    try {
      const canonicalAgentId = !agentId || agentId === 'helena' ? 'stella' : agentId;
      const existingUnified = conversations.find(
        (c) =>
          !c.groupId
          && c.participantUids.length === 1
          && c.participantUids[0] === profile.uid
          && (c.agentIds?.includes(canonicalAgentId)
            || (canonicalAgentId === 'stella' && c.agentIds?.includes('helena'))),
      );
      if (existingUnified) {
        setActive({ type: 'group', id: existingUnified.id, title: existingUnified.title });
        setNewOpen(false);
        setNewSearch('');
        return;
      }

      const agent = findSpecialistAgent(canonicalAgentId);
      const title = agent ? buildSpecialistThreadTitle(agent.id) : 'Stella — Orientação geral';
      const convId = await createUnifiedConversation({
        myUid: profile.uid,
        myName: profile.displayName,
        title,
        agentIds: [canonicalAgentId],
        initialPreview: agent
          ? `${agent.name} entrou na conversa (${agent.specialty})`
          : 'Conversa com Stella iniciada',
      });
      setActive({ type: 'group', id: convId, title });
      setNewOpen(false);
      setNewSearch('');
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Não foi possível iniciar a conversa com o agente.');
    } finally {
      setCreating(false);
    }
  };

  const startDirect = async (person: PublicProfile) => {
    setCreating(true);
    setNotice('');
    try {
      const id = await createOrOpenDirectConversation({
        myUid: profile.uid,
        myName: profile.displayName,
        otherUid: person.uid,
        otherName: person.displayName,
      });
      setActive({ type: 'human', id });
      setNewOpen(false);
      setNewSearch('');
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Não foi possível abrir a conversa.');
    } finally {
      setCreating(false);
    }
  };

  const startGroup = async (group: SupportGroup) => {
    setCreating(true);
    setNotice('');
    try {
      const id = await createOrOpenGroupConversation({
        groupId: group.id,
        groupName: group.name,
        myUid: profile.uid,
        myName: profile.displayName,
      });
      setActive({ type: 'group', id });
      setNewOpen(false);
      setNewSearch('');
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Não foi possível abrir o grupo.');
    } finally {
      setCreating(false);
    }
  };

  const startMixedConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mixedUserUids.length === 0 && mixedAgentIds.length === 0) {
      setNotice('Selecione pelo menos uma pessoa ou um agente especialista.');
      return;
    }
    setCreating(true);
    setNotice('');
    try {
      const selectedUsers = directoryUsers.filter((u) => mixedUserUids.includes(u.uid));
      const agentNames = mixedAgentIds
        .map((id) => findSpecialistAgent(id)?.name)
        .filter(Boolean) as string[];
      const autoTitle =
        mixedTitle.trim()
        || [
          ...selectedUsers.slice(0, 2).map((u) => u.displayName.split(' ')[0]),
          ...agentNames.slice(0, 2),
        ].join(', ')
        || 'Conversa compartilhada';

      const convId = await createUnifiedConversation({
        myUid: profile.uid,
        myName: profile.displayName,
        title: autoTitle,
        participantUsers: selectedUsers.map((u) => ({ uid: u.uid, displayName: u.displayName })),
        agentIds: mixedAgentIds,
        initialPreview: 'Sala compartilhada criada',
      });
      setActive({ type: 'group', id: convId, title: autoTitle });
      setNewOpen(false);
      setMixedTitle('');
      setMixedUserUids([]);
      setMixedAgentIds(['stella']);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Não foi possível criar a conversa compartilhada.');
    } finally {
      setCreating(false);
    }
  };

  const people = directoryUsers.filter(
    (u) =>
      u.uid !== profile.uid
      && !blockedUids.has(u.uid)
      && (!newSearch || u.displayName.toLowerCase().includes(newSearch.toLowerCase())),
  );
  const availableGroups = groups.filter(
    (g) => !newSearch || g.name.toLowerCase().includes(newSearch.toLowerCase()) || g.category.toLowerCase().includes(newSearch.toLowerCase()),
  );
  const agents = SPECIALIST_AGENT_CATALOG.filter(
    (a) =>
      !newSearch
      || a.name.toLowerCase().includes(newSearch.toLowerCase())
      || a.specialty.toLowerCase().includes(newSearch.toLowerCase()),
  );

  const selected = (id: string, kind: 'ai' | 'human') =>
    kind === 'ai' ? active?.type === 'ai' && active.id === id : active?.type !== 'ai' && active?.id === id;

  return (
    <div className="h-full min-h-0 w-full flex overflow-hidden rounded-none border-0 bg-[#EFEAE2] dark:bg-[#0B141A]">
      {/* Left Column: Conversation List */}
      <aside
        className={`w-full lg:w-[350px] xl:w-[390px] shrink-0 flex-col bg-white dark:bg-[#111B21] border-r border-[#DDE3E7] dark:border-[#24332D] ${
          active ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="h-[60px] px-4 flex items-center justify-between bg-[#F0F2F5] dark:bg-[#202C33] border-b border-[#DDE3E7] dark:border-[#34434B] shrink-0">
          <div className="min-w-0">
            <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[#111B21] dark:text-[#E9EDEF] truncate">
              Conversas
            </h2>
            <p className="text-[11px] text-[#667781] dark:text-[#8696A0]">
              {syncActive ? 'Tempo real ativo' : 'Cache local'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              title="Seu perfil"
              aria-label="Abrir seu perfil"
              onClick={() => onNavigate('profile')}
              className="w-10 h-10 rounded-full overflow-hidden bg-[#DCE8E2] border border-[#DDE3E7] dark:border-[#34434B]"
            >
              <img
                src={profile.avatarUrl || '/src/assets/images/avatar_community_host_1796960603004.jpg'}
                alt="Perfil"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </button>
            <button
              type="button"
              onClick={() => {
                setNewMode('agents');
                setNotice('');
                setNewSearch('');
                setNewOpen(true);
              }}
              className="min-h-[40px] px-3 rounded-xl bg-[#008069] hover:bg-[#006B58] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              aria-label="Nova conversa"
            >
              <Plus size={17} />
              <span>Nova</span>
            </button>
          </div>
        </div>

        <div className="px-3 pt-2.5 pb-2 border-b border-[#E9EDEF] dark:border-[#263238] space-y-2 shrink-0">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#667781]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar conversas, pessoas ou agentes"
              className="w-full h-10 rounded-xl bg-[#F0F2F5] dark:bg-[#202C33] pl-9 pr-3 text-[13px] text-[#111B21] dark:text-[#E9EDEF] outline-none placeholder:text-[#667781]"
            />
          </div>

          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#F0F2F5] dark:bg-[#202C33]">
            {(
              [
                { id: 'all' as InboxFilter, label: 'Tudo' },
                { id: 'agents' as InboxFilter, label: 'Agentes' },
                { id: 'people' as InboxFilter, label: 'Pessoas' },
                { id: 'groups' as InboxFilter, label: 'Grupos' },
              ]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[32px] rounded-lg text-[12px] font-medium transition-colors whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-white dark:bg-[#111B21] text-[#008069] dark:text-[#4DB69F] shadow-2xs'
                    : 'text-[#54656D] dark:text-[#AEBAC1]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#EFF3F1] dark:divide-[#202C33]">
          {visibleConversations.map((c) => {
            const partnerAvatar =
              c.kind === 'human' && c.item.participantUids.length === 2 && !c.item.groupId
                ? directoryUsers.find((u) => u.uid !== profile.uid && c.item.participantUids.includes(u.uid))?.avatarUrl
                : undefined;
            const isAgentRoom = c.kind === 'ai' || (c.kind === 'human' && c.item.participantUids.length === 1 && Boolean(c.item.agentIds?.length));
            const primaryAgentId =
              c.kind === 'ai'
                ? inferSpecialistIdFromTitle(c.title) || 'stella'
                : c.item.agentIds?.[0] || 'stella';

            const unreadCount = c.kind === 'human' ? unreadByConversation?.[c.id] ?? 0 : 0;

            return (
              <button
                key={`${c.kind}:${c.id}`}
                type="button"
                onClick={() => {
                  if (c.kind === 'human') {
                    onClearUnreadForConversation?.(c.id);
                  }
                  setActive(
                    c.kind === 'ai'
                      ? { type: 'ai', id: c.id, agentId: inferSpecialistIdFromTitle(c.title), title: c.title }
                      : { type: c.item.type === 'group' ? 'group' : 'human', id: c.id, title: c.title },
                  );
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-3 text-left transition-colors ${
                  selected(c.id, c.kind)
                    ? 'bg-[#E9F5F1] dark:bg-[#192B25]'
                    : 'hover:bg-[#F5F6F6] dark:hover:bg-[#1B2923]'
                }`}
              >
                {isAgentRoom ? (
                  <AgentAvatar agentId={primaryAgentId} size="lg" />
                ) : (
                  <div
                    className={`w-11 h-11 shrink-0 rounded-full overflow-hidden flex items-center justify-center font-semibold text-sm ${
                      c.kind === 'human' && c.item.type === 'group'
                        ? 'bg-[#E7F3F0] dark:bg-[#193029] text-[#1E6B5C] dark:text-[#4DB69F]'
                        : 'bg-[#E9EFEA] dark:bg-[#24332D] text-[#28473E] dark:text-[#CDE0D8]'
                    }`}
                  >
                    {c.kind === 'human' && c.item.type === 'group' ? (
                      <Users size={20} />
                    ) : partnerAvatar ? (
                      <img src={partnerAvatar} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    ) : (
                      c.title.slice(0, 1).toUpperCase()
                    )}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[14px] text-[#111B21] dark:text-[#E9EDEF] truncate">
                      {c.title}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] text-[#667781] dark:text-[#8696A0] tabular-nums">
                        {timeLabel(c.updated)}
                      </span>
                      {unreadCount > 0 && (
                        <span
                          aria-label={`${unreadCount} mensagens não lidas`}
                          className="min-w-5 h-5 px-1.5 rounded-full bg-[#008069] text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums"
                        >
                          {unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-[13px] text-[#54656D] dark:text-[#AEBAC1] truncate mt-0.5">
                    {c.preview || 'Toque para conversar'}
                  </p>
                  <p className="text-[11px] text-[#008069] dark:text-[#4DB69F] truncate mt-0.5">
                    {c.kindSummary}
                  </p>
                </div>
              </button>
            );
          })}

          {!visibleConversations.length && (
            <div className="p-8 text-center text-sm text-[#667781] dark:text-[#AEBAC1] space-y-2">
              <p>Nenhuma conversa encontrada.</p>
              <button
                type="button"
                onClick={() => {
                  setNewMode('agents');
                  setNewOpen(true);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#008069] text-white text-xs font-medium"
              >
                Iniciar primeira conversa
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Right Column: Active Thread (Unified OR Legacy AI) */}
      <section className={`flex-1 min-w-0 min-h-0 flex-col bg-[#EFEAE2] dark:bg-[#0B141A] ${active ? 'flex' : 'hidden lg:flex'}`}>
        {active?.type === 'ai' ? (
          <WhatsAppAIThread
            key={active.id}
            profile={profile}
            threadId={active.id}
            threadTitle={activeThread?.title || active.title}
            agentId={legacyAgentId}
            threadMemorySummary={activeThread?.memorySummary}
            threadSummonLog={activeThread?.summonLog}
            directoryUsers={directoryUsers}
            blockedUids={blockedUids}
            onBack={() => setActive(null)}
            onNavigate={onNavigate}
            onOpenContent={onOpenContent}
            onPromotedToUnified={(newConvId) => setActive({ type: 'group', id: newConvId })}
            onDeletedThread={() => setActive(null)}
          />
        ) : activeHuman ? (
          <UnifiedConversationThread
            key={activeHuman.id}
            conversation={activeHuman}
            profile={profile}
            directoryUsers={directoryUsers}
            groups={groups}
            blockedUids={blockedUids}
            onNavigate={onNavigate}
            onOpenContent={onOpenContent}
            onBack={() => setActive(null)}
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
            <div className="w-16 h-16 rounded-full bg-[#E2EFE9] dark:bg-[#193029] text-[#008069] dark:text-[#4DB69F] flex items-center justify-center mb-4">
              <MessageCircle size={30} />
            </div>
            <h3 className="font-semibold text-lg text-[#111B21] dark:text-[#E9EDEF]">
              Central unificada de conversas
            </h3>
            <p className="text-sm text-[#54656D] dark:text-[#AEBAC1] mt-1.5 max-w-md leading-relaxed">
              Selecione uma conversa ao lado ou comece um atendimento com Stella, um dos 10 especialistas, outro responsável ou uma sala compartilhada com pessoas e agentes juntos.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void startAgentConversation('stella')}
                disabled={creating}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#008069] hover:bg-[#006B58] text-white text-sm font-medium inline-flex items-center gap-2"
              >
                <Sparkles size={16} />
                Falar com Stella
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewMode('agents');
                  setNotice('');
                  setNewOpen(true);
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-[#202C33] border border-[#DDE3E7] dark:border-[#34434B] text-[#111B21] dark:text-[#E9EDEF] text-sm font-medium inline-flex items-center gap-2"
              >
                <Plus size={16} />
                Nova conversa
              </button>
            </div>
          </div>
        )}
      </section>

      {/* New Conversation Modal */}
      {newOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setNewOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="nova-conversa-modal-title"
            className="w-full sm:max-w-lg bg-white dark:bg-[#202C33] rounded-t-2xl sm:rounded-2xl p-5 shadow-xl max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3 shrink-0">
              <div>
                <h3 id="nova-conversa-modal-title" className="font-semibold text-base text-[#111B21] dark:text-[#E9EDEF]">
                  Nova conversa
                </h3>
                <p className="text-xs text-[#667781] dark:text-[#AEBAC1]">
                  Tudo abre aqui dentro, com opção de adicionar pessoas e agentes juntos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                aria-label="Fechar"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full hover:bg-black/5"
              >
                <X size={20} />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#F0F2F5] dark:bg-[#111B21] mb-3 shrink-0">
              {(
                [
                  { id: 'agents' as NewMode, label: 'Agentes' },
                  { id: 'people' as NewMode, label: 'Pessoas' },
                  { id: 'groups' as NewMode, label: 'Grupos' },
                  { id: 'mixed' as NewMode, label: 'Mista' },
                ]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setNewMode(m.id);
                    setNotice('');
                  }}
                  className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                    newMode === m.id
                      ? 'bg-white dark:bg-[#2A3942] text-[#008069] dark:text-[#4DB69F] shadow-2xs'
                      : 'text-[#54656D] dark:text-[#AEBAC1]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {newMode !== 'mixed' && (
              <input
                autoFocus
                value={newSearch}
                onChange={(e) => setNewSearch(e.target.value)}
                placeholder="Pesquisar..."
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#111B21] text-sm outline-none mb-2 shrink-0"
              />
            )}

            <div className="flex-1 min-h-0 overflow-y-auto space-y-1">
              {newMode === 'agents' && (
                <>
                  {agents.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      disabled={creating}
                      onClick={() => void startAgentConversation(a.id)}
                      className="w-full p-3 text-left rounded-xl hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942] flex items-start gap-3 transition-colors"
                    >
                      <AgentAvatar agentId={a.id} size="md" className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[#111B21] dark:text-[#E9EDEF]">
                          {a.name} · <span className="font-medium text-[#008069] dark:text-[#4DB69F]">{a.specialty}</span>
                        </p>
                        <p className="text-xs text-[#667781] dark:text-[#AEBAC1] line-clamp-2 mt-0.5">
                          {a.description}
                        </p>
                      </div>
                    </button>
                  ))}
                </>
              )}

              {newMode === 'people' && (
                <>
                  {directoryUsersError ? (
                    <p className="p-3 text-xs text-red-600">{directoryUsersError}</p>
                  ) : people.length === 0 ? (
                    <p className="p-4 text-xs text-center text-[#667781] dark:text-[#AEBAC1]">
                      Nenhum membro com e-mail verificado encontrado.
                    </p>
                  ) : (
                    people.map((p) => (
                      <button
                        key={p.uid}
                        type="button"
                        disabled={creating}
                        onClick={() => void startDirect(p)}
                        className="w-full min-h-[48px] p-3 text-left rounded-xl hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942] flex items-center justify-between gap-2"
                      >
                        <span className="text-sm font-medium text-[#111B21] dark:text-[#E9EDEF] truncate">
                          {p.displayName}
                        </span>
                        <span className="text-xs font-medium text-[#008069] dark:text-[#4DB69F] shrink-0">
                          Conversar
                        </span>
                      </button>
                    ))
                  )}
                </>
              )}

              {newMode === 'groups' && (
                <>
                  {availableGroups.length === 0 ? (
                    <p className="p-4 text-xs text-center text-[#667781] dark:text-[#AEBAC1]">
                      Nenhum grupo disponível no momento.
                    </p>
                  ) : (
                    availableGroups.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        disabled={creating}
                        onClick={() => void startGroup(g)}
                        className="w-full p-3 text-left rounded-xl hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942]"
                      >
                        <p className="text-sm font-semibold text-[#111B21] dark:text-[#E9EDEF]">{g.name}</p>
                        <p className="text-xs text-[#667781] dark:text-[#AEBAC1]">
                          {g.category} · {g.visibility === 'public' ? 'Entrada aberta' : 'Mediante aprovação'}
                        </p>
                      </button>
                    ))
                  )}
                </>
              )}

              {newMode === 'mixed' && (
                <form onSubmit={(e) => void startMixedConversation(e)} className="space-y-4 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-[#54656D] dark:text-[#AEBAC1] mb-1">
                      Nome da conversa compartilhada (opcional)
                    </label>
                    <input
                      value={mixedTitle}
                      onChange={(e) => setMixedTitle(e.target.value)}
                      placeholder="Ex.: Organização PEI + Direitos"
                      className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#111B21] text-sm outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[#111B21] dark:text-[#E9EDEF]">
                      1. Pessoas da comunidade ({mixedUserUids.length} selecionadas)
                    </p>
                    <div className="max-h-36 overflow-y-auto rounded-xl border border-[#DDE3E7] dark:border-[#34434B] divide-y divide-[#EFF3F1] dark:divide-[#2A3942]">
                      {people.length === 0 ? (
                        <p className="p-3 text-xs text-[#667781] dark:text-[#AEBAC1]">
                          Você pode criar agora e convidar outras pessoas depois.
                        </p>
                      ) : (
                        people.map((u) => {
                          const checked = mixedUserUids.includes(u.uid);
                          return (
                            <label
                              key={u.uid}
                              className="flex items-center justify-between px-3 py-2 text-xs cursor-pointer hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942]"
                            >
                              <span className="truncate font-medium text-[#111B21] dark:text-[#E9EDEF]">
                                {u.displayName}
                              </span>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setMixedUserUids((prev) =>
                                    checked ? prev.filter((id) => id !== u.uid) : [...prev, u.uid],
                                  )
                                }
                              />
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[#111B21] dark:text-[#E9EDEF]">
                      2. Agentes especialistas ({mixedAgentIds.length} selecionados)
                    </p>
                    <div className="max-h-44 overflow-y-auto rounded-xl border border-[#DDE3E7] dark:border-[#34434B] divide-y divide-[#EFF3F1] dark:divide-[#2A3942]">
                      {SPECIALIST_AGENT_CATALOG.map((agent) => {
                        const checked = mixedAgentIds.includes(agent.id);
                        return (
                          <label
                            key={agent.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942]"
                          >
                            <span className="flex items-center gap-2 min-w-0 text-[#111B21] dark:text-[#E9EDEF]">
                              <AgentAvatar agentId={agent.id} size="xs" />
                              <span className="truncate">
                                <strong>{agent.name}</strong> · {agent.specialty}
                              </span>
                            </span>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setMixedAgentIds((prev) =>
                                  checked ? prev.filter((id) => id !== agent.id) : [...prev, agent.id],
                                )
                              }
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={creating}
                    className="w-full min-h-[44px] rounded-xl bg-[#008069] hover:bg-[#006B58] disabled:opacity-50 text-white text-sm font-medium"
                  >
                    {creating ? 'Criando sala...' : 'Criar conversa compartilhada'}
                  </button>
                </form>
              )}
            </div>

            {notice && <p className="text-xs text-red-600 mt-2 shrink-0">{notice}</p>}
            {creating && newMode !== 'mixed' && (
              <p className="text-xs text-[#667781] mt-2 shrink-0">Abrindo conversa...</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface UnifiedThreadProps {
  conversation: Conversation;
  profile: PublicProfile;
  directoryUsers: PublicProfile[];
  groups: SupportGroup[];
  blockedUids: Set<string>;
  onNavigate: (tab: ActiveTab) => void;
  onOpenContent?: (contentId: string) => void;
  onBack: () => void;
}

const UnifiedConversationThread: React.FC<UnifiedThreadProps> = ({
  conversation,
  profile,
  directoryUsers,
  groups,
  blockedUids,
  onNavigate,
  onOpenContent,
  onBack,
}) => {
  const [olderMessages, setOlderMessages] = useState<ChatMessage[]>([]);
  const [liveTailMessages, setLiveTailMessages] = useState<ChatMessage[]>([]);
  const [ephemeralMessages, setEphemeralMessages] = useState<ChatMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pendingNewMessages, setPendingNewMessages] = useState(0);
  const [muted, setMuted] = useState(false);
  const [savingMute, setSavingMute] = useState(false);
  const [draft, setDraft] = useState('');
  const [mentionMatch, setMentionMatch] = useState<ActiveAtMentionMatch | null>(null);
  const [mentionActiveIdx, setMentionActiveIdx] = useState(0);
  const [sending, setSending] = useState(false);
  const [callingAgent, setCallingAgent] = useState(false);
  const [notice, setNotice] = useState('');
  const [agentToast, setAgentToast] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [participantsModalOpen, setParticipantsModalOpen] = useState(false);
  const [participantSearch, setParticipantSearch] = useState('');
  const [detailsDrawerOpen, setDetailsDrawerOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportText, setReportText] = useState('');
  const [prepOpen, setPrepOpen] = useState(false);
  const [prepSpecialty, setPrepSpecialty] = useState('Neuropediatria');
  const [prepObs, setPrepObs] = useState('');
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfRangeMode, setPdfRangeMode] = useState<'all' | 'range'>('all');
  const [pdfStartIndex, setPdfStartIndex] = useState(1);
  const [pdfEndIndex, setPdfEndIndex] = useState(1);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Presença na sala não é convocação. Só uma conversa privada iniciada com um agente
  // pode selecionar esse agente por padrão; salas com humanos começam silenciosas.
  const [selectedAgentMode, setSelectedAgentMode] = useState<string>(() => {
    const isAgentOnlyRoom = conversation.participantUids.length === 1 && !conversation.groupId;
    if (!isAgentOnlyRoom || !conversation.agentIds?.length) return '';
    const onlyAgent = conversation.agentIds[0];
    const isStellaConversation = ['stella', 'helena', 'orientacao-geral', 'coordenadora'].includes(onlyAgent);
    return conversation.agentIds.length === 1 && !isStellaConversation ? onlyAgent : 'auto';
  });

  const listRef = useRef<HTMLDivElement>(null);
  const innerListRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const mountedRef = useRef(true);
  const activeConvIdRef = useRef(conversation.id);
  const tailFirstDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const olderCursorDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const initialScrollDoneRef = useRef(false);
  const isNearBottomRef = useRef(true);
  const prevTailLastIdRef = useRef<string | null>(null);
  const selectedMentionUidsRef = useRef<Set<string>>(new Set());

  const messages = useMemo(
    () => mergeWithEphemeralMessages(mergeChronologicalMessages(olderMessages, liveTailMessages), ephemeralMessages),
    [olderMessages, liveTailMessages, ephemeralMessages],
  );

  useEffect(() => {
    if (!agentToast) return;
    const timer = window.setTimeout(() => setAgentToast(''), 4800);
    return () => window.clearTimeout(timer);
  }, [agentToast]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeConvIdRef.current = conversation.id;
  }, [conversation.id]);

  useEffect(() => {
    const isAgentOnlyRoom = conversation.participantUids.length === 1 && !conversation.groupId;
    if (!isAgentOnlyRoom || !conversation.agentIds?.length) {
      setSelectedAgentMode('');
      return;
    }
    const onlyAgent = conversation.agentIds[0];
    const isStellaConversation = ['stella', 'helena', 'orientacao-geral', 'coordenadora'].includes(onlyAgent);
    setSelectedAgentMode(conversation.agentIds.length === 1 && !isStellaConversation ? onlyAgent : 'auto');
  }, [conversation.id, conversation.agentIds, conversation.groupId, conversation.participantUids.length]);

  useEffect(() => {
    setOlderMessages([]);
    setLiveTailMessages([]);
    setEphemeralMessages([]);
    setHasMoreOlder(false);
    setPendingNewMessages(0);
    setMentionMatch(null);
    tailFirstDocRef.current = null;
    olderCursorDocRef.current = null;
    initialScrollDoneRef.current = false;
    isNearBottomRef.current = true;
    prevTailLastIdRef.current = null;
    selectedMentionUidsRef.current.clear();

    void ensureConversationMember({
      conversationId: conversation.id,
      uid: profile.uid,
      displayName: profile.displayName,
    });
    const q = query(
      collection(db, 'conversations', conversation.id, 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(CHAT_PAGE_SIZE),
    );
    const unsubMessages = onSnapshot(
      q,
      (snap) => {
        const nextTail = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ChatMessage));
        tailFirstDocRef.current = snap.docs[0] ?? null;
        if (!olderCursorDocRef.current) {
          setHasMoreOlder(snap.docs.length >= CHAT_PAGE_SIZE);
        }
        const newLast = nextTail[nextTail.length - 1];
        const tailChanged = Boolean(newLast && newLast.id !== prevTailLastIdRef.current);
        prevTailLastIdRef.current = newLast?.id ?? null;

        setLiveTailMessages(nextTail);
        const tailIds = new Set(nextTail.map((item) => item.id));
        setEphemeralMessages((prev) => (prev.length === 0 ? prev : prev.filter((item) => !tailIds.has(item.id))));

        if (!initialScrollDoneRef.current) {
          requestAnimationFrame(() => {
            const el = listRef.current;
            if (el) el.scrollTop = el.scrollHeight;
            initialScrollDoneRef.current = true;
            isNearBottomRef.current = true;
          });
        } else if (tailChanged) {
          const sentByMe = newLast?.senderUid === profile.uid && !newLast?.agentId;
          if (isNearBottomRef.current || sentByMe) {
            requestAnimationFrame(() => {
              const el = listRef.current;
              if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
            });
            setPendingNewMessages(0);
          } else {
            setPendingNewMessages((prev) => prev + 1);
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `conversations/${conversation.id}/messages`),
    );

    const unsubSelfMember = onSnapshot(
      doc(db, 'conversations', conversation.id, 'members', profile.uid),
      (snap) => {
        if (snap.exists()) {
          setMuted(Boolean(snap.data()?.muted === true));
        }
      },
      () => undefined,
    );

    updateDoc(doc(db, 'conversations', conversation.id, 'members', profile.uid), {
      unreadCount: 0,
    }).catch(() => undefined);

    return () => {
      unsubMessages();
      unsubSelfMember();
    };
  }, [conversation.id, profile.uid, profile.displayName]);

  useEffect(() => {
    if (callingAgent && isNearBottomRef.current) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [callingAgent]);

  useEffect(() => {
    const inner = innerListRef.current;
    if (!inner || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const el = listRef.current;
      if (el && isNearBottomRef.current && initialScrollDoneRef.current) {
        el.scrollTop = el.scrollHeight;
      }
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [conversation.id]);

  const loadOlderMessages = async () => {
    const cursor = olderCursorDocRef.current ?? tailFirstDocRef.current;
    if (!cursor || loadingOlder) return;
    const el = listRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    const prevScrollTop = el?.scrollTop ?? 0;

    setLoadingOlder(true);
    try {
      const olderSnap = await getDocs(
        query(
          collection(db, 'conversations', conversation.id, 'messages'),
          orderBy('createdAt', 'asc'),
          endBefore(cursor),
          limitToLast(CHAT_PAGE_SIZE),
        ),
      );
      if (olderSnap.empty) {
        setHasMoreOlder(false);
        return;
      }
      const fetched = olderSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ChatMessage));
      olderCursorDocRef.current = olderSnap.docs[0] ?? null;
      setHasMoreOlder(olderSnap.docs.length >= CHAT_PAGE_SIZE);
      setOlderMessages((prev) => mergeChronologicalMessages(fetched, prev));
      requestAnimationFrame(() => {
        if (el) {
          el.scrollTop = prevScrollTop + (el.scrollHeight - prevScrollHeight);
        }
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível carregar mensagens anteriores.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleContainerScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 140;
    isNearBottomRef.current = near;
    if (near && pendingNewMessages > 0) {
      setPendingNewMessages(0);
    }
  };

  const scrollToLatest = () => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    isNearBottomRef.current = true;
    setPendingNewMessages(0);
  };

  const otherProfile =
    conversation.type === 'direct' && conversation.participantUids.length === 2
      ? directoryUsers.find((u) => u.uid !== profile.uid && conversation.participantUids.includes(u.uid))
      : undefined;

  const groupMeta = conversation.groupId
    ? groups.find((g) => g.id === conversation.groupId) ?? null
    : null;

  const activeAgentIds = useMemo(
    () => Array.from(new Set(conversation.agentIds ?? [])),
    [conversation.agentIds],
  );

  const participantProfiles = useMemo(
    () =>
      conversation.participantUids.map((uid) => {
        if (uid === profile.uid) return profile;
        return (
          directoryUsers.find((u) => u.uid === uid) ?? {
            uid,
            displayName: 'Participante',
            presenceVisible: true,
            showCity: false,
            onboardingCompleted: true,
          }
        );
      }),
    [conversation.participantUids, directoryUsers, profile],
  );

  const mentionCandidates = useMemo(() => {
    if (!mentionMatch) return [];
    const q = normalizeMentionToken(mentionMatch.query);
    const agentItems = SPECIALIST_AGENT_CATALOG.map((agent) => ({
      kind: 'agent' as const,
      key: `agent:${agent.id}`,
      id: agent.id,
      label: agent.name,
      sublabel: agent.specialty,
      searchHaystack: normalizeMentionToken(`${agent.name} ${agent.specialty}`),
    }));
    const humanItems = participantProfiles
      .filter((u) => u.uid !== profile.uid && !blockedUids.has(u.uid))
      .map((u) => ({
        kind: 'user' as const,
        key: `user:${u.uid}`,
        id: u.uid,
        label: u.displayName,
        sublabel: 'Participante',
        searchHaystack: normalizeMentionToken(u.displayName),
      }));

    return [...agentItems, ...humanItems]
      .filter((item) => !q || item.searchHaystack.includes(q))
      .slice(0, 8);
  }, [mentionMatch, participantProfiles, profile.uid, blockedUids]);

  const invitableUsers = useMemo(() => {
    const q = participantSearch.trim().toLowerCase();
    return directoryUsers.filter(
      (u) =>
        !conversation.participantUids.includes(u.uid)
        && !blockedUids.has(u.uid)
        && (!q || u.displayName.toLowerCase().includes(q)),
    );
  }, [directoryUsers, conversation.participantUids, blockedUids, participantSearch]);

  const filteredMessages = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return messages.filter((m) => {
      if (blockedUids.has(m.senderUid) && !m.agentId) return false;
      if (!q) return true;
      return m.body.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q);
    });
  }, [messages, blockedUids, searchTerm]);

  const headerSubtitle = useMemo(() => {
    const parts: string[] = [];
    if (groupMeta) {
      parts.push(groupMeta.category || 'Grupo de apoio');
    }
    parts.push(`${conversation.participantUids.length} ${conversation.participantUids.length === 1 ? 'pessoa' : 'pessoas'}`);
    if (activeAgentIds.length > 0) {
      const names = activeAgentIds
        .map((id) => findSpecialistAgent(id)?.name)
        .filter(Boolean)
        .slice(0, 3)
        .join(', ');
      parts.push(names ? `Agentes: ${names}` : `${activeAgentIds.length} agentes`);
    } else if (conversation.type === 'direct') {
      parts.push('tempo real');
    }
    return parts.join(' · ');
  }, [groupMeta, conversation.participantUids.length, conversation.type, activeAgentIds]);

  const handleAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice('');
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
      const data = await readApiResponse<{ url?: string; originalName?: string; error?: string }>(res);
      if (res.ok && data.url) {
        setAttachmentUrl(data.url);
        setAttachmentName(data.originalName || file.name);
      } else {
        setNotice(data.error || 'Erro ao enviar anexo.');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Falha ao enviar anexo.');
    } finally {
      e.target.value = '';
    }
  };

  const invokeAgentsForMessage = async (promptText: string, overrideAgentId?: string) => {
    const convIdAtStart = conversation.id;
    const clientRequestId = createClientRequestId();
    const explicitMode = overrideAgentId ?? selectedAgentMode;
    const requestedAgentId = explicitMode || 'auto';
    setCallingAgent(true);

    try {
      if (conversation.type === 'direct') {
        const nextAgents = Array.from(
          new Set([
            ...activeAgentIds,
            requestedAgentId === 'auto' ? 'stella' : requestedAgentId,
          ]),
        );
        try {
          await updateConversationAgents({
            conversationId: convIdAtStart,
            agentIds: nextAgents,
            promoteToGroup: true,
          });
        } catch (metaError) {
          console.warn('[ChatWorkspace] Não foi possível atualizar agentes da conversa antes do envio:', metaError);
        }
      }

      const historyPayload = messages.slice(-16).map((m) => ({
        role: (m.agentId ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.agentId
          ? `${findSpecialistAgent(m.agentId)?.name || 'Agente'}: ${m.body}`
          : `${m.senderName}: ${m.body}`,
      }));

      const response = await authFetch('/api/ai/group-chat', {
        method: 'POST',
        body: JSON.stringify({
          message: promptText,
          conversationId: convIdAtStart,
          clientRequestId,
          agentId: requestedAgentId,
          activeAgentIds,
          history: historyPayload,
          collaborative: true,
          memorySummary: conversation.memorySummary,
        }),
      });

      const data = await readApiResponse<{
        error?: string;
        answer?: string;
        citations?: RagCitationItem[];
        respondingAgent?: { id?: string; name?: string };
        agentTurns?: Array<{ agentId: string; agentName: string; specialty: string; content: string }>;
        summonedAgentIds?: string[];
        updatedMemorySummary?: ConversationMemorySummary;
        summonEvents?: Array<{ agentName: string; status: string; reason: string; timestamp: string }>;
        emergencyGuidance?: string;
        fallbackUsed?: boolean;
        persisted?: boolean;
        persistenceError?: string;
        persistedAgentMessages?: ReturnedPersistedAgentMessage[];
        orchestrationTrace?: {
          runId: string;
          complexity: string;
          mode: string;
          requiredDomains: string[];
          dispatches: Array<{ agentId: string; agentName: string; status: string; latencyMs: number; usedInSynthesis: boolean }>;
          skippedAgents: Array<{ agentId: string; agentName: string; reason: string }>;
          review: { missingDomains: string[]; divergences: string[]; boundaryWarnings: string[] };
          synthesisStatus: string;
          totalLatencyMs: number;
          modelUsed: string;
          fallbackUsed: boolean;
        };
      }>(response);

      if (!response.ok) {
        setNotice(data.error || 'O agente não conseguiu responder agora. Sua mensagem já foi enviada.');
        return;
      }

      const joinedAgents = (data.summonEvents ?? []).filter((ev) => ev.status === 'joined');
      if (joinedAgents.length > 0) {
        setAgentToast(joinedAgents.map((ev) => `${ev.agentName} entrou para contribuir: ${ev.reason}.`).join(' '));
      }

      const turns = Array.isArray(data.agentTurns) && data.agentTurns.length > 0
        ? data.agentTurns
        : [
            {
              agentId: data.respondingAgent?.id || (requestedAgentId === 'auto' ? 'stella' : requestedAgentId),
              agentName: data.respondingAgent?.name || 'Stella',
              specialty: '',
              content: String(data.answer || '').trim(),
            },
          ].filter((t) => Boolean(t.content));

      const overlayMessages = buildChatWorkspaceOverlayMessages({
        clientRequestId,
        requestedAgentId,
        answer: data.answer,
        respondingAgent: data.respondingAgent,
        agentTurns: data.agentTurns,
        persisted: data.persisted,
        persistenceError: data.persistenceError,
        persistedAgentMessages: data.persistedAgentMessages,
      });

      if (overlayMessages.length === 0) {
        setNotice('O agente não retornou texto nesta tentativa. Tente enviar novamente.');
        return;
      }

      const citationIds = (Array.isArray(data.citations) ? data.citations : [])
        .map((c) => c.docId)
        .filter((id): id is string => typeof id === 'string')
        .slice(0, 8);
      const citationSuffix = (Array.isArray(data.citations) ? data.citations : [])
        .slice(0, 4)
        .map((c) => (c.title ? `• ${c.title}${c.sourceName ? ` — ${c.sourceName}` : ''}` : ''))
        .filter(Boolean);

      let clientSaved = false;
      let clientSaveError: string | undefined;
      let displayOverlay = overlayMessages;

      if (data.persisted !== true) {
        try {
          const savedOverlay = [];
          for (let i = 0; i < overlayMessages.length; i += 1) {
            const msg = overlayMessages[i];
            const isLast = i === overlayMessages.length - 1;
            const fullBody = isLast && citationSuffix.length > 0
              ? `${msg.body}\n\nFontes consultadas:\n${citationSuffix.join('\n')}`.slice(0, 8000)
              : msg.body.slice(0, 8000);
            const savedId = await sendChatMessage({
              conversationId: convIdAtStart,
              senderUid: profile.uid,
              senderName: profile.displayName,
              body: fullBody,
              agentId: msg.agentId,
              messageId: msg.id,
              citationIds: isLast ? citationIds : undefined,
              notifyParticipants: true,
            });
            savedOverlay.push({
              ...msg,
              id: savedId,
              senderUid: profile.uid,
              senderName: profile.displayName,
              body: fullBody,
              ...(isLast && citationIds.length ? { citationIds } : {}),
              ephemeral: undefined,
              persistenceError: undefined,
            });
          }
          displayOverlay = savedOverlay;
          clientSaved = savedOverlay.length > 0;
        } catch (saveErr) {
          clientSaveError = saveErr instanceof Error ? saveErr.message : data.persistenceError;
          console.warn('[ChatWorkspace] Falha ao salvar resposta do agente via sessão do usuário:', saveErr);
        }
      }

      if (mountedRef.current && activeConvIdRef.current === convIdAtStart) {
        setEphemeralMessages((prev) => mergeWithEphemeralMessages(prev, displayOverlay));
        requestAnimationFrame(() => {
          const el = listRef.current;
          if (el && isNearBottomRef.current) {
            el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
          }
        });
      }

      const newlyJoined = Array.from(
        new Set([
          ...activeAgentIds,
          ...turns.map((t) => (t.agentId === 'orientacao-geral' || t.agentId === 'helena' ? 'stella' : t.agentId)),
          ...(turns.length > 1 ? ['stella'] : []),
        ]),
      );
      if (newlyJoined.some((id) => !activeAgentIds.includes(id))) {
        try {
          await updateConversationAgents({
            conversationId: convIdAtStart,
            agentIds: newlyJoined,
            promoteToGroup: conversation.type === 'direct',
          });
        } catch (metaError) {
          console.warn('[ChatWorkspace] Não foi possível atualizar a lista de agentes após a resposta:', metaError);
        }
      }

      if (data.updatedMemorySummary || data.summonEvents?.length || data.orchestrationTrace) {
        const newLogEntries = (data.summonEvents ?? []).map(
          (ev) => `${ev.agentName} (${ev.status}): ${ev.reason}`,
        );
        if (data.orchestrationTrace) {
          const trace = data.orchestrationTrace;
          const completed = trace.dispatches.filter((item) => item.status === 'completed');
          const failed = trace.dispatches.filter((item) => item.status === 'failed' || item.status === 'timeout');
          newLogEntries.push(
            `Execução ${trace.runId}: ${trace.mode}/${trace.complexity}; síntese=${trace.synthesisStatus}; ${trace.totalLatencyMs}ms; modelo=${trace.modelUsed}.`,
          );
          if (completed.length) {
            newLogEntries.push(`Consultados: ${completed.map((item) => item.agentName).join(', ')}.`);
          }
          if (failed.length) {
            newLogEntries.push(`Indisponíveis: ${failed.map((item) => `${item.agentName} (${item.status})`).join(', ')}.`);
          }
          if (trace.review.missingDomains.length) {
            newLogEntries.push(`Domínios não cobertos: ${trace.review.missingDomains.join(', ')}.`);
          }
          if (trace.review.divergences.length) {
            newLogEntries.push(`Divergências revisadas: ${trace.review.divergences.length}.`);
          }
        }
        try {
          await saveConversationMemory({
            conversationId: convIdAtStart,
            memorySummary: data.updatedMemorySummary,
            existingSummonLog: conversation.summonLog,
            newSummonEntries: newLogEntries,
          });
        } catch (memoryError) {
          console.warn('[ChatWorkspace] Resposta exibida, mas falha ao atualizar memória da conversa:', memoryError);
        }
      }

      if (data.updatedMemorySummary?.autoSummonMuted && selectedAgentMode === 'auto') {
        setSelectedAgentMode(data.respondingAgent?.id || 'stella');
      }

      const failedSummon = data.summonEvents?.find((ev) => ev.status === 'failed');
      if (data.persisted !== true && !clientSaved) {
        setNotice(formatPersistenceWarning(clientSaveError || data.persistenceError));
      } else if (data.emergencyGuidance) {
        setNotice(data.emergencyGuidance);
      } else if (failedSummon) {
        setNotice(`${failedSummon.agentName} não conseguiu entrar agora; os demais participantes responderam normalmente.`);
      } else if (data.fallbackUsed) {
        setNotice('O agente respondeu usando o modelo de contingência.');
      }
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Sua mensagem foi enviada, mas o agente não respondeu: ${error.message}`
          : 'Sua mensagem foi enviada, mas o agente não respondeu.',
      );
    } finally {
      setCallingAgent(false);
    }
  };

  const handleSend = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (sending || callingAgent || (!draft.trim() && !attachmentUrl)) return;
    const bodyText = draft.trim() || `Anexo: ${attachmentName}`;

    setSending(true);
    setNotice('');
    try {
      const moderation = await authFetch('/api/moderation/screen', {
        method: 'POST',
        body: JSON.stringify({ text: bodyText }),
      });
      const result = await readApiResponse<{ allowed?: boolean; reasons?: string[]; emergencyGuidance?: string }>(moderation);
      if (!moderation.ok || !result.allowed) {
        setNotice(result.reasons?.[0] || 'Não foi possível enviar esta mensagem.');
        return;
      }

      const parsedMentionUids = extractMentionedUids(bodyText, participantProfiles, profile.uid);
      const mentionedUids = Array.from(
        new Set([...Array.from(selectedMentionUidsRef.current), ...parsedMentionUids]),
      );

      await sendChatMessage({
        conversationId: conversation.id,
        senderUid: profile.uid,
        senderName: profile.displayName,
        body: bodyText,
        replyToId: replyTo?.id,
        replyToPreview: replyTo?.body,
        attachmentUrl: attachmentUrl || undefined,
        attachmentName: attachmentName || undefined,
        mentionedUids,
      });

      const explicitMentionIds = resolveExplicitAgentMentionIds(bodyText);
      const shouldInvokeAgent =
        Boolean(draft.trim()) && (Boolean(selectedAgentMode) || detectExplicitAgentMention(bodyText));

      setDraft('');
      setMentionMatch(null);
      selectedMentionUidsRef.current.clear();
      setReplyTo(null);
      setAttachmentUrl('');
      setAttachmentName('');
      setEmojiOpen(false);
      if (result.emergencyGuidance) setNotice(result.emergencyGuidance);

      if (shouldInvokeAgent) {
        const invocationTarget = explicitMentionIds.length === 1
          ? explicitMentionIds[0]
          : explicitMentionIds.length > 1
            ? 'auto'
            : undefined;
        await invokeAgentsForMessage(bodyText, invocationTarget);
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Falha ao enviar mensagem.');
    } finally {
      setSending(false);
    }
  };

  const handleVoiceSend = async (payload: VoiceSendPayload) => {
    if (sending || callingAgent) return;
    const bodyText = buildVoiceMessageBody(payload.transcript, payload.durationSec);

    setSending(true);
    setNotice('');
    try {
      const moderation = await authFetch('/api/moderation/screen', {
        method: 'POST',
        body: JSON.stringify({ text: bodyText }),
      });
      const result = await readApiResponse<{ allowed?: boolean; reasons?: string[]; emergencyGuidance?: string }>(moderation);
      if (!moderation.ok || !result.allowed) {
        setNotice(result.reasons?.[0] || 'Não foi possível enviar esta mensagem de voz.');
        return;
      }

      const mentionedUids = extractMentionedUids(bodyText, participantProfiles, profile.uid);

      await sendChatMessage({
        conversationId: conversation.id,
        senderUid: profile.uid,
        senderName: profile.displayName,
        body: bodyText,
        replyToId: replyTo?.id,
        replyToPreview: replyTo?.body,
        attachmentUrl: payload.attachmentUrl,
        attachmentName: payload.attachmentName,
        mentionedUids,
      });

      setReplyTo(null);
      setEmojiOpen(false);
      if (result.emergencyGuidance) setNotice(result.emergencyGuidance);

      const spokenQuery = payload.transcript.trim();
      const explicitMentionIds = resolveExplicitAgentMentionIds(spokenQuery);
      const shouldInvokeAgent =
        Boolean(spokenQuery) && (Boolean(selectedAgentMode) || detectExplicitAgentMention(spokenQuery));

      if (shouldInvokeAgent) {
        const invocationTarget = explicitMentionIds.length === 1
          ? explicitMentionIds[0]
          : explicitMentionIds.length > 1
            ? 'auto'
            : undefined;
        await invokeAgentsForMessage(spokenQuery, invocationTarget);
      } else if (selectedAgentMode && !spokenQuery) {
        setNotice('Mensagem de voz enviada. Nenhuma fala foi transcrita para consulta automática ao agente.');
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Falha ao enviar mensagem de voz.');
    } finally {
      setSending(false);
    }
  };

  const voice = useVoiceComposer({
    onDictatedTranscript: (text) => {
      setDraft((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    },
    onVoiceMessageReady: handleVoiceSend,
    onError: (msg) => setNotice(msg),
  });

  const handleInvitePerson = async (target: PublicProfile) => {
    setNotice('');
    try {
      const nextTitle =
        conversation.type === 'direct' && !conversation.groupId
          ? `${conversation.title}, ${target.displayName.split(' ')[0]}`.slice(0, 120)
          : undefined;
      await addParticipantToConversation({
        conversationId: conversation.id,
        targetUid: target.uid,
        targetName: target.displayName,
        nextTitle,
        agentIds: activeAgentIds,
        invitedByUid: profile.uid,
        invitedByName: profile.displayName,
        conversationTitle: conversation.title,
      });
      setNotice(`${target.displayName} foi adicionado(a) à conversa.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível convidar o participante.');
    }
  };

  const handleToggleAgentInRoom = async (agentId: string) => {
    setNotice('');
    const exists = activeAgentIds.includes(agentId);
    const nextIds = exists
      ? activeAgentIds.filter((id) => id !== agentId)
      : [...activeAgentIds, agentId];
    try {
      await updateConversationAgents({
        conversationId: conversation.id,
        agentIds: nextIds,
        promoteToGroup: conversation.type === 'direct',
      });
      // Adicionar um agente ao roster não o convoca nem altera o modo de resposta.
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível atualizar os agentes da conversa.');
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    try {
      await deleteDoc(doc(db, 'conversations', conversation.id, 'messages', messageId));
      setConfirmDeleteId(null);
      setNotice('Mensagem excluída.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível excluir a mensagem.');
    }
  };

  const handlePrepConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prepObs.trim()) return;
    setPrepOpen(false);
    const userPrompt = `Organizar dúvidas para consulta com ${prepSpecialty}: ${prepObs.trim()}`;
    setPrepObs('');
    setCallingAgent(true);
    try {
      await sendChatMessage({
        conversationId: conversation.id,
        senderUid: profile.uid,
        senderName: profile.displayName,
        body: userPrompt,
      });
      const res = await authFetch('/api/ai/prep-consultation', {
        method: 'POST',
        body: JSON.stringify({
          specialty: prepSpecialty,
          observations: userPrompt,
          conversationId: conversation.id,
        }),
      });
      const data = await readApiResponse<{ answer?: string; error?: string; respondingAgent?: { id?: string } }>(res);
      if (res.ok && data.answer) {
        if (conversation.type === 'direct') {
          await updateConversationAgents({
            conversationId: conversation.id,
            agentIds: Array.from(new Set([...activeAgentIds, 'saude-terapias'])),
            promoteToGroup: true,
          });
        }
        // A resposta já foi gravada pelo backend como mensagem autenticada do agente.
      } else {
        setNotice(data.error || 'Não foi possível gerar o roteiro agora.');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Falha ao gerar roteiro.');
    } finally {
      setCallingAgent(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex relative">
      {/* Main Chat Column */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        <header className="h-[62px] shrink-0 px-3 sm:px-5 bg-[#F0F2F5] dark:bg-[#202C33] border-b border-[#DDE3E7] dark:border-[#34434B] flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="lg:hidden min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#54656D] dark:text-[#AEBAC1] hover:bg-black/5"
            aria-label="Voltar"
          >
            <ArrowLeft size={20} />
          </button>

          {conversation.participantUids.length === 1 && activeAgentIds.length > 0 ? (
            <AgentAvatar agentId={activeAgentIds[0]} size="md" />
          ) : (
            <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 bg-[#DCE8E2] dark:bg-[#193029] text-[#008069] dark:text-[#4DB69F] flex items-center justify-center font-semibold">
              {conversation.type === 'group' ? (
                <Users size={19} />
              ) : otherProfile?.avatarUrl ? (
                <img src={otherProfile.avatarUrl} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                conversation.title.slice(0, 1).toUpperCase()
              )}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <p className="font-medium text-[15px] text-[#111B21] dark:text-[#E9EDEF] truncate">
              {conversation.title}
            </p>
            <p className="text-[12px] text-[#667781] dark:text-[#AEBAC1] truncate">
              {headerSubtitle}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPdfRangeMode('all');
                setPdfStartIndex(1);
                setPdfEndIndex(Math.max(1, messages.length));
                setPdfModalOpen(true);
              }}
              aria-label="Exportar PDF"
              title="Exportar conversa em PDF"
              className="min-h-[40px] min-w-[40px] rounded-full text-[#54656D] dark:text-[#AEBAC1] hover:bg-black/5 flex items-center justify-center"
            >
              <FileDown size={18} />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Pesquisar mensagens"
              title="Pesquisar mensagens"
              className="min-h-[40px] min-w-[40px] rounded-full text-[#54656D] dark:text-[#AEBAC1] hover:bg-black/5 flex items-center justify-center"
            >
              <Search size={18} />
            </button>
            <button
              type="button"
              onClick={() => setParticipantsModalOpen(true)}
              aria-label="Adicionar pessoas ou agentes"
              title="Adicionar pessoas ou agentes"
              className="min-h-[40px] px-2.5 rounded-full text-[#008069] dark:text-[#4DB69F] hover:bg-black/5 flex items-center gap-1.5 text-xs font-medium"
            >
              <UserPlus size={18} />
              <span className="hidden md:inline">Participantes</span>
            </button>
            <button
              type="button"
              onClick={() => setDetailsDrawerOpen((v) => !v)}
              aria-label="Detalhes da conversa"
              title="Detalhes da conversa"
              className="min-h-[40px] min-w-[40px] rounded-full text-[#54656D] dark:text-[#AEBAC1] hover:bg-black/5 flex items-center justify-center"
            >
              <Info size={18} />
            </button>
          </div>
        </header>

        {agentToast && (
          <div role="status" aria-live="polite" className="absolute top-[70px] left-1/2 -translate-x-1/2 z-30 w-[min(92%,440px)] rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white/95 dark:bg-[#1F302D]/95 px-4 py-3 shadow-lg backdrop-blur flex items-start gap-3">
            <UserPlus size={18} className="mt-0.5 shrink-0 text-[#008069] dark:text-[#4DB69F]" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#153F35] dark:text-[#D7F4E8]">Especialista adicionado à conversa</p>
              <p className="mt-0.5 text-sm leading-relaxed text-[#405B53] dark:text-[#C4D9D0]">{agentToast}</p>
            </div>
            <button type="button" onClick={() => setAgentToast('')} aria-label="Fechar notificação" className="text-[#667781] hover:text-[#111B21] dark:hover:text-white">×</button>
          </div>
        )}

        {searchOpen && (
          <div className="h-12 shrink-0 px-4 flex items-center gap-2 bg-white dark:bg-[#202C33] border-b border-[#DDE3E7] dark:border-[#34434B]">
            <Search size={16} className="text-[#667781]" />
            <input
              autoFocus
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar nesta conversa"
              className="flex-1 min-w-0 text-sm bg-transparent outline-none text-[#111B21] dark:text-[#E9EDEF]"
            />
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSearchOpen(false);
              }}
              aria-label="Fechar pesquisa"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#667781]"
            >
              <X size={18} />
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 relative flex flex-col">
          <div
            ref={listRef}
            onScroll={handleContainerScroll}
            className="flex-1 min-h-0 overflow-y-auto p-3 sm:px-6 sm:py-4"
            style={{
              backgroundImage: 'radial-gradient(rgba(80,70,55,.055) .7px, transparent .7px)',
              backgroundSize: '18px 18px',
            }}
          >
            <div ref={innerListRef} className="space-y-2.5">
              {hasMoreOlder && (
                <div className="flex justify-center pb-1">
                  <button
                    type="button"
                    onClick={() => void loadOlderMessages()}
                    disabled={loadingOlder}
                    className="min-h-[36px] px-4 rounded-full bg-white/95 dark:bg-[#202C33] border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium text-[#008069] dark:text-[#4DB69F] shadow-xs hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942] disabled:opacity-50"
                  >
                    {loadingOlder ? 'Carregando mensagens anteriores...' : 'Carregar mensagens anteriores'}
                  </button>
                </div>
              )}
              {!messages.length && (
                <div className="max-w-lg mx-auto mt-6 px-5 py-4 rounded-xl bg-[#FFF7D6] dark:bg-[#182229] text-center shadow-xs space-y-2">
                  <p className="text-[13px] leading-5 text-[#54656D] dark:text-[#C5CDD2]">
                    Esta conversa reúne pessoas e agentes especialistas no mesmo histórico. Envie uma mensagem ou use o botão Participantes para convidar alguém ou chamar outro especialista.
                  </p>
                </div>
              )}

          {filteredMessages.map((m) => {
            const isAgent = Boolean(m.agentId);
            const agentMeta = findSpecialistAgent(m.agentId);
            const mine = m.senderUid === profile.uid && !isAgent;
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`group max-w-[90%] sm:max-w-[70%] rounded-xl px-3 py-2 shadow-[0_1px_1px_rgba(0,0,0,.12)] space-y-1.5 ${
                    mine
                      ? 'bg-[#D9FDD3] dark:bg-[#005C4B] text-[#111B21] dark:text-[#E9EDEF] rounded-tr-xs'
                      : 'bg-white dark:bg-[#202C33] text-[#111B21] dark:text-[#E9EDEF] rounded-tl-xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 text-[11px]">
                    {!mine ? (
                      <span className="flex items-center gap-1.5 font-semibold text-[#008069] dark:text-[#53BDEB] min-w-0 truncate">
                        {isAgent && <AgentAvatar agentId={m.agentId} size="xs" />}
                        <span className="truncate">
                          {isAgent
                            ? `${agentMeta?.name || 'Agente'} · ${agentMeta?.specialty || 'Especialista'}`
                            : m.senderName}
                          {isAgent && conversation.participantUids.length > 1 && (
                            <span className="font-normal text-[#667781] dark:text-[#AEBAC1]">
                              {' '}· solicitada por {m.senderName}
                            </span>
                          )}
                        </span>
                      </span>
                    ) : (
                      <span />
                    )}

                    <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={() => setReplyTo(m)}
                        aria-label="Responder mensagem"
                        title="Responder"
                        className="p-1 rounded hover:bg-black/5"
                      >
                        <Reply size={13} />
                      </button>
                      {isAgent && <SpeakMessageButton text={m.body} />}
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(m.body).then(
                            () => setNotice('Mensagem copiada.'),
                            () => setNotice('Não foi possível copiar neste navegador.'),
                          );
                        }}
                        aria-label="Copiar mensagem"
                        title="Copiar"
                        className="p-1 rounded hover:bg-black/5"
                      >
                        <Copy size={13} />
                      </button>
                      {mine && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(m.id)}
                          aria-label="Excluir minha mensagem"
                          title="Excluir"
                          className="p-1 rounded hover:text-red-600"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {m.replyToPreview && (
                    <div className="text-xs px-2.5 py-1.5 rounded-lg bg-black/5 dark:bg-white/10 text-[#54656D] dark:text-[#C5CDD2] truncate">
                      Em resposta a: {m.replyToPreview}
                    </div>
                  )}

                  {confirmDeleteId === m.id && (
                    <div className="flex items-center justify-between gap-3 rounded-lg bg-red-50 dark:bg-red-950/40 px-2.5 py-1.5 text-xs text-red-800 dark:text-red-200">
                      <span>Excluir esta mensagem?</span>
                      <span className="flex items-center gap-2">
                        <button type="button" onClick={() => setConfirmDeleteId(null)} className="underline">
                          Cancelar
                        </button>
                        <button type="button" onClick={() => void handleDeleteMessage(m.id)} className="font-semibold">
                          Excluir
                        </button>
                      </span>
                    </div>
                  )}

                  {m.agentId ? (
                    <AssistantMessageContent content={m.body} />
                  ) : (
                    <p className="text-[15.5px] leading-[1.65] whitespace-pre-wrap break-words">{m.body}</p>
                  )}

                  {m.attachmentUrl && (
                    <ProtectedAttachment
                      url={m.attachmentUrl}
                      name={m.attachmentName}
                      alt={m.attachmentName || 'Anexo da mensagem'}
                      compact
                    />
                  )}

                  {isAgent && onOpenContent && (() => {
                    const matchedIds = Array.from(
                      new Set([
                        ...(m.citationIds ?? []),
                        ...INITIAL_EDITORIAL_CATALOG.filter((item) =>
                          m.body.toLowerCase().includes(item.title.toLowerCase()),
                        ).map((item) => item.id),
                      ]),
                    ).slice(0, 4);
                    if (matchedIds.length === 0) return null;
                    return (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {matchedIds.map((cid) => {
                          const catItem = INITIAL_EDITORIAL_CATALOG.find((c) => c.id === cid);
                          return (
                            <button
                              key={cid}
                              type="button"
                              onClick={() => onOpenContent(cid)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EFF3F1] dark:bg-[#192B25] text-[11px] font-medium text-[#008069] dark:text-[#4DB69F] hover:underline"
                            >
                              <BookOpen size={11} />
                              <span className="truncate max-w-[210px]">{catItem?.title || cid}</span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}

                  <div className="flex items-center justify-end gap-1.5 text-[10px] text-[#667781] dark:text-[#AEBAC1] tabular-nums pt-0.5">
                    {m.ephemeral && (
                      <span
                        title={m.persistenceError || 'Resposta não salva no histórico permanente'}
                        className="text-amber-700 dark:text-amber-300 font-medium"
                      >
                        Não salvo no histórico ·
                      </span>
                    )}
                    <span>{timeLabel(m.createdAt)}</span>
                    {mine && <CheckCircle2 size={11} aria-label="Mensagem enviada" />}
                  </div>
                </div>
              </div>
            );
          })}

              {callingAgent && (
                <div className="flex justify-start">
                  <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#202C33] text-xs text-[#667781] dark:text-[#AEBAC1] shadow-xs">
                    Agente especialista preparando resposta na conversa…
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </div>
          </div>
          {pendingNewMessages > 0 && (
            <button
              type="button"
              onClick={scrollToLatest}
              className="absolute bottom-3 right-4 z-10 min-h-[36px] px-3.5 rounded-full bg-[#008069] hover:bg-[#006B58] text-white text-xs font-semibold shadow-lg inline-flex items-center gap-1.5"
            >
              <ArrowDown size={14} />
              <span>Novas mensagens ({pendingNewMessages})</span>
            </button>
          )}
        </div>

        {notice && (
          <div className="px-4 py-2 text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 flex items-center justify-between gap-2 shrink-0">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="underline shrink-0">
              Fechar
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => void handleSend(e)}
          className="px-3 sm:px-5 py-2.5 bg-[#F0F2F5] dark:bg-[#202C33] border-t border-[#DDE3E7] dark:border-[#34434B] space-y-2 shrink-0"
        >
          {replyTo && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-white dark:bg-[#2A3942] text-xs">
              <span className="truncate">
                Respondendo a <strong>{replyTo.agentId ? findSpecialistAgent(replyTo.agentId)?.name : replyTo.senderName}</strong>: {replyTo.body}
              </span>
              <button type="button" onClick={() => setReplyTo(null)} className="underline ml-2 shrink-0">
                Cancelar
              </button>
            </div>
          )}

          {attachmentName && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-white dark:bg-[#2A3942] text-xs">
              <span className="truncate">Anexo pronto: {attachmentName}</span>
              <button
                type="button"
                onClick={() => {
                  setAttachmentUrl('');
                  setAttachmentName('');
                }}
                className="text-red-600 ml-2 shrink-0"
              >
                Remover
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-[#54656D] dark:text-[#AEBAC1]">
              <Sparkles size={14} className="text-[#008069] dark:text-[#4DB69F] shrink-0" />
              <span className="whitespace-nowrap">Agente:</span>
              <select
                value={selectedAgentMode}
                onChange={(e) => setSelectedAgentMode(e.target.value)}
                disabled={callingAgent}
                className="h-8 max-w-[230px] px-2 rounded-lg bg-white dark:bg-[#2A3942] border border-[#DDE3E7] dark:border-[#34434B] text-xs text-[#111B21] dark:text-[#E9EDEF]"
              >
                <option value="">Somente pessoas (ou use @Nome)</option>
                <option value="auto">Equipe automática (colaboração)</option>
                {SPECIALIST_AGENT_CATALOG.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name} — {agent.specialty}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={voice.toggleDictation}
                disabled={sending || callingAgent || (voice.mode !== 'idle' && voice.mode !== 'dictating')}
                aria-label={voice.mode === 'dictating' ? 'Concluir ditado por voz' : 'Ditar consulta por voz'}
                title="Falar para escrever no campo de mensagem"
                className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                  voice.mode === 'dictating'
                    ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-700 dark:text-red-200'
                    : 'bg-white dark:bg-[#2A3942] border-[#DDE3E7] dark:border-[#34434B] text-[#111B21] dark:text-[#E9EDEF]'
                }`}
              >
                <AudioLines size={14} className={voice.mode === 'dictating' ? 'text-red-600' : 'text-[#008069] dark:text-[#4DB69F]'} />
                <span className="hidden sm:inline">{voice.mode === 'dictating' ? 'Parar ditado' : 'Falar consulta'}</span>
                <span className="sm:hidden">{voice.mode === 'dictating' ? 'Parar' : 'Falar'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPrepOpen(true)}
                className="min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-[#2A3942] border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium text-[#111B21] dark:text-[#E9EDEF] inline-flex items-center gap-1.5"
              >
                <ClipboardList size={14} className="text-[#008069] dark:text-[#4DB69F]" />
                <span className="hidden sm:inline">Preparar consulta</span>
                <span className="sm:hidden">Consulta</span>
              </button>
            </div>
          </div>

          {emojiOpen && (
            <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-white dark:bg-[#2A3942] border border-[#DDE3E7] dark:border-[#34434B] w-fit">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setDraft((prev) => `${prev}${emoji}`)}
                  className="w-8 h-8 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#111B21] text-base"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          <VoiceRecorderBar
            mode={voice.mode}
            durationSec={voice.durationSec}
            livePreview={voice.livePreview}
            onCancel={voice.cancelVoice}
            onTranscribeToDraft={voice.stopAndTranscribeToDraft}
            onSendVoice={voice.stopAndSendVoice}
          />

          <div className="relative">
            {mentionMatch && mentionCandidates.length > 0 && (
              <div
                role="listbox"
                aria-label="Sugestões de menção"
                className="absolute bottom-full left-0 right-0 mb-2 max-h-56 overflow-y-auto rounded-2xl bg-white dark:bg-[#202C33] border border-[#DDE3E7] dark:border-[#34434B] shadow-xl divide-y divide-[#EFF3F1] dark:divide-[#2A3942] z-30"
              >
                {mentionCandidates.map((item, idx) => (
                  <button
                    key={item.key}
                    type="button"
                    role="option"
                    aria-selected={idx === mentionActiveIdx}
                    onMouseDown={(ev) => {
                      ev.preventDefault();
                      const { nextText, nextCaret } = applyAtMentionReplacement(draft, mentionMatch, item.label);
                      if (item.kind === 'user') {
                        selectedMentionUidsRef.current.add(item.id);
                      }
                      setDraft(nextText);
                      setMentionMatch(null);
                      setMentionActiveIdx(0);
                      requestAnimationFrame(() => {
                        if (draftRef.current) {
                          draftRef.current.focus();
                          draftRef.current.setSelectionRange(nextCaret, nextCaret);
                        }
                      });
                    }}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                      idx === mentionActiveIdx
                        ? 'bg-[#E9F5F1] dark:bg-[#192B25]'
                        : 'hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {item.kind === 'agent' ? (
                        <AgentAvatar agentId={item.id} size="xs" />
                      ) : (
                        <span className="w-6 h-6 rounded-full bg-[#DCE8E2] dark:bg-[#193029] text-[#008069] dark:text-[#4DB69F] flex items-center justify-center font-semibold text-[11px] shrink-0">
                          {item.label.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span className="font-semibold text-[#111B21] dark:text-[#E9EDEF] truncate">
                        @{item.label}
                      </span>
                    </span>
                    <span className="text-[11px] text-[#667781] dark:text-[#AEBAC1] shrink-0">
                      {item.sublabel}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2">
              <label
                title="Anexar imagem, áudio ou PDF"
                aria-label="Anexar arquivo"
                className="w-11 h-11 shrink-0 rounded-full bg-white dark:bg-[#2A3942] text-[#54656D] dark:text-[#AEBAC1] flex items-center justify-center cursor-pointer hover:opacity-80"
              >
                <Paperclip size={18} />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf,audio/webm,audio/ogg,audio/mp4,audio/wav,audio/mpeg"
                  onChange={(e) => void handleAttachment(e)}
                  className="sr-only"
                />
              </label>

              <button
                type="button"
                onClick={() => setEmojiOpen((v) => !v)}
                aria-label="Inserir emoji"
                className="w-11 h-11 shrink-0 rounded-full bg-white dark:bg-[#2A3942] text-[#54656D] dark:text-[#AEBAC1] flex items-center justify-center hover:opacity-80"
              >
                <Smile size={18} />
              </button>

              <textarea
                ref={draftRef}
                value={draft}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft(val);
                  const found = findActiveAtMentionQuery(val, e.target.selectionStart ?? val.length);
                  setMentionMatch(found);
                  setMentionActiveIdx(0);
                }}
                onKeyDown={(e) => {
                  if (mentionMatch && mentionCandidates.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setMentionActiveIdx((i) => (i + 1) % mentionCandidates.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setMentionActiveIdx((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setMentionMatch(null);
                      return;
                    }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault();
                      const chosen = mentionCandidates[mentionActiveIdx] ?? mentionCandidates[0];
                      if (chosen) {
                        const { nextText, nextCaret } = applyAtMentionReplacement(draft, mentionMatch, chosen.label);
                        if (chosen.kind === 'user') {
                          selectedMentionUidsRef.current.add(chosen.id);
                        }
                        setDraft(nextText);
                        setMentionMatch(null);
                        setMentionActiveIdx(0);
                        requestAnimationFrame(() => {
                          if (draftRef.current) {
                            draftRef.current.setSelectionRange(nextCaret, nextCaret);
                          }
                        });
                      }
                      return;
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                rows={1}
                placeholder="Digite ou grave uma mensagem por voz (use @ para mencionar)..."
                className="flex-1 min-w-0 resize-none max-h-28 min-h-[44px] rounded-2xl bg-white dark:bg-[#2A3942] px-4 py-2.5 text-sm text-[#111B21] dark:text-[#E9EDEF] outline-none placeholder:text-[#667781] dark:placeholder:text-[#8696A0]"
              />

            {draft.trim() || attachmentUrl ? (
              <button
                type="submit"
                disabled={sending || callingAgent || voice.mode !== 'idle'}
                className="w-11 h-11 shrink-0 rounded-full bg-[#00A884] hover:bg-[#008F72] text-white disabled:opacity-40 flex items-center justify-center transition-colors"
                aria-label="Enviar"
              >
                <Send size={18} />
              </button>
            ) : (
              <button
                type="button"
                onClick={voice.startVoiceRecording}
                disabled={sending || callingAgent || voice.mode !== 'idle'}
                aria-label="Gravar mensagem de voz"
                title="Gravar áudio e enviar por voz"
                className="w-11 h-11 shrink-0 rounded-full bg-[#00A884] hover:bg-[#008F72] text-white disabled:opacity-40 flex items-center justify-center transition-colors"
              >
                <Mic size={19} />
              </button>
              )}
            </div>
          </div>
        </form>
      </div>

      {/* Details Drawer */}
      {detailsDrawerOpen && (
        <aside className="fixed inset-0 z-50 bg-black/40 flex justify-end lg:static lg:inset-auto lg:bg-transparent lg:w-72 lg:border-l lg:border-[#DDE3E7] lg:dark:border-[#34434B]" onClick={() => setDetailsDrawerOpen(false)}>
          <div
            className="w-full max-w-xs lg:max-w-none bg-white dark:bg-[#111B21] h-full p-4 space-y-4 overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#EFF3F1] dark:border-[#24332D]">
              <h3 className="text-sm font-semibold text-[#111B21] dark:text-[#E9EDEF]">Participantes e detalhes</h3>
              <button type="button" onClick={() => setDetailsDrawerOpen(false)} aria-label="Fechar detalhes">
                <X size={18} />
              </button>
            </div>

            {groupMeta && (
              <div className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#202C33] text-xs space-y-1">
                <p className="font-semibold text-[#111B21] dark:text-[#E9EDEF]">{groupMeta.name}</p>
                <p className="text-[#54656D] dark:text-[#AEBAC1]">{groupMeta.description}</p>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#54656D] dark:text-[#AEBAC1]">
                  Pessoas ({participantProfiles.length})
                </p>
                <button
                  type="button"
                  onClick={() => setParticipantsModalOpen(true)}
                  className="text-xs font-medium text-[#008069] dark:text-[#4DB69F]"
                >
                  + Convidar
                </button>
              </div>
              <div className="space-y-1.5">
                {participantProfiles.map((p) => (
                  <div key={p.uid} className="flex items-center gap-2 text-xs text-[#111B21] dark:text-[#E9EDEF]">
                    <span className="w-6 h-6 rounded-full bg-[#DCE8E2] dark:bg-[#193029] text-[#008069] dark:text-[#4DB69F] flex items-center justify-center font-semibold text-[11px] shrink-0">
                      {p.displayName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate">
                      {p.displayName}{p.uid === profile.uid ? ' (você)' : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#EFF3F1] dark:border-[#24332D]">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#54656D] dark:text-[#AEBAC1]">
                  Agentes na conversa ({activeAgentIds.length})
                </p>
                <button
                  type="button"
                  onClick={() => setParticipantsModalOpen(true)}
                  className="text-xs font-medium text-[#008069] dark:text-[#4DB69F]"
                >
                  Gerenciar
                </button>
              </div>
              {activeAgentIds.length === 0 ? (
                <p className="text-xs text-[#667781] dark:text-[#AEBAC1]">
                  Nenhum agente fixado. Use o seletor abaixo ou @Nome para chamar um especialista.
                </p>
              ) : (
                <div className="space-y-2">
                  {activeAgentIds.map((id) => {
                    const agent = findSpecialistAgent(id);
                    if (!agent) return null;
                    return (
                      <div key={id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 min-w-0 text-[#111B21] dark:text-[#E9EDEF]">
                          <AgentAvatar agentId={agent.id} size="xs" />
                          <span className="truncate">
                            <strong>{agent.name}</strong> · {agent.specialty}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAgentMode(agent.id);
                            setDetailsDrawerOpen(false);
                          }}
                          className="text-[11px] text-[#008069] dark:text-[#4DB69F] shrink-0 font-medium"
                        >
                          Selecionar
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {conversation.memorySummary?.mainGoal && (
              <div className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#202C33] text-xs space-y-2 border border-[#DDE3E7] dark:border-[#34434B]">
                <p className="font-semibold text-[#111B21] dark:text-[#E9EDEF]">Contexto e continuidade</p>
                <p className="text-[#54656D] dark:text-[#AEBAC1]">
                  <strong>Foco:</strong> {conversation.memorySummary.mainGoal}
                </p>
                {conversation.memorySummary.nextSteps?.length ? (
                  <div>
                    <p className="font-medium text-[#008069] dark:text-[#4DB69F]">Próximos passos:</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-[#54656D] dark:text-[#AEBAC1]">
                      {conversation.memorySummary.nextSteps.slice(-3).map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {conversation.memorySummary.openQuestions?.length ? (
                  <p className="text-[#54656D] dark:text-[#AEBAC1]">
                    <strong>Ponto em aberto:</strong> {conversation.memorySummary.openQuestions[0]}
                  </p>
                ) : null}
                {conversation.summonLog?.length ? (
                  <details className="pt-1 border-t border-black/5 dark:border-white/10">
                    <summary className="cursor-pointer font-medium text-[#54656D] dark:text-[#AEBAC1]">
                      Registro de encaminhamentos ({conversation.summonLog.length})
                    </summary>
                    <ul className="mt-1 space-y-1 text-[11px] text-[#667781] dark:text-[#8696A0]">
                      {conversation.summonLog.slice(-5).map((item, idx) => (
                        <li key={idx}>• {item}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            )}

            <div className="space-y-2 pt-3 border-t border-[#EFF3F1] dark:border-[#24332D]">
              <button
                type="button"
                disabled={savingMute}
                onClick={async () => {
                  setSavingMute(true);
                  try {
                    const nextMuted = !muted;
                    await setConversationMuted(conversation.id, profile.uid, nextMuted);
                    setMuted(nextMuted);
                    setNotice(
                      nextMuted
                        ? 'Conversa silenciada. Você ainda receberá alertas se for mencionado(a) com @.'
                        : 'Notificações desta conversa reativadas.',
                    );
                  } catch (error) {
                    setNotice(error instanceof Error ? error.message : 'Não foi possível alterar notificações.');
                  } finally {
                    setSavingMute(false);
                  }
                }}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium flex items-center gap-2 hover:bg-[#F5F6F6] dark:hover:bg-[#202C33] disabled:opacity-50"
              >
                {muted ? (
                  <BellRing size={15} className="text-[#008069] dark:text-[#4DB69F]" />
                ) : (
                  <BellOff size={15} className="text-[#54656D] dark:text-[#AEBAC1]" />
                )}
                <span>{muted ? 'Reativar notificações' : 'Silenciar conversa'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!conversation.participantUids.includes(profile.uid)) {
                    setNotice('Apenas participantes aprovados desta conversa podem exportar o histórico.');
                    return;
                  }
                  setDetailsDrawerOpen(false);
                  setPdfRangeMode('all');
                  setPdfStartIndex(1);
                  setPdfEndIndex(Math.max(1, messages.length));
                  setPdfModalOpen(true);
                }}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium flex items-center gap-2 hover:bg-[#F5F6F6] dark:hover:bg-[#202C33]"
              >
                <FileDown size={15} className="text-[#008069] dark:text-[#4DB69F]" />
                <span>Exportar conversa em PDF</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium flex items-center gap-2 hover:bg-[#F5F6F6] dark:hover:bg-[#202C33]"
              >
                <BookOpen size={15} className="text-[#008069] dark:text-[#4DB69F]" />
                <span>Abrir Biblioteca Confiável</span>
              </button>
              {conversation.groupId && (
                <button
                  type="button"
                  onClick={() => onNavigate('groups')}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium flex items-center gap-2 hover:bg-[#F5F6F6] dark:hover:bg-[#202C33]"
                >
                  <Users size={15} className="text-[#008069] dark:text-[#4DB69F]" />
                  <span>Ver página do grupo</span>
                </button>
              )}
              {otherProfile && (
                <button
                  type="button"
                  onClick={async () => {
                    await blockUser(profile.uid, otherProfile.uid, otherProfile.displayName);
                    setNotice('Usuário bloqueado.');
                    setDetailsDrawerOpen(false);
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium text-red-700 dark:text-red-300 flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <Ban size={15} />
                  <span>Bloquear participante</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDetailsDrawerOpen(false);
                  setReportModalOpen(true);
                }}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-xs font-medium text-red-700 dark:text-red-300 flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <Flag size={15} />
                <span>Denunciar conversa</span>
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Manage Participants & Agents Modal */}
      {participantsModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setParticipantsModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg bg-white dark:bg-[#202C33] rounded-t-2xl sm:rounded-2xl p-5 space-y-4 shadow-xl max-h-[88dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-semibold text-[#111B21] dark:text-[#E9EDEF]">
                  Pessoas e agentes nesta conversa
                </h3>
                <p className="text-xs text-[#667781] dark:text-[#AEBAC1]">
                  Convide responsáveis da comunidade ou inclua especialistas no mesmo histórico.
                </p>
              </div>
              <button type="button" onClick={() => setParticipantsModalOpen(false)} aria-label="Fechar">
                <X size={20} />
              </button>
            </div>

            <input
              value={participantSearch}
              onChange={(e) => setParticipantSearch(e.target.value)}
              placeholder="Filtrar pessoas ou especialistas..."
              className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#111B21] text-sm outline-none shrink-0"
            />

            <div className="flex-1 min-h-0 overflow-y-auto space-y-4">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#54656D] dark:text-[#AEBAC1]">
                  Convidar pessoa da comunidade
                </p>
                <div className="rounded-xl border border-[#DDE3E7] dark:border-[#34434B] divide-y divide-[#EFF3F1] dark:divide-[#2A3942]">
                  {invitableUsers.length === 0 ? (
                    <p className="p-3 text-xs text-[#667781] dark:text-[#AEBAC1]">
                      Todos os membros disponíveis já estão nesta conversa.
                    </p>
                  ) : (
                    invitableUsers.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => void handleInvitePerson(u)}
                        className="w-full min-h-[44px] px-3 py-2 text-left flex items-center justify-between hover:bg-[#F5F6F6] dark:hover:bg-[#2A3942]"
                      >
                        <span className="text-sm font-medium text-[#111B21] dark:text-[#E9EDEF] truncate">
                          {u.displayName}
                        </span>
                        <span className="text-xs font-semibold text-[#008069] dark:text-[#4DB69F] shrink-0">
                          + Adicionar
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#54656D] dark:text-[#AEBAC1]">
                  Agentes especialistas participantes
                </p>
                <div className="rounded-xl border border-[#DDE3E7] dark:border-[#34434B] divide-y divide-[#EFF3F1] dark:divide-[#2A3942]">
                  {SPECIALIST_AGENT_CATALOG.filter(
                    (a) =>
                      !participantSearch
                      || a.name.toLowerCase().includes(participantSearch.toLowerCase())
                      || a.specialty.toLowerCase().includes(participantSearch.toLowerCase()),
                  ).map((agent) => {
                    const active = activeAgentIds.includes(agent.id);
                    return (
                      <div key={agent.id} className="px-3 py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <AgentAvatar agentId={agent.id} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#111B21] dark:text-[#E9EDEF] truncate">
                              {agent.name} · {agent.specialty}
                            </p>
                            <p className="text-xs text-[#667781] dark:text-[#AEBAC1] truncate">
                              {agent.description}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleToggleAgentInRoom(agent.id)}
                          className={`min-h-[34px] px-3 rounded-lg text-xs font-medium shrink-0 inline-flex items-center gap-1 ${
                            active
                              ? 'bg-[#D9FDD3] dark:bg-[#164D3B] text-[#006B58] dark:text-[#D9FDD3]'
                              : 'bg-[#F0F2F5] dark:bg-[#2A3942] text-[#111B21] dark:text-[#E9EDEF]'
                          }`}
                        >
                          {active ? (
                            <>
                              <Check size={14} /> Na sala
                            </>
                          ) : (
                            '+ Incluir'
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Report Conversation Modal */}
      {reportModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setReportModalOpen(false)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (reportText.trim().length < 3) return;
              await createReport({
                reporterUid: profile.uid,
                targetType: 'message',
                targetId: conversation.id,
                reason: reportText,
              });
              setReportModalOpen(false);
              setReportText('');
              setNotice('Denúncia enviada para análise da moderação.');
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#202C33] rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-semibold text-[#111B21] dark:text-[#E9EDEF]">Denunciar conversa</h3>
            <textarea
              required
              rows={3}
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              placeholder="Descreva o motivo para a moderação humana..."
              className="w-full p-3 rounded-xl bg-[#F0F2F5] dark:bg-[#111B21] text-sm outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-sm"
              >
                Cancelar
              </button>
              <button type="submit" className="min-h-[40px] px-4 rounded-xl bg-red-600 text-white text-sm font-medium">
                Enviar denúncia
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Consultation Prep Modal */}
      {prepOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" onClick={() => setPrepOpen(false)}>
          <form
            onSubmit={(e) => void handlePrepConsultation(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#202C33] rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-semibold text-[#111B21] dark:text-[#E9EDEF]">Organizar dúvidas para consulta</h3>
            <select
              value={prepSpecialty}
              onChange={(e) => setPrepSpecialty(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#2A3942] text-sm"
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
              placeholder="Descreva situações do dia a dia sem dados identificáveis..."
              className="w-full p-3 rounded-xl bg-[#F0F2F5] dark:bg-[#2A3942] text-sm outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPrepOpen(false)} className="min-h-[40px] px-4 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-sm">
                Cancelar
              </button>
              <button type="submit" className="min-h-[40px] px-4 rounded-xl bg-[#00A884] text-white text-sm font-medium">
                Gerar roteiro
              </button>
            </div>
          </form>
        </div>
      )}
      {/* PDF Export Modal */}
      {pdfModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setPdfModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Exportar conversa em PDF"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#202C33] rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#111B21] dark:text-[#E9EDEF]">Exportar conversa em PDF</h3>
              <button type="button" onClick={() => setPdfModalOpen(false)} aria-label="Fechar">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[#667781] dark:text-[#AEBAC1]">
              Gera documento paginado com cabeçalho, rodapé, participantes, identificação dos agentes, imagens anexas, indicação de áudios e referências.
            </p>
            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="unified-pdf-range"
                  checked={pdfRangeMode === 'all'}
                  onChange={() => setPdfRangeMode('all')}
                />
                <span>Conversa inteira ({messages.length} mensagens)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="unified-pdf-range"
                  checked={pdfRangeMode === 'range'}
                  onChange={() => setPdfRangeMode('range')}
                />
                <span>Intervalo de mensagens</span>
              </label>
            </div>
            {pdfRangeMode === 'range' && (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="block text-[#667781] dark:text-[#AEBAC1]">Da mensagem nº</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, messages.length)}
                    value={pdfStartIndex}
                    onChange={(e) => setPdfStartIndex(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#2A3942]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[#667781] dark:text-[#AEBAC1]">Até a mensagem nº</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, messages.length)}
                    value={pdfEndIndex}
                    onChange={(e) => setPdfEndIndex(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] dark:bg-[#2A3942]"
                  />
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DDE3E7] dark:border-[#34434B] text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={exportingPdf || messages.length === 0}
                onClick={async () => {
                  if (!conversation.participantUids.includes(profile.uid)) {
                    setNotice('Apenas participantes desta conversa podem exportar o histórico.');
                    setPdfModalOpen(false);
                    return;
                  }
                  setExportingPdf(true);
                  try {
                    const startIdx = pdfRangeMode === 'range' ? Math.max(0, pdfStartIndex - 1) : 0;
                    const endIdx = pdfRangeMode === 'range' ? Math.min(messages.length - 1, Math.max(startIdx, pdfEndIndex - 1)) : messages.length - 1;
                    const participants = [
                      ...participantProfiles.map((p) => p.displayName),
                      ...activeAgentIds.map((id) => {
                        const ag = findSpecialistAgent(id);
                        return ag ? `${ag.name} (${ag.specialty})` : id;
                      }),
                    ];
                    const pdfMessages: PdfConversationMessage[] = await Promise.all(
                      messages.map(async (m, idx) => {
                        const isSelected = idx >= startIdx && idx <= endIdx;
                        const isAgentMsg = Boolean(m.agentId);
                        const ag = m.agentId ? findSpecialistAgent(m.agentId) : undefined;
                        const imageDataUrl =
                          isSelected && m.attachmentUrl && isImageAttachment(m.attachmentUrl, m.attachmentName)
                            ? await loadImageAsDataUrl(m.attachmentUrl, authFetch)
                            : null;
                        const citations = (m.citationIds ?? [])
                          .map((cid) => INITIAL_EDITORIAL_CATALOG.find((c) => c.id === cid)?.title || cid)
                          .filter(Boolean);
                        return {
                          id: m.id,
                          senderName: isAgentMsg ? ag?.name || 'Agente' : m.senderName,
                          isAgent: isAgentMsg,
                          agentLabel: isAgentMsg && ag ? `${ag.name} · ${ag.specialty}` : undefined,
                          timestampLabel: timeLabel(m.createdAt),
                          body: m.body,
                          replyToPreview: m.replyToPreview,
                          citations: citations.length > 0 ? citations : undefined,
                          attachmentUrl: m.attachmentUrl,
                          attachmentName: m.attachmentName,
                          imageDataUrl,
                        };
                      }),
                    );
                    exportConversationToPdf({
                      conversationTitle: conversation.title,
                      participants,
                      messages: pdfMessages,
                      range: pdfRangeMode === 'range' ? { startIndex: startIdx, endIndex: endIdx } : undefined,
                    });
                    setPdfModalOpen(false);
                    setNotice('PDF da conversa gerado e baixado.');
                  } finally {
                    setExportingPdf(false);
                  }
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#00A884] text-white text-sm font-medium disabled:opacity-50"
              >
                {exportingPdf ? 'Gerando PDF...' : 'Baixar PDF'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
