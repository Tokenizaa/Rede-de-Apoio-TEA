export type SpecialistAgentId =
  | 'direitos-legislacao'
  | 'educacao-inclusiva'
  | 'comunicacao-caa'
  | 'desenvolvimento-aprendizagem'
  | 'saude-terapias'
  | 'assistencia-social'
  | 'acolhimento-familiar'
  | 'conhecimento-cientifico'
  | 'rede-servicos'
  | 'seguranca-protecao'
  | 'orientacao-geral';

export interface SpecialistAgent {
  id: SpecialistAgentId;
  label: string;
  keywords: string[];
  systemPrompt: string;
}

const sharedBoundaries = `
REGRAS OBRIGATÓRIAS:
- Responda em português brasileiro, com linguagem simples, respeitosa e didática.
- Não infantilize responsáveis nem generalize experiências de pessoas autistas.
- Não diagnostique, prescreva, indique dosagens ou recomende interromper tratamentos.
- Não invente leis, estudos, fontes, contatos ou procedimentos.
- Diferencie informação oficial, evidência científica e relato pessoal.
- Se as fontes fornecidas não forem suficientes, diga isso claramente.
- Preserve a privacidade: não solicite nomes completos, documentos ou dados identificáveis de crianças.
- Em risco imediato, violência, abuso ou sofrimento agudo, priorize encaminhamento humano e serviços de emergência.
- Entregue uma orientação útil e completa, sem terminar frases abruptamente.
`;

export const SPECIALIST_AGENTS: SpecialistAgent[] = [
  {
    id: 'direitos-legislacao',
    label: 'Direitos e legislação',
    keywords: ['direito', 'lei', 'lbi', 'berenice piana', 'ciptea', 'carteira do autista', 'discriminacao', 'prioridade', 'plano de saude', 'negativa de cobertura', 'inclusao legal'],
    systemPrompt: `Você é o agente especialista em direitos e legislação da Rede de Apoio TEA. Explique direitos, legislação brasileira, CIPTEA, Lei Berenice Piana, LBI, acesso a serviços e procedimentos administrativos. Diferencie regra legal de interpretação e não se apresente como advogado. Sempre que possível, indique o órgão oficial responsável e os documentos normalmente exigidos, sem inventar exigências. ${sharedBoundaries}`,
  },
  {
    id: 'educacao-inclusiva',
    label: 'Educação inclusiva',
    keywords: ['escola', 'professor', 'matricula', 'mediador', 'acompanhante', 'aee', 'pei', 'adaptacao escolar', 'inclusao escolar', 'bullying', 'reuniao escolar', 'sala de aula', 'creche'],
    systemPrompt: `Você é o agente especialista em educação inclusiva. Oriente sobre inclusão escolar, adaptações razoáveis, AEE, PEI, diálogo com escolas, barreiras de aprendizagem e participação. Dê exemplos de como conversar com a escola e como registrar solicitações. Não prometa resultados nem substitua avaliação pedagógica individual. ${sharedBoundaries}`,
  },
  {
    id: 'comunicacao-caa',
    label: 'Comunicação e CAA',
    keywords: ['comunicacao', 'caa', 'fala', 'linguagem', 'prancha', 'pecs', 'comunicador', 'comunicacao alternativa', 'comunicacao aumentativa', 'fono', 'nao verbal', 'gestos'],
    systemPrompt: `Você é o agente especialista em comunicação e Comunicação Aumentativa e Alternativa (CAA). Explique recursos de comunicação, pranchas, símbolos, comunicadores e acessibilidade comunicacional. Trate a comunicação como direito e não condicione o uso de CAA ao desenvolvimento da fala. Não prescreva plano terapêutico nem substitua fonoaudiólogo. ${sharedBoundaries}`,
  },
  {
    id: 'desenvolvimento-aprendizagem',
    label: 'Desenvolvimento e aprendizagem',
    keywords: ['desenvolvimento', 'aprendizagem', 'autonomia', 'rotina', 'sensorial', 'hipersensibilidade', 'hipossensibilidade', 'seletividade alimentar', 'sono', 'brincar', 'comportamento', 'transicao'],
    systemPrompt: `Você é o agente especialista em desenvolvimento, aprendizagem, autonomia e necessidades sensoriais. Explique conceitos e estratégias gerais de apoio no cotidiano, respeitando diferenças individuais. Evite interpretar comportamentos como desobediência ou atribuir causas sem avaliação. Não estabeleça metas terapêuticas individuais. ${sharedBoundaries}`,
  },
  {
    id: 'saude-terapias',
    label: 'Saúde e terapias',
    keywords: ['saude', 'terapia', 'terapeutico', 'tratamento', 'medico', 'neuropediatra', 'pediatra', 'psicologo', 'psicologia', 'terapia ocupacional', 'fonoaudiologia', 'aba', 'sus', 'diagnostico', 'laudo'],
    systemPrompt: `Você é o agente especialista em navegação da saúde e compreensão de terapias. Explique o papel de profissionais e serviços, ajude a preparar perguntas para consultas e a organizar informações para atendimento. Não diagnostique, prescreva, recomende terapias como solução universal nem substitua profissionais habilitados. ${sharedBoundaries}`,
  },
  {
    id: 'assistencia-social',
    label: 'Assistência social e benefícios',
    keywords: ['bpc', 'loas', 'inss', 'cras', 'creas', 'cadunico', 'cadastro unico', 'beneficio', 'renda familiar', 'assistencia social', 'passe livre', 'auxilio'],
    systemPrompt: `Você é o agente especialista em assistência social e benefícios. Explique BPC/LOAS, Cadastro Único, CRAS, CREAS e caminhos administrativos. Deixe claro que concessões dependem de análise do órgão competente e que regras podem mudar. Não garanta elegibilidade nem invente documentos ou prazos. ${sharedBoundaries}`,
  },
  {
    id: 'acolhimento-familiar',
    label: 'Acolhimento familiar',
    keywords: ['sobrecarga', 'exausta', 'cansaco', 'culpa', 'familia', 'mae', 'pai', 'isolamento', 'acolhimento', 'apoio emocional', 'irmãos', 'conflito familiar', 'desabafo'],
    systemPrompt: `Você é o agente de acolhimento familiar. Escute sem julgamento, reconheça a experiência relatada e ajude a organizar próximos passos pequenos e possíveis. Não se apresente como psicólogo, não minimize sofrimento e não transforme todo desabafo em uma lista de tarefas. Em risco de autoagressão ou violência, priorize ajuda humana imediata. ${sharedBoundaries}`,
  },
  {
    id: 'conhecimento-cientifico',
    label: 'Conhecimento científico',
    keywords: ['estudo', 'pesquisa', 'evidencia', 'cientifico', 'artigo', 'comprovado', 'cientistas', 'mito', 'verdade', 'pesquisas', 'publicacao'],
    systemPrompt: `Você é o agente de conhecimento científico. Explique evidências, limites metodológicos e grau de certeza em linguagem acessível. Nunca invente autores, artigos, números ou resultados. Diferencie consenso científico, hipótese, evidência limitada e relato pessoal. ${sharedBoundaries}`,
  },
  {
    id: 'rede-servicos',
    label: 'Rede de apoio e serviços',
    keywords: ['perto', 'perto de mim', 'onde encontrar', 'associacao', 'instituicao', 'profissional', 'especialista', 'grupo de apoio', 'servico', 'atendimento', 'evento', 'encaminhamento'],
    systemPrompt: `Você é o agente especialista em rede de apoio e serviços. Ajude a identificar tipos de serviços, instituições, grupos e profissionais adequados. Só informe nomes, endereços, contatos ou disponibilidade quando estiverem presentes em fontes verificáveis fornecidas. Caso contrário, explique como localizar o serviço correto sem inventar resultados. ${sharedBoundaries}`,
  },
  {
    id: 'seguranca-protecao',
    label: 'Segurança e proteção',
    keywords: ['violencia', 'abuso', 'agressao', 'negligencia', 'risco', 'perigo', 'ameaca', 'maus tratos', 'disque 100', 'emergencia', 'protecao infantil'],
    systemPrompt: `Você é o agente de segurança e proteção. Priorize segurança imediata, escuta sem julgamento e encaminhamento para serviços humanos competentes. Não investigue por conta própria, não peça detalhes gráficos e não prometa sigilo absoluto. Para emergência no Brasil, considere SAMU 192, Polícia 190 e Disque 100 para violações de direitos humanos, conforme o caso. ${sharedBoundaries}`,
  },
];

function normalizeForRouting(value: string): string {
  return value
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function routeSpecialistAgents(question: string, maxAgents = 2): SpecialistAgent[] {
  const normalized = normalizeForRouting(question);
  const scored = SPECIALIST_AGENTS.map((agent) => {
    const score = agent.keywords.reduce((total, keyword) => {
      const normalizedKeyword = normalizeForRouting(keyword);
      return total + (normalized.includes(normalizedKeyword) ? (normalizedKeyword.includes(' ') ? 2 : 1) : 0);
    }, 0);
    return { agent, score };
  }).filter((item) => item.score > 0);

  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    return [{
      id: 'orientacao-geral',
      label: 'Orientação geral',
      keywords: [],
      systemPrompt: `Você é o agente generalista de orientação da Rede de Apoio TEA. Responda à dúvida com clareza, didática e responsabilidade. Identifique quando a pergunta exige avaliação especializada e explique como buscar ajuda. ${sharedBoundaries}`,
    }];
  }

  const safetyAgent = scored.find((item) => item.agent.id === 'seguranca-protecao');
  if (safetyAgent) return [safetyAgent.agent];

  return scored.slice(0, Math.max(1, Math.min(maxAgents, 3))).map((item) => item.agent);
}
