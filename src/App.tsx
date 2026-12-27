import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  Compass,
  LogOut,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Shield,
  Stethoscope,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { getPublishedEditorialCatalog } from '../shared/editorialCatalog';
import { AdminPanelView } from './components/AdminPanelView';
import { AuthScreen } from './components/AuthScreen';
import { CommunityFeed } from './components/CommunityFeed';
import { EventsView } from './components/EventsView';
import { KnowledgeLibrary } from './components/KnowledgeLibrary';
import { OnboardingBanner } from './components/OnboardingBanner';
import {
  OfflineIndicator,
  PWAInstallBanner,
  PWAInstallButton,
} from './components/PWAInstallNotice';
import { ProfessionalsDirectory } from './components/ProfessionalsDirectory';
import { ProfileAndLgpdView } from './components/ProfileAndLgpdView';
import { ChatWorkspace } from './components/ChatWorkspace';
import { SupportGroups } from './components/SupportGroups';
import { useRealtimeSync } from './hooks/useRealtimeSync';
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
  createDailyEditorialDigestNotification,
  ensureGeneralCommunityGroup,
  getUserLikedPostIds,
  listPublicProfiles,
  markAllNotificationsRead,
  markConversationNotificationsRead,
  markNotificationRead,
  syncModeratorReportNotifications,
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
import { showDeviceNotification } from './utils/mobileNotifications';

const TAB_TITLES: Record<ActiveTab, string> = {
  community: 'Comunidade',
  chat: 'Mensagens',
  groups: 'Grupos de apoio',
  library: 'Biblioteca confiável',
  professionals: 'Diretório de profissionais',
  events: 'Eventos e encontros',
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

  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [chatThreadOpen, setChatThreadOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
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
  const [selectedLibraryContentId, setSelectedLibraryContentId] = useState<string | null>(null);
  const [favoriteLibIds, setFavoriteLibIds] = useState<Set<string>>(new Set());
  const [professionals, setProfessionals] = useState<ProfessionalProfile[]>([]);
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const notifInitRef = useRef(false);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const lastDigestKeyRef = useRef<string | null>(null);
  const prevAuthUidRef = useRef<string | null>(null);
  const routeNotificationRef = useRef<(n: NotificationItem) => void>(() => undefined);

  const resetUserSessionState = () => {
    setPublicProfile(null);
    setPrivateProfile(null);
    setRole('caregiver');
    setPosts([]);
    setPostsLoading(true);
    setSavedPostIds(new Set());
    setLikedPostIds(new Set());
    setGroups([]);
    setConversations([]);
    setActiveConversationId(null);
    setChatThreadOpen(false);
    setDirectoryUsers([]);
    setDirectoryUsersError(null);
    setBlockedUids(new Set());
    setContents([]);
    setSelectedLibraryContentId(null);
    setFavoriteLibIds(new Set());
    setProfessionals([]);
    setEvents([]);
    setNotifications([]);
    setNotifDrawerOpen(false);
    setMoreMenuOpen(false);
    setActiveTab('chat');
    notifInitRef.current = false;
    seenNotifIdsRef.current.clear();
    lastDigestKeyRef.current = null;
  };

  const handleSignOut = async () => {
    resetUserSessionState();
    await logOut();
  };

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('rede-tea-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (user) => {
      const nextUid = user?.uid ?? null;
      const prevUid = prevAuthUidRef.current;
      if (nextUid !== prevUid) {
        prevAuthUidRef.current = nextUid;
        if (prevUid !== null) {
          resetUserSessionState();
        }
      }
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Deep-link handling when tapping a mobile/SW notification (open window or fresh launch)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paramConvId = params.get('conversationId');
    const paramContentId = params.get('contentId');
    const paramTab = params.get('tab') as ActiveTab | null;
    if (paramConvId || paramContentId || paramTab) {
      if (paramConvId) {
        setActiveConversationId(paramConvId);
        setActiveTab('chat');
        setChatThreadOpen(true);
      } else if (paramContentId) {
        setSelectedLibraryContentId(paramContentId);
        setActiveTab('library');
      } else if (paramTab && paramTab in TAB_TITLES) {
        setActiveTab(paramTab);
      }
      params.delete('conversationId');
      params.delete('contentId');
      params.delete('tab');
      const nextSearch = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`);
    }

    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string; data?: Partial<NotificationItem> & { notificationId?: string } } | null;
      if (!payload || payload.type !== 'NOTIFICATION_CLICK' || !payload.data) return;
      const data = payload.data;
      if (data.notificationId) {
        void markNotificationRead(data.notificationId);
      }
      routeNotificationRef.current(data as NotificationItem);
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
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

        const leftGeneral =
          typeof window !== 'undefined'
          && localStorage.getItem(`rede-tea-left-general-${firebaseUser.uid}`) === '1';
        if (!leftGeneral) {
          void ensureGeneralCommunityGroup({
            uid: firebaseUser.uid,
            displayName: res.publicProfile.displayName,
          });
        }
        if (res.role === 'superadmin' || res.role === 'admin' || res.role === 'moderator') {
          void syncModeratorReportNotifications(firebaseUser.uid);
        }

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

  // Real-time Firestore listeners (strictly gated on authReady && isVerifiedUser && matching publicProfile.uid)
  useEffect(() => {
    if (!authReady || !isVerifiedUser || !firebaseUser || !publicProfile || publicProfile.uid !== firebaseUser.uid) return;
    const uid = firebaseUser.uid;
    // Reset the first-snapshot baseline and user-scoped lists whenever the authenticated account changes.
    notifInitRef.current = false;
    seenNotifIdsRef.current.clear();
    setNotifications([]);
    setConversations([]);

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
        limit(100),
      ),
      (snap) => {
        const scoped = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }))
          .filter((c) => Array.isArray(c.participantUids) && c.participantUids.includes(uid))
          .sort((a, b) => toEpochMs(b.lastMessageAt) - toEpochMs(a.lastMessageAt));
        setConversations(scoped);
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
        limit(100),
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
        orderBy('createdAt', 'desc'),
        limit(50),
      ),
      (snap) => {
        const nextList = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
          .filter((n) => n.recipientUid === uid)
          .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));

        if (!notifInitRef.current) {
          notifInitRef.current = true;
          seenNotifIdsRef.current = new Set(nextList.map((n) => n.id));
        } else {
          for (const item of nextList) {
            if (!seenNotifIdsRef.current.has(item.id)) {
              seenNotifIdsRef.current.add(item.id);
              if (!item.read) {
                void showDeviceNotification({
                  title: item.title,
                  body: item.body,
                  tag: item.id,
                  data: {
                    notificationId: item.id,
                    conversationId: item.conversationId,
                    postId: item.postId,
                    contentId: item.contentId,
                    groupId: item.groupId,
                    eventId: item.eventId,
                    targetTab: item.targetTab,
                  },
                  onDesktopClick: () => {
                    void markNotificationRead(item.id);
                    routeNotificationRef.current(item);
                  },
                });
              }
            }
          }
        }

        setNotifications(nextList);
      },
      (err) => {
        console.error('Falha ao acompanhar notificações em tempo real:', err);
        setNotifications([]);
      },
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
  }, [authReady, isVerifiedUser, firebaseUser, publicProfile]);

  const realtimeSync = useRealtimeSync(Boolean(isVerifiedUser && publicProfile));

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const unreadByConversation = useMemo(() => {
    const map: Record<string, number> = {};
    for (const n of notifications) {
      if (!n.read && n.conversationId) {
        map[n.conversationId] = (map[n.conversationId] ?? 0) + 1;
      }
    }
    return map;
  }, [notifications]);

  const unreadMessagesCount = useMemo(
    () => Object.values(unreadByConversation).reduce((acc, count) => acc + count, 0),
    [unreadByConversation],
  );

  useEffect(() => {
    if (activeTab === 'chat' && activeConversationId) {
      void markConversationNotificationsRead(notifications, activeConversationId);
    }
  }, [activeTab, activeConversationId, notifications]);

  useEffect(() => {
    if (!authReady || !isVerifiedUser || !firebaseUser || !publicProfile || !privateProfile) return;
    if (privateProfile.notifyEditorial === false) return;
    const brasiliaDateKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
    }).format(new Date());
    const memoKey = `${firebaseUser.uid}_${brasiliaDateKey}`;
    if (lastDigestKeyRef.current === memoKey) return;
    lastDigestKeyRef.current = memoKey;

    const publishedToday = getPublishedEditorialCatalog(new Date()).filter(
      (item) => item.publishedAt === brasiliaDateKey,
    );
    const fallbackRecent = publishedToday.length > 0
      ? publishedToday
      : getPublishedEditorialCatalog(new Date()).slice(-3);

    void createDailyEditorialDigestNotification({
      uid: firebaseUser.uid,
      dateKey: brasiliaDateKey,
      publishedItems: fallbackRecent,
      notifyEditorial: privateProfile.notifyEditorial,
    });
  }, [authReady, isVerifiedUser, firebaseUser, publicProfile, privateProfile]);

  if (!authReady || (firebaseUser && isVerifiedUser && bootstrapping && !publicProfile)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8F7] dark:bg-[#0D1311]">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 rounded-full border-2 border-[#1E6B5C] border-t-transparent animate-spin mx-auto" />
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">Carregando Stella...</p>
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

  if (!publicProfile || !privateProfile || publicProfile.uid !== firebaseUser.uid) {
    return null;
  }

  const isModOrAdmin = role === 'superadmin' || role === 'admin' || role === 'moderator';

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'chat', label: 'Mensagens', icon: <MessageSquare className="w-5 h-5" /> },
    { id: 'community', label: 'Comunidade', icon: <Compass className="w-5 h-5" /> },
    { id: 'groups', label: 'Grupos', icon: <Users className="w-5 h-5" /> },
    { id: 'library', label: 'Biblioteca', icon: <BookOpen className="w-5 h-5" /> },
    { id: 'professionals', label: 'Profissionais', icon: <Stethoscope className="w-5 h-5" /> },
    { id: 'events', label: 'Eventos', icon: <Calendar className="w-5 h-5" /> },
    { id: 'profile', label: 'Perfil e LGPD', icon: <User className="w-5 h-5" /> },
    ...(isModOrAdmin
      ? [{ id: 'admin' as ActiveTab, label: 'Administração', icon: <Shield className="w-5 h-5" /> }]
      : []),
  ];

  const handleSelectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    if (tab !== 'chat') {
      setChatThreadOpen(false);
    }
    setMoreMenuOpen(false);
    setNotifDrawerOpen(false);
  };

  const handleOpenGroupChat = (conversationId: string) => {
    setActiveConversationId(conversationId);
    setActiveTab('chat');
    setChatThreadOpen(true);
    setMoreMenuOpen(false);
    setNotifDrawerOpen(false);
  };

  const handleOpenContentItem = (contentId: string) => {
    setSelectedLibraryContentId(contentId);
    setActiveTab('library');
    setChatThreadOpen(false);
    setMoreMenuOpen(false);
    setNotifDrawerOpen(false);
  };

  routeNotificationRef.current = (n: NotificationItem) => {
    if (n.conversationId) handleOpenGroupChat(n.conversationId);
    else if (n.postId) handleSelectTab('community');
    else if (n.contentId) handleOpenContentItem(n.contentId);
    else if (n.groupId) handleSelectTab('groups');
    else if (n.eventId) handleSelectTab('events');
    else if (n.targetTab) handleSelectTab(n.targetTab);
    else setNotifDrawerOpen(false);
  };

  const hideMobileChrome = activeTab === 'chat' && chatThreadOpen;

  return (
    <div className="h-[100dvh] overflow-hidden bg-[#F6F8F7] dark:bg-[#0D1311] text-[#14201C] dark:text-[#EDF2EF] flex flex-col lg:flex-row">
      {/* Desktop WhatsApp-style Left Navigation Rail */}
      <aside
        aria-label="Navegação principal desktop"
        className="hidden lg:flex w-[76px] xl:w-[224px] shrink-0 flex-col justify-between bg-[#F0F2F5] dark:bg-[#111B21] border-r border-[#DDE5E1] dark:border-[#24332D] py-3 px-2.5 select-none"
      >
        <div className="space-y-4 min-w-0">
          <div className="flex items-center gap-2.5 px-2 py-1">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#008069] text-white font-display font-bold text-xs shrink-0">
              ST
            </span>
            <div className="hidden xl:block min-w-0">
              <p className="text-sm font-semibold truncate text-[#111B21] dark:text-[#E9EDEF]">
                Stella
              </p>
              <p className="text-[11px] text-[#667781] dark:text-[#8696A0] truncate">
                Acolhimento e orientação
              </p>
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const selected = activeTab === item.id;
              const navBadge = item.id === 'chat' ? unreadMessagesCount : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  aria-current={selected ? 'page' : undefined}
                  title={item.label}
                  className={`w-full min-h-[44px] px-2.5 xl:px-3 rounded-xl flex items-center justify-center xl:justify-between gap-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-[#D9FDD3] dark:bg-[#005C4B] text-[#0B251F] dark:text-[#E9EDEF] font-semibold'
                      : 'text-[#54656F] dark:text-[#AEBAC1] hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <span className="inline-flex items-center gap-3 min-w-0">
                    <span className="shrink-0">{item.icon}</span>
                    <span className="hidden xl:inline truncate">{item.label}</span>
                  </span>
                  {navBadge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#008069] text-white text-[10px] font-semibold tabular-nums">
                      {navBadge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-1.5 pt-3 border-t border-[#DDE5E1] dark:border-[#24332D]">
          <button
            type="button"
            onClick={() => setNotifDrawerOpen((v) => !v)}
            aria-label="Notificações"
            title="Notificações"
            className="w-full min-h-[44px] px-2.5 xl:px-3 rounded-xl flex items-center justify-center xl:justify-between gap-2 text-xs font-medium text-[#54656F] dark:text-[#AEBAC1] hover:bg-black/5 dark:hover:bg-white/5 whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-3">
              <Bell className="w-5 h-5 shrink-0" />
              <span className="hidden xl:inline">Notificações</span>
            </span>
            {unreadNotifCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#008069] text-white text-[10px] font-semibold tabular-nums">
                {unreadNotifCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'Ativar modo claro' : 'Ativar modo escuro'}
            title={darkMode ? 'Modo claro' : 'Modo escuro'}
            className="w-full min-h-[44px] px-2.5 xl:px-3 rounded-xl flex items-center justify-center xl:justify-start gap-3 text-xs font-medium text-[#54656F] dark:text-[#AEBAC1] hover:bg-black/5 dark:hover:bg-white/5 whitespace-nowrap"
          >
            {darkMode ? <Sun className="w-5 h-5 shrink-0" /> : <Moon className="w-5 h-5 shrink-0" />}
            <span className="hidden xl:inline">{darkMode ? 'Modo claro' : 'Modo escuro'}</span>
          </button>

          <div className="flex justify-center xl:justify-start px-0.5">
            <PWAInstallButton compact />
          </div>
        </div>
      </aside>

      {/* Main Viewport */}
      <div className="flex-1 min-h-0 min-w-0 overflow-hidden flex flex-col">
        {/* Top Bar (Mobile sempre que não estiver dentro de conversa ativa; Desktop apenas fora do Chat) */}
        <header
          className={`sticky top-0 z-20 h-14 bg-white/95 dark:bg-[#141D1A]/95 backdrop-blur-md border-b border-[#DDE5E1] dark:border-[#24332D] px-3 sm:px-5 flex items-center justify-between gap-3 ${
            activeTab === 'chat'
              ? hideMobileChrome
                ? 'hidden'
                : 'lg:hidden'
              : ''
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#008069] text-white font-display font-bold text-xs shrink-0">
              ST
            </span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold truncate text-[#14201C] dark:text-[#EDF2EF]">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Ativar modo claro' : 'Ativar modo escuro'}
              className="min-h-[44px] min-w-[44px] lg:hidden flex items-center justify-center rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setNotifDrawerOpen((v) => !v)}
              aria-label="Notificações"
              className="min-h-[44px] px-2.5 sm:px-3 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420] inline-flex items-center gap-1.5 text-xs font-medium tabular-nums"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && <span>{unreadNotifCount}</span>}
            </button>
          </div>
        </header>

        {/* Notifications Panel */}
        {notifDrawerOpen && (
          <div className="fixed right-4 top-16 lg:top-4 z-50 w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-4 shadow-lg space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Notificações</h2>
              <div className="flex items-center gap-2.5">
                {unreadNotifCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAllNotificationsRead(notifications)}
                    className="text-[11px] font-medium text-[#1E6B5C] dark:text-[#4DB69F] hover:underline"
                  >
                    Marcar todas como lidas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifDrawerOpen(false)}
                  className="text-xs text-[#6B7B74] hover:text-[#14201C] dark:hover:text-[#EDF2EF]"
                >
                  Fechar
                </button>
              </div>
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-[#6B7B74]">Nenhuma notificação recente.</p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-[#DDE5E1] dark:divide-[#24332D]">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      void markNotificationRead(n.id);
                      if (n.conversationId) handleOpenGroupChat(n.conversationId);
                      else if (n.postId) handleSelectTab('community');
                      else if (n.contentId) handleOpenContentItem(n.contentId);
                      else if (n.groupId) handleSelectTab('groups');
                      else if (n.eventId) handleSelectTab('events');
                      else if (n.targetTab) handleSelectTab(n.targetTab);
                      else setNotifDrawerOpen(false);
                    }}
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
        <main
          className={
            activeTab === 'chat'
              ? `flex-1 min-h-0 w-full mx-auto p-0 overflow-hidden flex flex-col ${
                  hideMobileChrome ? 'pb-0' : 'pb-[calc(64px+env(safe-area-inset-bottom))] lg:pb-0'
                }`
              : 'flex-1 min-h-0 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-[calc(88px+env(safe-area-inset-bottom))] lg:pb-8 space-y-6 overflow-y-auto'
          }
        >
          {activeTab !== 'chat' && <PWAInstallBanner />}

          {activeTab === 'community' && (
            <>
              <OnboardingBanner
                key={`onb_${publicProfile.uid}`}
                profile={publicProfile}
                onNavigate={handleSelectTab}
                onProfileUpdated={setPublicProfile}
              />
              <CommunityFeed
                key={publicProfile.uid}
                profile={publicProfile}
                posts={posts}
                savedPostIds={savedPostIds}
                likedPostIds={likedPostIds}
                directoryUsers={directoryUsers}
                loading={postsLoading}
              />
            </>
          )}

          {activeTab === 'chat' && (
            <ChatWorkspace
              key={publicProfile.uid}
              profile={publicProfile}
              onNavigate={handleSelectTab}
              onOpenContent={handleOpenContentItem}
              conversations={conversations}
              groups={groups}
              directoryUsers={directoryUsers}
              directoryUsersError={directoryUsersError}
              blockedUids={blockedUids}
              syncActive={realtimeSync.connected}
              activeConversationId={activeConversationId}
              onSelectConversation={setActiveConversationId}
              unreadByConversation={unreadByConversation}
              onClearUnreadForConversation={(cid) => void markConversationNotificationsRead(notifications, cid)}
              onThreadOpenChange={setChatThreadOpen}
            />
          )}

          {activeTab === 'groups' && (
            <SupportGroups
              key={publicProfile.uid}
              profile={publicProfile}
              groups={groups}
              onOpenGroupChat={handleOpenGroupChat}
            />
          )}

          {activeTab === 'library' && (
            <KnowledgeLibrary
              key={publicProfile.uid}
              profile={publicProfile}
              contents={contents}
              favoriteIds={favoriteLibIds}
              selectedContentId={selectedLibraryContentId}
              onClearSelectedContent={() => setSelectedLibraryContentId(null)}
            />
          )}

          {activeTab === 'professionals' && (
            <ProfessionalsDirectory key={publicProfile.uid} profile={publicProfile} professionals={professionals} />
          )}

          {activeTab === 'events' && <EventsView key={publicProfile.uid} profile={publicProfile} events={events} />}

          {activeTab === 'profile' && (
            <ProfileAndLgpdView
              key={publicProfile.uid}
              publicProfile={publicProfile}
              privateProfile={privateProfile}
              role={role}
              onPublicUpdated={setPublicProfile}
              onPrivateUpdated={setPrivateProfile}
              onSignOut={handleSignOut}
            />
          )}

          {activeTab === 'admin' && (
            <AdminPanelView
              key={publicProfile.uid}
              currentUid={publicProfile.uid}
              currentDisplayName={publicProfile.displayName}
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

      {/* Mobile Bottom Navigation (oculta quando uma conversa está aberta em tela cheia) */}
      {!hideMobileChrome && (
        <nav
          aria-label="Navegação principal"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(64px+env(safe-area-inset-bottom))] bg-white/95 dark:bg-[#141D1A]/95 backdrop-blur-md border-t border-[#DDE5E1] dark:border-[#24332D] grid grid-cols-5 items-center pb-[env(safe-area-inset-bottom)]"
        >
          {[
            { id: 'chat' as ActiveTab, label: 'Mensagens', icon: <MessageSquare className="w-5 h-5" /> },
            { id: 'community' as ActiveTab, label: 'Comunidade', icon: <Compass className="w-5 h-5" /> },
            { id: 'groups' as ActiveTab, label: 'Grupos', icon: <Users className="w-5 h-5" /> },
            { id: 'library' as ActiveTab, label: 'Biblioteca', icon: <BookOpen className="w-5 h-5" /> },
          ].map((item) => {
            const selected = activeTab === item.id;
            const navBadge = item.id === 'chat' ? unreadMessagesCount : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                aria-current={selected ? 'page' : undefined}
                className={`h-full min-w-0 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors relative ${
                  selected ? 'text-[#008069] dark:text-[#4DB69F]' : 'text-[#667781] dark:text-[#AEBAC1]'
                }`}
              >
                <span className={`w-11 h-7 rounded-full flex items-center justify-center relative ${selected ? 'bg-[#D9FDD3] dark:bg-[#164D3B]' : ''}`}>
                  {item.icon}
                  {navBadge > 0 && (
                    <span className="absolute -top-0.5 right-0.5 min-w-4 h-4 px-1 rounded-full bg-[#008069] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {navBadge}
                    </span>
                  )}
                </span>
                <span className="truncate max-w-full px-1">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreMenuOpen((prev) => !prev)}
            aria-expanded={moreMenuOpen}
            className={`h-full min-w-0 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              ['professionals', 'events', 'profile', 'admin'].includes(activeTab) || moreMenuOpen
                ? 'text-[#008069] dark:text-[#4DB69F]'
                : 'text-[#667781] dark:text-[#AEBAC1]'
            }`}
          >
            <span
              className={`w-11 h-7 rounded-full flex items-center justify-center ${
                ['professionals', 'events', 'profile', 'admin'].includes(activeTab)
                  ? 'bg-[#D9FDD3] dark:bg-[#164D3B]'
                  : ''
              }`}
            >
              <MoreHorizontal className="w-5 h-5" />
            </span>
            <span className="truncate max-w-full px-1">Mais</span>
          </button>
        </nav>
      )}

      {/* Mobile "Mais" Drawer */}
      {moreMenuOpen && !hideMobileChrome && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end"
          onClick={() => setMoreMenuOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mais seções da plataforma"
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-white dark:bg-[#141D1A] rounded-t-2xl border-t border-[#DDE5E1] dark:border-[#24332D] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#14201C] dark:text-[#EDF2EF]">
                Mais recursos da Stella
              </h2>
              <button
                type="button"
                onClick={() => setMoreMenuOpen(false)}
                aria-label="Fechar menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#667781]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'professionals' as ActiveTab, label: 'Profissionais', icon: <Stethoscope className="w-4 h-4" /> },
                { id: 'events' as ActiveTab, label: 'Eventos', icon: <Calendar className="w-4 h-4" /> },
                { id: 'profile' as ActiveTab, label: 'Perfil e LGPD', icon: <User className="w-4 h-4" /> },
                ...(isModOrAdmin
                  ? [{ id: 'admin' as ActiveTab, label: 'Administração', icon: <Shield className="w-4 h-4" /> }]
                  : []),
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-left text-xs font-medium flex items-center gap-2.5 ${
                    activeTab === item.id
                      ? 'border-[#008069] bg-[#D9FDD3]/60 dark:bg-[#164D3B] text-[#0B251F] dark:text-[#E9EDEF]'
                      : 'border-[#DDE5E1] dark:border-[#24332D] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-[#DDE5E1] dark:border-[#24332D] flex flex-wrap items-center justify-between gap-2">
              <PWAInstallButton />
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  className="min-h-[40px] px-3 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-2"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  {darkMode ? 'Claro' : 'Escuro'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="min-h-[40px] px-3 rounded-xl border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <LogOut className="w-4 h-4" />
                  Sair
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
