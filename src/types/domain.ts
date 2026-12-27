export type UserRole = 'superadmin' | 'admin' | 'moderator' | 'professional' | 'caregiver';

export const COMMUNITY_CATEGORIES = [
  'Diagnóstico e investigação',
  'Primeiros passos',
  'Escola e inclusão',
  'Comunicação',
  'Alimentação',
  'Desenvolvimento',
  'Direitos e benefícios',
  'Saúde e terapias',
  'Experiências familiares',
  'Apoio emocional',
] as const;

export interface PublicProfile {
  uid: string;
  displayName: string;
  bio?: string;
  city?: string;
  state?: string;
  avatarUrl?: string;
  interests?: string[];
  presenceVisible: boolean;
  showCity: boolean;
  onboardingCompleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateProfile {
  uid: string;
  email: string;
  lgpdConsentVersion: string;
  lgpdConsentAccepted: boolean;
  notifyCommunity: boolean;
  notifyMessages: boolean;
  notifyEvents: boolean;
  notifyEditorial?: boolean;
  pushEnabled?: boolean;
  updatedAt?: unknown;
}

export interface ChildPrivateProfile {
  id: string;
  parentUid: string;
  nickname: string;
  ageRange: '0-5' | '6-12' | '13-17' | '18+';
  communicationStyle?: string;
  supportFocus?: string;
  sensoryNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityPost {
  id: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  category: string;
  groupId?: string;
  title: string;
  body: string;
  attachmentUrl?: string;
  attachmentName?: string;
  likesCount: number;
  commentsCount: number;
  moderationStatus: 'published' | 'flagged' | 'removed';
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PostComment {
  id: string;
  postId: string;
  authorUid: string;
  authorName: string;
  parentCommentId?: string;
  body: string;
  moderationStatus: 'published' | 'removed';
  createdAt?: unknown;
}

export interface SupportGroup {
  id: string;
  name: string;
  description: string;
  rules?: string;
  category: string;
  visibility: 'public' | 'private' | 'closed';
  creatorUid: string;
  memberCount: number;
  isDemo: boolean;
  createdAt?: unknown;
}

export interface GroupMember {
  uid: string;
  displayName: string;
  role: 'admin' | 'moderator' | 'member';
  status: 'approved' | 'pending';
  joinedAt?: unknown;
}

export interface ConversationMemorySummary {
  mainGoal: string;
  contextNotes?: string[];
  guidanceGiven?: string[];
  openQuestions?: string[];
  nextSteps?: string[];
  participatingAgentIds?: string[];
  autoSummonMuted?: boolean;
  pendingSuggestedAgentId?: string;
  updatedAt?: string;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group';
  title: string;
  groupId?: string;
  participantUids: string[];
  agentIds?: string[];
  memorySummary?: ConversationMemorySummary;
  summonLog?: string[];
  createdBy: string;
  lastMessagePreview: string;
  lastMessageAt?: unknown;
  createdAt?: unknown;
}

export interface ChatMessage {
  id: string;
  senderUid: string;
  senderName: string;
  body: string;
  agentId?: string;
  citationIds?: string[];
  replyToId?: string;
  replyToPreview?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  reactions?: string[];
  createdAt?: unknown;
  ephemeral?: boolean;
  persistenceError?: string;
}

export interface EducationalContent {
  id: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  contentType: 'article' | 'guide' | 'material' | 'video' | 'document' | 'faq';
  author: string;
  agentId?: string;
  collaborativeAgents?: string[];
  themes?: string[];
  sourceName: string;
  sourceUrl?: string;
  publishedAt: string;
  scheduledFor?: string;
  scheduleSlot?: '09:00' | '13:00' | '18:00';
  calendarDay?: number;
  status?: 'draft' | 'in_review' | 'approved' | 'scheduled' | 'published' | 'archived';
  requiresEditorialValidation?: boolean;
  validationStatus?: 'pending' | 'validated' | 'needs_revision';
  technicalReviewer?: string;
  references?: string[];
  relatedContentIds?: string[];
  imageUrl?: string;
  expandedImageUrl?: string;
  editorialNote?: string;
  isOutdated?: boolean;
  isDemo: boolean;
  createdByUid: string;
  createdAt?: unknown;
}

export interface ProfessionalProfile {
  id: string;
  name: string;
  specialty: string;
  councilRegister?: string;
  description: string;
  city: string;
  state: string;
  serviceModes: 'online' | 'presencial' | 'hibrido';
  contactInfo: string;
  verificationStatus: 'pending' | 'verified' | 'rejected';
  verifiedBy?: string;
  submittedByUid: string;
  isDemo: boolean;
  createdAt?: unknown;
}

export interface CommunityEvent {
  id: string;
  title: string;
  description: string;
  mode: 'online' | 'presencial';
  locationOrLink: string;
  startsAt: string;
  capacity: number;
  registeredCount: number;
  organizerUid: string;
  organizerName: string;
  imageUrl?: string;
  isDemo: boolean;
  createdAt?: unknown;
}

export interface ModerationReport {
  id: string;
  reporterUid: string;
  targetType: 'post' | 'comment' | 'message' | 'group' | 'user';
  targetId: string;
  reason: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  reviewedByUid?: string;
  resolutionNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConversationMember {
  uid: string;
  displayName: string;
  unreadCount: number;
  muted?: boolean;
  joinedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientUid: string;
  type: 'message' | 'comment' | 'group' | 'event' | 'moderation' | 'content';
  title: string;
  body: string;
  read: boolean;
  conversationId?: string;
  messageId?: string;
  postId?: string;
  commentId?: string;
  contentId?: string;
  groupId?: string;
  eventId?: string;
  agentId?: string;
  targetTab?: ActiveTab;
  senderUid?: string;
  senderName?: string;
  createdAt?: unknown;
}

export interface AIConversation {
  id: string;
  ownerUid: string;
  title: string;
  memorySummary?: ConversationMemorySummary;
  summonLog?: string[];
  updatedAt?: unknown;
  createdAt?: unknown;
}

export interface AIMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  citations?: string[];
  citationIds?: string[];
  specialistsUsed?: string[];
  attachmentUrl?: string;
  attachmentName?: string;
  createdAt?: unknown;
  ephemeral?: boolean;
  persistenceError?: string;
}

export interface RagCitationItem {
  docId: string;
  title: string;
  category: string;
  author: string;
  agentId?: string;
  isPlatformContent?: boolean;
  sourceName: string;
  sourceUrl?: string;
  publishedAt: string;
  technicalReviewer?: string;
  excerpt: string;
  score: number;
}

export type ActiveTab =
  | 'community'
  | 'chat'
  | 'groups'
  | 'library'
  | 'professionals'
  | 'events'
  | 'profile'
  | 'admin';
