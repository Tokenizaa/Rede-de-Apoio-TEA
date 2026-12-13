export interface ChatSpecialistAgent {
  id: string;
  name: string;
  specialty: string;
  description: string;
  avatarUrl?: string;
  initials: string;
  accentBg: string;
  accentFg: string;
  suggestedPrompts: string[];
}

export const SPECIALIST_AGENT_CATALOG: ChatSpecialistAgent[] = [
  {
    id: 'stella',
    name: 'Stella',
    specialty: 'Orientação geral',
    avatarUrl: '/src/assets/images/agent_helena_1797047782758.jpg',
    initials: 'ST',
    accentBg: '#DCE8E2',
    accentFg: '#0E5B4B',
    description:
      'Coordena os temas iniciais, organiza a continuidade da conversa e aciona especialistas quando necessário.',
    suggestedPrompts: [
      'Por onde começar logo após a hipótese ou diagnóstico de TEA?',
      'Como organizar uma rotina mais previsível em casa?',
    ],
  },
  {
    id: 'direitos-legislacao',
    name: 'Marina',
    specialty: 'Direitos e legislação',
    avatarUrl: '/src/assets/images/agent_marina_1797047784552.jpg',
    initials: 'MA',
    accentBg: '#DDE5F0',
    accentFg: '#1D3E6E',
    description:
      'Orienta sobre Lei Berenice Piana, LBI, CIPTEA, prioridade de atendimento e caminhos administrativos.',
    suggestedPrompts: [
      'Quais direitos escolares a Lei Berenice Piana e a LBI garantem?',
      'Como solicitar gratuitamente a CIPTEA e para que ela serve?',
    ],
  },
  {
    id: 'educacao-inclusiva',
    name: 'Rafael',
    specialty: 'Educação inclusiva',
    avatarUrl: '/src/assets/images/agent_rafael_1797047784760.jpg',
    initials: 'RA',
    accentBg: '#DFECF4',
    accentFg: '#1C4B6D',
    description:
      'Ajuda na preparação de reuniões escolares, PEI, AEE, adaptações razoáveis e profissional de apoio.',
    suggestedPrompts: [
      'O que levar para a primeira reunião de PEI com a escola?',
      'Como solicitar adaptações razoáveis e AEE de forma respeitosa?',
    ],
  },
  {
    id: 'comunicacao-caa',
    name: 'Clara',
    specialty: 'Comunicação e CAA',
    avatarUrl: '/src/assets/images/agent_clara_1797047786035.jpg',
    initials: 'CL',
    accentBg: '#F4E4DC',
    accentFg: '#8A3E20',
    description:
      'Explica recursos de Comunicação Aumentativa e Alternativa, pranchas visuais e autonomia comunicacional.',
    suggestedPrompts: [
      'A Comunicação Aumentativa e Alternativa (CAA) atrapalha a fala?',
      'Como introduzir pranchas visuais simples na rotina de casa?',
    ],
  },
  {
    id: 'desenvolvimento-aprendizagem',
    name: 'Miguel',
    specialty: 'Desenvolvimento e aprendizagem',
    avatarUrl: '/src/assets/images/agent_miguel_1797047785426.jpg',
    initials: 'MI',
    accentBg: '#E4EBE3',
    accentFg: '#31543A',
    description:
      'Aborda transições de rotina, autonomia cotidiana, necessidades sensoriais e seletividade alimentar.',
    suggestedPrompts: [
      'Como tornar as transições de atividade menos estressantes?',
      'Quais cuidados ajudam em ambientes com sobrecarga sensorial?',
    ],
  },
  {
    id: 'saude-terapias',
    name: 'Beatriz',
    specialty: 'Saúde e terapias',
    avatarUrl: '/src/assets/images/agent_beatriz_1797047784915.jpg',
    initials: 'BE',
    accentBg: '#E1ECEA',
    accentFg: '#1A594F',
    description:
      'Explica o papel das especialidades, acesso pelo SUS e ajuda a estruturar perguntas para consultas.',
    suggestedPrompts: [
      'Quais perguntas levar para uma consulta com neuropediatra?',
      'Como funciona o acompanhamento multiprofissional no SUS?',
    ],
  },
  {
    id: 'assistencia-social',
    name: 'Joana',
    specialty: 'Assistência social',
    initials: 'JO',
    accentBg: '#F3EAD8',
    accentFg: '#744D18',
    description:
      'Esclarece caminhos sobre BPC/LOAS, Cadastro Único, CRAS, CREAS e Passe Livre Interestadual.',
    suggestedPrompts: [
      'Quais documentos separar para o Cadastro Único e CRAS?',
      'Como funciona o Passe Livre Interestadual para pessoas com TEA?',
    ],
  },
  {
    id: 'acolhimento-familiar',
    name: 'Lívia',
    specialty: 'Acolhimento familiar',
    initials: 'LI',
    accentBg: '#F4E3E9',
    accentFg: '#7D2E4D',
    description:
      'Escuta acolhedora sobre cansaço, sobrecarga de cuidadores e organização possível da rede de apoio.',
    suggestedPrompts: [
      'Como lidar com a exaustão diária ao cuidar sem rede de apoio próxima?',
      'Como dividir tarefas de cuidado com familiares de forma realista?',
    ],
  },
  {
    id: 'conhecimento-cientifico',
    name: 'André',
    specialty: 'Evidências científicas',
    initials: 'AN',
    accentBg: '#E2E6F2',
    accentFg: '#2B3A67',
    description:
      'Diferencia consenso científico, hipóteses e relatos pessoais sem promessas milagrosas.',
    suggestedPrompts: [
      'Como avaliar se uma abordagem para TEA tem respaldo científico?',
      'Qual a diferença entre evidência clínica consolidada e relato isolado?',
    ],
  },
  {
    id: 'rede-servicos',
    name: 'Camila',
    specialty: 'Rede de apoio e serviços',
    initials: 'CA',
    accentBg: '#E0EFE9',
    accentFg: '#145C46',
    description:
      'Ajuda a identificar tipos de serviços públicos, associações, grupos temáticos e diretórios locais.',
    suggestedPrompts: [
      'Como buscar associações de famílias e centros de referência na minha cidade?',
      'Quais grupos desta comunidade ajudam na fase de adaptação escolar?',
    ],
  },
  {
    id: 'seguranca-protecao',
    name: 'Daniel',
    specialty: 'Segurança e proteção',
    initials: 'DA',
    accentBg: '#ECE5DF',
    accentFg: '#5E3824',
    description:
      'Orienta sobre salvaguarda, prevenção de riscos e encaminhamento seguro a serviços humanos de proteção.',
    suggestedPrompts: [
      'Quais canais oficiais acionar em situações de risco ou violência?',
      'Como orientar a escola sobre proteção contra bullying e discriminação?',
    ],
  },
];

export function findSpecialistAgent(agentId?: string | null): ChatSpecialistAgent | null {
  if (!agentId) return null;
  if (agentId === 'orientacao-geral' || agentId === 'helena' || agentId === 'stella') {
    return SPECIALIST_AGENT_CATALOG.find((a) => a.id === 'stella') ?? null;
  }
  return SPECIALIST_AGENT_CATALOG.find((a) => a.id === agentId) ?? null;
}

export function findSpecialistAgentByName(name?: string | null): ChatSpecialistAgent | null {
  if (!name) return null;
  const clean = name.trim().toLowerCase();
  if (clean === 'helena') {
    return SPECIALIST_AGENT_CATALOG.find((a) => a.id === 'stella') ?? null;
  }
  return SPECIALIST_AGENT_CATALOG.find((a) => a.name.toLowerCase() === clean) ?? null;
}

export function inferSpecialistIdFromTitle(title?: string | null): string {
  if (!title) return '';
  const normalized = title.trim().toLowerCase();
  if (normalized === 'assistente geral' || normalized === 'nova orientação') {
    return '';
  }
  if (
    normalized.startsWith('helena —')
    || normalized.startsWith('helena -')
    || normalized === 'helena'
  ) {
    return 'stella';
  }
  for (const agent of SPECIALIST_AGENT_CATALOG) {
    if (
      normalized.startsWith(`${agent.name.toLowerCase()} —`)
      || normalized.startsWith(`${agent.name.toLowerCase()} -`)
      || normalized === agent.name.toLowerCase()
    ) {
      return agent.id;
    }
  }
  return '';
}

export function buildSpecialistThreadTitle(agentId?: string): string {
  const agent = findSpecialistAgent(agentId);
  return agent ? `${agent.name} — ${agent.specialty}` : 'Assistente geral';
}

