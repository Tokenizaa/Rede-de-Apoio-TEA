export type EditorialStatus =
  | 'draft'
  | 'in_review'
  | 'approved'
  | 'scheduled'
  | 'published'
  | 'archived';

export type EditorialValidationStatus = 'pending' | 'validated' | 'needs_revision';
export type EditorialScheduleSlot = '09:00' | '13:00' | '18:00';
export type EditorialContentType = 'article' | 'guide' | 'material' | 'video' | 'document' | 'faq';

export interface EditorialCatalogItem {
  id: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  contentType: EditorialContentType;
  author: string;
  agentId: string;
  collaborativeAgents?: string[];
  themes: string[];
  sourceName: string;
  sourceUrl?: string;
  publishedAt: string;
  scheduledFor: string;
  scheduleSlot: EditorialScheduleSlot;
  calendarDay: number;
  status: EditorialStatus;
  requiresEditorialValidation: boolean;
  validationStatus: EditorialValidationStatus;
  technicalReviewer?: string;
  references: string[];
  relatedContentIds: string[];
  imageUrl: string;
  expandedImageUrl: string;
  editorialNote?: string;
  isOutdated?: boolean;
  isDemo: boolean;
  createdByUid: string;
}

export const SENSITIVE_EDITORIAL_AGENT_IDS = new Set([
  'direitos-legislacao',
  'saude-terapias',
  'seguranca-protecao',
  'assistencia-social',
  'conhecimento-cientifico',
]);

export const EDITORIAL_AGENT_LABELS: Record<string, { name: string; role: string }> = {
  stella: { name: 'Stella', role: 'Coordenação e orientação geral' },
  'direitos-legislacao': { name: 'Marina', role: 'Direitos e legislação' },
  'educacao-inclusiva': { name: 'Rafael', role: 'Educação inclusiva' },
  'comunicacao-caa': { name: 'Clara', role: 'Comunicação e CAA' },
  'desenvolvimento-aprendizagem': { name: 'Miguel', role: 'Desenvolvimento e aprendizagem' },
  'saude-terapias': { name: 'Beatriz', role: 'Saúde e terapias' },
  'assistencia-social': { name: 'Joana', role: 'Assistência social' },
  'acolhimento-familiar': { name: 'Lívia', role: 'Acolhimento familiar' },
  'conhecimento-cientifico': { name: 'André', role: 'Evidências científicas' },
  'rede-servicos': { name: 'Camila', role: 'Rede de apoio e serviços' },
  'seguranca-protecao': { name: 'Daniel', role: 'Segurança e proteção' },
  colaborativo: { name: 'Equipe Multidisciplinar Stella', role: 'Síntese colaborativa' },
};

const FLAGSHIP_IMAGE_OVERRIDES: Record<string, string> = {
  'ed-conhecimento-cientifico-1': '/src/assets/images/editorial_science_research_1797260257001.jpg',
  'ed-saude-terapias-1': '/src/assets/images/editorial_health_sensory_1797260257959.jpg',
  'ed-comunicacao-caa-1': '/src/assets/images/editorial_aac_communication_1797260257572.jpg',
  'ed-educacao-inclusiva-1': '/src/assets/images/editorial_school_inclusion_1797260259757.jpg',
  'ed-acolhimento-familiar-1': '/src/assets/images/editorial_family_welcome_1797260261553.jpg',
  'ed-rede-servicos-1': '/src/assets/images/editorial_community_network_1797260259214.jpg',
};

interface SeedSpec {
  id: string;
  agentId: string;
  collaborativeAgents?: string[];
  title: string;
  summary: string;
  body: string;
  category: string;
  contentType: EditorialContentType;
  themes: string[];
  sourceName: string;
  sourceUrl?: string;
  technicalReviewer?: string;
  references: string[];
  relatedContentIds: string[];
  editorialNote?: string;
}

const RAW_EDITORIAL_SPECS: SeedSpec[] = [
  // 1. Stella (Orientação geral) — 5 conteúdos
  {
    id: 'ed-stella-1',
    agentId: 'stella',
    title: 'Mapa dos primeiros 30 dias após a suspeita ou diagnóstico de TEA',
    summary: 'Um roteiro calmo e realista para organizar prioridades de saúde, rotina doméstica e direitos sem tentar resolver tudo no mesmo dia.',
    body: `Receber a hipótese diagnóstica ou o laudo de Transtorno do Espectro Autista costuma despertar alívio por finalmente nomear dificuldades antigas e, ao mesmo tempo, urgência de fazer tudo de uma vez. A experiência mostra que dividir os primeiros 30 dias em blocos pequenos evita exaustão e garante decisões mais seguras.

Na primeira semana, o foco é observar e registrar com tranquilidade: em quais momentos a criança ou adolescente se sente mais confortável, o que costuma desencadear sobrecarga (sons altos, luz intensa, mudanças bruscas) e quais formas de comunicação já utiliza, mesmo sem fala oral.

Na segunda semana, organize uma pasta simples — física ou digital — com relatórios escolares, caderneta de saúde e observações cotidianas. Se ainda não houver acompanhamento em andamento, agende avaliação inicial na Unidade Básica de Saúde (UBS) ou com o pediatra de referência para iniciar estimulação precoce sem esperar o fechamento completo de laudo.

Na terceira semana, avalie prioridades práticas: escola (reunião para alinhamento de rotina e adaptações), emissão gratuita da CIPTEA quando aplicável e verificação de direitos no CRAS caso a família precise de apoio socioassistencial.

Na quarta semana, cuide da sustentabilidade da família: identifique pelo menos uma pessoa ou serviço de apoio próximo para dividir tarefas e escolha um único objetivo semanal de rotina em casa. Nenhum plano precisa ser perfeito para funcionar; ele precisa caber na vida real da família.`,
    category: 'Primeiros passos',
    contentType: 'guide',
    themes: ['primeiros passos', 'rotina', 'organização familiar', 'acolhimento'],
    sourceName: 'Ministério da Saúde — Linha de Cuidado TEA no SUS',
    sourceUrl: 'https://linhasdecuidado.saude.gov.br/portal/transtorno-do-espectro-autista/',
    technicalReviewer: 'Equipe Editorial Stella',
    references: [
      'Ministério da Saúde — Linha de Cuidado para Atenção às Pessoas com TEA no SUS',
      'Sociedade Brasileira de Pediatria — Guia Prático de Orientação sobre TEA',
    ],
    relatedContentIds: ['ed-saude-terapias-1', 'ed-direitos-legislacao-1', 'ed-colab-57'],
  },
  {
    id: 'ed-stella-2',
    agentId: 'stella',
    title: 'Como organizar uma pasta clínica, escolar e de direitos sem sobrecarga',
    summary: 'Modelo prático de organização documental para consultas médicas, reuniões de PEI, pedidos ao plano de saúde, CRAS e escola.',
    body: `Famílias de pessoas autistas frequentemente precisam repetir a mesma história dezenas de vezes em consultórios, escolas, guichês do INSS e secretarias. Ter um dossiê enxuto e bem estruturado economiza tempo, reduz desgaste emocional e dá clareza a cada novo atendimento.

Divida o material em quatro separadores objetivos:
1. Saúde e avaliações: laudos médicos com indicação de CID quando existentes, relatórios de fonoaudiologia, terapia ocupacional e psicologia, exames realizados e lista atual de medicações ou alergias.
2. Rotina e comunicação (folha de 1 página): preferências sensoriais, sinais de desconforto, forma principal de se comunicar, interesses fortes e estratégias que ajudam a acalmar.
3. Escola: cópias do Plano Educacional Individualizado (PEI), atas de reunião assinadas, protocolos de pedidos entregues por escrito e devolutivas bimestrais.
4. Direitos e benefícios: comprovante de CadÚnico, protocolo da CIPTEA, carteirinha do plano de saúde ou cartão do SUS e eventuais negativas formais por escrito.

Dica essencial de proteção de dados: leve apenas as cópias necessárias para cada compromisso e evite compartilhar documentos completos com CPF e endereço em grupos abertos de mensagens.`,
    category: 'Primeiros passos',
    contentType: 'material',
    themes: ['documentos', 'organização', 'consultas', 'escola'],
    sourceName: 'Rede de Apoio Stella — Guia Prático de Navegação',
    technicalReviewer: 'Equipe Editorial Stella',
    references: [
      'Lei Geral de Proteção de Dados (Lei nº 13.709/2018)',
      'Política Nacional de Proteção dos Direitos da Pessoa com TEA (Lei nº 12.764/2012)',
    ],
    relatedContentIds: ['ed-direitos-legislacao-2', 'ed-educacao-inclusiva-1', 'ed-assistencia-social-1'],
  },
  {
    id: 'ed-stella-3',
    agentId: 'stella',
    title: 'Como preparar uma reunião produtiva entre família, escola e equipe terapêutica',
    summary: 'Pauta simples em quatro blocos para alinhar objetivos realistas entre casa, sala de aula e terapeutas sem conflitos improdutivos.',
    body: `Quando casa, escola e equipe clínica falam linguagens diferentes, a pessoa autista costuma ser a mais prejudicada por orientações contraditórias. Alinhar objetivos não exige reuniões longas; exige clareza sobre o que é prioridade agora.

Antes do encontro, escolha no máximo três objetivos concretos para os próximos 60 dias — por exemplo: tornar a entrada na escola mais tranquila, estruturar um pedido visual para ir ao banheiro ou adaptar avaliações extensas.

Estruture a conversa em quatro passos:
1. O que já funciona bem: comece reconhecendo conquistas e situações em que a criança participa com conforto.
2. Onde está a barreira hoje: descreva o ambiente e o momento exato da dificuldade (som do recreio, cópia longa da lousa, espera em fila), sem acusar pessoas.
3. O que cada parte pode testar: combine uma ação simples para a escola, uma continuidade possível em casa e uma orientação da equipe terapêutica.
4. Como registrar e revisar: finalize anotando em ata curta quem faz o quê e marque uma data breve de revisão em 4 a 6 semanas.

Registro escrito cordial transforma boa vontade em compromisso acompanhável.`,
    category: 'Escola e inclusão',
    contentType: 'guide',
    themes: ['reunião escolar', 'rede de apoio', 'pei', 'comunicação família escola'],
    sourceName: 'Ministério da Educação — Nota Técnica de Educação Especial Inclusiva',
    technicalReviewer: 'Equipe Editorial Stella',
    references: [
      'Lei Brasileira de Inclusão nº 13.146/2015, Art. 28',
      'Política Nacional de Educação Especial na Perspectiva da Educação Inclusiva (MEC)',
    ],
    relatedContentIds: ['ed-educacao-inclusiva-1', 'ed-educacao-inclusiva-2', 'ed-colab-56'],
  },
  {
    id: 'ed-stella-4',
    agentId: 'stella',
    title: 'Sinais de sobrecarga em casa e plano rápido de regulação para o cotidiano',
    summary: 'Como diferenciar cansaço sensorial de desafio intencional e montar um cantinho previsível de pausa antes que a crise escale.',
    body: `Muitas situações descritas como "birra" são, na verdade, resposta legítima a excesso de estímulos, dor física não verbalizada, fome ou imprevisibilidade. Aprender a ler os sinais precoces de sobrecarga permite oferecer suporte antes que a exaustão atinja o limite.

Observe sinais sutis que antecedem o colapso: tampar os ouvidos, acelerar movimentos repetitivos, evitar contato visual repentino, respiração rápida, irritabilidade ao toque leve ou recusa súbita de algo que normalmente aceita.

Quando notar esses sinais, priorize três atitudes imediatas:
- Reduza exigências e fala excessiva: frases curtas, tom calmo e menos perguntas ao mesmo tempo.
- Diminua estímulos do ambiente: abaixe luz forte, desligue TV/rádio simultâneos e reduza circulação de pessoas ao redor.
- Ofereça saída segura: um espaço previsível com objeto de conforto, fone abafador, água ou pausa silenciosa, sem punição.

Depois que o equilíbrio retornar, registre brevemente o horário, o local e o que antecedeu o episódio. Em poucas semanas, esses registros revelam padrões preciosos para ajustar a rotina.`,
    category: 'Desenvolvimento',
    contentType: 'article',
    themes: ['sobrecarga sensorial', 'crise', 'regulação', 'rotina'],
    sourceName: 'Ministério da Saúde — Diretrizes de Atenção à Reabilitação da Pessoa com TEA',
    sourceUrl: 'https://bvsms.saude.gov.br/bvs/publicacoes/diretrizes_atencao_reabilitacao_pessoa_autismo.pdf',
    technicalReviewer: 'Equipe Editorial Stella',
    references: [
      'Diretrizes de Atenção à Reabilitação da Pessoa com TEA — Ministério da Saúde',
    ],
    relatedContentIds: ['ed-desenvolvimento-aprendizagem-1', 'ed-desenvolvimento-aprendizagem-2', 'ed-acolhimento-familiar-2'],
  },
  {
    id: 'ed-stella-5',
    agentId: 'stella',
    title: 'Como usar a equipe de agentes da Stella para preparar dúvidas sem se perder',
    summary: 'Guia rápido sobre quando acionar Marina, Rafael, Clara, Miguel, Beatriz, Joana, Lívia, André, Camila ou Daniel dentro da própria conversa.',
    body: `Cada pergunta de uma família raramente pertence a uma única caixinha: uma dúvida sobre a escola envolve direitos (Marina), adaptações pedagógicas (Rafael), comunicação visual (Clara) e conforto sensorial (Miguel). Por isso, os agentes da plataforma Stella trabalham juntos dentro do mesmo histórico de conversa.

Quando quiser aprofundar um ponto específico sem perder o fio da conversa, basta selecionar o especialista no menu da mensagem ou mencioná-lo diretamente com @Nome — por exemplo, "@Marina, como protocolar esse pedido na secretaria?" ou "@Rafael, o que sugerir no PEI?".

Lembre-se sempre de três cuidados importantes:
- Nossos agentes oferecem orientação educativa, organizam documentos e explicam caminhos oficiais, mas são personas de IA fictícias e não substituem médicos, terapeutas, advogados ou assistentes sociais presenciais.
- Nunca informe nome completo da criança, CPF ou endereço residencial nos chats.
- Sempre que um tema exigir urgência ou segurança física, Daniel prioriza canais humanos oficiais e serviços públicos de proteção.`,
    category: 'Primeiros passos',
    contentType: 'faq',
    themes: ['plataforma', 'orientação', 'lgpd', 'agentes'],
    sourceName: 'Plataforma Stella — Diretrizes de Uso Responsável e LGPD',
    technicalReviewer: 'Equipe Editorial Stella',
    references: [
      'Lei Geral de Proteção de Dados (Lei nº 13.709/2018)',
      'Diretrizes Internas de Segurança e Transparência em IA — Stella',
    ],
    relatedContentIds: ['ed-conhecimento-cientifico-2', 'ed-seguranca-protecao-4', 'ed-stella-1'],
  },

  // 2. Marina (Direitos e legislação) — 5 conteúdos
  {
    id: 'ed-direitos-legislacao-1',
    agentId: 'direitos-legislacao',
    title: 'Lei Berenice Piana (Lei nº 12.764/2012): direitos essenciais garantidos por lei',
    summary: 'Entenda os pilares da Política Nacional de Proteção dos Direitos da Pessoa com TEA na saúde, educação, trabalho e assistência.',
    body: `A Lei Federal nº 12.764/2012, conhecida como Lei Berenice Piana, estabeleceu um marco histórico no Brasil ao reconhecer expressamente a pessoa com Transtorno do Espectro Autista como pessoa com deficiência para todos os efeitos legais.

Entre os direitos assegurados no texto legal destacam-se:
- Diagnóstico precoce, ainda que não definitivo, para acesso a atendimento multiprofissional no Sistema Único de Saúde (SUS), incluindo acesso a nutrição adequada, medicamentos e terapias necessárias.
- Acesso à educação e ao ensino profissionalizante em classes comuns do ensino regular, sendo expressamente proibida a recusa de matrícula por escola pública ou privada em razão da deficiência.
- Direito a acompanhante especializado nas classes comuns de ensino regular quando comprovada a necessidade individual, sem transferência de custo adicional à família nas instituições privadas (reforçado posteriormente pela LBI).
- Inserção no mercado de trabalho, assistência social e proteção contra qualquer forma de abuso, discriminação ou exploração.

Em casos de descumprimento, o gestor escolar ou autoridade competente pode responder por sanção administrativa e multa prevista em lei. Guardar protocolos escritos e negativas formais é sempre o primeiro passo para defender esses direitos.`,
    category: 'Direitos e benefícios',
    contentType: 'guide',
    themes: ['lei berenice piana', 'direitos', 'matrícula', 'acompanhante especializado'],
    sourceName: 'Presidência da República — Lei nº 12.764/2012',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2012/lei/l12764.htm',
    technicalReviewer: 'Revisão Jurídico-Social Editorial (Direitos TEA)',
    references: [
      'Lei Federal nº 12.764/2012 — Política Nacional de Proteção dos Direitos da Pessoa com TEA',
      'Lei Brasileira de Inclusão nº 13.146/2015',
    ],
    relatedContentIds: ['ed-direitos-legislacao-2', 'ed-direitos-legislacao-3', 'ed-educacao-inclusiva-1'],
    editorialNote: 'Conteúdo informativo de referência legal; situações concretas com negativa formal devem ser avaliadas por Defensoria Pública, Ministério Público ou advocacia.',
  },
  {
    id: 'ed-direitos-legislacao-2',
    agentId: 'direitos-legislacao',
    title: 'CIPTEA e prioridade de atendimento (Lei Romeo Mion nº 13.977/2020)',
    summary: 'Para que serve a Carteira de Identificação da Pessoa com TEA, onde emitir gratuitamente e quais documentos reunir.',
    body: `A Lei nº 13.977/2020 (Lei Romeo Mion) instituiu a Carteira de Identificação da Pessoa com Transtorno do Espectro Autista (CIPTEA) em todo o território nacional. Seu objetivo é garantir atenção integral, pronto atendimento e prioridade no atendimento e no acesso aos serviços públicos e privados, especialmente nas áreas de saúde, educação e assistência social.

Pontos importantes que toda família precisa saber:
- A emissão da CIPTEA é totalmente gratuita e deve ser disponibilizada por órgãos estaduais, distritais ou municipais responsáveis pela política da pessoa com deficiência.
- Em regra, solicita-se requerimento preenchido, relatório médico com indicação do código da Classificação Estatística Internacional de Doenças (CID) correspondente ao TEA, documento de identificação da pessoa autista e dos responsáveis, além de fotografia recente.
- Muitos estados já oferecem solicitação online com cartão digital e opção impressa; a validade padrão prevista na legislação federal é de 5 anos, devendo manter os dados cadastrais atualizados.
- O símbolo da fita quebra-cabeça nas placas de atendimento prioritário também passou a integrar a sinalização oficial em estabelecimentos públicos e privados, ainda que a pessoa não apresente sinais visíveis imediatos.

Importante: a ausência da CIPTEA nunca retira direitos garantidos pela Lei Berenice Piana ou pela LBI, mas portar o documento agiliza muito o reconhecimento da prioridade no cotidiano.`,
    category: 'Direitos e benefícios',
    contentType: 'faq',
    themes: ['ciptea', 'prioridade', 'lei romeo mion', 'documentos'],
    sourceName: 'Presidência da República — Lei nº 13.977/2020',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l13977.htm',
    technicalReviewer: 'Revisão Jurídico-Social Editorial',
    references: [
      'Lei Federal nº 13.977/2020 (Lei Romeo Mion)',
      'Lei Federal nº 10.048/2000 (Atendimento Prioritário)',
    ],
    relatedContentIds: ['ed-direitos-legislacao-1', 'ed-assistencia-social-3', 'ed-stella-2'],
  },
  {
    id: 'ed-direitos-legislacao-3',
    agentId: 'direitos-legislacao',
    title: 'LBI na escola privada e pública: proibição de cobrança extra e recusa de matrícula',
    summary: 'O que diz o Art. 28 da Lei Brasileira de Inclusão sobre taxas adicionais, profissional de apoio escolar e adaptações razoáveis.',
    body: `Uma dúvida frequente entre famílias é se escolas particulares podem cobrar taxa extra na mensalidade para contratar profissional de apoio escolar ou realizar adaptações pedagógicas para estudantes com TEA. A resposta legal é objetiva: não podem.

O Artigo 28, § 1º, da Lei Brasileira de Inclusão (Lei nº 13.146/2015), cuja constitucionalidade foi confirmada pelo Supremo Tribunal Federal (ADI 5357), veda expressamente às instituições privadas de ensino de qualquer nível e modalidade a cobrança de valores adicionais de qualquer natureza em suas mensalidades, anuidades e matrículas para cumprir deveres de acessibilidade, inclusão e oferta de profissional de apoio escolar.

Também é importante distinguir papéis sem confundi-los:
- Atendimento Educacional Especializado (AEE): serviço pedagógico da escola (em sala de recursos multifuncionais ou equivalente) para identificar barreiras e apoiar a participação escolar.
- Profissional de apoio escolar: pessoa que exerce atividades de alimentação, higiene, locomoção e apoio em atividades escolares quando houver necessidade comprovada no contexto educacional.
- Terapias clínicas (fonoaudiologia, terapia ocupacional, psicologia): pertencem à área da saúde, não substituem a escola nem são componentes do AEE.

Sempre que houver exigência abusiva ou recusa velada de matrícula ("não temos estrutura"), peça a resposta formal por escrito via protocolo e acione a Secretaria de Educação local, o Procon (no caso de cobrança indevida em escola privada), a Defensoria Pública ou o Ministério Público.`,
    category: 'Direitos e benefícios',
    contentType: 'document',
    themes: ['lbi', 'escola privada', 'cobrança extra', 'matrícula', 'apoio escolar'],
    sourceName: 'Presidência da República — Lei nº 13.146/2015 (Art. 27 e 28) e STF ADI 5357',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm',
    technicalReviewer: 'Revisão Jurídico-Social Editorial',
    references: [
      'Lei Federal nº 13.146/2015 (Estatuto da Pessoa com Deficiência), Art. 27 e 28',
      'Supremo Tribunal Federal — ADI 5357',
    ],
    relatedContentIds: ['ed-direitos-legislacao-1', 'ed-educacao-inclusiva-1', 'ed-educacao-inclusiva-3'],
  },
  {
    id: 'ed-direitos-legislacao-4',
    agentId: 'direitos-legislacao',
    title: 'Planos de saúde e cobertura de terapias no TEA: o que observar nas normas da ANS',
    summary: 'Como funcionam a cobertura obrigatória, a ausência de limite de sessões na RN 539/2022 e o passo a passo diante de negativa.',
    body: `As regras regulatórias da Agência Nacional de Saúde Suplementar (ANS) passaram a assegurar cobertura obrigatória, pelos planos de saúde regulamentados, para o atendimento multiprofissional de pessoas com transtornos globais do desenvolvimento, incluindo o Transtorno do Espectro Autista (TEA), sem limite máximo anual de sessões para especialidades como fonoaudiologia, terapia ocupacional, psicologia e fisioterapia, conforme indicação do médico assistente (Resolução Normativa ANS nº 539/2022 e atualizações do Rol).

Ao encaminhar solicitação ao plano de saúde, alguns cuidados práticos evitam atrasos desnecessários:
- Peça ao médico assistente prescrição clara especificando as terapias necessárias, objetivos clínicos e frequência recomendada, mantendo cópia datada.
- Protocole o pedido pelos canais oficiais da operadora e anote o número de protocolo.
- Se houver demora acima dos prazos máximos de atendimento da ANS ou negativa de cobertura, exija a negativa formal por escrito (direito do beneficiário conforme RN 395/2016) com o motivo detalhado.
- Com o protocolo e a negativa escrita, é possível registrar reclamação na NIP da ANS (Notificação de Investigação Preliminar) ou buscar orientação jurídica presencial via Defensoria Pública ou advogado especialista em Direito à Saúde.

Atenção: contratos antigos anteriores à Lei nº 9.656/1998 não adaptados ou coparticipações específicas podem exigir análise individual do contrato.`,
    category: 'Direitos e benefícios',
    contentType: 'guide',
    themes: ['plano de saúde', 'ans', 'terapias', 'negativa de cobertura'],
    sourceName: 'ANS — Resolução Normativa nº 539/2022 e Lei nº 9.656/1998',
    sourceUrl: 'https://www.gov.br/ans/pt-br',
    technicalReviewer: 'Revisão Jurídico-Social Editorial',
    references: [
      'Resolução Normativa ANS nº 539/2022',
      'Resolução Normativa ANS nº 395/2016 (Negativa por escrito)',
      'Lei Federal nº 14.454/2022',
    ],
    relatedContentIds: ['ed-saude-terapias-2', 'ed-direitos-legislacao-1', 'ed-stella-2'],
    editorialNote: 'Verifique a segmentação e vigência do seu contrato de plano de saúde junto à operadora ou à ANS (Disque ANS 0800 701 9656).',
  },
  {
    id: 'ed-direitos-legislacao-5',
    agentId: 'direitos-legislacao',
    title: 'Como redigir um requerimento escrito respeitoso e documentado para escola ou órgão público',
    summary: 'Por que sair da conversa informal para o protocolo escrito protege os direitos da criança e evita respostas verbais vazias.',
    body: `Promessas verbais ("vamos ver no mês que vem", "a diretora vai pensar") infelizmente não criam histórico nem prazo oficial. Transformar um pedido legítimo em um documento curto, educado e protocolado costuma destravar atendimentos na escola, na secretaria de educação, na UBS ou no plano de saúde.

Um bom requerimento administrativo cabe em uma página e contém cinco blocos simples:
1. Identificação do responsável e do estudante/usuário (apenas dados necessários ao órgão).
2. Fato objetivo: o que está ocorrendo no cotidiano (ex.: ausência de adaptações em avaliações ou falta de resposta sobre o PEI desde determinada data).
3. Base legal resumida: menção respeitosa à Lei nº 12.764/2012 e à Lei nº 13.146/2015, sem tom ameaçador.
4. Pedido claro e verificável: o que se solicita (ex.: reunião para elaboração do PEI, resposta formal por escrito em até 10 dias úteis).
5. Comprovante de entrega: entregue em duas vias (pedindo assinatura, data e carimbo na sua cópia) ou envie por e-mail institucional pedindo confirmação de recebimento.

Documentar não significa romper a parceria; pelo contrário, organiza expectativas e protege o direito da pessoa autista com seriedade.`,
    category: 'Direitos e benefícios',
    contentType: 'material',
    themes: ['protocolo', 'requerimento', 'documentação', 'escola'],
    sourceName: 'Constituição Federal (Art. 5º, XXXIV) e Lei nº 13.146/2015',
    technicalReviewer: 'Revisão Jurídico-Social Editorial',
    references: [
      'Lei Brasileira de Inclusão nº 13.146/2015',
      'Lei de Acesso à Informação nº 12.527/2011',
    ],
    relatedContentIds: ['ed-direitos-legislacao-3', 'ed-educacao-inclusiva-2', 'ed-stella-3'],
  },

  // 3. Rafael (Educação inclusiva) — 5 conteúdos
  {
    id: 'ed-educacao-inclusiva-1',
    agentId: 'educacao-inclusiva',
    title: 'PEI na prática: o que é, quem constrói e o que levar para a primeira reunião escolar',
    summary: 'Entenda como funciona o Plano Educacional Individualizado e como transformar observações da família em estratégias reais de sala de aula.',
    body: `O Plano Educacional Individualizado (PEI) é o documento pedagógico vivo que traduz o direito à educação inclusiva para a realidade concreta daquele estudante dentro daquela escola. Ele não serve para "reduzir" o potencial da criança, mas para identificar barreiras no ambiente, no currículo ou na comunicação e definir apoios para que ela aprenda e participe com dignidade.

Na construção do PEI devem participar coordenação pedagógica, professor regente, professor do Atendimento Educacional Especializado (AEE) e a família — ouvindo sempre o próprio estudante conforme sua idade e forma de comunicação.

O que vale levar por escrito para a primeira reunião:
- Como o estudante se comunica (palavras, gestos, prancha de CAA, sinais de sim/não) e o que facilita a compreensão de comandos.
- Gatilhos sensoriais frequentes (sinal escolar estridente, fila apertada, iluminação, cheiros) e recursos de regulação permitidos (fone abafador, pausa curta combinada, cartão visual).
- Pontos fortes e interesses especiais que ajudam a engajar em leitura, matemática ou projetos em grupo.
- Objetivos pedagógicos mensuráveis para o bimestre e data marcada para revisão conjunta.

Lembre-se: o PEI pertence à rotina escolar e precisa ser revisado ao longo do ano conforme o estudante evolui.`,
    category: 'Escola e inclusão',
    contentType: 'guide',
    themes: ['pei', 'escola', 'inclusão escolar', 'adaptações'],
    sourceName: 'MEC — Política Nacional de Educação Especial na Perspectiva da Educação Inclusiva',
    sourceUrl: 'https://www.gov.br/mec/pt-br',
    technicalReviewer: 'Equipe Pedagógica Inclusiva Stella',
    references: [
      'Lei Brasileira de Inclusão nº 13.146/2015, Art. 28',
      'Resolução CNE/CEB nº 4/2009 — Diretrizes Operacionais para o AEE',
    ],
    relatedContentIds: ['ed-educacao-inclusiva-2', 'ed-educacao-inclusiva-3', 'ed-colab-56'],
  },
  {
    id: 'ed-educacao-inclusiva-2',
    agentId: 'educacao-inclusiva',
    title: 'AEE, profissional de apoio escolar e terapias: diferenças que evitam confusão na escola',
    summary: 'Saiba exatamente o papel pedagógico do AEE, a atuação do acompanhante escolar e por que terapias clínicas não substituem a escolarização.',
    body: `Um dos maiores motivos de impasse entre famílias e escolas surge quando funções distintas são misturadas como se fossem a mesma coisa. Ter clareza sobre cada papel ajuda a fazer o pedido certo no lugar certo.

1. Atendimento Educacional Especializado (AEE):
É um serviço educacional previsto em lei, ofertado preferencialmente no contraturno escolar na sala de recursos multifuncionais ou por centro especializado conveniado. Seu foco é pedagógico: elaborar recursos de acessibilidade, apoiar o professor regente na eliminação de barreiras e trabalhar habilidades de autonomia escolar. Não é reforço escolar comum nem atendimento médico/clínico.

2. Profissional de apoio escolar (ou acompanhante especializado):
Atua junto ao estudante durante o turno escolar quando comprovada a necessidade de apoio em alimentação, higiene, locomoção e mediação da participação nas atividades escolares cotidianas, sob orientação pedagógica da escola.

3. Terapias clínicas (fonoaudiologia, terapia ocupacional, psicologia):
São serviços da área da saúde (SUS ou plano/particular) que atuam no desenvolvimento clínico global. Embora o diálogo entre terapeutas e professores seja muito bem-vindo, fonoaudiologia e terapia ocupacional não são atribuições do AEE nem da escola.`,
    category: 'Escola e inclusão',
    contentType: 'article',
    themes: ['aee', 'profissional de apoio', 'escola', 'educação especial'],
    sourceName: 'Resolução CNE/CEB nº 4/2009 e Lei nº 13.146/2015 (Art. 3º, XIII)',
    technicalReviewer: 'Equipe Pedagógica Inclusiva Stella',
    references: [
      'Resolução CNE/CEB nº 4/2009 (MEC)',
      'Nota Técnica MEC/SECADI/DPEE nº 24/2013',
      'Lei nº 13.146/2015',
    ],
    relatedContentIds: ['ed-direitos-legislacao-3', 'ed-educacao-inclusiva-1', 'ed-saude-terapias-3'],
  },
  {
    id: 'ed-educacao-inclusiva-3',
    agentId: 'educacao-inclusiva',
    title: 'Adaptações razoáveis em sala de aula e avaliações: exemplos práticos sem custo alto',
    summary: 'Pequenos ajustes visuais, de tempo, enunciado e ambiente que transformam provas e tarefas em oportunidades reais de aprendizagem.',
    body: `Adaptar uma atividade escolar não significa esvaziar conteúdos nem isolar o aluno em tarefas infantis desconectadas da turma. Na maioria das vezes, adaptações razoáveis consistem em tornar o acesso à tarefa justo para diferentes perfis cognitivos e sensoriais.

Exemplos simples que professores aplicam com ótimo resultado:
- Enunciados diretos e segmentados: dividir uma questão com quatro comandos longos em passos numerados reduz sobrecarga de memória de trabalho.
- Previsibilidade visual na lousa: mostrar a sequência da aula em 3 a 5 ícones ou tópicos curtos alivia ansiedade de transição.
- Alternativas de registro: permitir resposta oral, apontamento, uso de prancha de CAA, digitação ou apoio visual quando a coordenação motora fina gera fadiga extrema.
- Tempo adicional e ambiente com menos ruído durante avaliações longas, além de pausa breve programada quando houver sobrecarga.
- Apoio visual para regras de convivência: explicitar o que se espera naquela atividade ("agora: leitura silenciosa por 10 min") em vez de comandos abstratos ("comporte-se").

Quando a família propõe exemplos concretos e respeitosos ao ritmo da turma, a parceria com o professor ganha fôlego real.`,
    category: 'Escola e inclusão',
    contentType: 'material',
    themes: ['adaptações razoáveis', 'provas', 'sala de aula', 'acessibilidade'],
    sourceName: 'UNESCO & MEC — Desenho Universal para Aprendizagem (DUA)',
    technicalReviewer: 'Equipe Pedagógica Inclusiva Stella',
    references: [
      'Lei Brasileira de Inclusão nº 13.146/2015, Art. 3º, VI (Adaptações Razoáveis)',
      'Diretrizes do Desenho Universal para a Aprendizagem (DUA)',
    ],
    relatedContentIds: ['ed-educacao-inclusiva-1', 'ed-comunicacao-caa-4', 'ed-colab-56'],
  },
  {
    id: 'ed-educacao-inclusiva-4',
    agentId: 'educacao-inclusiva',
    title: 'Adaptação à creche e educação infantil: transição gentil e parceria com a família',
    summary: 'Como planejar os primeiros dias na educação infantil respeitando o tempo sensorial da criança e criando vínculo de confiança com a turma.',
    body: `A entrada na creche ou pré-escola costuma ser uma das primeiras separações prolongadas entre a criança pequena e seus cuidadores principais. Para crianças autistas, novidades de cheiros, vozes simultâneas e espaços amplos pedem uma adaptação gradual e combinada antes do primeiro dia.

Algumas estratégias que tornam esse início mais seguro:
- Visita prévia fora do horário de pico: conhecer a sala, o parquinho e o rosto da professora em um momento calmo ajuda a criar familiaridade.
- Escalonamento real de horários: começar com períodos curtos na primeira semana (30 a 60 minutos, ampliando aos poucos conforme o bem-estar observado), sem pressa rígida se a criança precisar de mais dias.
- Objeto de transição e foto de rotina: levar um item familiar de casa ou criar um pequeno livrinho com fotos da escola e da hora de ir embora traz previsibilidade ("depois do lanche, papai volta").
- Diário de troca objetivo entre casa e escola: combinar um caderno simples ou bilhete diário sobre sono, alimentação e momentos de alegria naquele dia.

Adaptação bem cuidada reduz choro prolongado e constrói confiança tanto para a criança quanto para os familiares.`,
    category: 'Escola e inclusão',
    contentType: 'guide',
    themes: ['creche', 'educação infantil', 'adaptação escolar', 'primeira infância'],
    sourceName: 'Ministério da Educação — Diretrizes Curriculares Nacionais da Educação Infantil',
    technicalReviewer: 'Equipe Pedagógica Inclusiva Stella',
    references: [
      'Lei de Diretrizes e Bases da Educação Nacional (LDB nº 9.394/1996)',
      'Lei nº 12.764/2012',
    ],
    relatedContentIds: ['ed-educacao-inclusiva-1', 'ed-desenvolvimento-aprendizagem-2', 'ed-stella-1'],
  },
  {
    id: 'ed-educacao-inclusiva-5',
    agentId: 'educacao-inclusiva',
    title: 'Prevenção ao bullying e convivência respeitosa na escola com adolescentes autistas',
    summary: 'Como identificar exclusão silenciosa, trabalhar empatia com a turma sem expor o estudante e acionar deveres legais da escola.',
    body: `Na transição para o ensino fundamental II e ensino médio, muitos desafios escolares deixam de ser apenas acadêmicos e passam a envolver dinâmicas sociais sutis: exclusão em trabalhos em grupo, apelidos, ironias não literais ou sobrecarga em horários livres.

A Lei Federal nº 13.185/2015 instituiu o Programa de Combate à Intimidação Sistemática (Bullying) e obriga as instituições de ensino a adotar medidas preventivas e reparadoras.

Caminhos construtivos para famílias e coordenações:
- Escutar o adolescente sem culpá-lo nem sugerir que "aprenda a aguentar": validar o incômodo fortalece a confiança para contar o que acontece.
- Combinar espaços seguros no intervalo (biblioteca, sala de projetos ou clube de interesse) sem transformar isso em castigo ou segregação forçada.
- Solicitar à escola ações educativas gerais com toda a turma sobre neurodiversidade e respeito às diferenças, sem expor o diagnóstico de um aluno específico sem consentimento da família e do jovem.
- Registrar formalmente ocorrências repetidas junto à direção escolar e ao Conselho Escolar caso haja omissão.

Inclusão verdadeira na adolescência significa pertencer com segurança e respeito à própria identidade.`,
    category: 'Escola e inclusão',
    contentType: 'article',
    themes: ['adolescentes', 'bullying', 'convivência', 'ensino médio'],
    sourceName: 'Presidência da República — Lei nº 13.185/2015 (Combate ao Bullying)',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13185.htm',
    technicalReviewer: 'Equipe Pedagógica Inclusiva Stella',
    references: [
      'Lei Federal nº 13.185/2015 — Programa de Combate à Intimidação Sistemática',
      'Estatuto da Criança e do Adolescente (Lei nº 8.069/1990)',
    ],
    relatedContentIds: ['ed-seguranca-protecao-2', 'ed-educacao-inclusiva-1', 'ed-acolhimento-familiar-4'],
  },

  // 4. Clara (Comunicação e CAA) — 5 conteúdos
  {
    id: 'ed-comunicacao-caa-1',
    agentId: 'comunicacao-caa',
    title: 'Comunicação Aumentativa e Alternativa (CAA): por que ela apoia e não atrapalha a fala',
    summary: 'Desfaça o principal mito sobre pranchas visuais, aplicativos vocalizadores e gestos, e entenda a comunicação como direito humano.',
    body: `Uma das maiores angústias de pais e mães quando recebem a sugestão de introduzir uma prancha de símbolos ou comunicador alternativo é o medo de que a criança "fique preguiçosa" e desista de falar. A literatura clínica em fonoaudiologia mostra justamente o contrário.

A Comunicação Aumentativa e Alternativa (CAA) engloba todas as formas de apoiar ou complementar a comunicação: gestos, expressões, apontar figuras impressas, sistemas de troca de imagens e aplicativos com saída de voz. Quando a criança descobre que consegue pedir água, recusar algo incômodo ou escolher uma brincadeira de forma compreendida pelo outro, a frustração diminui e o interesse pela interação social aumenta.

Estudos revisados por pares apontam que a oferta precoce de CAA não impede o surgimento da fala oral; em diversos casos, funciona como ponte que organiza a linguagem e favorece vocalizações quando o aparelho fonoarticulatório e o processamento estão prontos.

Mais do que esperar um pré-requisito para começar, o princípio central é presumir competência: toda pessoa tem algo a dizer e merece ferramentas acessíveis hoje para expressar desejos, dores, recusas e afetos.`,
    category: 'Comunicação',
    contentType: 'article',
    themes: ['caa', 'fala', 'mitos', 'autonomia comunicativa'],
    sourceName: 'Ministério da Saúde — Diretrizes de Atenção à Reabilitação da Pessoa com TEA',
    sourceUrl: 'https://bvsms.saude.gov.br/bvs/publicacoes/diretrizes_atencao_reabilitacao_pessoa_autismo.pdf',
    technicalReviewer: 'Revisão Clínica Editorial em Fonoaudiologia',
    references: [
      'Ministério da Saúde — Diretrizes de Atenção à Reabilitação da Pessoa com TEA',
      'American Speech-Language-Hearing Association (ASHA) — Augmentative and Alternative Communication',
    ],
    relatedContentIds: ['ed-comunicacao-caa-2', 'ed-comunicacao-caa-3', 'ed-conhecimento-cientifico-1'],
  },
  {
    id: 'ed-comunicacao-caa-2',
    agentId: 'comunicacao-caa',
    title: 'Como montar os primeiros cartões visuais de comunicação em casa sem pressão',
    summary: 'Passo a passo simples para criar uma prancha inicial funcional com poucas figuras ligadas ao cotidiano real da criança.',
    body: `Começar a usar apoio visual em casa não exige equipamentos caros nem dezenas de símbolos de uma só vez. O segredo de um início bem-sucedido está na relevância imediata para quem vai usar.

Como começar em quatro passos práticos:
1. Observe os 6 a 8 momentos de maior pedido ou recusa no dia: por exemplo, "água", "mais", "acabou / parar", "ajuda", "brincar", "banheiro", "pausa" e um alimento ou atividade preferida.
2. Prefira símbolos claros ou fotos reais de objetos da casa, plastificados ou protegidos com fita adesiva larga, deixados sempre ao alcance do olhar e das mãos — na porta da geladeira, na mesa ou em uma pasta leve.
3. Inclua palavras de poder, especialmente "não" e "parar": poder recusar algo com um cartão evita que o único recurso seja gritar ou empurrar.
4. Nunca transforme o cartão em prova oral ("fala água primeiro senão não dou"): responda imediatamente ao gesto ou apontamento oferecendo o que foi pedido e nomeando em voz calma ("Ah, você pediu água!").

Com o tempo e acompanhamento de fonoaudiólogo(a), o vocabulário pode crescer de pedidos básicos para comentários, sentimentos e escolhas mais ricas.`,
    category: 'Comunicação',
    contentType: 'material',
    themes: ['prancha visual', 'cartões', 'casa', 'rotina'],
    sourceName: 'Projeto Comunicação Acessível e Diretrizes de Reabilitação MS',
    technicalReviewer: 'Revisão Editorial em Comunicação Acessível',
    references: [
      'Diretrizes de Atenção à Reabilitação da Pessoa com TEA — Ministério da Saúde',
    ],
    relatedContentIds: ['ed-comunicacao-caa-1', 'ed-comunicacao-caa-3', 'ed-comunicacao-caa-4'],
  },
  {
    id: 'ed-comunicacao-caa-3',
    agentId: 'comunicacao-caa',
    title: 'Modelagem comunicativa (linguagem assistida aumentada) na rotina da família',
    summary: 'Aprenda a apontar para os símbolos enquanto conversa naturalmente, mostrando pelo exemplo como a prancha funciona.',
    body: `Muitas famílias entregam uma prancha ou aplicativo à criança e ficam esperando que ela descubra sozinha como apertar os botões. Porém, ninguém aprende a falar sem ouvir pessoas falando ao redor por meses; da mesma forma, aprende-se a usar CAA vendo adultos e colegas usarem no dia a dia.

Esse princípio se chama modelagem (ou Estimulação de Linguagem Assistida):
- Enquanto você fala uma frase natural durante o cotidiano, toque nas 1 ou 2 palavras-chave da prancha. Por exemplo: diga "Olha, está na hora de [COMER] [MAIS]?" apontando para os símbolos enquanto fala.
- Não exija que a criança repita o toque nem segure a mão dela à força para apertar o botão. Respeitar o corpo e o ritmo dela constrói confiança.
- Modele em momentos alegres e relaxados — brincadeira, passeio, leitura — e não apenas quando algo deu errado.
- Tenha paciência com pausas: muitas pessoas autistas precisam de 5 a 10 segundos extras para processar uma pergunta e organizar a resposta motora. Contar silenciosamente até 8 antes de repetir a pergunta faz enorme diferença.`,
    category: 'Comunicação',
    contentType: 'guide',
    themes: ['modelagem', 'linguagem assistida', 'interação', 'caa'],
    sourceName: 'ASHA — Aided Language Modeling / Práticas Baseadas em Evidência',
    technicalReviewer: 'Revisão Editorial em Comunicação Acessível',
    references: [
      'ASHA Practice Portal — Augmentative and Alternative Communication',
    ],
    relatedContentIds: ['ed-comunicacao-caa-1', 'ed-comunicacao-caa-2', 'ed-saude-terapias-3'],
  },
  {
    id: 'ed-comunicacao-caa-4',
    agentId: 'comunicacao-caa',
    title: 'Levando a CAA para a escola: combinados essenciais entre família e sala de aula',
    summary: 'Garanta que o comunicador ou pasta visual acompanhe o estudante em todos os espaços da escola e seja compreendido pela equipe.',
    body: `Um erro muito comum é deixar a pasta de CAA guardada dentro da mochila durante o turno escolar "para não estragar" ou "porque a criança já entende tudo". Para quem utiliza comunicação alternativa, guardar a prancha equivale a pedir que alguém passe seis horas sem poder falar.

Para integrar a CAA à escola de forma respeitosa:
- Inclua no PEI o compromisso explícito de que o recurso comunicativo permaneça visível e acessível na carteira, no refeitório, no pátio e na educação física.
- Monte uma ficha de bolso para os professores com as 10 principais formas de comunicação do estudante (inclusive gestos próprios, sons e sinais de "preciso de pausa").
- Alinhe com a equipe escolar o respeito à resposta pelo apontamento ou aplicativo durante atividades pedagógicas e chamadas orais.
- Se a família tiver acompanhamento fonoaudiológico, peça um breve relatório orientativo sobre como o comunicador está estruturado hoje para ajudar o professor do AEE e o regente.`,
    category: 'Comunicação',
    contentType: 'guide',
    themes: ['caa na escola', 'pei', 'acessibilidade comunicacional', 'inclusão'],
    sourceName: 'Lei Brasileira de Inclusão nº 13.146/2015 (Acessibilidade Comunicacional)',
    technicalReviewer: 'Revisão Editorial em Comunicação Acessível',
    references: [
      'Lei Brasileira de Inclusão nº 13.146/2015, Art. 3º e Art. 28',
    ],
    relatedContentIds: ['ed-educacao-inclusiva-1', 'ed-educacao-inclusiva-3', 'ed-colab-56'],
  },
  {
    id: 'ed-comunicacao-caa-5',
    agentId: 'comunicacao-caa',
    title: 'Ecolalia e comunicação não literal: compreendendo funções reais na fala autista',
    summary: 'Por que repetir falas de desenhos ou frases ouvidas antes muitas vezes expressa emoção, pedido, regulação ou tentativa de conexão.',
    body: `Muitas crianças e jovens autistas repetem trechos inteiros de músicas, falas de filmes ou perguntas que acabaram de ouvir — fenômeno conhecido como ecolalia (imediata ou tardia). Por muito tempo, essa forma de expressão foi tratada equivocadamente como "fala sem sentido" que precisava ser silenciada.

Abordagens contemporâneas centradas no desenvolvimento comunicativo reconhecem que a ecolalia frequentemente carrega função comunicativa legítima (modelo de processamento gestáltico da linguagem):
- Pode ser um jeito de dizer "sim" repetindo a última parte da sua pergunta ("Quer suco?" -> "Quer suco!").
- Pode expressar emoção associada a uma cena inteira de filme ("Ao infinito e além!" para demonstrar entusiasmo ou vontade de correr).
- Pode funcionar como autorregulação em momentos de estresse ou espera.

Em vez de corrigir bruscamente ou pedir "fale normal", observe o contexto em que a frase aparece e traduza com acolhimento oferecendo um modelo curto aplicável ("Ah, você lembrou da música porque quer brincar de novo!"). Conversar com fonoaudiologia especializada ajuda a mapear essas pontes comunicativas.`,
    category: 'Comunicação',
    contentType: 'article',
    themes: ['ecolalia', 'linguagem', 'processamento gestáltico', 'fonoaudiologia'],
    sourceName: 'ASHA & Diretrizes Clínicas em Linguagem e TEA',
    technicalReviewer: 'Revisão Editorial em Comunicação Acessível',
    references: [
      'ASHA — Autism Spectrum Disorder Clinical Topics',
      'Ministério da Saúde — Diretrizes de Atenção à Reabilitação da Pessoa com TEA',
    ],
    relatedContentIds: ['ed-comunicacao-caa-1', 'ed-comunicacao-caa-3', 'ed-desenvolvimento-aprendizagem-3'],
  },

  // 5. Miguel (Desenvolvimento e aprendizagem) — 5 conteúdos
  {
    id: 'ed-desenvolvimento-aprendizagem-1',
    agentId: 'desenvolvimento-aprendizagem',
    title: 'Processamento sensorial no dia a dia: som, luz, toque e movimento sem mistérios',
    summary: 'Entenda hipersensibilidade e busca sensorial e descubra ajustes simples em casa e passeios para aumentar o bem-estar.',
    body: `Nossos sentidos não se limitam a visão, audição, olfato, paladar e tato; incluem também o sistema vestibular (equilíbrio e movimento) e a propriocepção (noção de posição e força dos músculos e articulações). No autismo, o cérebro frequentemente processa esses estímulos com intensidade diferente — ora amplificando muito (hipersensibilidade), ora precisando de estímulos mais fortes para perceber (busca sensorial).

Na prática cotidiana, isso explica reações que antes pareciam inexplicáveis:
- Audição sensível: secadores de mãos em banheiros públicos, liquidificador ou murmúrio de shopping podem gerar dor física real. Fones abafadores ou aviso prévio antes de ligar aparelhos ajudam muito.
- Tato e vestuário: etiquetas de roupa, costuras de meia ou água morna demais podem incomodar. Cortar etiquetas, preferir tecidos macios e respeitar preferências evita conflitos diários na hora de vestir.
- Propriocepção e movimento: pular, empurrar almofadas pesadas ou balançar ajuda muitas pessoas autistas a reorganizar o corpo após horas sentadas.

Observar com respeito evita rotular desconforto genuíno como teimosia.`,
    category: 'Desenvolvimento',
    contentType: 'guide',
    themes: ['sensorial', 'hipersensibilidade', 'adaptação ambiental', 'terapia ocupacional'],
    sourceName: 'Sociedade Brasileira de Pediatria & Diretrizes em Integração Sensorial',
    technicalReviewer: 'Revisão Editorial em Desenvolvimento Infantil',
    references: [
      'Diretrizes de Atenção à Reabilitação da Pessoa com TEA — Ministério da Saúde',
      'Sociedade Brasileira de Pediatria — Manual de Orientação TEA',
    ],
    relatedContentIds: ['ed-desenvolvimento-aprendizagem-2', 'ed-stella-4', 'ed-saude-terapias-1'],
  },
  {
    id: 'ed-desenvolvimento-aprendizagem-2',
    agentId: 'desenvolvimento-aprendizagem',
    title: 'Transições sem ruptura: como usar avisos visuais e tempo de preparação entre atividades',
    summary: 'Trocar do tablet para o banho ou sair do parquinho fica mais tranquilo quando a mudança é anunciada com previsibilidade.',
    body: `Interromper subitamente uma atividade absorvente costuma gerar angústia intensa em qualquer pessoa, especialmente quando há maior necessidade de previsibilidade e hiperfoco. Em vez de anunciar a troca no último segundo ("desliga agora!"), construir pequenas pontes de transição reduz drasticamente o desgaste em casa.

Estratégias simples e eficazes para testar:
- Aviso escalonado com referência concreta: muitas crianças não compreendem "5 minutos" abstratos. Use ampulheta, timer visual colorido ou marco da atividade ("mais duas descidas no escorregador e vamos para o carro").
- Sequência visual "Primeiro -> Depois": mostrar em dois quadros simples "Primeiro: guardar os blocos -> Depois: lanche favorito" dá clareza sobre o que vem em seguida sem parecer perda definitiva.
- Objeto-ponte: permitir levar um carrinho ou livro pequeno no trajeto até o banho ou até a escola suaviza a sensação de corte brusco.
- Rotina escrita ou ilustrada no quarto/sala para eventos repetidos da manhã e da noite.

Previsibilidade não engessa a criança; ao contrário, oferece segurança para ela lidar melhor com mudanças quando inevitáveis.`,
    category: 'Desenvolvimento',
    contentType: 'material',
    themes: ['transições', 'previsibilidade', 'rotina visual', 'autonomia'],
    sourceName: 'Ministério da Saúde — Orientações Práticas de Rotina para Famílias TEA',
    technicalReviewer: 'Revisão Editorial em Desenvolvimento Infantil',
    references: [
      'Diretrizes de Atenção à Reabilitação da Pessoa com TEA — Ministério da Saúde',
    ],
    relatedContentIds: ['ed-stella-4', 'ed-desenvolvimento-aprendizagem-1', 'ed-educacao-inclusiva-4'],
  },
  {
    id: 'ed-desenvolvimento-aprendizagem-3',
    agentId: 'desenvolvimento-aprendizagem',
    title: 'Seletividade alimentar no TEA: acolhimento sensorial sem pressão à mesa',
    summary: 'Entenda por que texturas, cheiros e mistura de alimentos causam recusa genuína e como ampliar o repertório com segurança.',
    body: `A seletividade alimentar é uma das preocupações mais frequentes das famílias. Em pessoas autistas, ela raramente resulta de "manha"; costuma envolver hipersensibilidade a texturas moles ou crocantes, temperatura, cheiros intensos, cor visual do prato, rigidez na embalagem e até desconfortos gastrointestinais (como refluxo ou constipação) que ainda não foram identificados.

Práticas recomendadas por equipes multiprofissionais (terapia ocupacional, fonoaudiologia e nutrição):
- Retire a pressão e as punições da mesa: forçar a colher na boca, chantagear ou mascarar sabores escondidos costuma aumentar a desconfiança e restringir ainda mais os alimentos aceitos.
- Separe alimentos seguros dos alimentos novos: mantenha sempre no prato pelo menos um alimento familiar aceito, oferecendo novos itens em um pratinho separado ("pratinho de explorar") sem obrigação de engolir no primeiro dia.
- Respeite etapas graduais: tolerar o alimento na mesa -> olhar -> cheirar -> tocar com a mão -> aproximar dos lábios -> provar um pedacinho minúsculo.
- Observe sinais clínicos que pedem consulta médica/nutricional: perda de peso, fadiga, intestino preso persistente ou repertório inferior a 10 alimentos diferentes.`,
    category: 'Alimentação',
    contentType: 'guide',
    themes: ['seletividade alimentar', 'alimentação', 'sensorial', 'nutrição'],
    sourceName: 'Sociedade Brasileira de Pediatria (SBP) — Guia de Seletividade Alimentar',
    sourceUrl: 'https://www.sbp.com.br/',
    technicalReviewer: 'Revisão Multiprofissional Editorial',
    references: [
      'Sociedade Brasileira de Pediatria (SBP) — Departamento Científico de Nutrologia',
      'Ministério da Saúde — Guia Alimentar para a População Brasileira',
    ],
    relatedContentIds: ['ed-desenvolvimento-aprendizagem-1', 'ed-saude-terapias-4', 'ed-desenvolvimento-aprendizagem-4'],
  },
  {
    id: 'ed-desenvolvimento-aprendizagem-4',
    agentId: 'desenvolvimento-aprendizagem',
    title: 'Sono e higiene noturna no autismo: ajustando luz, rotina e conforto do quarto',
    summary: 'Fatores comuns que atrapalham o sono e passos ambientais simples para tornar a noite mais tranquila antes de recorrer a medidas clínicas.',
    body: `Dificuldades para iniciar o sono, despertares noturnos frequentes ou acordar muito cedo acontecem com frequência em crianças e jovens autistas, impactando o humor, a atenção e o descanso de toda a família.

Antes de buscar soluções milagrosas, vale revisar quatro pilares de higiene ambiental do sono:
1. Luz e telas: luz branca intensa e telas próximas ao rosto nas 60 minutos anteriores ao sono reduzem a sinalização natural de descanso. Prefira luminária morna e atividades calmas previsíveis.
2. Ritual curto e sempre na mesma ordem: banho morno, pijama confortável (sem costuras ásperas), escovação, história ou música calma no mesmo horário ajuda o relógio biológico.
3. Conforto sensorial do quarto: observe temperatura, ruídos da rua (um som contínuo suave como ventilador às vezes ajuda mais que silêncio absoluto seguido de latidos) e peso do cobertor conforme preferência da criança.
4. Investigação de causas associadas: refluxo, dor de ouvido, respiração bucal, apneia ou ansiedade podem fragmentar o sono e merecem conversa direta com o pediatra antes de iniciar qualquer suplemento ou medicação.`,
    category: 'Desenvolvimento',
    contentType: 'article',
    themes: ['sono', 'rotina noturna', 'conforto sensorial', 'infância'],
    sourceName: 'Sociedade Brasileira de Pediatria — Recomendações sobre Sono Infantil',
    technicalReviewer: 'Revisão Editorial em Desenvolvimento Infantil',
    references: [
      'Sociedade Brasileira de Pediatria — Grupo de Trabalho sobre Sono',
    ],
    relatedContentIds: ['ed-desenvolvimento-aprendizagem-2', 'ed-desenvolvimento-aprendizagem-3', 'ed-saude-terapias-2'],
  },
  {
    id: 'ed-desenvolvimento-aprendizagem-5',
    agentId: 'desenvolvimento-aprendizagem',
    title: 'Brincar compartilhado e autonomia cotidiana: pequenos passos que respeitam os interesses',
    summary: 'Como entrar no universo de interesses da criança para ampliar vínculo e ensinar habilidades práticas da vida diária por etapas.',
    body: `Muitas tentativas de ensinar brincadeiras ou tarefas de casa falham porque começam tentando afastar a criança daquilo que ela ama ("larga esses carrinhos e vem aqui!"). Quando adultos entram com respeito no interesse genuíno dela — trens, dinossauros, números, água, texturas — o interesse deixa de ser barreira e vira porta de vínculo.

Na prática diária:
- Junte-se primeiro observando e imitando com respeito: alinhe outro carrinho ao lado, comente o movimento com entusiasmo tranquilo e espere espaço para troca.
- Divida habilidades da vida diária (escovar os dentes, calçar o tênis, guardar brinquedos) em microetapas ensinadas uma por vez, usando figuras na sequência da pia ou do armário.
- Valorize a autonomia possível em cada fase da vida — inclusive na adolescência, ensinando uso de transporte conhecido, preparo de lanches simples e organização do próprio espaço conforme o ritmo individual.`,
    category: 'Desenvolvimento',
    contentType: 'article',
    themes: ['autonomia', 'brincar', 'habilidades de vida', 'vínculo'],
    sourceName: 'Ministério da Saúde — Diretrizes de Estimulação e Desenvolvimento Infantil',
    technicalReviewer: 'Revisão Editorial em Desenvolvimento Infantil',
    references: [
      'Diretrizes de Atenção à Reabilitação da Pessoa com TEA — Ministério da Saúde',
    ],
    relatedContentIds: ['ed-comunicacao-caa-3', 'ed-desenvolvimento-aprendizagem-2', 'ed-educacao-inclusiva-4'],
  },

  // 6. Beatriz (Saúde e terapias) — 5 conteúdos
  {
    id: 'ed-saude-terapias-1',
    agentId: 'saude-terapias',
    title: 'Como funciona a Linha de Cuidado do TEA no SUS: UBS, CER e CAPSi passo a passo',
    summary: 'Conheça a porta de entrada no sistema público de saúde, quando não esperar o laudo fechado e como acompanhar encaminhamentos.',
    body: `Muitas famílias acreditam que só é possível iniciar atendimento público no SUS depois de conseguir consulta com neuropediatra particular e um laudo definitivo. A Linha de Cuidado do Ministério da Saúde estabelece o caminho oposto: a estimulação e o cuidado começam diante dos primeiros sinais de alerta no desenvolvimento.

Entenda como os pontos da rede pública se articulam:
- Unidade Básica de Saúde (UBS / Estratégia Saúde da Família): é a porta de entrada territorial. O médico ou enfermeiro acompanha os marcos de desenvolvimento infantil, acolhe queixas da família e realiza encaminhamento regulado para serviços especializados.
- Centro Especializado em Reabilitação (CER): unidade voltada à avaliação e habilitação/reabilitação multiprofissional (fonoaudiologia, terapia ocupacional, fisioterapia, psicologia) conforme organização regional do SUS.
- Centro de Atenção Psicossocial Infantojuvenil (CAPSi) ou CAPS adulto: referência para cuidado territorial em saúde mental e sofrimento psíquico intenso, articulando ações com família e escola.

Leve sempre caderneta de saúde da criança, cartão do SUS e uma lista curta de observações concretas sobre o dia a dia. Se houver longa espera na regulação, registre o número do protocolo para acompanhamento junto à Ouvidoria do SUS (Disque 136) ou secretaria municipal de saúde.`,
    category: 'Saúde e terapias',
    contentType: 'guide',
    themes: ['sus', 'ubs', 'cer', 'capsi', 'diagnóstico precoce'],
    sourceName: 'Ministério da Saúde — Linha de Cuidado TEA no SUS',
    sourceUrl: 'https://linhasdecuidado.saude.gov.br/portal/transtorno-do-espectro-autista/',
    technicalReviewer: 'Revisão Clínica Editorial em Rede Pública de Saúde',
    references: [
      'Ministério da Saúde — Linha de Cuidado para Atenção às Pessoas com TEA no SUS',
      'Portaria GM/MS nº 793/2012 — Rede de Cuidados à Pessoa com Deficiência',
    ],
    relatedContentIds: ['ed-stella-1', 'ed-saude-terapias-2', 'ed-rede-servicos-1'],
    editorialNote: 'A disponibilidade de unidades CER e CAPSi varia conforme o município e a região de saúde.',
  },
  {
    id: 'ed-saude-terapias-2',
    agentId: 'saude-terapias',
    title: 'Roteiro de perguntas para levar à consulta com pediatra ou neuropediatra',
    summary: 'Transforme o tempo curto da consulta em conversa produtiva levando observações objetivas, dúvidas priorizadas e registros visuais.',
    body: `Consultas médicas costumam durar poucos minutos, e muitas famílias saem sentindo que esqueceram os detalhes mais importantes. Preparar um roteiro de uma página antes do atendimento ajuda o médico a compreender o cotidiano real fora do consultório.

O que organizar antes da consulta:
- Três fatos concretos observados em casa ou na escola (ex.: como reage quando é chamado, como pede o que quer, se há perda de habilidades ou alterações de sono/alimentação).
- Vídeos curtos de 20 a 30 segundos no celular mostrando comportamentos típicos do cotidiano, já que o ambiente estranho do consultório pode alterar completamente a resposta da criança.
- Perguntas objetivas anotadas: (1) Quais avaliações ou encaminhamentos fazem sentido agora? (2) Precisamos investigar audição, visão ou questões gastrointestinais/sono? (3) Quais sinais justificam retorno antes da data prevista? (4) Qual documentação é necessária para escola, CIPTEA ou terapias?

Lembre-se: nenhum profissional sério promete cura rápida ou conclui diagnósticos complexos sem escuta cuidadosa do histórico.`,
    category: 'Saúde e terapias',
    contentType: 'material',
    themes: ['consulta médica', 'neuropediatra', 'pediatra', 'roteiro'],
    sourceName: 'Sociedade Brasileira de Pediatria — Orientação às Famílias',
    technicalReviewer: 'Revisão Clínica Editorial',
    references: [
      'Sociedade Brasileira de Pediatria — Triagem e Avaliação do Desenvolvimento',
      'Ministério da Saúde — Caderneta da Criança',
    ],
    relatedContentIds: ['ed-stella-2', 'ed-saude-terapias-1', 'ed-direitos-legislacao-4'],
  },
  {
    id: 'ed-saude-terapias-3',
    agentId: 'saude-terapias',
    title: 'O que faz cada profissional da equipe multiprofissional no cuidado ao TEA',
    summary: 'Entenda os papéis distintos de fonoaudiologia, terapia ocupacional, psicologia, medicina e assistência social sem confusões.',
    body: `O acompanhamento de pessoas autistas raramente depende de um único profissional isolado, mas nem todas as pessoas precisam de todas as especialidades ao mesmo tempo. Conhecer o papel de cada área ajuda a evitar sobrecarga de agenda para a criança.

- Pediatria / Neuropediatria / Psiquiatria da Infância e Adolescência: avaliação médica global, diagnóstico diferencial, investigação de condições associadas (como alterações de sono, epilepsia, TDAH ou questões gastrointestinais) e eventual prescrição medicamentosa quando indicada.
- Fonoaudiologia: desenvolvimento da linguagem receptiva e expressiva, comunicação social, implementação de Comunicação Aumentativa e Alternativa (CAA) e aspectos de motricidade orofacial e deglutição.
- Terapia Ocupacional: participação nas atividades da vida diária, organização da rotina, autonomia motora e avaliação/intervenção em processamento sensorial.
- Psicologia: apoio comportamental e socioemocional ético, orientação parental, manejo de ansiedade e construção de habilidades sociais respeitosas.
- Serviço Social e Psicopedagogia: garantia de acesso a direitos e políticas públicas (CRAS, INSS) e articulação de aprendizagem/barreiras escolares.

Um plano terapêutico de qualidade sempre define metas claras, revê progressos periodicamente e preserva tempo livre para a infância e o descanso.`,
    category: 'Saúde e terapias',
    contentType: 'guide',
    themes: ['equipe multiprofissional', 'fonoaudiologia', 'terapia ocupacional', 'psicologia'],
    sourceName: 'Ministério da Saúde — Diretrizes de Reabilitação TEA',
    sourceUrl: 'https://bvsms.saude.gov.br/bvs/publicacoes/diretrizes_atencao_reabilitacao_pessoa_autismo.pdf',
    technicalReviewer: 'Revisão Clínica Editorial',
    references: [
      'Diretrizes de Atenção à Reabilitação da Pessoa com TEA — Ministério da Saúde',
    ],
    relatedContentIds: ['ed-educacao-inclusiva-2', 'ed-saude-terapias-1', 'ed-conhecimento-cientifico-3'],
  },
  {
    id: 'ed-saude-terapias-4',
    agentId: 'saude-terapias',
    title: 'Condições clínicas frequentemente associadas ao TEA que merecem atenção médica',
    summary: 'Alterações de sono, constipação intestinal, sensibilidade auditiva e ansiedade podem gerar sofrimento silencioso quando não investigadas.',
    body: `Nem toda mudança repentina de comportamento está ligada "ao autismo em si". Pessoas autistas — especialmente crianças não falantes ou com dificuldade para localizar dor — frequentemente expressam desconforto físico através de agitação, autoagressão, choro persistente ou recusa alimentar.

Entre as condições frequentemente investigadas por médicos pediatras e especialistas estão:
- Alterações gastrointestinais: constipação crônica, refluxo gastroesofágico ou alergias/intolerâncias reais identificadas por exame clínico.
- Distúrbios do sono e fadiga diurna.
- Infecções comuns (dor de ouvido, dor de dente, infecção urinária) difíceis de apontar verbalmente.
- Transtornos de ansiedade, especialmente na idade escolar e adolescência, ou epilepsia em quadros acompanhados pela neurologia.

Diante de mudança súbita no comportamento habitual, a avaliação clínica médica deve sempre anteceder conclusões comportamentais apressadas. Nunca inicie medicações, dietas restritivas severas ou suplementos sem avaliação presencial.`,
    category: 'Saúde e terapias',
    contentType: 'article',
    themes: ['comorbidades', 'dor silenciosa', 'avaliação médica', 'saúde'],
    sourceName: 'AAP & Sociedade Brasileira de Pediatria — Atenção Clínica em TEA',
    technicalReviewer: 'Revisão Clínica Editorial',
    references: [
      'American Academy of Pediatrics — Identification, Evaluation, and Management of Children With ASD',
      'Sociedade Brasileira de Pediatria',
    ],
    relatedContentIds: ['ed-desenvolvimento-aprendizagem-3', 'ed-desenvolvimento-aprendizagem-4', 'ed-saude-terapias-2'],
    editorialNote: 'Em dor aguda, febre ou alteração súbita importante, procure atendimento médico presencial ou pronto atendimento.',
  },
  {
    id: 'ed-saude-terapias-5',
    agentId: 'saude-terapias',
    title: 'Avaliação auditiva e de visão: por que são exames essenciais na investigação do desenvolvimento',
    summary: 'Antes ou junto da investigação de atraso de fala e interação, descartar perdas auditivas ou visuais evita erros de diagnóstico.',
    body: `Quando uma criança não atende ao ser chamada pelo nome ou evita contato visual próximo, é indispensável verificar se ela está ouvindo e enxergando bem. A ausência de resposta pode decorrer de características do processamento social no TEA, mas também pode ser agravada por perda auditiva leve, líquido persistente no ouvido médio ou erro refrativo não corrigido.

Por isso, protocolos de pediatria e fonoaudiologia recomendam integrar exames auditivos objetivos (como BERA/PEATE ou audiometria adequada à idade) e avaliação oftalmológica logo no início da investigação do desenvolvimento.

Cuidados práticos na preparação desses exames:
- Informe previamente à clínica que a criança tem sensibilidade sensorial ou precisa de explicação visual antes de colocar fones ou colírio.
- Pergunte se há horário mais tranquilo para reduzir espera em sala lotada.
- Leve um item familiar de conforto e os documentos clínicos anteriores.

Exames sensoriais bem feitos tornam qualquer avaliação subsequente muito mais precisa e justa.`,
    category: 'Saúde e terapias',
    contentType: 'faq',
    themes: ['audição', 'visão', 'exames', 'diagnóstico diferencial'],
    sourceName: 'Ministério da Saúde — Diretrizes de Atenção à Reabilitação e Triagem Auditiva',
    technicalReviewer: 'Revisão Clínica Editorial',
    references: [
      'Ministério da Saúde — Diretrizes de Atenção da Triagem Auditiva Neonatal',
      'Sociedade Brasileira de Pediatria',
    ],
    relatedContentIds: ['ed-saude-terapias-1', 'ed-saude-terapias-2', 'ed-comunicacao-caa-1'],
  },

  // 7. Joana (Assistência social) — 5 conteúdos
  {
    id: 'ed-assistencia-social-1',
    agentId: 'assistencia-social',
    title: 'Cadastro Único (CadÚnico) e CRAS: a porta de entrada da assistência social no Brasil',
    summary: 'Como localizar o CRAS do seu território, quais documentos levar e por que manter o CadÚnico atualizado abre acesso a benefícios.',
    body: `Antes de pensar em requerimentos complexos, o primeiro passo para acessar programas socioassistenciais no Brasil é conhecer o Centro de Referência de Assistência Social (CRAS) mais próximo da sua residência e manter o Cadastro Único (CadÚnico) atualizado.

O CadÚnico é o instrumento oficial que identifica a composição e a renda de famílias de baixa renda para políticas públicas federais, estaduais e municipais — inclusive sendo requisito obrigatório para solicitar o BPC/LOAS e frequentemente usado para tarifa social de energia elétrica e isenções em serviços locais.

O que separar antes de ir ao CRAS:
- CPF ou Título de Eleitor do responsável familiar (preferencialmente pessoa maior de 16 anos que responda pela casa).
- Documento de identificação de todas as pessoas que moram na mesma residência (certidão de nascimento, RG ou CPF).
- Comprovante de residência recente (conta de luz, água ou declaração aceita pelo município).
- Informação sobre escola das crianças/adolescentes e despesas/rendas da família.

A atualização deve ser feita pelo menos a cada 24 meses ou sempre que houver mudança de endereço, nascimento, mudança de renda ou escola. O atendimento no CRAS é gratuito e não exige intermediários pagos.`,
    category: 'Direitos e benefícios',
    contentType: 'guide',
    themes: ['cadunico', 'cras', 'assistência social', 'documentos'],
    sourceName: 'Ministério do Desenvolvimento e Assistência Social (MDS) — CadÚnico',
    sourceUrl: 'https://www.gov.br/mds/pt-br/acoes-e-programas/cadastro-unico',
    technicalReviewer: 'Revisão Socioassistencial Editorial',
    references: [
      'Decreto nº 11.016/2022 (Regulamenta o Cadastro Único)',
      'Lei Orgânica da Assistência Social — Lei nº 8.742/1993',
    ],
    relatedContentIds: ['ed-assistencia-social-2', 'ed-assistencia-social-3', 'ed-rede-servicos-2'],
  },
  {
    id: 'ed-assistencia-social-2',
    agentId: 'assistencia-social',
    title: 'BPC/LOAS no TEA: critérios gerais, avaliação do INSS e informações importantes',
    summary: 'Saiba o que é o Benefício de Prestação Continuada, o requisito de CadÚnico e renda, e como funciona a perícia médica e social.',
    body: `O Benefício de Prestação Continuada (BPC), previsto na Lei Orgânica da Assistência Social (LOAS — Lei nº 8.742/1993), garante um salário mínimo mensal à pessoa com deficiência (incluindo pessoa com TEA quando caracterizado impedimento de longo prazo que obstrua a participação plena na sociedade) que comprove não possuir meios de prover a própria manutenção nem de tê-la provida por sua família.

Pontos essenciais para não cair em boatos:
- É um benefício assistencial, não aposentadoria: não exige contribuição prévia ao INSS, não paga 13º salário e não gera pensão por morte.
- Pré-requisito cadastral: o CadÚnico deve estar inscrito e atualizado antes do pedido pelo Meu INSS ou telefone 135.
- Critério de renda e avaliação: a lei estabelece referência de renda familiar mensal per capita inferior a 1/4 do salário mínimo, observadas deduções legais de gastos contínuos de saúde não fornecidos pelo SUS (como medicamentos e fraldas, mediante comprovação conforme normas vigentes) e avaliação biopsicossocial realizada por perícia médica e serviço social do INSS.
- Importante: ninguém fora do INSS ou do Poder Judiciário pode prometer aprovação garantida. Desconfie de "despachantes" que cobram percentual adiantado para preencher cadastro gratuito no CRAS.`,
    category: 'Direitos e benefícios',
    contentType: 'guide',
    themes: ['bpc', 'loas', 'inss', 'benefício assistencial'],
    sourceName: 'Lei Orgânica da Assistência Social nº 8.742/1993 e INSS',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/leis/l8742.htm',
    technicalReviewer: 'Revisão Socioassistencial Editorial',
    references: [
      'Lei Federal nº 8.742/1993 (LOAS), Art. 20',
      'INSS — Portal Meu INSS (Benefício de Prestação Continuada)',
    ],
    relatedContentIds: ['ed-assistencia-social-1', 'ed-direitos-legislacao-1', 'ed-stella-2'],
    editorialNote: 'Critérios, deduções de despesas e valores vigentes podem sofrer atualização legal; consulte o CRAS, Meu INSS ou Defensoria Pública da União.',
  },
  {
    id: 'ed-assistencia-social-3',
    agentId: 'assistencia-social',
    title: 'Passe Livre Interestadual e transporte acessível: quem tem direito e como solicitar',
    summary: 'Orientação objetiva sobre gratuidade em viagens interestaduais terrestres, aquaviárias e ferroviárias para pessoas com deficiência e baixa renda.',
    body: `O Programa Passe Livre do Governo Federal (Lei nº 8.899/1994) assegura gratuidade no sistema de transporte coletivo interestadual (ônibus, trem ou barco convencional entre estados diferentes) à pessoa com deficiência comprovadamente carente, incluindo pessoas com TEA que atendam aos requisitos do programa.

Principais passos e documentos exigidos pelo Ministério dos Transportes:
- Comprovação de deficiência com laudo/atestado médico oficial conforme formulário do programa (ou critérios vigentes de comprovação digital).
- Comprovação de renda familiar mensal per capita dentro do teto estabelecido pelas regras oficiais do Passe Livre, normalmente verificada via CadÚnico.
- Quando houver necessidade médica atestada de acompanhante para o deslocamento, é possível incluir essa indicação no formulário oficial.
- A solicitação é gratuita pelo portal gov.br/Serviços ou pelos correios conforme instruções atualizadas do programa, e passagens interestaduais devem ser reservadas nos guichês das empresas com antecedência.

Para transporte urbano municipal ou intermunicipal dentro do próprio estado, as regras variam por prefeitura ou governo estadual — vale consultar a secretaria de transportes ou o CRAS da sua cidade.`,
    category: 'Direitos e benefícios',
    contentType: 'faq',
    themes: ['passe livre', 'transporte', 'isenção', 'documentos'],
    sourceName: 'Presidência da República — Lei nº 8.899/1994 e Ministério dos Transportes',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/leis/l8899.htm',
    technicalReviewer: 'Revisão Socioassistencial Editorial',
    references: [
      'Lei Federal nº 8.899/1994 — Passe Livre Interestadual',
      'Decreto nº 3.691/2000',
    ],
    relatedContentIds: ['ed-assistencia-social-1', 'ed-direitos-legislacao-2', 'ed-assistencia-social-5'],
  },
  {
    id: 'ed-assistencia-social-4',
    agentId: 'assistencia-social',
    title: 'CREAS e proteção social especial: quando buscar apoio diante de violação de direitos',
    summary: 'Saiba a diferença entre CRAS e CREAS e como o serviço especializado apoia famílias em situações de vulnerabilidade, negligência ou violência.',
    body: `Muitas pessoas conhecem o CRAS, mas não sabem quando procurar o CREAS (Centro de Referência Especializado de Assistência Social). Enquanto o CRAS atua na proteção básica preventiva e fortalecimento de vínculos no bairro, o CREAS integra a proteção social especial para acompanhar famílias e indivíduos que já enfrentam violação de direitos.

Situações que envolvem acompanhamento pelo CREAS e rede de garantia de direitos:
- Violência física, psicológica, sexual, negligência grave ou abandono contra criança, adolescente ou pessoa com deficiência.
- Discriminação severa, exploração financeira de benefícios de pessoa vulnerável ou conflitos familiares que coloquem integridade física/emocional em risco.
- Encaminhamentos vindos do Conselho Tutelar, Ministério Público ou unidades de saúde.

O atendimento conta com assistentes sociais e psicólogos públicos que articulam medidas protetivas, benefícios eventuais e encaminhamento seguro à rede local, sempre com foco na dignidade e segurança da pessoa atendida.`,
    category: 'Direitos e benefícios',
    contentType: 'article',
    themes: ['creas', 'proteção social', 'violação de direitos', 'rede pública'],
    sourceName: 'SUAS — Tipificação Nacional de Serviços Socioassistenciais (MDS)',
    technicalReviewer: 'Revisão Socioassistencial Editorial',
    references: [
      'Lei Orgânica da Assistência Social nº 8.742/1993',
      'Resolução CNAS nº 109/2009 — Tipificação Nacional de Serviços Socioassistenciais',
    ],
    relatedContentIds: ['ed-seguranca-protecao-1', 'ed-assistencia-social-1', 'ed-rede-servicos-2'],
  },
  {
    id: 'ed-assistencia-social-5',
    agentId: 'assistencia-social',
    title: 'Tarifa Social de Energia e outros apoios públicos vinculados ao CadÚnico',
    summary: 'Conheça benefícios complementares que ajudam a aliviar o orçamento de famílias inscritas no Cadastro Único ou beneficiárias do BPC.',
    body: `Quando uma família mantém o CadÚnico em dia ou tem integrante recebendo o BPC/LOAS, diversos programas complementares podem ajudar a aliviar custos fixos da casa sem burocracia excessiva.

Entre os principais exemplos em nível federal e local estão:
- Tarifa Social de Energia Elétrica (Lei nº 12.212/2010): oferece descontos na conta de luz residencial para famílias inscritas no CadÚnico dentro dos critérios de renda ou que tenham integrante beneficiário do BPC, podendo ser vinculada automaticamente ou solicitada junto à distribuidora informando o NIS.
- Isenção de taxa em concursos públicos federais e ENEM para inscritos no CadÚnico que atendam às normas de renda dos editais.
- Programas estaduais e municipais de tarifa social de água, passe livre urbano, cestas nutricionais ou apoio à moradia, conforme legislação local.

Sempre verifique diretamente no portal oficial da prefeitura, no CRAS ou na concessionária de energia/água da sua região quais documentos são necessários para vincular o Número de Identificação Social (NIS).`,
    category: 'Direitos e benefícios',
    contentType: 'material',
    themes: ['tarifa social', 'cadunico', 'economia familiar', 'nis'],
    sourceName: 'Presidência da República — Lei nº 12.212/2010 e ANEEL',
    technicalReviewer: 'Revisão Socioassistencial Editorial',
    references: [
      'Lei Federal nº 12.212/2010 — Tarifa Social de Energia Elétrica',
      'Ministério do Desenvolvimento e Assistência Social (MDS)',
    ],
    relatedContentIds: ['ed-assistencia-social-1', 'ed-assistencia-social-2', 'ed-assistencia-social-3'],
  },

  // 8. Lívia (Acolhimento familiar) — 5 conteúdos
  {
    id: 'ed-acolhimento-familiar-1',
    agentId: 'acolhimento-familiar',
    title: 'Exaustão de quem cuida: reconhecer o cansaço sem culpa e pedir fôlego possível',
    summary: 'Cuidar intensamente sem pausas adoece física e emocionalmente. Entenda que validar seu limite não reduz seu amor nem dedicação.',
    body: `Muitas mães, pais e cuidadores carregam em silêncio a ideia de que reclamar do cansaço é falta de amor ou fraqueza. Na realidade, sustentar rotinas intensas de acompanhamento médico, mediação escolar, adaptações em casa e vigília constante de sono sem rede de apoio suficiente produz desgaste físico e emocional real.

Alguns sinais de alerta de sobrecarga do cuidador merecem carinho e atenção:
- Irritação persistente com coisas pequenas seguida de culpa intensa.
- Dificuldade de dormir mesmo quando a casa está em silêncio.
- Sensação de isolamento ("ninguém entende o que vivemos aqui dentro") ou abandono de qualquer cuidado com a própria saúde.

Não existe solução mágica que crie 48 horas no dia, mas existem micro-respiros possíveis: aceitar ajuda imperfeita para tarefas práticas (alguém fazer compras, cuidar da louça ou acompanhar 20 minutos de brincadeira segura), reduzir metas domésticas não essenciais nesta semana e conversar com outras famílias que entendem sem julgar.

Se a exaustão vier acompanhada de tristeza profunda persistente ou pensamentos de desesperança, buscar apoio psicológico/médico para você também é cuidar da sua família.`,
    category: 'Apoio emocional',
    contentType: 'article',
    themes: ['sobrecarga do cuidador', 'saúde mental', 'acolhimento', 'culpa'],
    sourceName: 'Organização Mundial da Saúde (OMS) — Cuidado ao Cuidador e Saúde Mental',
    technicalReviewer: 'Revisão Editorial de Acolhimento Familiar',
    references: [
      'OMS — Caregiver Skills Training (CST) for Families of Children with Developmental Delays',
      'Ministério da Saúde — Rede de Atenção Psicossocial (RAPS)',
    ],
    relatedContentIds: ['ed-acolhimento-familiar-2', 'ed-acolhimento-familiar-3', 'ed-colab-57'],
  },
  {
    id: 'ed-acolhimento-familiar-2',
    agentId: 'acolhimento-familiar',
    title: 'Como dividir tarefas de cuidado com familiares de forma realista e objetiva',
    summary: 'Troque pedidos vagos ("preciso de ajuda") por combinados concretos que familiares ou amigos consigam cumprir sem medo de errar.',
    body: `Muitas vezes familiares próximos até querem ajudar, mas ficam paralisados pelo receio de "fazer errado" ou de provocar uma crise na criança — e o cuidador principal acaba dizendo "deixa que eu faço", ficando ainda mais sozinho.

Como transformar boa intenção em apoio prático de verdade:
- Peça tarefas fechadas e previsíveis: em vez de "me ajuda com tudo", experimente "você consegue ficar quinta das 17h às 18h brincando no quarto com os blocos enquanto eu tomo banho e resolvo o mercado?" ou "consegue levar as cópias na escola amanhã?".
- Escreva um cartão de 4 linhas com o básico de segurança da criança: o que ela gosta, o que não oferecer para comer e o que fazer se ficar agitada. Isso dá segurança para avós, tios ou padrinhos participarem.
- Aceite que o outro cuide de um jeito levemente diferente do seu desde que seguro e respeitoso.

Construir rede leva pequenas repetições, mas cada hora recuperada preserva sua saúde a longo prazo.`,
    category: 'Apoio emocional',
    contentType: 'guide',
    themes: ['rede familiar', 'divisão de tarefas', 'apoio prático', 'família'],
    sourceName: 'OMS — Caregiver Skills Training & Práticas de Rede de Apoio',
    technicalReviewer: 'Revisão Editorial de Acolhimento Familiar',
    references: [
      'WHO Caregiver Skills Training (CST)',
    ],
    relatedContentIds: ['ed-acolhimento-familiar-1', 'ed-acolhimento-familiar-3', 'ed-rede-servicos-3'],
  },
  {
    id: 'ed-acolhimento-familiar-3',
    agentId: 'acolhimento-familiar',
    title: 'Conversando com avós e parentes que ainda minimizam ou não entendem o autismo',
    summary: 'Caminhos firmes e serenos para explicar características do TEA, responder comentários invasivos e proteger o bem-estar da criança.',
    body: `Poucas coisas machucam tanto em reuniões de família quanto ouvir frases como "isso é falta de limite", "no meu tempo não tinha isso" ou "você mima demais". Embora muitas vezes venham de desconhecimento, essas falas aumentam o isolamento de quem cuida.

Algumas posturas que protegem seu equilíbrio emocional:
- Escolha quando vale explicar e quando basta colocar um limite curto: nem todo almoço de domingo precisa virar aula de neurodesenvolvimento. Uma resposta calma como "Estamos acompanhando com equipe de saúde e esse ajuste faz bem para ele(a)" já encerra debates improdutivos.
- Compartilhe um material curto e acessível (como um guia da biblioteca) apenas com parentes que demonstrem curiosidade respeitosa.
- Combine pausas em visitas longas: chegar em horário mais calmo, avisar que vão ficar 1h30 e garantir um cômodo tranquilo ajuda a criança e reduz comentários externos.

Proteger o espaço emocional da família é parte legítima do cuidado.`,
    category: 'Experiências familiares',
    contentType: 'article',
    themes: ['avós', 'parentes', 'estigma', 'limites respeitosos'],
    sourceName: 'Rede de Apoio Stella — Guia de Convivência Familiar',
    technicalReviewer: 'Revisão Editorial de Acolhimento Familiar',
    references: [
      'Lei Brasileira de Inclusão nº 13.146/2015',
      'Ministério da Saúde — Diretrizes de Orientação Familiar',
    ],
    relatedContentIds: ['ed-acolhimento-familiar-1', 'ed-acolhimento-familiar-2', 'ed-acolhimento-familiar-4'],
  },
  {
    id: 'ed-acolhimento-familiar-4',
    agentId: 'acolhimento-familiar',
    title: 'Irmãos na família atípica: escuta, tempo individual e pertencimento sem sobrecarga',
    summary: 'Como incluir irmãs e irmãos de pessoas autistas com carinho, garantindo espaço para seus próprios sentimentos sem transformá-los em cuidadores precoces.',
    body: `Quando um filho exige atenção intensiva de terapias, consultas e adaptações cotidianas, irmãs e irmãos costumam aprender cedo a "dar menos trabalho" — e às vezes guardam ciúmes, medo ou sensação de invisibilidade que têm vergonha de contar.

Cuidados simples fortalecem todos os vínculos da casa:
- Reserve micro-momentos exclusivos com cada irmão, mesmo que sejam 15 minutos antes de dormir ou uma caminhada curta a dois, sem dividir atenção com celular ou logística de terapias.
- Explique o autismo na linguagem adequada à idade: sem mistério e sem dramatizar, mostrando pontos fortes e necessidades específicas do irmão.
- Proteja o papel de irmão: colaborar em pequenas coisas da casa é saudável, mas crianças e adolescentes não devem assumir responsabilidade adulta de supervisão contínua ou mediação escolar pelo irmão.
- Dê permissão para sentimentos mistos: poder dizer "às vezes fico cansado do barulho" sem levar bronca reduz ressentimentos silenciosos.`,
    category: 'Experiências familiares',
    contentType: 'article',
    themes: ['irmãos', 'vínculo familiar', 'infância', 'escuta'],
    sourceName: 'Sociedade Brasileira de Pediatria — Família e Neurodesenvolvimento',
    technicalReviewer: 'Revisão Editorial de Acolhimento Familiar',
    references: [
      'Estatuto da Criança e do Adolescente (ECA — Lei nº 8.069/1990)',
    ],
    relatedContentIds: ['ed-acolhimento-familiar-1', 'ed-educacao-inclusiva-5', 'ed-acolhimento-familiar-5'],
  },
  {
    id: 'ed-acolhimento-familiar-5',
    agentId: 'acolhimento-familiar',
    title: 'Luto simbólico, aceitação e celebração das conquistas reais do seu filho',
    summary: 'Como lidar com a distância entre expectativas antigas e o presente real, abrindo espaço para vínculo autêntico e alegria cotidiana.',
    body: `Falar em "luto simbólico" após o diagnóstico costuma gerar culpa em muitos cuidadores — como se sentir tristeza por expectativas antigas significasse rejeitar o próprio filho. Na verdade, reorganizar sonhos quando a realidade muda de rota é um processo humano legítimo e temporário.

Aos poucos, conforme a família conhece o modo próprio pelo qual a criança percebe o mundo, aprende novas línguas afetivas: um sorriso diante da água correndo, a troca de um cartão visual que finalmente foi compreendido, o conforto de um abraço firme no ritmo dela ou o orgulho por uma nova autonomia conquistada depois de meses de tentativa.

Não compare o ritmo da sua casa com recortes editados de redes sociais. Cada conquista cotidiana — grande aos olhos de quem vive o esforço por trás dela — merece ser celebrada com respeito à singularidade de quem a alcançou.`,
    category: 'Apoio emocional',
    contentType: 'article',
    themes: ['aceitação', 'diagnóstico', 'vínculo', 'acolhimento'],
    sourceName: 'Rede de Apoio Stella — Cadernos de Acolhimento',
    technicalReviewer: 'Revisão Editorial de Acolhimento Familiar',
    references: [
      'Ministério da Saúde — Diretrizes de Atenção à Reabilitação da Pessoa com TEA',
    ],
    relatedContentIds: ['ed-acolhimento-familiar-1', 'ed-stella-1', 'ed-rede-servicos-3'],
  },

  // 9. André (Evidências científicas) — 5 conteúdos
  {
    id: 'ed-conhecimento-cientifico-1',
    agentId: 'conhecimento-cientifico',
    title: 'Como avaliar se uma terapia ou método para TEA tem respaldo científico sólido',
    summary: 'Critérios práticos e transparentes para diferenciar consenso clínico, evidência preliminar e promessas sem comprovação.',
    body: `Ao pesquisar sobre autismo na internet, famílias encontram desde diretrizes médicas consolidadas até anúncios caros prometendo "reversão", "desintoxicação" ou "cura definitiva". Ter alguns critérios críticos de leitura protege o bem-estar da pessoa autista e o orçamento da família.

Cinco perguntas objetivas para testar qualquer proposta terapêutica:
1. O objetivo é realista e ético? Desconfie imediatamente de quem promete "curar o autismo" ou "apagar traços em semanas". Intervenções sérias buscam ampliar autonomia, comunicação, participação e qualidade de vida.
2. Existe revisão por pares e replicação independente? Um único estudo com 12 participantes ou depoimento em vídeo não equivale a consenso clínico. Pesquisas confiáveis são publicadas em periódicos científicos revisados e confirmadas por grupos independentes.
3. Há transparência sobre riscos e limites? Todo procedimento sério explica para quem funciona melhor, quais limitações tem e possíveis efeitos adversos.
4. É personalizado ou receita única igual para todos? Pessoas autistas são muito diferentes entre si; pacotes rígidos idênticos ignoram necessidades individuais.
5. Como se compara às diretrizes de sociedades médicas e do Ministério da Saúde? Consulte sempre a equipe clínica que acompanha a pessoa antes de iniciar intervenções invasivas ou onerosas.`,
    category: 'Desenvolvimento',
    contentType: 'guide',
    themes: ['evidências científicas', 'leitura crítica', 'terapias', 'segurança'],
    sourceName: 'Ministério da Saúde & Organização Mundial da Saúde (OMS)',
    sourceUrl: 'https://bvsms.saude.gov.br/bvs/publicacoes/diretrizes_atencao_reabilitacao_pessoa_autismo.pdf',
    technicalReviewer: 'Revisão Metodológica Editorial',
    references: [
      'Ministério da Saúde — Diretrizes de Atenção à Reabilitação da Pessoa com TEA',
      'National Institute for Health and Care Excellence (NICE) — Autism Spectrum Disorder Guidelines',
    ],
    relatedContentIds: ['ed-conhecimento-cientifico-2', 'ed-conhecimento-cientifico-3', 'ed-saude-terapias-3'],
    editorialNote: 'A ausência de evidência publicada para uma promessa comercial indica necessidade de cautela e consulta clínica antes de adesão.',
  },
  {
    id: 'ed-conhecimento-cientifico-2',
    agentId: 'conhecimento-cientifico',
    title: 'Mitos comuns sobre o autismo: vacinas, telas e "culpa materna" à luz da ciência',
    summary: 'O que décadas de pesquisas epidemiológicas e neurobiológicas demonstram com clareza sobre causas genéticas e fatores não causais.',
    body: `Muitos mitos antigos continuam circulando em grupos de mensagens e gerando culpa injusta ou decisões arriscadas de saúde. Revisar o que o consenso científico consolidou ajuda a tirar pesos desnecessários das costas das famílias.

- Vacinas NÃO causam autismo: dezenas de grandes estudos populacionais envolvendo milhões de crianças em vários países descartaram qualquer associação causal entre vacinação infantil (incluindo tríplice viral) e TEA. Manter a vacinação em dia protege contra doenças graves evitáveis.
- "Mães frias" NÃO causam autismo: essa hipótese antiga da metade do século XX foi completamente refutada pela neurociência e genética há décadas. Afeto e cuidado familiar importam imensamente para o bem-estar, mas não causam nem originam o espectro.
- Telas em excesso não "criam" autismo, embora o uso prolongado e precoce de telas em bebês possa reduzir oportunidades de interação social face a face e prejudicar o sono, devendo ser orientado conforme recomendações pediátricas.
- O consenso atual aponta para origem multifatorial fortemente influenciada por genética e desenvolvimento neurológico precoce.`,
    category: 'Primeiros passos',
    contentType: 'article',
    themes: ['mitos', 'vacinas', 'ciência', 'genética'],
    sourceName: 'OMS, Fiocruz & Sociedade Brasileira de Pediatria',
    sourceUrl: 'https://portal.fiocruz.br/',
    technicalReviewer: 'Revisão Metodológica Editorial',
    references: [
      'World Health Organization (WHO) — Autism Fact Sheet',
      'Sociedade Brasileira de Pediatria — Nota sobre Imunização e TEA',
    ],
    relatedContentIds: ['ed-conhecimento-cientifico-1', 'ed-conhecimento-cientifico-4', 'ed-stella-5'],
  },
  {
    id: 'ed-conhecimento-cientifico-3',
    agentId: 'conhecimento-cientifico',
    title: 'Diferença entre relato pessoal, estudo preliminar e consenso clínico nas discussões sobre TEA',
    summary: 'Aprenda a valorizar a experiência vivida por outras famílias sem confundi-la com prova científica universal para todo caso.',
    body: `Compartilhar vivências em comunidades de apoio é valioso porque reduz solidão e inspira ideias práticas do cotidiano. Contudo, um erro comum nas redes sociais é transformar uma história individual ("com meu filho funcionou em três dias!") em regra médica universal.

Para navegar informações com segurança, vale distinguir quatro níveis bem diferentes:
1. Relato pessoal: descreve o que aconteceu na experiência particular de uma família, sujeita a dezenas de variáveis paralelas (idade, amadurecimento natural, outras terapias, ambiente). Ótimo para acolhimento e ideias práticas não invasivas, mas insuficiente para indicar tratamentos.
2. Estudo preliminar ou piloto: testa uma hipótese em grupo pequeno ou sem grupo de controle robusto; serve para os cientistas decidirem se vale investigar mais a fundo.
3. Ensaio clínico controlado e revisões sistemáticas: comparam resultados com rigor metodológico para verificar se o efeito é real ou apenas coincidência.
4. Consenso e diretrizes oficiais: sintetizam o conjunto das melhores evidências acumuladas para orientar políticas públicas e práticas seguras.

Saber em qual prateleira está cada informação protege você de decepções e gastos desnecessários.`,
    category: 'Desenvolvimento',
    contentType: 'article',
    themes: ['metodologia', 'relatos', 'consenso clínico', 'literacia científica'],
    sourceName: 'Rede de Apoio Stella — Núcleo de Evidências',
    technicalReviewer: 'Revisão Metodológica Editorial',
    references: [
      'Cochrane Collaboration — Hierarquia das Evidências em Saúde',
      'Ministério da Saúde — Diretrizes Metodológicas',
    ],
    relatedContentIds: ['ed-conhecimento-cientifico-1', 'ed-saude-terapias-3', 'ed-conhecimento-cientifico-5'],
  },
  {
    id: 'ed-conhecimento-cientifico-4',
    agentId: 'conhecimento-cientifico',
    title: 'Níveis de suporte no TEA (DSM-5-TR): o que significam e por que não são rótulos fixos',
    summary: 'Entenda a classificação em níveis 1, 2 e 3 de necessidade de apoio sem reduzi-la a "leve" ou "grave" definitivo ao longo da vida.',
    body: `Os manuais diagnósticos atuais (como o DSM-5-TR e a CID-11) passaram a agrupar diferentes apresentações sob o guarda-chuva do Transtorno do Espectro Autista e adotam especificadores baseados na intensidade de apoio necessário naquele momento da vida (nível 1: exige apoio; nível 2: exige apoio substancial; nível 3: exige apoio muito substancial).

Alguns esclarecimentos científicos importantes ajudam a ler o laudo sem preconceito:
- O nível de suporte descreve o quanto o ambiente e a pessoa precisam de adaptações e apoios hoje — não mede inteligência, valor humano nem capacidade de sentir afeto.
- A necessidade de apoio não é imutável: uma criança pode precisar de apoio muito intenso na comunicação aos 3 anos e desenvolver grande autonomia aos 10 anos com CAA e escola inclusiva; inversamente, um jovem "nível 1" pode entrar em sobrecarga severa no ensino médio sem adaptações adequadas.
- Por isso, avaliações periódicas focam no perfil funcional completo (comunicação, sensorial, autonomia, saúde emocional), e não apenas em um número isolado.`,
    category: 'Primeiros passos',
    contentType: 'faq',
    themes: ['níveis de suporte', 'dsm-5', 'cid-11', 'diagnóstico'],
    sourceName: 'OMS (CID-11) & Ministério da Saúde — Linha de Cuidado TEA',
    technicalReviewer: 'Revisão Metodológica Editorial',
    references: [
      'Organização Mundial da Saúde — Classificação Internacional de Doenças (CID-11)',
      'Ministério da Saúde — Linha de Cuidado TEA',
    ],
    relatedContentIds: ['ed-conhecimento-cientifico-2', 'ed-saude-terapias-2', 'ed-colab-57'],
  },
  {
    id: 'ed-conhecimento-cientifico-5',
    agentId: 'conhecimento-cientifico',
    title: 'Sinais de alerta para pseudociências e produtos potencialmente perigosos oferecidos a famílias',
    summary: 'Como identificar alegações enganosas ou substâncias tóxicas disfarçadas de "tratamento alternativo" para autismo e proteger crianças.',
    body: `Famílias cansadas de filas no SUS ou angustiadas por progresso rápido tornam-se alvo frequente de promessas comerciais irresponsáveis. Infelizmente, algumas propostas não são apenas ineficazes financeiramente — podem causar danos físicos graves, como uso de substâncias químicas corrosivas (ex.: MMS / dióxido de cloro), quelação sem indicação toxicológica real ou suspensão abrupta de medicações prescritas.

Atenção imediata a estes sinais de risco:
- Linguagem conspiratória ("o que os médicos escondem de você") ou proibição de consultar o pediatra da criança.
- Promessa de resultados garantidos para 100% dos casos sem avaliação clínica individual.
- Depoimentos emocionais em vez de dados publicados e registro sanitário regular na Anvisa quando se trata de produtos ingeríveis ou procedimentos médicos.
- Cobrança de valores altos por "protocolos secretos" sem transparência ética.

Em caso de dúvida sobre qualquer produto ou método, leve o rótulo ou descrição ao médico da UBS/pediatra e consulte os alertas oficiais da Anvisa.`,
    category: 'Saúde e terapias',
    contentType: 'document',
    themes: ['pseudociência', 'anvisa', 'segurança clínica', 'leitura crítica'],
    sourceName: 'Anvisa & Ministério da Saúde — Alertas de Segurança Sanitária',
    sourceUrl: 'https://www.gov.br/anvisa/pt-br',
    technicalReviewer: 'Revisão Metodológica Editorial',
    references: [
      'Agência Nacional de Vigilância Sanitária (Anvisa) — Notas de Alerta sobre Produtos Irregulares',
      'Ministério da Saúde — Diretrizes de Atenção à Reabilitação TEA',
    ],
    relatedContentIds: ['ed-conhecimento-cientifico-1', 'ed-seguranca-protecao-3', 'ed-saude-terapias-4'],
    editorialNote: 'Substâncias sem registro sanitário ou ingeridas fora de prescrição podem causar intoxicação grave. Em caso de ingestão acidental ou efeito adverso, acione o SAMU 192 ou Centro de Informação Toxicológica.',
  },

  // 10. Camila (Rede de apoio e serviços) — 5 conteúdos
  {
    id: 'ed-rede-servicos-1',
    agentId: 'rede-servicos',
    title: 'Como mapear serviços gratuitos e instituições de referência na sua cidade ou região',
    summary: 'Roteiro prático para descobrir UBS, CER, CAPSi, CRAS, clínicas-escola universitárias e associações de famílias sem cair em anúncios enganosos.',
    body: `Encontrar atendimento próximo de casa costuma parecer um labirinto quando cada serviço está em um órgão diferente. Organizar a busca por camadas reduz voltas desnecessárias e evita deslocamentos longos.

Por onde começar em qualquer município brasileiro:
1. Saúde pública territorial: descubra qual é a sua UBS de referência pelo CEP no site da secretaria municipal de saúde ou no aplicativo Conecte SUS / Meu SUS Digital, perguntando na recepção sobre a regulação para CER e CAPSi.
2. Assistência social: localize o CRAS do seu bairro no Mapa Estratégico da Assistência Social (MOPS / MDS) ou site da prefeitura.
3. Clínicas-escola universitárias: faculdades públicas e privadas com cursos de Psicologia, Fonoaudiologia, Terapia Ocupacional e Pedagogia frequentemente oferecem triagens e atendimentos gratuitos ou a custo social com supervisão docente.
4. Associações locais de famílias e Conselhos Municipais dos Direitos da Pessoa com Deficiência: costumam manter listas atualizadas de serviços ativos, eventos acessíveis e mutirões de CIPTEA.

Sempre confirme telefone, horário e documentos exigidos diretamente nos canais oficiais antes de sair de casa.`,
    category: 'Direitos e benefícios',
    contentType: 'guide',
    themes: ['serviços locais', 'ubs', 'clínicas escola', 'associações'],
    sourceName: 'Ministério da Saúde & Ministério do Desenvolvimento e Assistência Social (MOPS)',
    technicalReviewer: 'Revisão Editorial de Rede Comunitária',
    references: [
      'Cadastro Nacional de Estabelecimentos de Saúde (CNES / DataSUS)',
      'Mapa de Oportunidades e Serviços Públicos (MOPS/MDS)',
    ],
    relatedContentIds: ['ed-saude-terapias-1', 'ed-rede-servicos-2', 'ed-rede-servicos-4'],
  },
  {
    id: 'ed-rede-servicos-2',
    agentId: 'rede-servicos',
    title: 'Diretório de profissionais: o que conferir antes de agendar uma avaliação ou terapia',
    summary: 'Checklist ético para verificar registro em conselho profissional, alinhamento de objetivos e respeito à criança no primeiro contato.',
    body: `Escolher um profissional ou instituição envolve confiança, mas também verificação objetiva de qualificações e transparência no trabalho proposto.

Antes de fechar atendimentos continuados, confira cinco pontos simples:
- Registro ativo no conselho de classe correspondente (CRM para medicina, CRP para psicologia, CRFa para fonoaudiologia, CREFITO para terapia ocupacional/fisioterapia, CRESS para serviço social), que pode ser consultado publicamente nos portais dos conselhos regionais.
- Clareza na metodologia e nas metas: profissionais sérios explicam como trabalham, incluem a família nas orientações e entregam relatórios periódicos compreensíveis.
- Respeito à integridade física e emocional: nenhuma terapia pode envolver humilhação, privação de água/banheiro ou contenção punitiva.
- Comunicação com a escola: quando autorizado pela família, disposição para enviar orientações gerais que ajudem o ambiente escolar.
- Transparência de valores, frequência e recibos/laudos caso a família utilize reembolso ou comprovação documental.

No diretório da Stella, profissionais com selo verificado passaram por conferência documental administrativa, mas você sempre tem autonomia para fazer perguntas na entrevista inicial.`,
    category: 'Saúde e terapias',
    contentType: 'guide',
    themes: ['profissionais', 'conselho de classe', 'escolha segura', 'diretório'],
    sourceName: 'Conselhos Profissionais de Saúde & Diretrizes Éticas de Atendimento',
    technicalReviewer: 'Revisão Editorial de Rede Comunitária',
    references: [
      'Lei Federal nº 13.146/2015',
      'Código de Ética Profissional das Áreas de Saúde',
    ],
    relatedContentIds: ['ed-saude-terapias-3', 'ed-rede-servicos-1', 'ed-conhecimento-cientifico-1'],
  },
  {
    id: 'ed-rede-servicos-3',
    agentId: 'rede-servicos',
    title: 'Grupos temáticos e rodas de apoio entre famílias: como aproveitar trocas seguras',
    summary: 'Por que conversar com outras famílias por faixa etária ou tema reduz o isolamento e quais cuidados de privacidade manter nos grupos.',
    body: `Muitas vezes, apenas conversar com outro responsável que já passou pela primeira reunião escolar ou pela fila do BPC traz um alívio que manuais técnicos não conseguem oferecer. Grupos de apoio bem moderados transformam experiências isoladas em sabedoria compartilhada.

Para que a participação seja saudável e acolhedora para todos:
- Escolha espaços ligados ao seu momento atual (recém-diagnosticados, primeira infância, adolescentes, inclusão escolar, seletividade alimentar).
- Compartilhe o que ajudou na sua rotina deixando claro que cada pessoa autista é única — evitando dar "ordens" ou prescrever tratamentos a outras famílias.
- Proteja dados sensíveis: não poste fotos identificáveis de crianças sem contexto seguro, nem divulgue nomes completos de escolas, professores ou profissionais em tom acusatório público.
- Respeite seu próprio limite de informação: se em algum dia a leitura de muitos relatos gerar ansiedade em vez de alívio, faça uma pausa sem culpa.`,
    category: 'Experiências familiares',
    contentType: 'article',
    themes: ['grupos de apoio', 'comunidade', 'privacidade', 'rede de apoio'],
    sourceName: 'Rede de Apoio Stella — Boas Práticas de Convivência Comunitária',
    technicalReviewer: 'Revisão Editorial de Rede Comunitária',
    references: [
      'Lei Geral de Proteção de Dados (Lei nº 13.709/2018)',
    ],
    relatedContentIds: ['ed-acolhimento-familiar-1', 'ed-acolhimento-familiar-2', 'ed-rede-servicos-5'],
  },
  {
    id: 'ed-rede-servicos-4',
    agentId: 'rede-servicos',
    title: 'Cultura, lazer e espaços acessíveis: sessões de cinema e passeios com conforto sensorial',
    summary: 'Como planejar passeios culturais e buscar sessões adaptadas (luz suave, som reduzido e liberdade de movimento) sem estresse.',
    body: `Lazer e cultura também são direitos previstos na Lei Brasileira de Inclusão, embora ambientes públicos cheios e ruidosos frequentemente afastem famílias atípicas. Nos últimos anos, diversas cidades ampliaram sessões adaptadas em cinemas, museus e parques com redução de volume, iluminação parcial acesa e permissão para circular.

Dicas práticas para testar um passeio com mais tranquilidade:
- Pesquise previamente horários alternativos (manhãs de semana ou primeira sessão do dia) e consulte a programação de "sessão azul" ou horários silenciosos em centros culturais locais.
- Leve fone abafador, lanche seguro conhecido e um cartão ou combinado visual mostrando quando o passeio começa e termina.
- Combine previamente com outro adulto, se houver, um ponto simples de pausa rápida caso o barulho aumente.
- Comece por durações curtas (30 a 45 minutos): um passeio breve e feliz vale muito mais do que tentar cumprir três horas por obrigação.`,
    category: 'Experiências familiares',
    contentType: 'material',
    themes: ['lazer acessível', 'cultura', 'passeios', 'inclusão social'],
    sourceName: 'Lei Brasileira de Inclusão nº 13.146/2015 (Art. 42 — Cultura, Esporte e Lazer)',
    technicalReviewer: 'Revisão Editorial de Rede Comunitária',
    references: [
      'Lei Brasileira de Inclusão nº 13.146/2015, Art. 42 e 43',
    ],
    relatedContentIds: ['ed-desenvolvimento-aprendizagem-1', 'ed-direitos-legislacao-2', 'ed-rede-servicos-1'],
  },
  {
    id: 'ed-rede-servicos-5',
    agentId: 'rede-servicos',
    title: 'Participando de eventos e oficinas online com acessibilidade e aproveitamento prático',
    summary: 'Como escolher encontros e palestras que realmente agregam à rotina da família sem gerar culpa por não dar conta de tudo.',
    body: `Eventos, rodas de conversa e oficinas gratuitas são ótimas portas para tirar dúvidas diretamente com educadores e profissionais. Ao mesmo tempo, o excesso de lives e cursos pode gerar sensação de cobrança permanente em cuidadores já sobrecarregados.

Critérios simples para escolher eventos que valem seu tempo:
- Busque encontros com tema prático alinhado à sua necessidade atual (ex.: montagem de PEI ou CadÚnico), em vez de tentar assistir a tudo sobre TEA.
- Verifique se o encontro oferece espaço para perguntas reais, acessibilidade (legendas/Libras quando indicado) e se não se trata apenas de venda agressiva de pacotes caros.
- Anote apenas uma ideia prática por evento para testar na semana seguinte. Isso já transforma uma hora de encontro em ganho concreto para sua casa.`,
    category: 'Primeiros passos',
    contentType: 'faq',
    themes: ['eventos', 'oficinas', 'aprendizado familiar', 'comunidade'],
    sourceName: 'Rede de Apoio Stella — Guia de Participação em Eventos',
    technicalReviewer: 'Revisão Editorial de Rede Comunitária',
    references: [
      'Diretrizes de Acessibilidade em Eventos — LBI nº 13.146/2015',
    ],
    relatedContentIds: ['ed-rede-servicos-3', 'ed-stella-3', 'ed-acolhimento-familiar-1'],
  },

  // 11. Daniel (Segurança e proteção) — 5 conteúdos
  {
    id: 'ed-seguranca-protecao-1',
    agentId: 'seguranca-protecao',
    title: 'Canais oficiais de proteção e emergência no Brasil: quando acionar cada serviço',
    summary: 'Guia claro e direto sobre SAMU 192, Polícia 190, CVV 188, Disque 100 e Conselho Tutelar diante de risco imediato ou violência.',
    body: `Em situações de emergência física, sofrimento emocional agudo ou suspeita de violência contra crianças, adolescentes ou pessoas com deficiência, a resposta rápida depende de saber exatamente qual canal público acionar — sem depender de aplicativos ou respostas automáticas.

Guarde e compartilhe com sua rede de confiança os canais gratuitos oficiais em todo o Brasil:
- SAMU 192: urgências médicas clínicas, desmaios, ferimentos graves, intoxicações ou crises agudas com risco físico.
- Polícia Militar 190: risco imediato à integridade física, agressão em andamento, desaparecimento súbito em via pública ou ameaça grave.
- CVV 188 (Centro de Valorização da Vida — ligação gratuita 24h ou chat em cvv.org.br): apoio emocional e prevenção do suicídio para qualquer pessoa (cuidadores ou jovens) em sofrimento agudo.
- Disque 100 (Disque Direitos Humanos): denúncias anônimas de violência, abuso, negligência ou violação de direitos contra crianças, adolescentes e pessoas com deficiência.
- Conselho Tutelar do município e CREAS: proteção integral e medidas protetivas para crianças e adolescentes em situação de risco ou violação de direitos.

Plataformas digitais de apoio informativo não substituem atendimento presencial de emergência. Em risco imediato, busque ajuda humana oficial agora.`,
    category: 'Direitos e benefícios',
    contentType: 'document',
    themes: ['emergência', 'disque 100', 'cvv 188', 'proteção'],
    sourceName: 'Governo Federal (Disque 100), Ministério da Saúde (SAMU 192) e ECA',
    sourceUrl: 'https://www.gov.br/mdh/pt-br/ondh/disque-100',
    technicalReviewer: 'Revisão Editorial de Proteção e Salvaguarda',
    references: [
      'Estatuto da Criança e do Adolescente — Lei nº 8.069/1990',
      'Ministério dos Direitos Humanos e da Cidadania — Disque 100',
    ],
    relatedContentIds: ['ed-seguranca-protecao-2', 'ed-assistencia-social-4', 'ed-seguranca-protecao-5'],
    editorialNote: 'Em risco iminente à vida ou integridade física, ligue imediatamente para 190 (Polícia), 192 (SAMU) ou 188 (CVV).',
  },
  {
    id: 'ed-seguranca-protecao-2',
    agentId: 'seguranca-protecao',
    title: 'Proteção de crianças e adolescentes autistas contra violência, abuso e negligência',
    summary: 'Por que barreiras de comunicação ampliam vulnerabilidades e como ensinar limites corporais e construir ambientes seguros com supervisão ética.',
    body: `Crianças e pessoas com deficiência enfrentam maior vulnerabilidade estatística a abusos e maus-tratos, sobretudo quando têm dificuldade de relatar verbalmente o que ocorreu em ambientes externos. Prevenir exige cuidado estrutural e educação respeitosa, sem gerar pânico constante.

Medidas protetivas práticas que fazem diferença:
- Educação corporal e consentimento em linguagem simples: ensinar desde cedo quais partes do corpo são privadas, que ninguém tem direito de tocar sem motivo de saúde/higiene com autorização e que segredos que causam medo nunca devem ser guardados.
- Inclusão da CAA na proteção: garantir que pranchas de comunicação tenham termos para dor, desconforto, partes do corpo e "ajuda / não gostei / parar".
- Atenção a mudanças bruscas de comportamento ao chegar de determinado local (terror súbito de entrar na van ou sala específica, regressão abrupta de controle esfincteriano, machucados sem explicação plausível).
- Transparência institucional: escolas e clínicas devem acolher dúvidas de responsáveis e permitir diálogo aberto com transparência.

Diante de suspeita fundada, não tente investigar por conta própria interrogando repetidamente a criança; acione o Conselho Tutelar, o CREAS ou o Disque 100 para escuta protegida especializada.`,
    category: 'Direitos e benefícios',
    contentType: 'guide',
    themes: ['proteção infantil', 'salvaguarda', 'escuta protegida', 'prevenção'],
    sourceName: 'Estatuto da Criança e do Adolescente & Lei nº 13.431/2017 (Escuta Protegida)',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2017/lei/l13431.htm',
    technicalReviewer: 'Revisão Editorial de Proteção e Salvaguarda',
    references: [
      'Lei Federal nº 13.431/2017 — Sistema de Garantia de Direitos da Criança Vítima ou Testemunha de Violência',
      'Estatuto da Criança e do Adolescente (ECA)',
    ],
    relatedContentIds: ['ed-seguranca-protecao-1', 'ed-assistencia-social-4', 'ed-comunicacao-caa-1'],
  },
  {
    id: 'ed-seguranca-protecao-3',
    agentId: 'seguranca-protecao',
    title: 'Prevenção de fuga e segurança doméstica e urbana: identificação discreta e prevenção de riscos',
    summary: 'Cuidados práticos em casa, próximo a piscinas/ruas movimentadas e uso de pulseiras ou cartões com contato de emergência.',
    body: `Algumas crianças e jovens autistas têm forte atração por água, luzes distantes ou tendência a sair correndo subitamente quando ficam sobrecarregados ou curiosos (comportamento conhecido como saída sem aviso). Prevenir acidentes envolve ajustes simples no ambiente físico sem restringir o direito de brincar e circular.

Checklist preventivo de segurança cotidiana:
- Em casa: revisão periódica de telas de proteção em janelas/sacadas, trincos altos discretos em portões voltados para a rua e barreiras físicas/capas rígidas seguras em piscinas.
- Em passeios: uso de pulseira confortável, etiqueta na mochila ou cartão CIPTEA com telefone atualizado de um responsável para o caso de desencontro em parques, praias ou shoppings.
- Combinação prévia de ponto de encontro visual e orientação calma sobre como pedir ajuda a funcionários uniformizados se perder o responsável de vista.
- Em caso de desaparecimento imediato, acione a Polícia Militar 190 na hora levando foto recente e descrição da roupa, sem esperar 24 horas (não existe prazo de espera legal para registro de desaparecimento de criança ou pessoa vulnerável).`,
    category: 'Primeiros passos',
    contentType: 'guide',
    themes: ['segurança doméstica', 'prevenção de acidentes', 'identificação', 'passeios'],
    sourceName: 'Lei nº 13.812/2019 (Busca Imediata de Desaparecidos) & Sociedade Brasileira de Pediatria',
    technicalReviewer: 'Revisão Editorial de Proteção e Salvaguarda',
    references: [
      'Lei Federal nº 13.812/2019 — Política Nacional de Busca de Pessoas Desaparecidas',
      'Sociedade Brasileira de Pediatria — Segurança da Criança e do Adolescente',
    ],
    relatedContentIds: ['ed-seguranca-protecao-1', 'ed-direitos-legislacao-2', 'ed-desenvolvimento-aprendizagem-1'],
  },
  {
    id: 'ed-seguranca-protecao-4',
    agentId: 'seguranca-protecao',
    title: 'Privacidade e proteção de dados de famílias e crianças na internet (LGPD na prática)',
    summary: 'Quais informações evitar expor em grupos e redes sociais e como configurar privacidade para proteger laudos, rotinas e identidade infantil.',
    body: `Na busca por apoio em grupos e redes sociais, é fácil compartilhar sem querer documentos médicos, nomes completos de crianças, horários de saída da escola ou número do CPF em fotos. Embora a intenção seja tirar uma dúvida rápida, esses dados permanecem circulando fora do controle da família.

Práticas essenciais alinhadas à Lei Geral de Proteção de Dados (Lei nº 13.709/2018):
- Ao fotografar um laudo ou protocolo para pedir orientação, cubra nome completo, RG, CPF, número da carteira do plano e endereço residencial antes de enviar.
- Evite publicar publicamente o nome exato da escola, horário diário de transporte ou localização em tempo real de crianças.
- Em plataformas como a Stella, utilize o caderno privado para anotações pessoais (protegidas exclusivamente por acesso do próprio usuário) e nunca divulgue dados identificáveis em chats públicos.
- Verifique as configurações de privacidade e saiba que você pode exportar ou apagar suas informações a qualquer momento.`,
    category: 'Primeiros passos',
    contentType: 'material',
    themes: ['lgpd', 'privacidade', 'segurança digital', 'proteção de dados'],
    sourceName: 'Presidência da República — Lei Geral de Proteção de Dados (Lei nº 13.709/2018)',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm',
    technicalReviewer: 'Revisão Editorial de Proteção e Salvaguarda',
    references: [
      'Lei Geral de Proteção de Dados Pessoais — Lei nº 13.709/2018 (Art. 14 — Dados de Crianças e Adolescentes)',
    ],
    relatedContentIds: ['ed-stella-2', 'ed-stella-5', 'ed-rede-servicos-3'],
  },
  {
    id: 'ed-seguranca-protecao-5',
    agentId: 'seguranca-protecao',
    title: 'Abordagem segura em momentos de crise intensa sem contenção violenta',
    summary: 'Como proteger a integridade física em episódios de agitação severa priorizando afastamento de objetos, baixa estimulação e apoio médico quando necessário.',
    body: `Episódios de desregulação intensa com autolesão ou agitação motora forte assustam muito as famílias e exigem clareza para proteger a pessoa sem machucá-la e sem escalar o pânico ao redor.

Princípios básicos de salvaguarda em situações agudas:
- Afaste objetos cortantes, duros ou instáveis do espaço imediato, mantendo distância segura para respirar e evitar quedas, sem tentar imobilizar bruscamente pela força a menos que haja risco iminente de impacto mortal (como correr para avenida ou janela).
- Reduza todas as falas, ordens e plateia ao redor: uma única pessoa calma deve permanecer por perto oferecendo presença tranquila e espaço.
- Nunca utilize gritos, punição física, trancamento em quarto escuro ou contenções improvisadas com panos/cordas — além de violarem direitos humanos, agravam o risco de asfixia e trauma.
- Se houver risco físico contínuo que a família não consiga conter com segurança ou suspeita de dor clínica intensa, acione o SAMU 192 e peça avaliação de equipe especializada.

Após a crise, converse com a equipe clínica que acompanha a pessoa para mapear gatilhos e construir um plano preventivo individual de crise.`,
    category: 'Saúde e terapias',
    contentType: 'guide',
    themes: ['crise aguda', 'salvaguarda', 'samu 192', 'manejo seguro'],
    sourceName: 'Ministério da Saúde — Atenção às Urgências e Diretrizes de Direitos Humanos',
    technicalReviewer: 'Revisão Editorial de Proteção e Salvaguarda',
    references: [
      'Ministério da Saúde — Protocolo de Suporte e Atenção às Urgências',
      'Convenção Internacional sobre os Direitos das Pessoas com Deficiência (Decreto nº 6.949/2009)',
    ],
    relatedContentIds: ['ed-seguranca-protecao-1', 'ed-stella-4', 'ed-saude-terapias-4'],
    editorialNote: 'Em risco físico grave imediato, acione o SAMU 192 ou leve ao serviço de urgência de saúde mais próximo.',
  },

  // 12. 2 Conteúdos Colaborativos Multidisciplinares (fechando exatamente 57 = 55 + 2)
  {
    id: 'ed-colab-56',
    agentId: 'colaborativo',
    collaborativeAgents: ['stella', 'direitos-legislacao', 'educacao-inclusiva', 'comunicacao-caa', 'desenvolvimento-aprendizagem'],
    title: 'Dossiê Colaborativo: Guia Completo de Inclusão Escolar — Direitos, PEI, CAA e Sensorialidade',
    summary: 'Síntese integrada de Marina, Rafael, Clara, Miguel e Stella para preparar a matrícula, o PEI, a acessibilidade comunicacional e o conforto em sala.',
    body: `A inclusão escolar bem-sucedida não acontece apenas com uma lei no papel nem apenas com boa vontade individual: ela nasce quando direitos legais, planejamento pedagógico, acessibilidade comunicacional e conforto sensorial caminham juntos no dia a dia da escola.

1. Base legal objetiva (Marina — Direitos e legislação):
Pela Lei Berenice Piana (Lei nº 12.764/2012) e pela Lei Brasileira de Inclusão (Lei nº 13.146/2015), a matrícula em escola regular pública ou privada não pode ser recusada, e escolas privadas não podem cobrar taxa extra na mensalidade para custear profissional de apoio ou adaptações. Protocolar solicitações por escrito garante histórico e transparência.

2. Planejamento e funções na escola (Rafael — Educação inclusiva):
O Plano Educacional Individualizado (PEI) organiza metas acessíveis em conjunto com família, professor regente e equipe do AEE. Lembre-se de diferenciar o AEE (serviço pedagógico de acessibilidade), o profissional de apoio escolar (apoio cotidiano em sala quando necessário) e as terapias clínicas externas.

3. Direito à comunicação na sala de aula (Clara — Comunicação e CAA):
Se o estudante utiliza pranchas visuais, gestos ou aplicativo vocalizador, o recurso precisa permanecer acessível durante aulas, recreios e avaliações — nunca guardado na mochila.

4. Ambiente previsível e respeito sensorial (Miguel — Desenvolvimento e aprendizagem):
Avisos prévios de transição, fones abafadores quando permitidos em momentos ruidosos e enunciados objetivos reduzem exaustão cognitiva e favorecem a aprendizagem.

5. Passo inicial coordenado (Stella):
Comece levando uma folha de 1 página sobre o estudante para a primeira reunião de PEI e definindo dois objetivos prioritários para os próximos 60 dias.`,
    category: 'Escola e inclusão',
    contentType: 'guide',
    themes: ['inclusão escolar', 'pei', 'lbi', 'caa', 'sensorial', 'colaborativo'],
    sourceName: 'Comitê Editorial Multidisciplinar Stella — Legislação Brasileira e Diretrizes MEC/MS',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm',
    technicalReviewer: 'Revisão Integrada Jurídico-Pedagógica Stella',
    references: [
      'Lei nº 12.764/2012 (Lei Berenice Piana)',
      'Lei nº 13.146/2015 (Lei Brasileira de Inclusão)',
      'Resolução CNE/CEB nº 4/2009 (MEC)',
    ],
    relatedContentIds: ['ed-direitos-legislacao-3', 'ed-educacao-inclusiva-1', 'ed-comunicacao-caa-4'],
  },
  {
    id: 'ed-colab-57',
    agentId: 'colaborativo',
    collaborativeAgents: ['stella', 'saude-terapias', 'assistencia-social', 'acolhimento-familiar', 'conhecimento-cientifico'],
    title: 'Dossiê Colaborativo: Jornada Integrada Após o Diagnóstico — Saúde, Apoio Social e Cuidado Familiar',
    summary: 'Visão conjunta de Beatriz, Joana, Lívia, André e Stella conectando atendimento no SUS/planos, benefícios no CRAS, leitura científica e fôlego para quem cuida.',
    body: `Quando surge a hipótese ou confirmação do Transtorno do Espectro Autista, a família recebe dezenas de recomendações simultâneas de médicos, parentes, escolas e redes sociais. Reunimos cinco pilares essenciais para organizar essa jornada com segurança e humanidade.

1. Navegação na saúde sem esperar barreiras (Beatriz — Saúde e terapias):
No SUS, o atendimento começa na UBS com encaminhamento para CER ou CAPSi, sem exigir laudo definitivo para iniciar estimulação precoce. Nos planos de saúde, mantenha prescrição clínica clara e registre protocolos de solicitação.

2. Direitos socioassistenciais com pé no chão (Joana — Assistência social):
Visite o CRAS mais próximo para atualizar gratuitamente o CadÚnico — porta de entrada para BPC/LOAS, Passe Livre Interestadual e tarifa social, lembrando que a concessão depende da análise oficial dos órgãos competentes.

3. Filtro crítico contra promessas sem base (André — Evidências científicas):
Priorize práticas com respaldo clínico consolidado e desconfie de anúncios que prometem cura rápida, substâncias sem registro ou pacotes idênticos para todas as crianças.

4. Cuidado real com quem cuida (Lívia — Acolhimento familiar):
Sobrecarga não se resolve tentando fazer tudo sozinho. Divida micro-tarefas concretas com pessoas de confiança e aceite pausas possíveis para preservar sua saúde física e emocional.

5. Um passo por vez (Stella):
Escolha hoje apenas uma prioridade desta semana — agendar a UBS, ir ao CRAS ou conversar com a escola — e conte com nossa equipe integrada sempre que precisar reorganizar o caminho.`,
    category: 'Primeiros passos',
    contentType: 'guide',
    themes: ['primeiros passos', 'sus', 'cadunico', 'acolhimento', 'evidências', 'colaborativo'],
    sourceName: 'Comitê Editorial Multidisciplinar Stella — SUS, MDS e Diretrizes Clínicas',
    sourceUrl: 'https://linhasdecuidado.saude.gov.br/portal/transtorno-do-espectro-autista/',
    technicalReviewer: 'Revisão Integrada Multiprofissional Stella',
    references: [
      'Ministério da Saúde — Linha de Cuidado TEA no SUS',
      'Lei Orgânica da Assistência Social nº 8.742/1993',
      'WHO Caregiver Skills Training (CST)',
    ],
    relatedContentIds: ['ed-stella-1', 'ed-saude-terapias-1', 'ed-assistencia-social-1'],
  },
];

// Schedule across 19 consecutive days (2026-12-01 .. 2026-12-19), 3 slots/day,
// strictly 3 distinct agents every single day!
// Agent IDs pool: 11 agents x 5 + 2 collaborative = 57 items.
// Build deterministic Latin-like distribution with zero repeated agent on the same day.
const SCHEDULE_ORDER_BY_DAY: Array<[string, string, string]> = [
  ['ed-stella-1', 'ed-direitos-legislacao-1', 'ed-educacao-inclusiva-1'], // Day 1
  ['ed-comunicacao-caa-1', 'ed-desenvolvimento-aprendizagem-1', 'ed-saude-terapias-1'], // Day 2
  ['ed-assistencia-social-1', 'ed-acolhimento-familiar-1', 'ed-conhecimento-cientifico-1'], // Day 3
  ['ed-rede-servicos-1', 'ed-seguranca-protecao-1', 'ed-stella-2'], // Day 4
  ['ed-direitos-legislacao-2', 'ed-educacao-inclusiva-2', 'ed-comunicacao-caa-2'], // Day 5
  ['ed-desenvolvimento-aprendizagem-2', 'ed-saude-terapias-2', 'ed-assistencia-social-2'], // Day 6
  ['ed-acolhimento-familiar-2', 'ed-conhecimento-cientifico-2', 'ed-rede-servicos-2'], // Day 7
  ['ed-seguranca-protecao-2', 'ed-stella-3', 'ed-direitos-legislacao-3'], // Day 8
  ['ed-educacao-inclusiva-3', 'ed-comunicacao-caa-3', 'ed-desenvolvimento-aprendizagem-3'], // Day 9
  ['ed-saude-terapias-3', 'ed-assistencia-social-3', 'ed-acolhimento-familiar-3'], // Day 10
  ['ed-conhecimento-cientifico-3', 'ed-rede-servicos-3', 'ed-seguranca-protecao-3'], // Day 11
  ['ed-stella-4', 'ed-direitos-legislacao-4', 'ed-educacao-inclusiva-4'], // Day 12
  ['ed-comunicacao-caa-4', 'ed-desenvolvimento-aprendizagem-4', 'ed-saude-terapias-4'], // Day 13
  ['ed-assistencia-social-4', 'ed-acolhimento-familiar-4', 'ed-conhecimento-cientifico-4'], // Day 14 (09:00, 13:00 published; 18:00 scheduled)
  ['ed-rede-servicos-4', 'ed-seguranca-protecao-4', 'ed-stella-5'], // Day 15
  ['ed-direitos-legislacao-5', 'ed-educacao-inclusiva-5', 'ed-comunicacao-caa-5'], // Day 16
  ['ed-desenvolvimento-aprendizagem-5', 'ed-saude-terapias-5', 'ed-assistencia-social-5'], // Day 17
  ['ed-acolhimento-familiar-5', 'ed-conhecimento-cientifico-5', 'ed-colab-56'], // Day 18
  ['ed-rede-servicos-5', 'ed-seguranca-protecao-5', 'ed-colab-57'], // Day 19
];

const SCHEDULE_SLOTS: EditorialScheduleSlot[] = ['09:00', '13:00', '18:00'];

function buildIsoForBrasiliaDay(dayIndexZeroBased: number, slot: EditorialScheduleSlot): { iso: string; dateStr: string } {
  const dayNumber = dayIndexZeroBased + 1;
  const dd = String(dayNumber).padStart(2, '0');
  const dateStr = `2026-12-${dd}`;
  return {
    iso: `${dateStr}T${slot}:00-03:00`,
    dateStr,
  };
}

// Reference timestamp at delivery baseline: 2026-12-14T15:00:00-03:00 (after 13:00 BRT, before 18:00 BRT)
const DEFAULT_BASELINE_NOW_MS = new Date('2026-12-14T15:00:00-03:00').getTime();

const SPEC_BY_ID = new Map<string, SeedSpec>(RAW_EDITORIAL_SPECS.map((s) => [s.id, s]));

export const INITIAL_EDITORIAL_CATALOG: EditorialCatalogItem[] = SCHEDULE_ORDER_BY_DAY.flatMap(
  (dayIds, dayIdx) =>
    dayIds.map((id, slotIdx) => {
      const spec = SPEC_BY_ID.get(id);
      if (!spec) {
        throw new Error(`Missing editorial spec for scheduled id: ${id}`);
      }
      const slot = SCHEDULE_SLOTS[slotIdx];
      const { iso, dateStr } = buildIsoForBrasiliaDay(dayIdx, slot);
      const scheduledMs = new Date(iso).getTime();
      const agentMeta = EDITORIAL_AGENT_LABELS[spec.agentId] ?? EDITORIAL_AGENT_LABELS.stella;
      const author =
        spec.agentId === 'colaborativo'
          ? 'Equipe Multidisciplinar Stella'
          : `${agentMeta.name} (${agentMeta.role})`;
      const requiresValidation =
        SENSITIVE_EDITORIAL_AGENT_IDS.has(spec.agentId) || spec.agentId === 'colaborativo';

      return {
        id: spec.id,
        title: spec.title,
        summary: spec.summary,
        body: spec.body,
        category: spec.category,
        contentType: spec.contentType,
        author,
        agentId: spec.agentId,
        ...(spec.collaborativeAgents ? { collaborativeAgents: spec.collaborativeAgents } : {}),
        themes: spec.themes,
        sourceName: spec.sourceName,
        ...(spec.sourceUrl ? { sourceUrl: spec.sourceUrl } : {}),
        publishedAt: dateStr,
        scheduledFor: iso,
        scheduleSlot: slot,
        calendarDay: dayIdx + 1,
        status: scheduledMs <= DEFAULT_BASELINE_NOW_MS ? 'published' : 'scheduled',
        requiresEditorialValidation: requiresValidation,
        validationStatus: 'validated',
        technicalReviewer: spec.technicalReviewer,
        references: spec.references,
        relatedContentIds: spec.relatedContentIds,
        imageUrl: FLAGSHIP_IMAGE_OVERRIDES[spec.id] ?? `/editorial-covers/${spec.id}.svg`,
        expandedImageUrl: `/editorial-covers/${spec.id}-wide.svg`,
        ...(spec.editorialNote ? { editorialNote: spec.editorialNote } : {}),
        isOutdated: false,
        isDemo: false,
        createdByUid: 'editorial-team',
      };
    }),
);

export function resolveEffectiveEditorialStatus(
  item: Pick<EditorialCatalogItem, 'status' | 'scheduledFor' | 'requiresEditorialValidation' | 'validationStatus' | 'isOutdated'>,
  now: Date = new Date(),
): EditorialStatus {
  if (item.isOutdated || item.status === 'archived') return 'archived';
  if (item.status === 'draft' || item.status === 'in_review') return item.status;
  if (item.status === 'published') return 'published';

  // Automatic publishing when scheduled timestamp in Brasília (-03:00) is reached
  // and sensitive editorial validation has already passed.
  if (item.status === 'scheduled' && item.scheduledFor) {
    const dueMs = new Date(item.scheduledFor).getTime();
    const validationOk = !item.requiresEditorialValidation || item.validationStatus === 'validated';
    if (!Number.isNaN(dueMs) && now.getTime() >= dueMs && validationOk) {
      return 'published';
    }
  }
  return item.status;
}

export function getPublishedEditorialCatalog(now: Date = new Date()): EditorialCatalogItem[] {
  return INITIAL_EDITORIAL_CATALOG.filter(
    (item) => resolveEffectiveEditorialStatus(item, now) === 'published',
  );
}

export function isEditorialTransitionAllowed(
  currentStatus: EditorialStatus,
  nextStatus: EditorialStatus,
  item: {
    requiresEditorialValidation?: boolean;
    validationStatus?: EditorialValidationStatus;
    references?: string[];
    sourceName?: string;
    technicalReviewer?: string;
  },
): { allowed: boolean; reason?: string } {
  if (currentStatus === nextStatus) return { allowed: true };
  if (nextStatus === 'archived') return { allowed: true };

  if (nextStatus === 'approved' || nextStatus === 'scheduled' || nextStatus === 'published') {
    const hasSource = Boolean(item.sourceName?.trim()) && Boolean(item.references && item.references.length > 0);
    if (item.requiresEditorialValidation && !hasSource) {
      return {
        allowed: false,
        reason: 'Conteúdos sensíveis (saúde, direitos, assistência, proteção ou evidências) exigem fonte e referências antes de aprovar ou publicar.',
      };
    }
    if (item.requiresEditorialValidation && item.validationStatus !== 'validated' && nextStatus !== 'approved') {
      return {
        allowed: false,
        reason: 'Conteúdos sensíveis precisam passar por validação editorial/técnica antes de agendar ou publicar.',
      };
    }
  }

  const transitions: Record<EditorialStatus, EditorialStatus[]> = {
    draft: ['in_review', 'approved', 'archived'],
    in_review: ['draft', 'approved', 'archived'],
    approved: ['scheduled', 'published', 'in_review', 'archived'],
    scheduled: ['published', 'approved', 'archived'],
    published: ['archived'],
    archived: ['draft', 'in_review'],
  };

  if (!transitions[currentStatus]?.includes(nextStatus)) {
    return {
      allowed: false,
      reason: `Transição editorial não permitida de "${currentStatus}" para "${nextStatus}".`,
    };
  }
  return { allowed: true };
}

export interface EditorialAuditReport {
  ok: boolean;
  totalCount: number;
  expectedCount: number;
  daysCount: number;
  perAgentCounts: Record<string, number>;
  errors: string[];
  warnings: string[];
}

export function auditEditorialCatalog(items: EditorialCatalogItem[] = INITIAL_EDITORIAL_CATALOG): EditorialAuditReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const expectedCount = 57;

  if (items.length !== expectedCount) {
    errors.push(`Esperado ${expectedCount} conteúdos no calendário, encontrado ${items.length}.`);
  }

  const idSet = new Set<string>();
  const titleSet = new Set<string>();
  const imageSet = new Set<string>();
  const perAgentCounts: Record<string, number> = {};
  const dayBuckets = new Map<number, EditorialCatalogItem[]>();

  for (const item of items) {
    if (idSet.has(item.id)) errors.push(`ID duplicado: ${item.id}`);
    idSet.add(item.id);

    const normTitle = item.title.trim().toLowerCase();
    if (titleSet.has(normTitle)) errors.push(`Título duplicado: ${item.title}`);
    titleSet.add(normTitle);

    if (imageSet.has(item.imageUrl)) errors.push(`Imagem duplicada: ${item.imageUrl}`);
    imageSet.add(item.imageUrl);

    perAgentCounts[item.agentId] = (perAgentCounts[item.agentId] ?? 0) + 1;

    const bucket = dayBuckets.get(item.calendarDay) ?? [];
    bucket.push(item);
    dayBuckets.set(item.calendarDay, bucket);

    if (!item.sourceName?.trim() || item.references.length === 0) {
      errors.push(`Item sem fonte ou referência: ${item.id}`);
    }
    if (item.requiresEditorialValidation && item.validationStatus !== 'validated') {
      warnings.push(`Item sensível aguardando validação: ${item.id}`);
    }
  }

  const requiredAgents = [
    'stella',
    'direitos-legislacao',
    'educacao-inclusiva',
    'comunicacao-caa',
    'desenvolvimento-aprendizagem',
    'saude-terapias',
    'assistencia-social',
    'acolhimento-familiar',
    'conhecimento-cientifico',
    'rede-servicos',
    'seguranca-protecao',
  ];
  for (const ag of requiredAgents) {
    if ((perAgentCounts[ag] ?? 0) !== 5) {
      errors.push(`Agente ${ag} deveria ter 5 conteúdos exclusivos, possui ${perAgentCounts[ag] ?? 0}.`);
    }
  }
  if ((perAgentCounts.colaborativo ?? 0) !== 2) {
    errors.push(`Esperados 2 conteúdos colaborativos, encontrados ${perAgentCounts.colaborativo ?? 0}.`);
  }

  for (let d = 1; d <= 19; d += 1) {
    const dayItems = dayBuckets.get(d) ?? [];
    if (dayItems.length !== 3) {
      errors.push(`Dia ${d} deveria ter 3 publicações, possui ${dayItems.length}.`);
    }
    const distinctAgents = new Set(dayItems.map((i) => i.agentId));
    if (distinctAgents.size !== dayItems.length) {
      errors.push(`Dia ${d} possui publicações repetidas do mesmo agente.`);
    }
    const slots = new Set(dayItems.map((i) => i.scheduleSlot));
    if (slots.size !== 3) {
      errors.push(`Dia ${d} deveria cobrir 09:00, 13:00 e 18:00.`);
    }
  }

  for (const item of items) {
    if (!item.relatedContentIds || item.relatedContentIds.length === 0) {
      errors.push(`Item sem links relacionados: ${item.id}`);
    }
    for (const relId of item.relatedContentIds) {
      if (!idSet.has(relId)) {
        errors.push(`Link relacionado inválido (${relId}) em ${item.id}`);
      } else if (relId === item.id) {
        errors.push(`Auto-referência em relatedContentIds de ${item.id}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    totalCount: items.length,
    expectedCount,
    daysCount: dayBuckets.size,
    perAgentCounts,
    errors,
    warnings,
  };
}
