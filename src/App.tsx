import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  Compass,
  Menu,
  MessageSquare,
  Moon,
  Shield,
  Sparkles,
  Stethoscope,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { AIAssistantView } from './components/AIAssistantView';
import { AdminPanelView } from './components/AdminPanelView';
import { AuthScreen } from './components/AuthScreen';
import { CommunityFeed } from './components/CommunityFeed';
import { EventsView } from './components/EventsView';
import { KnowledgeLibrary } from './components/KnowledgeLibrary';
import { OnboardingBanner } from './components/OnboardingBanner';
import { ProfessionalsDirectory } from './components/ProfessionalsDirectory';
import { ProfileAndLgpdView } from './components/ProfileAndLgpdView';
import { RealtimeChat } from './components/RealtimeChat';
import { SupportGroups } from './components/SupportGroups';
import { useRealtimeSocket } from './hooks/useRealtimeSocket';
import {
  auth,
  db,
  handleFirestoreError,
  logOut,
  OperationType,
  testFirestoreConnection,
} from './lib/firebase';
import {
  bootstrapUserAccount,
  getUserLikedPostIds,
  listPublicProfiles,
  markNotificationRead,
  seedInitialPlatformExamples,
} from './services/firestoreService';
import type {
  ActiveTab,
  CommunityEvent,
  CommunityPost,
  Conversation,
  EducationalContent,
  NotificationItem,
  PrivateProfile,
  ProfessionalProfile,
  PublicProfile,
  SupportGroup,
  UserRole,
} from './types/domain';

const TAB_TITLES: Record<ActiveTab, string> = {
  community: 'Comunidade',
  chat: 'Mensagens em tempo real',
  groups: 'Grupos de apoio',
  library: 'Biblioteca confiável',
  professionals: 'Diretório de profissionais',
  events: 'Eventos e encontros',
  assistant: 'Assistente IA Nemotron',
  profile: 'Perfil e LGPD',
  admin: 'Administração',
};

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('rede-tea-theme') === 'dark';
  });

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [privateProfile, setPrivateProfile] = useState<PrivateProfile | null>(null);
  const [role, setRole] = useState<UserRole>('caregiver');
  const [bootstrapping, setBootstrapping] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('community');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);

  // Domain live collections
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [savedPostIds, setSavedPostIds] = useState<Set<string>>(new Set());
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [groups, setGroups] = useState<SupportGroup[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [directoryUsers, setDirectoryUsers] = useState<PublicProfile[]>([]);
  const [directoryUsersError, setDirectoryUsersError] = useState<string | null>(null);
  const [blockedUids, setBlockedUids] = useState<Set<string>>(new Set());
  const [contents, setContents] = useState<EducationalContent[]>([]);
  const [favoriteLibIds, setFavoriteLibIds] = useState<Set<string>>(new Set());
  const [professionals, setProfessionals] = useState<ProfessionalProfile[]>([]);
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('rede-tea-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setPublicProfile(null);
        setPrivateProfile(null);
        setRole('caregiver');
      }
    });
    return unsub;
  }, []);

  const isVerifiedUser = Boolean(firebaseUser && firebaseUser.emailVerified);

  // Bootstrap user records when authenticated + verified
  useEffect(() => {
    if (!authReady || !firebaseUser || !isVerifiedUser) return;
    let cancelled = false;
    setBootstrapping(true);
    (async () => {
      try {
        const res = await bootstrapUserAccount({
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName: firebaseUser.displayName || 'Responsável',
          avatarUrl: firebaseUser.photoURL || undefined,
        });
        if (cancelled) return;
        setPublicProfile(res.publicProfile);
        setPrivateProfile(res.privateProfile);
        setRole(res.role);
        const usersList = await listPublicProfiles();
        if (!cancelled) {
          setDirectoryUsers(usersList);
          setDirectoryUsersError(null);
        }
      } catch (error) {
        console.error('Falha ao carregar diretório de membros:', error);
        if (!cancelled) {
          setDirectoryUsersError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (!cancelled) setBootstrapping(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, isVerifiedUser]);

  // Real-time Firestore listeners (strictly gated on authReady && isVerifiedUser && publicProfile)
  useEffect(() => {
    if (!authReady || !isVerifiedUser || !firebaseUser || !publicProfile) return;
    const uid = firebaseUser.uid;

    const toEpochMs = (ts: unknown): number => {
      if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
        return (ts as { toMillis: () => number }).toMillis();
      }
      return 0;
    };

    const unsubPosts = onSnapshot(
      query(
        collection(db, 'posts'),
        where('moderationStatus', 'in', ['published', 'flagged']),
        limit(40),
      ),
      (snap) => {
        const nextPosts = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CommunityPost, 'id'>),
          }))
          .filter((post) => !post.isDemo)
          .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));
        setPosts(nextPosts);
        setPostsLoading(false);
        getUserLikedPostIds(
          nextPosts.map((p) => p.id),
          uid,
        )
          .then(setLikedPostIds)
          .catch(() => undefined);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'posts'),
    );

    const unsubSaved = onSnapshot(
      query(collection(db, 'saved_posts'), where('uid', '==', uid), limit(50)),
      (snap) => {
        setSavedPostIds(new Set(snap.docs.map((d) => String(d.data().postId))));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'saved_posts'),
    );

    const unsubGroups = onSnapshot(
      query(
        collection(db, 'groups'),
        where('visibility', 'in', ['public', 'private', 'closed']),
        limit(40),
      ),
      (snap) => {
        setGroups(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportGroup, 'id'>) })).filter((group) => !group.isDemo),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'groups'),
    );

    const unsubConvs = onSnapshot(
      query(
        collection(db, 'conversations'),
        where('participantUids', 'array-contains', uid),
        limit(30),
      ),
      (snap) => {
        setConversations(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }))
            .sort((a, b) => toEpochMs(b.lastMessageAt) - toEpochMs(a.lastMessageAt)),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations'),
    );

    const unsubBlocked = onSnapshot(
      query(collection(db, 'blocked_users'), where('blockerUid', '==', uid), limit(50)),
      (snap) => {
        setBlockedUids(new Set(snap.docs.map((d) => String(d.data().blockedUid))));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'blocked_users'),
    );

    const unsubLibrary = onSnapshot(
      query(
        collection(db, 'educational_contents'),
        where('contentType', 'in', ['article', 'guide', 'material', 'video', 'document', 'faq']),
        limit(40),
      ),
      (snap) => {
        setContents(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EducationalContent, 'id'>) })).filter((item) => !item.isDemo),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'educational_contents'),
    );

    const unsubFavLib = onSnapshot(
      query(collection(db, 'library_favorites'), where('uid', '==', uid), limit(50)),
      (snap) => {
        setFavoriteLibIds(new Set(snap.docs.map((d) => String(d.data().contentId))));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'library_favorites'),
    );

    const unsubProfs = onSnapshot(
      query(
        collection(db, 'professionals'),
        where('verificationStatus', 'in', ['pending', 'verified', 'rejected']),
        limit(40),
      ),
      (snap) => {
        setProfessionals(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProfessionalProfile, 'id'>) })).filter((professional) => !professional.isDemo),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'professionals'),
    );

    const unsubEvents = onSnapshot(
      query(collection(db, 'events'), where('mode', 'in', ['online', 'presencial']), limit(30)),
      (snap) => {
        setEvents(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommunityEvent, 'id'>) })).filter((event) => !event.isDemo),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'events'),
    );

    const unsubNotifs = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('recipientUid', '==', uid),
        limit(25),
      ),
      (snap) => {
        setNotifications(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
            .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt)),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
    );

    return () => {
      unsubPosts();
      unsubSaved();
      unsubGroups();
      unsubConvs();
      unsubBlocked();
      unsubLibrary();
      unsubFavLib();
      unsubProfs();
      unsubEvents();
      unsubNotifs();
    };
  }, [authReady, isVerifiedUser, firebaseUser, publicProfile?.uid]);

  const socket = useRealtimeSocket({
    enabled: Boolean(isVerifiedUser && publicProfile),
    displayName: publicProfile?.displayName || 'Responsável',
    presenceVisible: publicProfile?.presenceVisible ?? true,
    activeConversationId,
  });

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const isModOrAdmin = role === 'superadmin' || role === 'admin' || role === 'moderator';

  if (!authReady || (firebaseUser && isVerifiedUser && bootstrapping && !publicProfile)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8F7] dark:bg-[#0D1311]">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 rounded-full border-2 border-[#1E6B5C] border-t-transparent animate-spin mx-auto" />
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">Carregando Rede de Apoio TEA...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthScreen />;
  }

  if (!firebaseUser.emailVerified) {
    return (
      <AuthScreen
        needsEmailVerification
        pendingEmail={firebaseUser.email}
        onRefreshVerification={async () => {
          await firebaseUser.reload();
          window.location.reload();
        }}
        onSignOutPending={() => logOut()}
      />
    );
  }

  if (!publicProfile || !privateProfile) {
    return null;
  }

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'community', label: 'Comunidade', icon: <Compass className="w-4 h-4" /> },
    { id: 'chat', label: 'Mensagens', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'groups', label: 'Grupos de apoio', icon: <Users className="w-4 h-4" /> },
    { id: 'library', label: 'Biblioteca', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'professionals', label: 'Profissionais', icon: <Stethoscope className="w-4 h-4" /> },
    { id: 'events', label: 'Eventos', icon: <Calendar className="w-4 h-4" /> },
    { id: 'assistant', label: 'Assistente IA', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'profile', label: 'Perfil e LGPD', icon: <User className="w-4 h-4" /> },
    ...(isModOrAdmin
      ? [{ id: 'admin' as ActiveTab, label: 'Administração', icon: <Shield className="w-4 h-4" /> }]
      : []),
  ];

  const handleOpenGroupChat = (conversationId: string) => {
    setActiveConversationId(conversationId);
    setActiveTab('chat');
  };

  return (
    <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#0D1311] text-[#14201C] dark:text-[#EDF2EF] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white dark:bg-[#141D1A] border-r border-[#DDE5E1] dark:border-[#24332D] z-30">
        <div className="h-16 px-6 flex items-center border-b border-[#DDE5E1] dark:border-[#24332D]">
          <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap">
            Rede de Apoio TEA
          </span>
        </div>

        <nav aria-label="Navegação principal" className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1E6B5C] text-white'
                    : 'text-[#4A5A54] dark:text-[#A3B5AE] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] hover:text-[#14201C] dark:hover:text-[#EDF2EF]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#DDE5E1] dark:border-[#24332D]">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="w-full flex items-center gap-3 text-left p-2 rounded-xl hover:bg-[#EFF3F1] dark:hover:bg-[#192420] transition-colors"
          >
            <img
              src={publicProfile.avatarUrl || '/src/assets/images/avatar_community_host_1796960603004.jpg'}
              alt={publicProfile.displayName}
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.src = '/src/assets/images/avatar_community_host_1796960603004.jpg';
              }}
              className="w-9 h-9 rounded-full object-cover shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">{publicProfile.displayName}</p>
              <p className="text-[11px] text-[#6B7B74] dark:text-[#84968F] truncate">
                {publicProfile.presenceVisible ? 'Presença visível' : 'Modo discreto'}
              </p>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Viewport */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pb-20 lg:pb-8">
        {/* Top Bar (3-zone contract) */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-white/90 dark:bg-[#141D1A]/90 backdrop-blur-md border-b border-[#DDE5E1] dark:border-[#24332D] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden font-display text-base font-bold whitespace-nowrap">
              Rede TEA
            </span>
            <h1 className="text-sm sm:text-base font-semibold truncate text-[#14201C] dark:text-[#EDF2EF]">
              {TAB_TITLES[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Ativar modo claro' : 'Ativar modo escuro'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setNotifDrawerOpen((v) => !v)}
              aria-label="Notificações"
              className="min-h-[40px] px-3 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] inline-flex items-center gap-1.5 text-xs font-medium tabular-nums"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && <span>{unreadNotifCount}</span>}
            </button>
          </div>
        </header>

        {/* Notifications Panel */}
        {notifDrawerOpen && (
          <div className="fixed right-4 top-16 z-40 w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-4 shadow-lg space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Notificações</h2>
              <button
                type="button"
                onClick={() => setNotifDrawerOpen(false)}
                className="text-xs text-[#6B7B74]"
              >
                Fechar
              </button>
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-[#6B7B74]">Nenhuma notificação recente.</p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => markNotificationRead(n.id)}
                    className="w-full text-left py-2.5 text-xs space-y-0.5"
                  >
                    <p className={n.read ? 'font-medium text-[#6B7B74]' : 'font-semibold'}>
                      {n.title}
                    </p>
                    <p className="text-[#4A5A54] dark:text-[#A3B5AE]">{n.body}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Workspace Content */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {activeTab === 'community' && (
            <>
              <OnboardingBanner
                profile={publicProfile}
                onNavigate={setActiveTab}
                onProfileUpdated={setPublicProfile}
              />
              <CommunityFeed
                profile={publicProfile}
                posts={posts}
                savedPostIds={savedPostIds}
                likedPostIds={likedPostIds}
                loading={postsLoading}
              />
            </>
          )}

          {activeTab === 'chat' && (
            <RealtimeChat
              profile={publicProfile}
              onNavigate={setActiveTab}
              conversations={conversations}
              directoryUsers={directoryUsers}
              directoryUsersError={directoryUsersError}
              blockedUids={blockedUids}
              onlineUids={socket.onlineUids}
              wsConnected={socket.connected}
              typingByRoom={socket.typingByRoom}
              activeConversationId={activeConversationId}
              onSelectConversation={setActiveConversationId}
              onEmitTyping={socket.emitTyping}
              onEmitMessage={socket.emitMessage}
            />
          )}

          {activeTab === 'groups' && (
            <SupportGroups
              profile={publicProfile}
              groups={groups}
              onOpenGroupChat={handleOpenGroupChat}
            />
          )}

          {activeTab === 'library' && (
            <KnowledgeLibrary
              profile={publicProfile}
              contents={contents}
              favoriteIds={favoriteLibIds}
            />
          )}

          {activeTab === 'professionals' && (
            <ProfessionalsDirectory profile={publicProfile} professionals={professionals} />
          )}

          {activeTab === 'events' && <EventsView profile={publicProfile} events={events} />}

          {activeTab === 'assistant' && (
            <AIAssistantView profile={publicProfile} onNavigate={setActiveTab} />
          )}

          {activeTab === 'profile' && (
            <ProfileAndLgpdView
              publicProfile={publicProfile}
              privateProfile={privateProfile}
              role={role}
              onPublicUpdated={setPublicProfile}
              onPrivateUpdated={setPrivateProfile}
            />
          )}

          {activeTab === 'admin' && (
            <AdminPanelView
              currentUid={publicProfile.uid}
              role={role}
              posts={posts}
              groups={groups}
              professionals={professionals}
              contents={contents}
              events={events}
              users={directoryUsers}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Thumb Bar (<= 15% combined sticky height) */}
      <nav
        aria-label="Navegação rápida"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 dark:bg-[#141D1A]/95 backdrop-blur-md border-t border-[#DDE5E1] dark:border-[#24332D] grid grid-cols-5 items-center"
      >
        {[
          { id: 'community' as ActiveTab, label: 'Feed', icon: <Compass className="w-5 h-5" /> },
          { id: 'chat' as ActiveTab, label: 'Chat', icon: <MessageSquare className="w-5 h-5" /> },
          { id: 'groups' as ActiveTab, label: 'Grupos', icon: <Users className="w-5 h-5" /> },
          { id: 'assistant' as ActiveTab, label: 'IA', icon: <Sparkles className="w-5 h-5" /> },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveTab(item.id);
              setMobileMenuOpen(false);
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeTab === item.id
                ? 'text-[#1E6B5C] dark:text-[#4DB69F]'
                : 'text-[#6B7B74] dark:text-[#84968F]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[#6B7B74] dark:text-[#84968F]"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          <span>Mais</span>
        </button>
      </nav>

      {/* Mobile Secondary Sheet */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-xs flex items-end">
          <div className="w-full bg-white dark:bg-[#141D1A] rounded-t-3xl p-5 pb-20 space-y-2 border-t border-[#DDE5E1] dark:border-[#24332D]">
            <div className="flex items-center justify-between pb-2">
              <span className="text-sm font-semibold">Outros módulos</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-2">
                <X className="w-5 h-5" />
              </button>
            </div>
            {navItems
              .filter((n) => !['community', 'chat', 'groups', 'assistant'].includes(n.id))
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-h-[48px] px-4 rounded-xl flex items-center gap-3 text-sm font-medium hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
