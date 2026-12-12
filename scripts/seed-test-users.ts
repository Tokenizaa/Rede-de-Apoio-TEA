// Connect to emulators BEFORE any firebase-admin imports
process.env.FIRESTORE_EMULATOR_HOST = 'localhost:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = 'localhost:9099';

async function main() {
  // Dynamic imports inside async function to ensure env vars are set first
  const { initializeApp, getApps, getApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore, Timestamp } = await import('firebase-admin/firestore');

  const PROJECT_ID = 'demo-rede-apoio-tea';

  // Initialize Admin SDK for emulator
  let app;
  if (getApps().length === 0) {
    app = initializeApp({
      projectId: PROJECT_ID,
    }, 'test-seed');
    console.log('✅ Firebase app initialized');
  } else {
    app = getApps()[0];
    console.log('✅ Using existing Firebase app');
  }

  // Explicitly pass the app instance
  const auth = getAuth(app);
  const db = getFirestore(app);

  console.log('✅ Auth and Firestore initialized');

  interface TestUser {
    email: string;
    password: string;
    displayName: string;
    role: 'superadmin' | 'admin' | 'moderator' | 'professional' | 'caregiver';
    emailVerified: boolean;
    customClaims?: Record<string, unknown>;
  }

  const TEST_USERS: TestUser[] = [
    {
      email: 'admin@teste.com',
      password: 'senha123',
      displayName: 'Admin Teste',
      role: 'admin',
      emailVerified: true,
    },
    {
      email: 'moderador@teste.com',
      password: 'senha123',
      displayName: 'Moderador Teste',
      role: 'moderator',
      emailVerified: true,
    },
    {
      email: 'profissional@teste.com',
      password: 'senha123',
      displayName: 'Dr. João Silva',
      role: 'professional',
      emailVerified: true,
    },
    {
      email: 'cuidador@teste.com',
      password: 'senha123',
      displayName: 'Maria Cuidadora',
      role: 'caregiver',
      emailVerified: true,
    },
    {
      email: 'cuidador2@teste.com',
      password: 'senha123',
      displayName: 'Pedro Cuidador',
      role: 'caregiver',
      emailVerified: true,
    },
    {
      email: 'familia@teste.com',
      password: 'senha123',
      displayName: 'Família Silva',
      role: 'caregiver',
      emailVerified: true,
    },
  ];

  async function createTestUsers() {
    console.log('🌱 Criando usuários de teste...\n');

    for (const user of TEST_USERS) {
      try {
        // Create or get user
        let userRecord;
        try {
          userRecord = await auth.getUserByEmail(user.email);
          console.log(`👤 Usuário já existe: ${user.email}`);
        } catch {
          userRecord = await auth.createUser({
            email: user.email,
            password: user.password,
            displayName: user.displayName,
            emailVerified: user.emailVerified,
          });
          console.log(`✅ Criado: ${user.email} (${user.role})`);
        }

        // Set custom claims for role
        await auth.setCustomUserClaims(userRecord.uid, {
          role: user.role,
        });

        // Create role document in Firestore
        await db.collection('roles').doc(userRecord.uid).set({
          uid: userRecord.uid,
          role: user.role,
          assignedBy: 'system-seed',
          updatedAt: Timestamp.now(),
        });

        // Create user profile
        await db.collection('users').doc(userRecord.uid).set({
          uid: userRecord.uid,
          email: user.email,
          displayName: user.displayName,
          role: user.role,
          emailVerified: user.emailVerified,
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });

        console.log(`   📋 Perfil e role criados para ${user.email}`);
      } catch (error) {
        console.error(`❌ Erro ao criar ${user.email}:`, error);
      }
    }
  }

  async function createTestChildrenProfiles() {
    console.log('\n👶 Criando perfis de crianças de teste...');

    const caregiver1 = await auth.getUserByEmail('cuidador@teste.com');
    const caregiver2 = await auth.getUserByEmail('familia@teste.com');

    const children = [
      {
        parentUid: caregiver1.uid,
        name: 'Lucas',
        birthDate: Timestamp.fromDate(new Date('2018-03-15')),
        diagnosis: 'TEA Nível 1',
        supportNeeds: ['Comunicação alternativa', 'Rotina visual', 'Regulação sensorial'],
        medications: [],
        allergies: ['Látex'],
        emergencyContact: 'Maria Cuidadora - (11) 99999-1111',
        notes: 'Responde bem a pranchas de CAA. Sensível a ruídos altos.',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      },
      {
        parentUid: caregiver1.uid,
        name: 'Ana',
        birthDate: Timestamp.fromDate(new Date('2020-07-22')),
        diagnosis: 'TEA Nível 2',
        supportNeeds: ['Comunicação não-verbal', 'Suporte motor', 'Alimentação seletiva'],
        medications: ['Risperidona 0.5mg'],
        allergies: [],
        emergencyContact: 'Maria Cuidadora - (11) 99999-1111',
        notes: 'Usa PECS. Necessita supervisão constante.',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      },
      {
        parentUid: caregiver2.uid,
        name: 'Rafael',
        birthDate: Timestamp.fromDate(new Date('2019-11-05')),
        diagnosis: 'TEA Nível 1',
        supportNeeds: ['Habilidades sociais', 'Regulação emocional', 'Organização'],
        medications: [],
        allergies: ['Corante amarelo'],
        emergencyContact: 'Família Silva - (11) 99999-2222',
        notes: 'Interesse especial em dinossauros. Boa comunicação verbal.',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      },
    ];

    for (const child of children) {
      const docRef = await db.collection('children_private_profiles').add(child);
      console.log(`✅ Criança criada: ${child.name} (${docRef.id})`);
    }
  }

  async function createTestConversations() {
    console.log('\n💬 Criando conversas de teste...');

    const admin = await auth.getUserByEmail('admin@teste.com');
    const caregiver1 = await auth.getUserByEmail('cuidador@teste.com');
    const caregiver2 = await auth.getUserByEmail('familia@teste.com');
    const professional = await auth.getUserByEmail('profissional@teste.com');

    // Direct conversation between caregivers
    const directConv = await db.collection('conversations').add({
      type: 'direct',
      members: [caregiver1.uid, caregiver2.uid],
      createdBy: caregiver1.uid,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      lastMessage: {
        content: 'Oi! Tudo bem com o Lucas?',
        senderId: caregiver2.uid,
        createdAt: Timestamp.now(),
      },
    });

    await db.collection('conversations').doc(directConv.id).collection('messages').add({
      role: 'user',
      content: 'Oi! Tudo bem com o Lucas?',
      senderId: caregiver2.uid,
      createdAt: Timestamp.fromDate(new Date(Date.now() - 3600000)),
    });

    await db.collection('conversations').doc(directConv.id).collection('messages').add({
      role: 'user',
      content: 'Oi! Ele está bem, dormiu melhor ontem.',
      senderId: caregiver1.uid,
      createdAt: Timestamp.fromDate(new Date(Date.now() - 1800000)),
    });

    console.log(`✅ Conversa direta criada: ${directConv.id}`);

    // Group conversation
    const groupConv = await db.collection('groups').add({
      name: 'Grupo de Apoio TEA - Famílias',
      description: 'Espaço para troca de experiências entre famílias',
      type: 'support_group',
      members: [caregiver1.uid, caregiver2.uid, professional.uid],
      admins: [professional.uid],
      createdBy: professional.uid,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      lastMessage: {
        content: 'Bem-vindos ao grupo!',
        senderId: professional.uid,
        createdAt: Timestamp.now(),
      },
    });

    await db.collection('groups').doc(groupConv.id).collection('messages').add({
      role: 'assistant',
      content: 'Bem-vindos ao grupo de apoio! Aqui podemos compartilhar experiências, dúvidas e conquistas. 💙',
      senderId: professional.uid,
      agentId: 'helena',
      createdAt: Timestamp.fromDate(new Date(Date.now() - 7200000)),
    });

    await db.collection('groups').doc(groupConv.id).collection('messages').add({
      role: 'user',
      content: 'Obrigada por criar esse espaço!',
      senderId: caregiver1.uid,
      createdAt: Timestamp.fromDate(new Date(Date.now() - 3600000)),
    });

    console.log(`✅ Grupo criado: ${groupConv.id}`);

    // AI conversation (direct with assistant)
    const aiConv = await db.collection('ai_conversations').add({
      userId: caregiver1.uid,
      title: 'Dúvidas sobre CIPTEA',
      agentId: 'direitos-legislacao',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    await db.collection('ai_conversations').doc(aiConv.id).collection('messages').add({
      role: 'user',
      content: 'Como faço para emitir a CIPTEA?',
      createdAt: Timestamp.fromDate(new Date(Date.now() - 1800000)),
    });

    await db.collection('ai_conversations').doc(aiConv.id).collection('messages').add({
      role: 'assistant',
      content: 'A CIPTEA (Carteira de Identificação da Pessoa com Transtorno do Espectro Autista) é emitida gratuitamente...',
      modelUsed: 'Marina · nvidia/nemotron-3.5-lightning-30b-a3b',
      fallbackUsed: false,
      citations: ['Lei Romeo Mion (Lei nº 13.977/2020)'],
      createdAt: Timestamp.fromDate(new Date(Date.now() - 900000)),
    });

    console.log(`✅ Conversa IA criada: ${aiConv.id}`);
  }

  async function createTestPosts() {
    console.log('\n📝 Criando posts de teste no feed...');

    const admin = await auth.getUserByEmail('admin@teste.com');
    const professional = await auth.getUserByEmail('profissional@teste.com');

    const posts = [
      {
        authorId: professional.uid,
        authorName: 'Dr. João Silva',
        authorRole: 'professional',
        content: 'Dica importante: A rotina visual ajuda muito crianças com TEA a entender o que vem a seguir, reduzindo ansiedade. Use imagens ou pictogramas para montar a rotina do dia! 📅',
        type: 'tip',
        status: 'published',
        tags: ['rotina', 'ansiedade', 'dica'],
        publishedAt: Timestamp.fromDate(new Date(Date.now() - 86400000)),
        createdAt: Timestamp.fromDate(new Date(Date.now() - 86400000)),
        updatedAt: Timestamp.fromDate(new Date(Date.now() - 86400000)),
        likesCount: 12,
        commentsCount: 3,
      },
      {
        authorId: admin.uid,
        authorName: 'Admin Teste',
        authorRole: 'admin',
        content: '📢 Novo recurso disponível: Agora vocês podem conversar diretamente com nossos agentes especialistas no chat! Basta abrir uma conversa e escolher o agente.',
        type: 'announcement',
        status: 'published',
        tags: ['novidade', 'chat', 'agentes'],
        publishedAt: Timestamp.fromDate(new Date(Date.now() - 43200000)),
        createdAt: Timestamp.fromDate(new Date(Date.now() - 43200000)),
        updatedAt: Timestamp.fromDate(new Date(Date.now() - 43200000)),
        likesCount: 25,
        commentsCount: 8,
      },
      {
        authorId: professional.uid,
        authorName: 'Dr. João Silva',
        authorRole: 'professional',
        content: 'Lembrete: A Lei Berenice Piana (Lei nº 12.764/2012) garante atendimento multiprofissional pelo SUS. Conheça seus direitos! ⚖️',
        type: 'rights_info',
        status: 'published',
        tags: ['direitos', 'lei', 'sus'],
        publishedAt: Timestamp.fromDate(new Date(Date.now() - 21600000)),
        createdAt: Timestamp.fromDate(new Date(Date.now() - 21600000)),
        updatedAt: Timestamp.fromDate(new Date(Date.now() - 21600000)),
        likesCount: 18,
        commentsCount: 5,
      },
    ];

    for (const post of posts) {
      const docRef = await db.collection('posts').add(post);
      console.log(`✅ Post criado: ${docRef.id}`);
    }
  }

  async function createTestProfessional() {
    console.log('\n👨‍⚕️ Criando perfil profissional de teste...');

    const professional = await auth.getUserByEmail('profissional@teste.com');

    await db.collection('professionals').doc(professional.uid).set({
      uid: professional.uid,
      fullName: 'Dr. João Silva',
      email: 'profissional@teste.com',
      crp: '06/123456',
      specialty: 'Neuropsicologia / TEA',
      clinicName: 'Clínica Desenvolver',
      clinicAddress: 'Av. Paulista, 1000 - São Paulo/SP',
      phone: '(11) 3333-4444',
      bio: 'Especialista em avaliação e intervenção no Transtorno do Espectro Autista com 15 anos de experiência.',
      verificationStatus: 'verified',
      verifiedAt: Timestamp.now(),
      verifiedBy: 'admin@teste.com',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    console.log('✅ Perfil profissional criado');
  }

  try {
    console.log('🚀 Iniciando seed de dados de teste para Firebase Emulator\n');
    console.log('📋 Configuração:');
    console.log('   - Auth Emulator: localhost:9099');
    console.log('   - Firestore Emulator: localhost:8080');
    console.log('   - Project ID: demo-rede-apoio-tea\n');

    await createTestUsers();
    await createTestChildrenProfiles();
    await createTestConversations();
    await createTestPosts();
    await createTestProfessional();

    console.log('\n✨ Seed concluído com sucesso!');
    console.log('\n📋 Credenciais de teste:');
    console.log('   Admin:       admin@teste.com       / senha123');
    console.log('   Moderador:   moderador@teste.com   / senha123');
    console.log('   Profissional: profissional@teste.com / senha123');
    console.log('   Cuidador 1:  cuidador@teste.com    / senha123');
    console.log('   Cuidador 2:  cuidador2@teste.com   / senha123');
    console.log('   Família:     familia@teste.com     / senha123');
    console.log('\n🌐 Emulator UI: http://localhost:4000');
  } catch (error) {
    console.error('❌ Erro durante o seed:', error);
    process.exit(1);
  }
}

main();