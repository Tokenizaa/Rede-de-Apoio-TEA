import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { EditorialCatalogItem } from '../../shared/editorialCatalog';
import { buildDirectConversationPayload, matchesDirectConversation } from './directConversationHelper';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AIConversation,
  AIMessage,
  ChildPrivateProfile,
  CommunityEvent,
  CommunityPost,
  Conversation,
  ConversationMemorySummary,
  EducationalContent,
  GroupMember,
  ModerationReport,
  NotificationItem,
  PostComment,
  PrivateProfile,
  ProfessionalProfile,
  PublicProfile,
  SupportGroup,
  UserRole,
} from '../types/domain';

export const LGPD_TERMS_VERSION = '2026.1';
export const GENERAL_COMMUNITY_GROUP_ID = 'grp-comunidade-geral';
export const GENERAL_COMMUNITY_CONVERSATION_ID = 'gc_grp-comunidade-geral';

export const INITIAL_GROUP_TEMPLATES: Array<{
  id: string;
  name: string;
  category: string;
  description: string;
  rules: string;
  visibility: 'public' | 'private' | 'closed';
}> = [
  {
    id: GENERAL_COMMUNITY_GROUP_ID,
    name: 'Comunidade Geral — Rede de Apoio TEA',
    category: 'Primeiros passos',
    description: 'Grupo oficial aberto a todas as famílias e profissionais da plataforma para acolhimento, troca diária e orientações com a Stella.',
    rules: 'Respeite cada família, evite prescrever tratamentos e proteja dados identificáveis de crianças e adolescentes.',
    visibility: 'public',
  },
  {
    id: 'grp-recem-diagnostico',
    name: 'Famílias recém-diagnosticadas',
    category: 'Primeiros passos',
    description: 'Espaço acolhedor para tirar dúvidas iniciais após laudo ou hipótese de TEA, sem julgamentos.',
    rules: 'Respeite cada história familiar. Não indique medicações ou tratamentos sem respaldo profissional.',
    visibility: 'public',
  },
  {
    id: 'grp-0-a-5',
    name: 'Crianças de 0 a 5 anos',
    category: 'Desenvolvimento',
    description: 'Troca de vivências sobre primeira infância, estimulação precoce, rotina visual e brincadeiras.',
    rules: 'Evite expor fotos identificáveis de crianças e respeite o ritmo individual de desenvolvimento.',
    visibility: 'public',
  },
  {
    id: 'grp-6-a-12',
    name: 'Crianças de 6 a 12 anos',
    category: 'Escola e inclusão',
    description: 'Conversas sobre alfabetização, amizades, autonomia diária e adaptações escolares no ensino fundamental.',
    rules: 'Não mencione nomes completos de escolas ou professores ao relatar conflitos.',
    visibility: 'public',
  },
  {
    id: 'grp-adolescentes',
    name: 'Adolescentes',
    category: 'Desenvolvimento',
    description: 'Apoio para famílias de jovens autistas: autonomia, ensino médio, socialização e projeto de vida.',
    rules: 'Preserve a privacidade e a dignidade dos adolescentes em todos os relatos.',
    visibility: 'public',
  },
  {
    id: 'grp-comunicacao',
    name: 'Comunicação e linguagem',
    category: 'Comunicação',
    description: 'Experiências com fonoaudiologia, pranchas visuais, CAA, PECS e respeito a formas não verbais.',
    rules: 'Valorize todas as formas de comunicação sem comparações entre crianças.',
    visibility: 'public',
  },
  {
    id: 'grp-seletividade',
    name: 'Seletividade alimentar',
    category: 'Alimentação',
    description: 'Apoio prático e empático sobre texturas, preferências sensoriais e estratégias sem pressão.',
    rules: 'Compartilhe experiências sem prescrever suplementos ou dietas restritivas.',
    visibility: 'public',
  },
  {
    id: 'grp-inclusao-escolar',
    name: 'Inclusão escolar',
    category: 'Escola e inclusão',
    description: 'Construção de PEI, atuação de profissional de apoio, AEE e diálogo construtivo com a escola.',
    rules: 'Foque em soluções práticas e direitos previstos na LBI e Lei Berenice Piana.',
    visibility: 'public',
  },
  {
    id: 'grp-pais-maes',
    name: 'Pais e mães',
    category: 'Apoio emocional',
    description: 'Roda contínua de cuidado emocional para quem cuida: sobrecarga, rede familiar e descanso.',
    rules: 'Escuta empática e sigilo do que for compartilhado no grupo.',
    visibility: 'private',
  },
  {
    id: 'grp-direitos-beneficios',
    name: 'Direitos e benefícios',
    category: 'Direitos e benefícios',
    description: 'Orientações sobre CIPTEA, BPC/LOAS, plano de saúde, isenções e documentação necessária.',
    rules: 'Cite fontes oficiais e lembre que casos específicos exigem análise jurídica ou assistencial.',
    visibility: 'public',
  },
];

function cleanUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

export async function bootstrapUserAccount(params: {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
}): Promise<{ publicProfile: PublicProfile; privateProfile: PrivateProfile; role: UserRole }> {
  const pubRef = doc(db, 'profiles_public', params.uid);
  const privRef = doc(db, 'profiles_private', params.uid);
  const roleRef = doc(db, 'roles', params.uid);

  const isBootstrappedAdmin = params.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

  try {
    const [pubSnap, privSnap, roleSnap] = await Promise.all([
      getDoc(pubRef),
      getDoc(privRef),
      getDoc(roleRef),
    ]);

    let role: UserRole = isBootstrappedAdmin ? 'superadmin' : 'caregiver';
    if (!roleSnap.exists()) {
      await setDoc(roleRef, {
        uid: params.uid,
        role,
        assignedBy: params.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingRole = roleSnap.data()?.role as UserRole | undefined;
      if (isBootstrappedAdmin) {
        role = 'superadmin';
      } else if (existingRole) {
        role = existingRole;
      }
    }

    let publicProfile: PublicProfile;
    if (!pubSnap.exists()) {
      const safeName = (params.displayName || 'Responsável').trim().slice(0, 80) || 'Responsável';
      const payload = cleanUndefined({
        uid: params.uid,
        displayName: safeName,
        bio: '',
        city: '',
        state: '',
        avatarUrl: params.avatarUrl || '',
        interests: [] as string[],
        presenceVisible: true,
        showCity: false,
        onboardingCompleted: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(pubRef, payload);
      publicProfile = {
        uid: params.uid,
        displayName: safeName,
        bio: '',
        city: '',
        state: '',
        avatarUrl: params.avatarUrl || '',
        interests: [],
        presenceVisible: true,
        showCity: false,
        onboardingCompleted: true,
      };
    } else {
      publicProfile = pubSnap.data() as PublicProfile;
    }

    let privateProfile: PrivateProfile;
    if (!privSnap.exists()) {
      const privPayload = {
        uid: params.uid,
        email: params.email,
        lgpdConsentVersion: LGPD_TERMS_VERSION,
        lgpdConsentAccepted: true,
        notifyCommunity: true,
        notifyMessages: true,
        notifyEvents: true,
        notifyEditorial: true,
        updatedAt: serverTimestamp(),
      };
      await setDoc(privRef, privPayload);
      await setDoc(doc(db, 'consent_records', `${params.uid}_${LGPD_TERMS_VERSION.replace(/\./g, '_')}`), {
        uid: params.uid,
        termsVersion: LGPD_TERMS_VERSION,
        privacyAccepted: true,
        aiMinimizationAccepted: true,
        createdAt: serverTimestamp(),
      });
      privateProfile = {
        uid: params.uid,
        email: params.email,
        lgpdConsentVersion: LGPD_TERMS_VERSION,
        lgpdConsentAccepted: true,
        notifyCommunity: true,
        notifyMessages: true,
        notifyEvents: true,
        notifyEditorial: true,
      };
    } else {
      const existingPrivate = privSnap.data() as PrivateProfile;
      // Backfill notification preferences for accounts created before these fields existed.
      // Preserve explicit opt-outs; only missing or invalid values receive the default.
      const preferencePatch: Partial<PrivateProfile> = {};
      if (typeof existingPrivate.notifyCommunity !== 'boolean') preferencePatch.notifyCommunity = true;
      if (typeof existingPrivate.notifyMessages !== 'boolean') preferencePatch.notifyMessages = true;
      if (typeof existingPrivate.notifyEvents !== 'boolean') preferencePatch.notifyEvents = true;
      if (typeof existingPrivate.notifyEditorial !== 'boolean') preferencePatch.notifyEditorial = true;

      if (Object.keys(preferencePatch).length > 0) {
        await setDoc(privRef, {
          ...preferencePatch,
          updatedAt: serverTimestamp(),
        }, { merge: true });
      }
      privateProfile = { ...existingPrivate, ...preferencePatch };
    }

    return { publicProfile, privateProfile, role };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `profiles_public/${params.uid}`);
  }
}

export interface SeedPlatformResult {
  created: number;
  skippedExisting: number;
  errors: Array<{ target: string; message: string }>;
}

export async function seedInitialPlatformExamples(
  uid: string,
  displayName: string,
): Promise<SeedPlatformResult> {
  const result: SeedPlatformResult = {
    created: 0,
    skippedExisting: 0,
    errors: [],
  };

  const ensureDocument = async (
    target: string,
    ref: ReturnType<typeof doc>,
    payload: Record<string, unknown>,
  ): Promise<boolean> => {
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        result.skippedExisting += 1;
        return false;
      }
      await setDoc(ref, payload);
      result.created += 1;
      return true;
    } catch (error) {
      result.errors.push({
        target,
        message: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  };

  for (const tpl of INITIAL_GROUP_TEMPLATES) {
    const createdGroup = await ensureDocument(
      `groups/${tpl.id}`,
      doc(db, 'groups', tpl.id),
      {
        name: tpl.name,
        description: tpl.description,
        rules: tpl.rules,
        category: tpl.category,
        visibility: tpl.visibility,
        creatorUid: uid,
        memberCount: 1,
        isDemo: true,
        createdAt: serverTimestamp(),
      },
    );
    if (createdGroup) {
      await ensureDocument(
        `groups/${tpl.id}/members/${uid}`,
        doc(db, 'groups', tpl.id, 'members', uid),
        {
          uid,
          displayName,
          role: 'admin',
          status: 'approved',
          joinedAt: serverTimestamp(),
        },
      );
    }
  }

  const samplePosts = [
    {
      id: 'demo-post-pei-escola',
      category: 'Escola e inclusão',
      title: 'Como estruturamos nossa primeira reunião de PEI com a escola',
      body: 'Levamos uma página simples com o que ajuda nosso filho a se regular em sala (avisos visuais antes de trocar de atividade e fone abafador em momentos de barulho). A coordenação recebeu super bem e construímos o PEI juntos. Se alguém estiver preparando a reunião de início de semestre, vale muito focar no que funciona no dia a dia.',
      attachmentUrl: '/src/assets/images/library_school_inclusion_1796960586469.jpg',
      attachmentName: 'material_apoio_escolar.jpg',
    },
    {
      id: 'demo-post-caa-rotina',
      category: 'Comunicação',
      title: 'Prancha visual na geladeira mudou as manhãs por aqui',
      body: 'Começamos com 5 cartões simples de rotina matinal e deixamos disponíveis na altura dos olhos. Reduziu muito a angústia das transições antes de sair de casa. Cada criança tem seu tempo, mas compartilhar o que deu certo aqui talvez ajude outra família.',
      attachmentUrl: '/src/assets/images/library_sensory_guide_1796960586742.jpg',
      attachmentName: 'rotina_visual_casa.jpg',
    },
  ];
  for (const sp of samplePosts) {
    await ensureDocument(`posts/${sp.id}`, doc(db, 'posts', sp.id), {
      authorUid: uid,
      authorName: displayName,
      category: sp.category,
      title: sp.title,
      body: sp.body,
      attachmentUrl: sp.attachmentUrl,
      attachmentName: sp.attachmentName,
      likesCount: 0,
      commentsCount: 0,
      moderationStatus: 'published',
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const initialArticles = [
    {
      id: 'lib-lei-berenice-piana',
      title: 'Lei Berenice Piana (Lei nº 12.764/2012) e Direitos Fundamentais no TEA',
      summary: 'Entenda o que a legislação brasileira assegura sobre diagnóstico, atendimento multiprofissional no SUS e matrícula escolar.',
      body: 'A Lei nº 12.764/2012 instituiu a Política Nacional de Proteção dos Direitos da Pessoa com Transtorno do Espectro Autista. A pessoa com TEA é considerada pessoa com deficiência para todos os efeitos legais. A lei assegura acesso a diagnóstico precoce, atendimento multiprofissional no SUS, inclusão escolar em ensino regular com direito a acompanhante especializado quando comprovada a necessidade e proíbe a recusa de matrícula.',
      category: 'Direitos e benefícios',
      contentType: 'guide',
      author: 'Equipe Editorial Stella',
      sourceName: 'Presidência da República — Lei nº 12.764/2012',
      sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2012/lei/l12764.htm',
      publishedAt: '2025-03-10',
      technicalReviewer: 'Dra. Mariana Albuquerque',
      references: ['Lei Federal nº 12.764/2012', 'Lei Brasileira de Inclusão nº 13.146/2015'],
      imageUrl: '/src/assets/images/library_school_inclusion_1796960586469.jpg',
    },
    {
      id: 'lib-comunicacao-alternativa-caa',
      title: 'Comunicação Aumentativa e Alternativa (CAA): Mitos e Autonomia',
      summary: 'Por que pranchas visuais, gestos e recursos alternativos apoiam — e não atrapalham — o desenvolvimento comunicativo.',
      body: 'A Comunicação Aumentativa e Alternativa (CAA) abrange gestos, pranchas de figuras, troca de imagens e recursos vocalizadores. Diretrizes clínicas mostram que introduzir a CAA precocemente amplia a autonomia comunicativa, reduz frustrações e favorece a interação social.',
      category: 'Comunicação',
      contentType: 'article',
      author: 'Fga. Beatriz Monteiro',
      sourceName: 'Ministério da Saúde — Diretrizes TEA',
      sourceUrl: 'https://bvsms.saude.gov.br/bvs/publicacoes/diretrizes_atencao_reabilitacao_pessoa_autismo.pdf',
      publishedAt: '2025-07-08',
      technicalReviewer: 'Fga. Beatriz Monteiro (CRFa)',
      references: ['Diretrizes de Atenção à Reabilitação da Pessoa com TEA — MS'],
      imageUrl: '/src/assets/images/library_sensory_guide_1796960586742.jpg',
    },
    {
      id: 'lib-ciptea-romeo-mion',
      title: 'CIPTEA e Prioridade de Atendimento (Lei nº 13.977/2020)',
      summary: 'Como emitir gratuitamente a Carteira de Identificação da Pessoa com Transtorno do Espectro Autista.',
      body: 'A Lei Romeo Mion criou a CIPTEA em todo o país para assegurar atenção integral e prioridade no atendimento em serviços públicos e privados, especialmente saúde, educação e assistência social. A emissão é gratuita junto ao órgão estadual ou municipal responsável.',
      category: 'Direitos e benefícios',
      contentType: 'faq',
      author: 'Núcleo de Orientação Social',
      sourceName: 'Presidência da República — Lei nº 13.977/2020',
      sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l13977.htm',
      publishedAt: '2025-04-02',
      technicalReviewer: 'Cláudia Nogueira (CRESS)',
      references: ['Lei Federal nº 13.977/2020'],
    },
  ];
  for (const art of initialArticles) {
    await ensureDocument(
      `educational_contents/${art.id}`,
      doc(db, 'educational_contents', art.id),
      {
        ...art,
        isDemo: true,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      },
    );
  }

  await ensureDocument(
    'events/demo-roda-acolhimento-online',
    doc(db, 'events', 'demo-roda-acolhimento-online'),
    {
      title: 'Roda de Conversa: Inclusão Escolar e Construção do PEI',
      description:
        'Encontro online aberto para famílias trocarem experiências sobre diálogo com escolas, adaptações sensoriais e direitos previstos na LBI.',
      mode: 'online',
      locationOrLink: 'Sala virtual da comunidade (link enviado após inscrição)',
      startsAt: '2026-12-18 19:30',
      capacity: 40,
      registeredCount: 0,
      organizerUid: uid,
      organizerName: displayName,
      imageUrl: '/src/assets/images/event_support_circle_1796960587534.jpg',
      isDemo: true,
      createdAt: serverTimestamp(),
    },
  );

  await ensureDocument(
    'professionals/demo-instituicao-referencia',
    doc(db, 'professionals', 'demo-instituicao-referencia'),
    {
      name: 'Núcleo Acolher Desenvolvimento Infantil (Exemplo)',
      specialty: 'Fonoaudiologia e Terapia Ocupacional',
      councilRegister: 'Cadastro de demonstração — pendente verificação documental',
      description:
        'Registro de exemplo da rede para demonstrar como profissionais e instituições aparecem no diretório após envio de cadastro.',
      city: 'São Paulo',
      state: 'SP',
      serviceModes: 'hibrido',
      contactInfo: 'contato@exemplo-acolher.org.br',
      verificationStatus: 'pending',
      submittedByUid: uid,
      isDemo: true,
      createdAt: serverTimestamp(),
    },
  );

  return result;
}

export async function updatePublicProfile(uid: string, patch: Partial<PublicProfile>): Promise<void> {
  try {
    await updateDoc(
      doc(db, 'profiles_public', uid),
      cleanUndefined({
        ...patch,
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `profiles_public/${uid}`);
  }
}

export async function updatePrivatePreferences(uid: string, patch: Partial<PrivateProfile>): Promise<void> {
  try {
    await updateDoc(
      doc(db, 'profiles_private', uid),
      cleanUndefined({
        ...patch,
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `profiles_private/${uid}`);
  }
}

export async function listPublicProfiles(): Promise<PublicProfile[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'profiles_public'),
        where('onboardingCompleted', 'in', [true, false]),
        limit(60),
      ),
    );
    return snap.docs.map((d) => d.data() as PublicProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'profiles_public');
  }
}

// Children private profiles (strictly parentUid == currentUser.uid)
export async function listMyChildrenProfiles(uid: string): Promise<ChildPrivateProfile[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'children_private_profiles'), where('parentUid', '==', uid), limit(20)),
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChildPrivateProfile, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'children_private_profiles');
  }
}

export async function addChildPrivateProfile(
  uid: string,
  input: Omit<ChildPrivateProfile, 'id' | 'parentUid' | 'createdAt' | 'updatedAt'>,
): Promise<void> {
  try {
    const ref = doc(collection(db, 'children_private_profiles'));
    await setDoc(
      ref,
      cleanUndefined({
        parentUid: uid,
        nickname: input.nickname.trim(),
        ageRange: input.ageRange,
        communicationStyle: input.communicationStyle?.trim() || '',
        supportFocus: input.supportFocus?.trim() || '',
        sensoryNotes: input.sensoryNotes?.trim() || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'children_private_profiles');
  }
}

export async function deleteChildPrivateProfile(childId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'children_private_profiles', childId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `children_private_profiles/${childId}`);
  }
}

// Community Posts
export async function createPost(params: {
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  category: string;
  groupId?: string;
  title: string;
  body: string;
  attachmentUrl?: string;
  attachmentName?: string;
}): Promise<string> {
  const path = params.groupId ? `groups/${params.groupId}/posts` : 'posts';
  try {
    const ref = doc(collection(db, path));
    await setDoc(
      ref,
      cleanUndefined({
        authorUid: params.authorUid,
        authorName: params.authorName,
        authorAvatar: params.authorAvatar || undefined,
        category: params.category,
        groupId: params.groupId || undefined,
        title: params.title.trim(),
        body: params.body.trim(),
        attachmentUrl: params.attachmentUrl || undefined,
        attachmentName: params.attachmentName || undefined,
        likesCount: 0,
        commentsCount: 0,
        moderationStatus: 'published',
        isDemo: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );

    // Notify every eligible member (or every listed community profile for a public post).
    // Firestore rules enforce each recipient's notifyCommunity preference.
    try {
      const recipientSnapshot = params.groupId
        ? await getDocs(query(
            collection(db, 'groups', params.groupId, 'members'),
            where('status', '==', 'approved'),
          ))
        : await getDocs(query(
            collection(db, 'profiles_public'),
            where('onboardingCompleted', 'in', [true, false]),
          ));
      const recipientUids = recipientSnapshot.docs.map((recipientDoc) =>
        String(recipientDoc.data().uid || recipientDoc.id),
      );
      await Promise.all(
        Array.from(new Set(recipientUids))
          .filter((recipientUid) => recipientUid && recipientUid !== params.authorUid)
          .map(async (recipientUid) => {
            const notificationId = `publication_${ref.id.slice(0, 36)}_${recipientUid.slice(0, 48)}`;
            await setDoc(doc(db, 'notifications', notificationId), cleanUndefined({
              recipientUid,
              type: 'publication',
              title: `Nova publicação de ${params.authorName}`.slice(0, 120),
              body: params.title.trim().slice(0, 300),
              read: false,
              postId: ref.id,
              groupId: params.groupId || undefined,
              targetTab: 'community',
              senderUid: params.authorUid,
              senderName: params.authorName.slice(0, 80),
              createdAt: serverTimestamp(),
            }));
          }),
      );
    } catch (notificationError) {
      console.warn('Publicação criada, mas houve falha ao distribuir notificações:', notificationError);
    }
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOwnPost(
  postId: string,
  patch: { title: string; body: string; category: string },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      title: patch.title.trim(),
      body: patch.body.trim(),
      category: patch.category,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function deleteOwnPost(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${postId}`);
  }
}

export async function getUserLikedPostIds(postIds: string[], uid: string): Promise<Set<string>> {
  const liked = new Set<string>();
  const checks = postIds.slice(0, 40).map(async (pid) => {
    try {
      const snap = await getDoc(doc(db, 'posts', pid, 'reactions', uid));
      if (snap.exists()) liked.add(pid);
    } catch {
      // ignore individual read failure
    }
  });
  await Promise.all(checks);
  return liked;
}

export async function togglePostLike(
  postId: string,
  uid: string,
  currentLikes: number,
  actorName?: string,
): Promise<boolean> {
  const reactionRef = doc(db, 'posts', postId, 'reactions', uid);
  const postRef = doc(db, 'posts', postId);
  try {
    const [snap, postSnap] = await Promise.all([getDoc(reactionRef), getDoc(postRef)]);
    const serverLikes = postSnap.exists() ? Number(postSnap.data()?.likesCount ?? currentLikes) : currentLikes;
    const batch = writeBatch(db);
    if (snap.exists()) {
      batch.delete(reactionRef);
      batch.update(postRef, {
        likesCount: Math.max(0, serverLikes - 1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return false;
    } else {
      batch.set(reactionRef, {
        uid,
        type: 'support',
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, {
        likesCount: serverLikes + 1,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      const postAuthorUid = postSnap.exists() ? String(postSnap.data()?.authorUid ?? '') : '';
      if (postAuthorUid && postAuthorUid !== uid) {
        try {
          const notifId = `like_${postId.slice(0, 32)}_${uid.slice(0, 40)}`;
          await setDoc(doc(db, 'notifications', notifId), {
            recipientUid: postAuthorUid,
            type: 'comment',
            title: `${actorName?.slice(0, 60) || 'Alguém'} apoiou sua publicação`,
            body: String(postSnap.data()?.title ?? 'Publicação na comunidade').slice(0, 300),
            read: false,
            postId,
            senderUid: uid,
            senderName: (actorName || 'Participante').slice(0, 80),
            createdAt: serverTimestamp(),
          });
        } catch {
          // non-fatal notification failure
        }
      }
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `posts/${postId}/reactions/${uid}`);
  }
}

export async function addPostComment(params: {
  postId: string;
  authorUid: string;
  authorName: string;
  body: string;
  parentCommentId?: string;
  currentCommentsCount: number;
  mentionedUids?: string[];
}): Promise<void> {
  try {
    const postRef = doc(db, 'posts', params.postId);
    const postSnap = await getDoc(postRef);
    const commentRef = doc(collection(db, 'posts', params.postId, 'comments'));
    const batch = writeBatch(db);
    batch.set(
      commentRef,
      cleanUndefined({
        postId: params.postId,
        authorUid: params.authorUid,
        authorName: params.authorName,
        parentCommentId: params.parentCommentId || undefined,
        body: params.body.trim(),
        moderationStatus: 'published',
        createdAt: serverTimestamp(),
      }),
    );
    batch.update(postRef, {
      commentsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const postAuthorUid = postSnap.exists() ? String(postSnap.data().authorUid ?? '') : '';
    const recipients = new Set<string>();
    if (postAuthorUid && postAuthorUid !== params.authorUid) {
      recipients.add(postAuthorUid);
    }
    for (const mUid of params.mentionedUids ?? []) {
      if (mUid && mUid !== params.authorUid) {
        recipients.add(mUid);
      }
    }

    await Promise.all(
      Array.from(recipients).map(async (recipientUid) => {
        try {
          const isMentioned = Boolean(params.mentionedUids?.includes(recipientUid));
          const notificationId = `comment_${commentRef.id.slice(0, 40)}_${recipientUid.slice(0, 60)}`;
          await setDoc(doc(db, 'notifications', notificationId), {
            recipientUid,
            type: 'comment',
            title: isMentioned
              ? `${params.authorName} mencionou você em um comentário`
              : `Novo comentário de ${params.authorName}`,
            body: params.body.trim().slice(0, 300),
            read: false,
            postId: params.postId,
            commentId: commentRef.id,
            senderUid: params.authorUid,
            senderName: params.authorName.slice(0, 80),
            createdAt: serverTimestamp(),
          });
        } catch (notificationError) {
          console.warn('Comentário publicado, mas não foi possível criar a notificação:', notificationError);
        }
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${params.postId}/comments`);
  }
}

export async function listPostComments(postId: string): Promise<PostComment[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'posts', postId, 'comments'),
        where('postId', '==', postId),
        limit(60),
      ),
    );
    const toMs = (ts: unknown): number =>
      ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function'
        ? (ts as { toMillis: () => number }).toMillis()
        : 0;
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PostComment, 'id'>) }))
      .sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `posts/${postId}/comments`);
  }
}

export async function toggleSavedPost(uid: string, post: CommunityPost): Promise<boolean> {
  const savedId = `${uid}_${post.id}`;
  const ref = doc(db, 'saved_posts', savedId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    } else {
      await setDoc(ref, {
        uid,
        postId: post.id,
        postTitle: post.title.slice(0, 160),
        createdAt: serverTimestamp(),
      });
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `saved_posts/${savedId}`);
  }
}

// Groups
export async function ensureGeneralCommunityGroup(params: {
  uid: string;
  displayName: string;
}): Promise<void> {
  const grpRef = doc(db, 'groups', GENERAL_COMMUNITY_GROUP_ID);
  const memberRef = doc(db, 'groups', GENERAL_COMMUNITY_GROUP_ID, 'members', params.uid);
  const convRef = doc(db, 'conversations', GENERAL_COMMUNITY_CONVERSATION_ID);
  const convMemberRef = doc(db, 'conversations', GENERAL_COMMUNITY_CONVERSATION_ID, 'members', params.uid);
  const safeName = params.displayName.trim().slice(0, 80) || 'Participante';

  try {
    const grpSnap = await getDoc(grpRef);
    if (!grpSnap.exists()) {
      const batch = writeBatch(db);
      batch.set(grpRef, {
        name: 'Comunidade Geral — Rede de Apoio TEA',
        description:
          'Grupo oficial aberto a todas as famílias e profissionais da plataforma para acolhimento, troca diária e orientações com a Stella.',
        rules:
          'Respeite cada família, evite prescrever tratamentos e proteja dados identificáveis de crianças e adolescentes.',
        category: 'Primeiros passos',
        visibility: 'public',
        creatorUid: params.uid,
        memberCount: 1,
        isDemo: false,
        createdAt: serverTimestamp(),
      });
      batch.set(memberRef, {
        uid: params.uid,
        displayName: safeName,
        role: 'admin',
        status: 'approved',
        joinedAt: serverTimestamp(),
      });
      batch.set(convRef, {
        type: 'group',
        title: 'Comunidade Geral — Rede de Apoio TEA',
        groupId: GENERAL_COMMUNITY_GROUP_ID,
        participantUids: [params.uid],
        agentIds: ['stella'],
        createdBy: params.uid,
        lastMessagePreview: 'Boas-vindas à Comunidade Geral da Stella',
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
      batch.set(convMemberRef, {
        uid: params.uid,
        displayName: safeName,
        unreadCount: 0,
        muted: false,
        joinedAt: serverTimestamp(),
      });
      await batch.commit();
      return;
    }

    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      const batch = writeBatch(db);
      batch.set(memberRef, {
        uid: params.uid,
        displayName: safeName,
        role: 'member',
        status: 'approved',
        joinedAt: serverTimestamp(),
      });
      batch.update(grpRef, { memberCount: increment(1) });
      await batch.commit();
    }

    // Garante entrada na conversa vinculada ao grupo oficial
    await createOrOpenGroupConversation({
      groupId: GENERAL_COMMUNITY_GROUP_ID,
      groupName: 'Comunidade Geral — Rede de Apoio TEA',
      myUid: params.uid,
      myName: safeName,
    }).catch(() => undefined);
  } catch (error) {
    console.warn('Não foi possível inicializar a Comunidade Geral automaticamente:', error);
  }
}

export async function createSupportGroup(params: {
  name: string;
  description: string;
  rules: string;
  category: string;
  visibility: 'public' | 'private' | 'closed';
  creatorUid: string;
  creatorName: string;
}): Promise<string> {
  try {
    const grpRef = doc(collection(db, 'groups'));
    const batch = writeBatch(db);
    batch.set(grpRef, {
      name: params.name.trim(),
      description: params.description.trim(),
      rules: params.rules.trim(),
      category: params.category,
      visibility: params.visibility,
      creatorUid: params.creatorUid,
      memberCount: 1,
      isDemo: false,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', grpRef.id, 'members', params.creatorUid), {
      uid: params.creatorUid,
      displayName: params.creatorName.slice(0, 80) || 'Participante',
      role: 'admin',
      status: 'approved',
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
    return grpRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'groups');
  }
}

export async function joinSupportGroup(
  group: SupportGroup,
  uid: string,
  displayName: string,
): Promise<'approved' | 'pending'> {
  const memberRef = doc(db, 'groups', group.id, 'members', uid);
  const status = group.visibility === 'public' ? 'approved' : 'pending';
  try {
    if (group.id === GENERAL_COMMUNITY_GROUP_ID && typeof window !== 'undefined') {
      localStorage.removeItem(`rede-tea-left-general-${uid}`);
    }
    const existingSnap = await getDoc(memberRef);
    if (existingSnap.exists()) {
      const existingStatus = (existingSnap.data() as GroupMember).status;
      return existingStatus;
    }

    const batch = writeBatch(db);
    batch.set(memberRef, {
      uid,
      displayName: displayName.slice(0, 80) || 'Participante',
      role: 'member',
      status,
      joinedAt: serverTimestamp(),
    });
    if (status === 'approved') {
      batch.update(doc(db, 'groups', group.id), {
        memberCount: increment(1),
      });
    }
    await batch.commit();

    if (status === 'pending' && group.creatorUid && group.creatorUid !== uid) {
      const notifId = `grp_req_${group.id.slice(0, 24)}_${uid.slice(0, 32)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        recipientUid: group.creatorUid,
        type: 'group',
        title: `Solicitação no grupo ${group.name}`.slice(0, 120),
        body: `${displayName} pediu para participar do grupo e aguarda aprovação.`,
        read: false,
        groupId: group.id,
        targetTab: 'groups',
        senderUid: uid,
        senderName: displayName.slice(0, 80),
        createdAt: serverTimestamp(),
      }).catch(() => undefined);
    }

    return status;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `groups/${group.id}/members/${uid}`);
  }
}

export async function leaveSupportGroup(group: SupportGroup, uid: string): Promise<void> {
  try {
    const memberRef = doc(db, 'groups', group.id, 'members', uid);
    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) return;

    const wasApproved = (memberSnap.data() as GroupMember).status === 'approved';
    const grpSnap = await getDoc(doc(db, 'groups', group.id));
    const currentCount = grpSnap.exists() ? Number(grpSnap.data()?.memberCount ?? group.memberCount) : group.memberCount;

    const batch = writeBatch(db);
    batch.delete(memberRef);
    if (wasApproved && currentCount > 0) {
      batch.update(doc(db, 'groups', group.id), {
        memberCount: increment(-1),
      });
    }
    await batch.commit();

    // Remove da conversa associada ao grupo caso exista
    const convId = `gc_${group.id}`;
    await updateDoc(doc(db, 'conversations', convId), {
      participantUids: arrayRemove(uid),
    }).catch(() => undefined);
    await deleteDoc(doc(db, 'conversations', convId, 'members', uid)).catch(() => undefined);

    if (group.id === GENERAL_COMMUNITY_GROUP_ID && typeof window !== 'undefined') {
      localStorage.setItem(`rede-tea-left-general-${uid}`, '1');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `groups/${group.id}/members/${uid}`);
  }
}

export async function updateGroupMemberStatus(
  group: SupportGroup,
  targetUid: string,
  status: 'approved' | 'pending',
  role: 'admin' | 'moderator' | 'member',
  incrementMemberCount: boolean,
  actorUid?: string,
  actorName?: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', group.id, 'members', targetUid), { status, role });
    if (incrementMemberCount) {
      batch.update(doc(db, 'groups', group.id), { memberCount: increment(1) });
    }
    await batch.commit();

    if (status === 'approved' && incrementMemberCount && actorUid && targetUid !== actorUid) {
      const notifId = `grp_ok_${group.id.slice(0, 24)}_${targetUid.slice(0, 32)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        recipientUid: targetUid,
        type: 'group',
        title: `Entrada aprovada em ${group.name}`.slice(0, 120),
        body: 'Sua participação foi aprovada. Você já pode acessar as publicações e o chat do grupo.',
        read: false,
        groupId: group.id,
        targetTab: 'groups',
        senderUid: actorUid,
        senderName: (actorName || 'Moderação do grupo').slice(0, 80),
        createdAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `groups/${group.id}/members/${targetUid}`);
  }
}

export async function rejectGroupMember(
  group: SupportGroup,
  targetUid: string,
  wasApproved: boolean,
  actorUid: string,
  actorName?: string,
): Promise<void> {
  try {
    const grpSnap = await getDoc(doc(db, 'groups', group.id));
    const currentCount = grpSnap.exists() ? Number(grpSnap.data()?.memberCount ?? group.memberCount) : group.memberCount;
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', group.id, 'members', targetUid));
    if (wasApproved && currentCount > 0) {
      batch.update(doc(db, 'groups', group.id), { memberCount: increment(-1) });
    }
    await batch.commit();

    if (targetUid !== actorUid) {
      const notifId = `grp_rej_${group.id.slice(0, 24)}_${targetUid.slice(0, 32)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        recipientUid: targetUid,
        type: 'group',
        title: `Atualização do grupo ${group.name}`.slice(0, 120),
        body: wasApproved
          ? 'Sua participação neste grupo foi encerrada pela moderação.'
          : 'Sua solicitação de entrada neste grupo não foi aprovada.',
        read: false,
        groupId: group.id,
        targetTab: 'groups',
        senderUid: actorUid,
        senderName: (actorName || 'Moderação do grupo').slice(0, 80),
        createdAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `groups/${group.id}/members/${targetUid}`);
  }
}

export async function listGroupMembers(groupId: string, includePending = false): Promise<GroupMember[]> {
  try {
    const statusFilter = includePending ? where('status', 'in', ['approved', 'pending']) : where('status', '==', 'approved');
    const snap = await getDocs(
      query(
        collection(db, 'groups', groupId, 'members'),
        statusFilter,
        limit(100),
      ),
    );
    return snap.docs.map((d) => d.data() as GroupMember);
  } catch (error) {
    if (includePending) {
      try {
        const fallbackSnap = await getDocs(
          query(
            collection(db, 'groups', groupId, 'members'),
            where('status', '==', 'approved'),
            limit(100),
          ),
        );
        return fallbackSnap.docs.map((d) => d.data() as GroupMember);
      } catch {
        // segue para tratamento padrão
      }
    }
    handleFirestoreError(error, OperationType.LIST, `groups/${groupId}/members`);
  }
}

// Conversations & Real-time Chat
export async function createOrOpenDirectConversation(params: {
  myUid: string;
  myName: string;
  otherUid: string;
  otherName: string;
}): Promise<string> {
  const payload = buildDirectConversationPayload(params);
  try {
    const existingConversations = await getDocs(
      query(
        collection(db, 'conversations'),
        where('participantUids', 'array-contains', params.myUid),
        limit(60),
      ),
    );
    const existing = existingConversations.docs.find((item) =>
      matchesDirectConversation(item.data(), params.myUid, params.otherUid),
    );
    if (existing) return existing.id;

    const convRef = doc(db, 'conversations', payload.conversationId);
    const myMemberRef = doc(db, 'conversations', payload.conversationId, 'members', payload.myMember.uid);
    const otherMemberRef = doc(db, 'conversations', payload.conversationId, 'members', payload.otherMember.uid);
    const batch = writeBatch(db);
    batch.set(convRef, {
      ...payload.conversation,
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
    batch.set(myMemberRef, {
      ...payload.myMember,
      joinedAt: serverTimestamp(),
    });
    batch.set(otherMemberRef, {
      ...payload.otherMember,
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
    return payload.conversationId;
  } catch (error) {
    try {
      const retry = await getDocs(
        query(
          collection(db, 'conversations'),
          where('participantUids', 'array-contains', params.myUid),
          limit(60),
        ),
      );
      const found = retry.docs.find((item) =>
        matchesDirectConversation(item.data(), params.myUid, params.otherUid),
      );
      if (found) return found.id;
    } catch {
      // Mantém o erro original para diagnóstico.
    }
    handleFirestoreError(error, OperationType.CREATE, `conversations/${payload.conversationId}`);
  }
}

export async function createOrOpenGroupConversation(params: {
  groupId: string;
  groupName: string;
  myUid: string;
  myName: string;
}): Promise<string> {
  const convId = `gc_${params.groupId}`;
  const convRef = doc(db, 'conversations', convId);
  try {
    // 1. Verifica primeiro se a conversa já aparece nas salas do usuário
    const existingConvs = await getDocs(
      query(
        collection(db, 'conversations'),
        where('participantUids', 'array-contains', params.myUid),
        limit(60),
      ),
    );
    const alreadyInConv = existingConvs.docs.some((d) => d.id === convId);

    // 2. Garante associação aprovada em groups/{groupId}/members/{myUid}
    const groupMemberRef = doc(db, 'groups', params.groupId, 'members', params.myUid);
    const groupMemberSnap = await getDoc(groupMemberRef);
    if (!groupMemberSnap.exists()) {
      const groupSnap = await getDoc(doc(db, 'groups', params.groupId));
      if (!groupSnap.exists()) {
        throw new Error('Grupo não encontrado.');
      }
      const groupData = groupSnap.data() as Omit<SupportGroup, 'id'>;
      const membershipStatus = await joinSupportGroup(
        { id: params.groupId, ...groupData },
        params.myUid,
        params.myName,
      );
      if (membershipStatus !== 'approved') {
        throw new Error('Solicitação de entrada enviada. Aguarde aprovação de um administrador para abrir o chat.');
      }
    } else {
      const memberStatus = (groupMemberSnap.data() as GroupMember).status;
      if (memberStatus !== 'approved') {
        throw new Error('Sua participação neste grupo ainda aguarda aprovação.');
      }
    }

    // 3. Abre ou cria a sala sem setDoc(..., { merge: true }) em documento já existente
    if (!alreadyInConv) {
      try {
        await updateDoc(convRef, { participantUids: arrayUnion(params.myUid) });
      } catch {
        await setDoc(convRef, {
          type: 'group',
          title: params.groupName.slice(0, 120),
          groupId: params.groupId,
          participantUids: [params.myUid],
          createdBy: params.myUid,
          lastMessagePreview: 'Sala do grupo aberta',
          lastMessageAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        });
      }
    }

    const memberRef = doc(db, 'conversations', convId, 'members', params.myUid);
    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      await setDoc(memberRef, {
        uid: params.myUid,
        displayName: params.myName,
        unreadCount: 0,
        joinedAt: serverTimestamp(),
      });
    }
    return convId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${convId}`);
  }
}

export async function createUnifiedConversation(params: {
  myUid: string;
  myName: string;
  title: string;
  participantUsers?: Array<{ uid: string; displayName: string }>;
  agentIds?: string[];
  initialPreview?: string;
}): Promise<string> {
  const uniqueMembersMap = new Map<string, string>();
  uniqueMembersMap.set(params.myUid, params.myName);
  for (const user of params.participantUsers ?? []) {
    if (user.uid && !uniqueMembersMap.has(user.uid)) {
      uniqueMembersMap.set(user.uid, user.displayName || 'Participante');
    }
  }
  if (uniqueMembersMap.size > 50) {
    throw new Error('Uma conversa compartilhada aceita no máximo 50 pessoas, incluindo você.');
  }
  const participantUids = Array.from(uniqueMembersMap.keys());
  const agentIds = Array.from(new Set((params.agentIds ?? []).filter(Boolean))).slice(0, 12);

  try {
    const convRef = doc(collection(db, 'conversations'));
    const cleanTitle = params.title.trim().slice(0, 120) || 'Nova conversa';
    await setDoc(
      convRef,
      cleanUndefined({
        type: 'group',
        title: cleanTitle,
        participantUids,
        ...(agentIds.length > 0 ? { agentIds } : {}),
        createdBy: params.myUid,
        lastMessagePreview: (params.initialPreview || 'Conversa iniciada').slice(0, 180),
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      }),
    );

    await Promise.all(
      participantUids.map((uid) =>
        setDoc(doc(db, 'conversations', convRef.id, 'members', uid), {
          uid,
          displayName: (uniqueMembersMap.get(uid) || 'Participante').slice(0, 80) || 'Participante',
          unreadCount: 0,
          muted: false,
          joinedAt: serverTimestamp(),
        }),
      ),
    );

    // Notifica convidados humanos na criação de sala compartilhada
    await Promise.all(
      participantUids
        .filter((uid) => uid !== params.myUid)
        .map((recipientUid) =>
          setDoc(doc(db, 'notifications', `invite_${convRef.id.slice(0, 28)}_${recipientUid.slice(0, 32)}`), {
            recipientUid,
            type: 'group',
            title: `${params.myName} convidou você para uma conversa`.slice(0, 120),
            body: `Sala: ${cleanTitle}`.slice(0, 300),
            read: false,
            conversationId: convRef.id,
            targetTab: 'chat',
            senderUid: params.myUid,
            senderName: params.myName.slice(0, 80),
            createdAt: serverTimestamp(),
          }).catch(() => undefined),
        ),
    );

    return convRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'conversations');
  }
}

export async function ensureConversationMember(params: {
  conversationId: string;
  uid: string;
  displayName: string;
}): Promise<void> {
  try {
    const memberRef = doc(db, 'conversations', params.conversationId, 'members', params.uid);
    const snap = await getDoc(memberRef);
    if (!snap.exists()) {
      await setDoc(memberRef, {
        uid: params.uid,
        displayName: params.displayName.slice(0, 80) || 'Participante',
        unreadCount: 0,
        muted: false,
        joinedAt: serverTimestamp(),
      });
    }
  } catch {
    // non-fatal if already handled or permission checked by snapshot
  }
}

export async function setConversationMuted(
  conversationId: string,
  uid: string,
  muted: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', conversationId, 'members', uid), { muted });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${conversationId}/members/${uid}`);
  }
}

export async function addParticipantToConversation(params: {
  conversationId: string;
  targetUid: string;
  targetName: string;
  nextTitle?: string;
  agentIds?: string[];
  invitedByUid?: string;
  invitedByName?: string;
  conversationTitle?: string;
}): Promise<void> {
  try {
    const convRef = doc(db, 'conversations', params.conversationId);
    const convSnap = await getDoc(convRef);
    if (!convSnap.exists()) {
      throw new Error('Esta conversa não está mais disponível.');
    }
    const currentUids = Array.isArray(convSnap.data()?.participantUids)
      ? convSnap.data().participantUids as string[]
      : [];
    if (!currentUids.includes(params.targetUid) && currentUids.length >= 50) {
      throw new Error('Esta conversa já atingiu o limite de 50 pessoas.');
    }

    const memberRef = doc(db, 'conversations', params.conversationId, 'members', params.targetUid);
    const memberSnap = await getDoc(memberRef);
    const batch = writeBatch(db);
    batch.update(
      convRef,
      cleanUndefined({
        type: 'group',
        participantUids: arrayUnion(params.targetUid),
        ...(params.nextTitle ? { title: params.nextTitle.trim().slice(0, 120) } : {}),
        ...(params.agentIds ? { agentIds: Array.from(new Set(params.agentIds)).slice(0, 12) } : {}),
        lastMessagePreview: `${params.targetName.slice(0, 60)} entrou na conversa`.slice(0, 180),
        lastMessageAt: serverTimestamp(),
      }),
    );
    if (!memberSnap.exists()) {
      batch.set(memberRef, {
        uid: params.targetUid,
        displayName: params.targetName.slice(0, 80) || 'Participante',
        unreadCount: 0,
        muted: false,
        joinedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    if (params.invitedByUid && params.targetUid !== params.invitedByUid) {
      await setDoc(
        doc(db, 'notifications', `add_${params.conversationId.slice(0, 28)}_${params.targetUid.slice(0, 32)}`),
        {
          recipientUid: params.targetUid,
          type: 'group',
          title: `${params.invitedByName || 'Participante'} adicionou você a uma conversa`.slice(0, 120),
          body: (params.nextTitle || params.conversationTitle || 'Toque para abrir a conversa no chat').slice(0, 300),
          read: false,
          conversationId: params.conversationId,
          targetTab: 'chat',
          senderUid: params.invitedByUid,
          senderName: (params.invitedByName || 'Participante').slice(0, 80),
          createdAt: serverTimestamp(),
        },
      ).catch(() => undefined);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${params.conversationId}`);
  }
}

export async function updateConversationAgents(params: {
  conversationId: string;
  agentIds: string[];
  promoteToGroup?: boolean;
}): Promise<void> {
  const normalized = Array.from(new Set(params.agentIds.filter(Boolean))).slice(0, 12);
  try {
    await updateDoc(
      doc(db, 'conversations', params.conversationId),
      cleanUndefined({
        ...(params.promoteToGroup ? { type: 'group' } : {}),
        agentIds: normalized,
        lastMessageAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${params.conversationId}`);
  }
}

function normalizeMemoryForFirestore(summary: ConversationMemorySummary): Record<string, unknown> {
  const trimArr = (items: string[] | undefined, maxItems: number) =>
    (items ?? [])
      .map((s) => String(s).trim().slice(0, 210))
      .filter(Boolean)
      .slice(0, maxItems);

  return cleanUndefined({
    mainGoal: (summary.mainGoal || 'Orientação contínua').slice(0, 230),
    contextNotes: trimArr(summary.contextNotes, 8),
    guidanceGiven: trimArr(summary.guidanceGiven, 8),
    openQuestions: trimArr(summary.openQuestions, 5),
    nextSteps: trimArr(summary.nextSteps, 6),
    participatingAgentIds: trimArr(summary.participatingAgentIds, 12),
    autoSummonMuted: Boolean(summary.autoSummonMuted),
    pendingSuggestedAgentId: summary.pendingSuggestedAgentId
      ? summary.pendingSuggestedAgentId.slice(0, 64)
      : undefined,
    updatedAt: (summary.updatedAt || new Date().toISOString()).slice(0, 40),
  });
}

export async function saveConversationMemory(params: {
  conversationId: string;
  memorySummary?: ConversationMemorySummary;
  existingSummonLog?: string[];
  newSummonEntries?: string[];
}): Promise<void> {
  const nextLog = [...(params.existingSummonLog ?? []), ...(params.newSummonEntries ?? [])]
    .map((s) => String(s).trim().slice(0, 210))
    .filter(Boolean)
    .slice(-20);

  const payload = cleanUndefined({
    ...(params.memorySummary ? { memorySummary: normalizeMemoryForFirestore(params.memorySummary) } : {}),
    ...(params.newSummonEntries?.length ? { summonLog: nextLog } : {}),
  });

  if (Object.keys(payload).length === 0) return;
  try {
    await updateDoc(doc(db, 'conversations', params.conversationId), payload);
  } catch {
    // non-fatal memory persistence failure should not block chat delivery
  }
}

export async function promoteLegacyAIThreadToUnifiedConversation(params: {
  myUid: string;
  myName: string;
  title: string;
  agentIds: string[];
  invitees: Array<{ uid: string; displayName: string }>;
  recentMessages: Array<{
    role: 'user' | 'assistant';
    content: string;
    agentId?: string;
  }>;
}): Promise<string> {
  const lastMsg = params.recentMessages[params.recentMessages.length - 1];
  const convId = await createUnifiedConversation({
    myUid: params.myUid,
    myName: params.myName,
    title: params.title,
    participantUsers: params.invitees,
    agentIds: params.agentIds,
    initialPreview: lastMsg ? lastMsg.content.slice(0, 180) : 'Conversa compartilhada iniciada',
  });

  for (const msg of params.recentMessages.slice(-12)) {
    const cleanBody = msg.content.trim().slice(0, 8000);
    if (!cleanBody) continue;
    await sendChatMessage({
      conversationId: convId,
      senderUid: params.myUid,
      senderName: params.myName,
      body: cleanBody,
      ...(msg.role === 'assistant' ? { body: `[Trecho de conversa anterior com a IA]\n${cleanBody}` } : {}),
      notifyParticipants: false,
    });
  }
  return convId;
}

export async function sendChatMessage(params: {
  conversationId: string;
  senderUid: string;
  senderName: string;
  body: string;
  agentId?: string;
  messageId?: string;
  citationIds?: string[];
  replyToId?: string;
  replyToPreview?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  notifyParticipants?: boolean;
  mentionedUids?: string[];
}): Promise<string> {
  try {
    const msgRef = params.messageId && /^[a-zA-Z0-9_-]{4,128}$/.test(params.messageId)
      ? doc(db, 'conversations', params.conversationId, 'messages', params.messageId)
      : doc(collection(db, 'conversations', params.conversationId, 'messages'));
    await setDoc(
      msgRef,
      cleanUndefined({
        senderUid: params.senderUid,
        senderName: params.senderName.trim().slice(0, 80) || 'Participante',
        body: params.body.trim().slice(0, 8000),
        agentId: params.agentId || undefined,
        citationIds: params.citationIds?.slice(0, 8),
        replyToId: params.replyToId || undefined,
        replyToPreview: params.replyToPreview ? params.replyToPreview.slice(0, 160) : undefined,
        attachmentUrl: params.attachmentUrl ? params.attachmentUrl.slice(0, 500) : undefined,
        attachmentName: params.attachmentName ? params.attachmentName.slice(0, 180) : undefined,
        reactions: [] as string[],
        createdAt: serverTimestamp(),
      }),
    );
    await updateDoc(doc(db, 'conversations', params.conversationId), {
      lastMessagePreview: params.body.trim().slice(0, 180),
      lastMessageAt: serverTimestamp(),
    }).catch((metaError) => {
      console.warn('Mensagem salva, mas não foi possível atualizar o resumo da conversa:', metaError);
    });

    // Notifica os demais participantes e incrementa unreadCount sem bloquear o envio.
    try {
      if (params.notifyParticipants === false) return msgRef.id;
      const conversationSnap = await getDoc(doc(db, 'conversations', params.conversationId));
      const participantUids = conversationSnap.exists()
        ? (conversationSnap.data().participantUids as string[] | undefined) ?? []
        : [];
      const mentionedSet = new Set(params.mentionedUids ?? []);
      const targets = participantUids.filter((uid) => uid && uid !== params.senderUid);
      // Prioriza menções, mas não descarta silenciosamente participantes de grupos grandes.
      const orderedTargets = [
        ...targets.filter((uid) => mentionedSet.has(uid)),
        ...targets.filter((uid) => !mentionedSet.has(uid)),
      ];

      // Processa em lotes para limitar concorrência sem impor teto de 40 destinatários.
      for (let offset = 0; offset < orderedTargets.length; offset += 40) {
        const batchTargets = orderedTargets.slice(offset, offset + 40);
        await Promise.all(
          batchTargets.map(async (recipientUid) => {
            const notificationId = `msg_${msgRef.id.slice(0, 40)}_${recipientUid.slice(0, 60)}`;
            const notificationRef = doc(db, 'notifications', notificationId);
            const existingNotification = await getDoc(notificationRef).catch(() => null);
            if (existingNotification?.exists()) return;

            const memberRef = doc(db, 'conversations', params.conversationId, 'members', recipientUid);
          const memberSnap = await getDoc(memberRef).catch(() => null);
          const isMuted = Boolean(memberSnap?.exists() && memberSnap.data()?.muted === true);
          const isMentioned = mentionedSet.has(recipientUid);

          if (!isMuted || isMentioned) {
            await updateDoc(memberRef, { unreadCount: increment(1) }).catch(() => undefined);
          }

          if (isMuted && !isMentioned) {
            return;
          }

            await setDoc(
              notificationRef,
              cleanUndefined({
                recipientUid,
                type: 'message',
                title: isMentioned
                  ? `${params.senderName} mencionou você`
                  : `Nova mensagem de ${params.senderName}`,
                body: params.body.trim().slice(0, 300) || 'Você recebeu um anexo.',
                read: false,
                conversationId: params.conversationId,
                messageId: msgRef.id,
                senderUid: params.senderUid,
                senderName: params.senderName.slice(0, 80),
                createdAt: serverTimestamp(),
              }),
            );
          }),
        );
      }
    } catch (notificationError) {
      console.warn('Mensagem enviada, mas não foi possível criar a notificação:', notificationError);
    }

    return msgRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${params.conversationId}/messages`);
  }
}

export async function toggleMessageReaction(
  conversationId: string,
  messageId: string,
  currentReactions: string[],
  token: string,
): Promise<void> {
  try {
    const next = currentReactions.includes(token)
      ? currentReactions.filter((r) => r !== token)
      : [...currentReactions.slice(0, 19), token];
    await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
      reactions: next,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${conversationId}/messages/${messageId}`);
  }
}

export async function blockUser(blockerUid: string, blockedUid: string, blockedName: string): Promise<void> {
  const id = `${blockerUid}_${blockedUid}`;
  try {
    await setDoc(doc(db, 'blocked_users', id), {
      blockerUid,
      blockedUid,
      blockedName: blockedName.slice(0, 80),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `blocked_users/${id}`);
  }
}

// Library
export async function toggleLibraryFavorite(uid: string, item: EducationalContent): Promise<boolean> {
  const favId = `${uid}_${item.id}`;
  const ref = doc(db, 'library_favorites', favId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    } else {
      await setDoc(ref, {
        uid,
        contentId: item.id,
        title: item.title.slice(0, 180),
        createdAt: serverTimestamp(),
      });
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `library_favorites/${favId}`);
  }
}

export async function createEducationalContent(
  input: Omit<EducationalContent, 'id' | 'createdAt' | 'isDemo'>,
): Promise<string> {
  try {
    const ref = doc(collection(db, 'educational_contents'));
    await setDoc(
      ref,
      cleanUndefined({
        ...input,
        isDemo: false,
        createdAt: serverTimestamp(),
      }),
    );
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'educational_contents');
  }
}

export async function upsertEditorialContent(
  actorUid: string,
  item: Omit<EducationalContent, 'createdAt'>,
): Promise<void> {
  const ref = doc(db, 'educational_contents', item.id);
  try {
    const existing = await getDoc(ref);
    const payload = cleanUndefined({
      title: item.title.slice(0, 180),
      summary: item.summary.slice(0, 400),
      body: item.body.slice(0, 12000),
      category: item.category.slice(0, 80),
      contentType: item.contentType,
      author: item.author.slice(0, 120),
      agentId: item.agentId?.slice(0, 64),
      collaborativeAgents: item.collaborativeAgents?.slice(0, 12),
      themes: item.themes?.slice(0, 10),
      sourceName: item.sourceName.slice(0, 160),
      sourceUrl: item.sourceUrl?.slice(0, 500),
      publishedAt: item.publishedAt.slice(0, 40),
      scheduledFor: item.scheduledFor?.slice(0, 40),
      scheduleSlot: item.scheduleSlot,
      calendarDay: item.calendarDay,
      status: item.status ?? 'draft',
      requiresEditorialValidation: item.requiresEditorialValidation,
      validationStatus: item.validationStatus,
      technicalReviewer: item.technicalReviewer?.slice(0, 120),
      references: item.references?.slice(0, 10),
      relatedContentIds: item.relatedContentIds?.slice(0, 10),
      imageUrl: item.imageUrl?.slice(0, 500),
      expandedImageUrl: item.expandedImageUrl?.slice(0, 500),
      editorialNote: item.editorialNote?.slice(0, 500),
      isOutdated: Boolean(item.isOutdated),
      isDemo: false,
      createdByUid: existing.exists()
        ? String(existing.data()?.createdByUid || actorUid)
        : actorUid,
      createdAt: existing.exists() ? existing.data()?.createdAt : serverTimestamp(),
    });
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `educational_contents/${item.id}`);
  }
}

export async function updateEditorialContentWorkflow(
  contentId: string,
  actorUid: string,
  patch: Partial<EducationalContent>,
): Promise<void> {
  try {
    await updateDoc(
      doc(db, 'educational_contents', contentId),
      cleanUndefined({
        status: patch.status,
        validationStatus: patch.validationStatus,
        scheduledFor: patch.scheduledFor,
        publishedAt: patch.publishedAt,
        technicalReviewer: patch.technicalReviewer,
        editorialNote: patch.editorialNote,
        isOutdated: patch.isOutdated,
      }),
    );
    await setDoc(doc(collection(db, 'audit_logs')), {
      actorUid,
      action: `editorial:${patch.status || patch.validationStatus || 'update'}`,
      targetPath: `educational_contents/${contentId}`,
      details: patch.editorialNote ? patch.editorialNote.slice(0, 300) : undefined,
      createdAt: serverTimestamp(),
    }).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `educational_contents/${contentId}`);
  }
}

export async function syncEditorialCatalogToFirestore(
  actorUid: string,
  items: EditorialCatalogItem[],
): Promise<{ synced: number; errors: number }> {
  let synced = 0;
  let errors = 0;
  for (const item of items) {
    try {
      await upsertEditorialContent(actorUid, {
        ...item,
        createdByUid: actorUid,
      });
      synced += 1;
    } catch {
      errors += 1;
    }
  }
  return { synced, errors };
}

// Professionals
export async function submitProfessionalListing(
  input: Omit<ProfessionalProfile, 'id' | 'verificationStatus' | 'verifiedBy' | 'isDemo' | 'createdAt'>,
): Promise<string> {
  try {
    const ref = doc(collection(db, 'professionals'));
    await setDoc(
      ref,
      cleanUndefined({
        ...input,
        verificationStatus: 'pending',
        isDemo: false,
        createdAt: serverTimestamp(),
      }),
    );
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'professionals');
  }
}

export async function adminVerifyProfessional(
  profId: string,
  adminUid: string,
  status: 'verified' | 'rejected',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'professionals', profId), {
      verificationStatus: status,
      verifiedBy: adminUid,
    });
    await setDoc(doc(collection(db, 'audit_logs')), {
      actorUid: adminUid,
      action: `professional:${status}`,
      targetPath: `professionals/${profId}`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `professionals/${profId}`);
  }
}

export async function deleteOwnProfessionalListing(profId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'professionals', profId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `professionals/${profId}`);
  }
}

export async function listAuditLogs(): Promise<Array<{ id: string; actorUid: string; action: string; targetPath: string; details?: string }>> {
  try {
    const snap = await getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(40)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as { actorUid: string; action: string; targetPath: string; details?: string }),
    }));
  } catch {
    return [];
  }
}

// Events
export async function createCommunityEvent(
  input: Omit<CommunityEvent, 'id' | 'registeredCount' | 'isDemo' | 'createdAt'>,
): Promise<string> {
  try {
    const ref = doc(collection(db, 'events'));
    await setDoc(
      ref,
      cleanUndefined({
        ...input,
        registeredCount: 0,
        isDemo: false,
        createdAt: serverTimestamp(),
      }),
    );
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'events');
  }
}

export async function toggleEventRegistration(params: {
  event: CommunityEvent;
  uid: string;
  displayName: string;
  showInPublicList: boolean;
}): Promise<boolean> {
  const regRef = doc(db, 'events', params.event.id, 'registrations', params.uid);
  const eventRef = doc(db, 'events', params.event.id);
  try {
    const [snap, eventSnap] = await Promise.all([getDoc(regRef), getDoc(eventRef)]);
    const currentRegistered = eventSnap.exists()
      ? Number(eventSnap.data()?.registeredCount ?? params.event.registeredCount)
      : params.event.registeredCount;
    const batch = writeBatch(db);
    if (snap.exists()) {
      batch.delete(regRef);
      batch.update(eventRef, {
        registeredCount: Math.max(0, currentRegistered - 1),
      });
      await batch.commit();
      return false;
    } else {
      batch.set(regRef, {
        uid: params.uid,
        displayName: params.displayName.slice(0, 80) || 'Participante',
        showInPublicList: params.showInPublicList,
        registeredAt: serverTimestamp(),
      });
      batch.update(eventRef, {
        registeredCount: currentRegistered + 1,
      });
      await batch.commit();

      await setDoc(doc(db, 'notifications', `evt_reg_${params.event.id.slice(0, 28)}_${params.uid.slice(0, 32)}`), {
        recipientUid: params.uid,
        type: 'event',
        title: `Inscrição confirmada: ${params.event.title}`.slice(0, 120),
        body: `Data: ${params.event.startsAt} · ${params.event.locationOrLink}`.slice(0, 300),
        read: false,
        eventId: params.event.id,
        targetTab: 'events',
        createdAt: serverTimestamp(),
      }).catch(() => undefined);
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `events/${params.event.id}/registrations/${params.uid}`);
  }
}

// Reports & Moderation
export async function createReport(params: {
  reporterUid: string;
  targetType: ModerationReport['targetType'];
  targetId: string;
  reason: string;
}): Promise<void> {
  try {
    const ref = doc(collection(db, 'reports'));
    await setDoc(ref, {
      reporterUid: params.reporterUid,
      targetType: params.targetType,
      targetId: params.targetId,
      reason: params.reason.trim().slice(0, 500),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'reports');
  }
}

export async function resolveModerationReport(params: {
  reportId: string;
  reviewerUid: string;
  status: 'resolved' | 'dismissed';
  resolutionNote: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', params.reportId), {
      status: params.status,
      reviewedByUid: params.reviewerUid,
      resolutionNote: params.resolutionNote.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(collection(db, 'audit_logs')), {
      actorUid: params.reviewerUid,
      action: `report:${params.status}`,
      targetPath: `reports/${params.reportId}`,
      details: params.resolutionNote.trim().slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${params.reportId}`);
  }
}

export async function adminModeratePost(
  postId: string,
  reviewerUid: string,
  moderationStatus: 'published' | 'removed',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      moderationStatus,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(collection(db, 'audit_logs')), {
      actorUid: reviewerUid,
      action: `post:${moderationStatus}`,
      targetPath: `posts/${postId}`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function adminUpdateUserRole(targetUid: string, adminUid: string, role: UserRole): Promise<void> {
  try {
    await setDoc(doc(db, 'roles', targetUid), {
      uid: targetUid,
      role,
      assignedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(collection(db, 'audit_logs')), {
      actorUid: adminUid,
      action: `role:${role}`,
      targetPath: `roles/${targetUid}`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `roles/${targetUid}`);
  }
}

// AI Threads persistence
export async function createAIConversation(ownerUid: string, title: string): Promise<string> {
  try {
    const ref = doc(collection(db, 'ai_conversations'));
    await setDoc(ref, {
      ownerUid,
      title: title.trim().slice(0, 140) || 'Nova conversa',
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'ai_conversations');
  }
}

export async function appendAIMessage(
  convId: string,
  msg: Omit<AIMessage, 'id' | 'createdAt'> & { messageId?: string },
): Promise<string> {
  try {
    const msgRef = msg.messageId && /^[a-zA-Z0-9_-]{4,128}$/.test(msg.messageId)
      ? doc(db, 'ai_conversations', convId, 'messages', msg.messageId)
      : doc(collection(db, 'ai_conversations', convId, 'messages'));
    await setDoc(
      msgRef,
      cleanUndefined({
        role: msg.role,
        content: msg.content.slice(0, 8000),
        modelUsed: msg.modelUsed ? msg.modelUsed.slice(0, 120) : undefined,
        fallbackUsed: msg.fallbackUsed,
        citations: msg.citations?.slice(0, 8),
        citationIds: msg.citationIds?.slice(0, 8),
        attachmentUrl: msg.attachmentUrl ? msg.attachmentUrl.slice(0, 500) : undefined,
        attachmentName: msg.attachmentName ? msg.attachmentName.slice(0, 180) : undefined,
        createdAt: serverTimestamp(),
      }),
    );
    await updateDoc(doc(db, 'ai_conversations', convId), {
      updatedAt: serverTimestamp(),
    }).catch((metaError) => {
      console.warn('Mensagem da IA salva, mas não foi possível atualizar updatedAt:', metaError);
    });
    return msgRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ai_conversations/${convId}/messages`);
  }
}

export async function saveAIConversationMemory(params: {
  convId: string;
  memorySummary?: ConversationMemorySummary;
  existingSummonLog?: string[];
  newSummonEntries?: string[];
}): Promise<void> {
  const nextLog = [...(params.existingSummonLog ?? []), ...(params.newSummonEntries ?? [])]
    .map((s) => String(s).trim().slice(0, 210))
    .filter(Boolean)
    .slice(-20);

  const payload = cleanUndefined({
    ...(params.memorySummary ? { memorySummary: normalizeMemoryForFirestore(params.memorySummary) } : {}),
    ...(params.newSummonEntries?.length ? { summonLog: nextLog } : {}),
    updatedAt: serverTimestamp(),
  });

  if (!params.memorySummary && !params.newSummonEntries?.length) return;
  try {
    await updateDoc(doc(db, 'ai_conversations', params.convId), payload);
  } catch {
    // non-fatal memory update
  }
}

export async function deleteAIConversation(convId: string): Promise<void> {
  try {
    const msgs = await getDocs(query(collection(db, 'ai_conversations', convId, 'messages'), limit(100)));
    for (const m of msgs.docs) {
      await deleteDoc(m.ref);
    }
    await deleteDoc(doc(db, 'ai_conversations', convId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `ai_conversations/${convId}`);
  }
}

export async function createUserNotification(
  recipientUid: string,
  type: NotificationItem['type'],
  title: string,
  body: string,
): Promise<void> {
  try {
    await setDoc(doc(collection(db, 'notifications')), {
      recipientUid,
      type,
      title: title.slice(0, 120),
      body: body.slice(0, 300),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // non-fatal notification failure
  }
}

export async function createSelfAgentReplyNotification(params: {
  recipientUid: string;
  conversationId: string;
  messageId: string;
  agentName: string;
  agentId: string;
  body: string;
}): Promise<void> {
  try {
    const notifId = `self_agent_${params.messageId.slice(0, 40)}_${params.recipientUid.slice(0, 40)}`;
    await setDoc(
      doc(db, 'notifications', notifId),
      cleanUndefined({
        recipientUid: params.recipientUid,
        type: 'message',
        title: `${params.agentName} respondeu na conversa`,
        body: params.body.trim().slice(0, 300) || 'Nova resposta disponível.',
        read: false,
        conversationId: params.conversationId,
        messageId: params.messageId,
        agentId: params.agentId.slice(0, 64),
        senderUid: params.recipientUid,
        senderName: params.agentName.slice(0, 80),
        createdAt: serverTimestamp(),
      }),
    );
  } catch {
    // non-fatal notification failure
  }
}

export async function createDailyEditorialDigestNotification(params: {
  uid: string;
  dateKey: string;
  publishedItems: EducationalContent[];
  notifyEditorial?: boolean;
}): Promise<void> {
  if (params.notifyEditorial === false || params.publishedItems.length === 0) return;
  const safeDate = params.dateKey.replace(/[^a-zA-Z0-9_-]/g, '_');
  const notifId = `editorial_${safeDate}_${params.uid.slice(0, 48)}`;
  const ref = doc(db, 'notifications', notifId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) return;
    const count = params.publishedItems.length;
    const sampleTitles = params.publishedItems
      .slice(0, 2)
      .map((i) => i.title)
      .join(' • ');
    await setDoc(
      ref,
      cleanUndefined({
        recipientUid: params.uid,
        type: 'content',
        title:
          count === 1
            ? 'Novo conteúdo publicado pelos agentes'
            : `${count} novos conteúdos publicados hoje na Biblioteca`,
        body: sampleTitles.slice(0, 300),
        read: false,
        contentId: params.publishedItems[0].id,
        agentId: params.publishedItems[0].agentId,
        targetTab: 'library',
        createdAt: serverTimestamp(),
      }),
    );
  } catch {
    // non-fatal daily digest notification failure
  }
}

export async function syncModeratorReportNotifications(uid: string): Promise<void> {
  try {
    const snap = await getDocs(
      query(collection(db, 'reports'), where('status', 'in', ['open', 'reviewing']), limit(15)),
    );
    await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data() as Omit<ModerationReport, 'id'>;
        const notifId = `mod_rep_${d.id.slice(0, 36)}_${uid.slice(0, 36)}`;
        const notifRef = doc(db, 'notifications', notifId);
        const existing = await getDoc(notifRef).catch(() => null);
        if (existing?.exists()) return;
        await setDoc(notifRef, {
          recipientUid: uid,
          type: 'moderation',
          title: `Denúncia aberta (${data.targetType})`.slice(0, 120),
          body: String(data.reason || 'Item aguardando análise da moderação.').slice(0, 300),
          read: false,
          targetTab: 'admin',
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
      }),
    );
  } catch {
    // non-fatal moderation sync
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

export async function markConversationNotificationsRead(
  notifications: NotificationItem[],
  conversationId: string,
): Promise<void> {
  const unread = notifications.filter((n) => !n.read && n.conversationId === conversationId);
  if (unread.length === 0) return;
  await Promise.all(
    unread.map((n) => updateDoc(doc(db, 'notifications', n.id), { read: true }).catch(() => undefined)),
  );
}

export async function markAllNotificationsRead(notifications: NotificationItem[]): Promise<void> {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0) return;
  await Promise.all(
    unread.map((n) => updateDoc(doc(db, 'notifications', n.id), { read: true }).catch(() => undefined)),
  );
}

export async function deleteAllMyUserData(uid: string): Promise<void> {
  try {
    const childSnap = await getDocs(
      query(collection(db, 'children_private_profiles'), where('parentUid', '==', uid), limit(50)),
    );
    for (const d of childSnap.docs) await deleteDoc(d.ref);

    const savedSnap = await getDocs(query(collection(db, 'saved_posts'), where('uid', '==', uid), limit(50)));
    for (const d of savedSnap.docs) await deleteDoc(d.ref);

    const favSnap = await getDocs(query(collection(db, 'library_favorites'), where('uid', '==', uid), limit(50)));
    for (const d of favSnap.docs) await deleteDoc(d.ref);

    const aiSnap = await getDocs(query(collection(db, 'ai_conversations'), where('ownerUid', '==', uid), limit(50)));
    for (const d of aiSnap.docs) {
      await deleteAIConversation(d.id);
    }

    const notifSnap = await getDocs(
      query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(50)),
    );
    for (const d of notifSnap.docs) await deleteDoc(d.ref);

    const consentSnap = await getDocs(
      query(collection(db, 'consent_records'), where('uid', '==', uid), limit(50)),
    );
    for (const d of consentSnap.docs) await deleteDoc(d.ref);

    await deleteDoc(doc(db, 'profiles_private', uid));
    await deleteDoc(doc(db, 'profiles_public', uid));

    if (auth.currentUser && auth.currentUser.uid === uid) {
      try {
        await auth.currentUser.delete();
      } catch (authError) {
        const code = (authError as { code?: string })?.code ?? '';
        if (code === 'auth/requires-recent-login') {
          throw new Error(
            'Seus dados do aplicativo foram apagados, mas para remover a conta de acesso faça login novamente e repita a exclusão.',
          );
        }
        throw authError;
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('dados do aplicativo foram apagados')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, `profiles_public/${uid}`);
  }
}
