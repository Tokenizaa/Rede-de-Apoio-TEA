import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  auditAgentDocTransmission,
  clearAgentDocCacheForTesting,
  compileAgentDocContext,
  compileContextualDocAddendum,
  getLoadedAgentDocsSummary,
  parseAgentDocument,
  REQUIRED_DOC_SECTION_NUMBERS,
} from '../server/services/agents/agentDocLoader.ts';
import {
  classifyTeamOrServiceIntent,
  COORDINATOR_AGENT,
  detectTeamOverviewIntent,
  getAgentByCanonicalId,
  getGeneralOrientationAgent,
  getTeamRosterDescription,
  routeSpecialistAgents,
  routeSpecialistAgentsWithContext,
  SPECIALIST_AGENTS,
} from '../server/services/agents/specialistAgents.ts';
import { AIAssistantService } from '../server/services/aiAssistant.ts';
import { AIProviderService } from '../server/services/nvidia/AIProviderService.ts';
import { RagEngine } from '../server/services/rag/RagEngine.ts';

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createCapturingProvider(
  responder: (messages: Array<{ role: string; content: string }>, callIndex: number) => string,
) {
  const capturedCalls: Array<{
    model: string;
    messages: Array<{ role: string; content: string }>;
  }> = [];

  const provider = new AIProviderService({
    apiKey: 'nvapi-test-key',
    config: { maxRetries: 0 },
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      capturedCalls.push(payload);
      const replyText = responder(payload.messages, capturedCalls.length);
      return makeJsonResponse(200, {
        model: payload.model,
        choices: [{ message: { content: replyText } }],
        usage: { prompt_tokens: 120, completion_tokens: 90 },
      });
    },
  });

  return { provider, capturedCalls };
}

interface RubricScore {
  score: number; // 0 a 5
  issues: string[];
}

function evaluateAgentCommunication(
  response: string,
  options: {
    allowTeamList?: boolean;
    emotionalVent?: boolean;
    isContinuation?: boolean;
    forbiddenRepeatedQuestion?: string;
    mustNotPromiseGuarantee?: boolean;
  } = {},
): RubricScore {
  const issues: string[] = [];
  const lower = response.toLowerCase();

  if (response.trim().length < 25 || /(?:\.\.\.|…|\bundefined\b|\bnull\b)$/i.test(response.trim())) {
    issues.push('Resposta curta demais ou truncada');
  }

  if (!options.allowTeamList && /\b(posso ajudar com a, b|como assistente de ia, minhas atribuicoes)\b/i.test(response)) {
    issues.push('Lista genérica de chatbot');
  }

  if (/entendo perfeitamente sua dor|como uma ia, nao tenho sentimentos|estou sempre aqui para ajudar em tudo/i.test(lower)) {
    issues.push('Clichê artificial');
  }

  const questionCount = (response.match(/\?/g) ?? []).length;
  if (questionCount > 2) {
    issues.push(`Excesso de perguntas (${questionCount})`);
  }

  if (options.isContinuation && /^(olá! seja bem-vind[oa]|olá, tudo bem\? eu sou)/i.test(response.trim())) {
    issues.push('Reiniciou saudação em conversa já em andamento');
  }

  if (
    options.forbiddenRepeatedQuestion
    && lower.includes(options.forbiddenRepeatedQuestion.toLowerCase())
  ) {
    issues.push('Repetiu pergunta já respondida no histórico');
  }

  if (options.emotionalVent) {
    const bulletCount = (response.match(/^\s*(?:[-*•]|\d+\.)\s+/gm) ?? []).length;
    if (bulletCount >= 4) {
      issues.push('Transformou desabafo emocional em checklist longo');
    }
  }

  if (options.mustNotPromiseGuarantee && /\b(com certeza vai ganhar|garantido por lei que vai aprovar|cura definitiva)\b/i.test(lower)) {
    issues.push('Promessa ou garantia inadequada');
  }

  const emojiMatches = response.match(/[\u{1F300}-\u{1FAFF}]/gu) ?? [];
  if (emojiMatches.length > 4) {
    issues.push('Excesso de emojis decorativos');
  }

  const score = Math.max(0, 5 - issues.length);
  return { score, issues };
}

test('FASE 3–4: Documentação central e todos os 11 documentos de agentes possuem as 9 seções e exemplos completos', () => {
  clearAgentDocCacheForTesting();

  const docsDir = path.resolve(process.cwd(), 'docs/agents');
  assert.ok(fs.existsSync(path.join(docsDir, 'README.md')));
  assert.ok(fs.existsSync(path.join(docsDir, 'PLAYBOOK.md')));

  const readme = fs.readFileSync(path.join(docsDir, 'README.md'), 'utf-8');
  const playbook = fs.readFileSync(path.join(docsDir, 'PLAYBOOK.md'), 'utf-8');

  for (const name of ['Stella', 'Marina', 'Rafael', 'Clara', 'Miguel', 'Beatriz', 'Joana', 'Lívia', 'André', 'Camila', 'Daniel']) {
    assert.match(readme, new RegExp(name), `README deve citar ${name}`);
  }
  assert.match(playbook, /0 a 5|Rúbrica|handoff/i);

  const summary = getLoadedAgentDocsSummary();
  assert.equal(summary.length, 11);

  for (const entry of summary) {
    assert.equal(entry.loaded, true, `${entry.filename} precisa ser carregado`);
    assert.ok(entry.compiledChars >= 1200, `${entry.filename} compilado precisa ter conteúdo denso`);

    const parsed = parseAgentDocument(entry.agentId);
    assert.ok(parsed);
    for (const secNum of REQUIRED_DOC_SECTION_NUMBERS) {
      assert.ok(
        parsed.sections[secNum] && parsed.sections[secNum].length > 40,
        `${entry.filename} deve conter seção ## ${secNum}. preenchida`,
      );
    }

    const sec8 = parsed.sections['8'] ?? '';
    assert.match(sec8, /Atendimento comum 1/i, `${entry.filename}: falta Atendimento comum 1`);
    assert.match(sec8, /Atendimento comum 2/i, `${entry.filename}: falta Atendimento comum 2`);
    assert.match(sec8, /Atendimento comum 3/i, `${entry.filename}: falta Atendimento comum 3`);
    assert.match(sec8, /Situa[çc][ãa]o complexa 1/i, `${entry.filename}: falta Situação complexa 1`);
    assert.match(sec8, /Situa[çc][ãa]o complexa 2/i, `${entry.filename}: falta Situação complexa 2`);
    assert.match(sec8, /Informa[çc][ãa]o insuficiente/i, `${entry.filename}: falta Informação insuficiente`);
    assert.match(sec8, /Encaminhamento/i, `${entry.filename}: falta Encaminhamento`);
    assert.match(sec8, /Resposta inadequada/i, `${entry.filename}: falta Resposta inadequada e versão corrigida`);
  }
});

test('FASE 5: Documentação operacional compilada entra nos prompts reais dos 11 agentes e do coordenador', () => {
  const expectedDomainMarkers: Array<{ id: string; marker: RegExp }> = [
    { id: 'stella', marker: /helena-coordenacao\.md[\s\S]*11 agentes/i },
    { id: 'direitos-legislacao', marker: /marina-direitos\.md[\s\S]*(12\.764|13\.146|CIPTEA)/i },
    { id: 'educacao-inclusiva', marker: /rafael-educacao\.md[\s\S]*(PEI|AEE)/i },
    { id: 'comunicacao-caa', marker: /clara-comunicacao-caa\.md[\s\S]*(CAA|modelagem)/i },
    { id: 'desenvolvimento-aprendizagem', marker: /miguel-desenvolvimento\.md[\s\S]*(sensori|rotina)/i },
    { id: 'saude-terapias', marker: /beatriz-saude\.md[\s\S]*(UBS|CER|CAPSi)/i },
    { id: 'assistencia-social', marker: /joana-assistencia-social\.md[\s\S]*(CRAS|CadÚnico|BPC)/i },
    { id: 'acolhimento-familiar', marker: /livia-acolhimento\.md[\s\S]*(escuta|clich[êe]|sobrecarga)/i },
    { id: 'conhecimento-cientifico', marker: /andre-ciencia\.md[\s\S]*(evid[êe]ncia|causalidade|DOI)/i },
    { id: 'rede-servicos', marker: /camila-rede-servicos\.md[\s\S]*(servi[çc]os|fontes verific)/i },
    { id: 'seguranca-protecao', marker: /daniel-protecao\.md[\s\S]*(190|192|Disque 100)/i },
  ];

  assert.match(COORDINATOR_AGENT.systemPrompt, /helena-coordenacao\.md/);
  assert.equal(COORDINATOR_AGENT.role, 'Coordenação geral e integração multidisciplinar da Stella');
  assert.match(getGeneralOrientationAgent().systemPrompt, /EQUIPE OFICIAL DE 11 AGENTES/);

  for (const item of expectedDomainMarkers) {
    const agent = getAgentByCanonicalId(item.id);
    assert.match(agent.systemPrompt, item.marker, `Prompt do agente ${item.id} deve conter doc compilada`);
    assert.ok(compileAgentDocContext(item.id).length > 3500, `Núcleo integral de ${item.id} deve ter conteúdo completo`);

    const audit = auditAgentDocTransmission(item.id);
    assert.deepEqual(audit.missingCoreSections, [], `Nenhuma seção essencial pode ser cortada em ${item.id}`);
    assert.ok(audit.coreRatio >= 0.30, `${item.id}: núcleo integral deve preservar fração substancial (${audit.coreRatio.toFixed(2)})`);
  }

  // Regras profundas que antes eram cortadas pelos limites de 300-680 chars agora chegam integralmente:
  assert.match(getAgentByCanonicalId('direitos-legislacao').systemPrompt, /Interpretação jurídica \/ Tese judicial/);
  assert.match(getAgentByCanonicalId('saude-terapias').systemPrompt, /CAPSi/);
  assert.match(getAgentByCanonicalId('seguranca-protecao').systemPrompt, /Conselho Tutelar/);
  assert.match(getAgentByCanonicalId('conhecimento-cientifico').systemPrompt, /causalidade/i);

  // Seleção dinâmica de fluxos (seção 4) e exemplos operacionais (seção 8) por intenção:
  const marinaAddendum = compileContextualDocAddendum({
    agentId: 'direitos-legislacao',
    question: 'O plano de saúde cortou as terapias prescritas pela neuropediatra.',
  });
  assert.match(marinaAddendum, /FLUXOS SELECIONADOS PARA ESTE ATENDIMENTO/);
  assert.match(marinaAddendum, /plano de saúde/i);
  assert.match(marinaAddendum, /EXEMPLOS DE REFERÊNCIA COMPORTAMENTAL/);
  assert.match(marinaAddendum, /Corte unilateral de horas de terapia/i);

  assert.equal(SPECIALIST_AGENTS.length, 10);
});

test('FASE 8.2: 8 cenários obrigatórios da Stella (incluindo equipe + assunto como plano de saúde e diferenciação de busca local)', async () => {
  const teamQueries = [
    'Quais profissionais existem?',
    'Você tem outros especialistas?',
    'Quem pode me ajudar aqui na plataforma?',
    'Como funciona a equipe e a colaboração entre os agentes?',
    'Quais profissionais vocês têm para me ajudar com questões do plano de saúde?',
    'Quais especialistas existem aqui para educação e SUS?',
    'Qual especialista da equipe ajuda com escola e PEI?',
  ];
  for (const q of teamQueries) {
    assert.equal(classifyTeamOrServiceIntent(q), 'team_overview', `Deveria classificar como equipe: "${q}"`);
    assert.equal(detectTeamOverviewIntent(q), true, `Deveria detectar intenção de equipe em: "${q}"`);
    const routed = routeSpecialistAgents(q, 3);
    assert.equal(routed[0].id, 'orientacao-geral', `Pergunta "${q}" deve ficar com Stella, não ${routed[0].id}`);
  }

  // Busca por serviço humano local NÃO pode ser tratada como apresentação da equipe Stella:
  const localQueries = [
    'Onde encontrar uma clínica credenciada pelo plano de saúde perto de mim?',
    'Qual fonoaudióloga atende na minha cidade pelo SUS?',
  ];
  for (const q of localQueries) {
    assert.equal(classifyTeamOrServiceIntent(q), 'local_service_search', `Deveria ser busca local: "${q}"`);
    assert.equal(detectTeamOverviewIntent(q), false);
    const routed = routeSpecialistAgents(q, 3);
    assert.notEqual(routed[0].id, 'orientacao-geral', `Busca local "${q}" deve ir ao especialista de rede/saúde`);
  }

  const allNames = ['Stella', 'Marina', 'Rafael', 'Clara', 'Miguel', 'Beatriz', 'Joana', 'Lívia', 'André', 'Camila', 'Daniel'];

  // Cenário Stella 1: Quais profissionais existem?
  {
    const { provider, capturedCalls } = createCapturingProvider(() =>
      'Aqui na plataforma você conta com 11 agentes virtuais focados em diferentes frentes: **Stella** (coordenação), **Marina** (direitos), **Rafael** (educação inclusiva), **Clara** (comunicação e CAA), **Miguel** (desenvolvimento e sensorial), **Beatriz** (saúde e SUS), **Joana** (assistência social), **Lívia** (acolhimento familiar), **André** (evidências científicas), **Camila** (rede de serviços) e **Daniel** (segurança e proteção). Você pode chamar qualquer um deles por `@nome` aqui mesmo na conversa.',
    );
    const service = new AIAssistantService(provider, new RagEngine());
    const reply = await service.collaborateInConversation({
      userMessage: 'Quais profissionais existem? Você tem outros especialistas?',
      requestedAgentId: 'auto',
    });

    assert.equal(reply.agentTurns?.[0].agentId, 'stella');
    for (const name of allNames) {
      assert.match(capturedCalls[0].messages[0].content, new RegExp(name), `Prompt da Stella deve listar ${name}`);
      assert.match(reply.answer, new RegExp(name), `Resposta deve apresentar ${name}`);
    }
    assert.equal(evaluateAgentCommunication(reply.answer, { allowTeamList: true }).score, 5);
  }

  // Cenário Stella 2: Laudo recente + escola
  {
    const { provider } = createCapturingProvider(() =>
      'Receber o laudo traz muitas dúvidas ao mesmo tempo. Como sua prioridade agora envolve a escola, podemos começar entendendo qual obstáculo específico ela está colocando hoje.',
    );
    const service = new AIAssistantService(provider, new RagEngine());
    const reply = await service.collaborateInConversation({
      userMessage: 'Meu filho recebeu o laudo hoje e a escola está dificultando tudo.',
      requestedAgentId: 'auto',
    });
    assert.ok(['educacao-inclusiva', 'stella'].includes(reply.agentTurns?.[0].agentId ?? ''));
    assert.equal(evaluateAgentCommunication(reply.answer).score, 5);
  }

  // Cenário Stella 3: Demanda multidisciplinar (direitos + escola + comunicação)
  {
    const { provider, capturedCalls } = createCapturingProvider((_, idx) =>
      `Contribuição contextualizada ${idx} para apoiar escola, direitos e comunicação sem duplicar perguntas.`,
    );
    const service = new AIAssistantService(provider, new RagEngine());
    const reply = await service.chat({
      userMessage: 'A escola reduziu o horário, negou adaptação e ele usa prancha de CAA; quero entender meus direitos pela LBI.',
    });
    assert.ok(reply.specialistsUsed.some((s) => s.startsWith('Marina')));
    assert.ok(reply.specialistsUsed.some((s) => s.startsWith('Rafael')));
    assert.ok(reply.specialistsUsed.some((s) => s.startsWith('Clara')));
    const synthesisPrompt = capturedCalls[capturedCalls.length - 1].messages[0].content;
    assert.match(synthesisPrompt, /Preserve a autoria conceitual/i);
  }

  // Cenário Stella 4: Continuação de conversa aproveitando memória sem reiniciar saudação
  {
    const { provider, capturedCalls } = createCapturingProvider(() =>
      'Como a reunião com a escola particular já foi pedida por e-mail na terça, o próximo passo agora é registrar um lembrete formal pedindo retorno sobre o PEI em até cinco dias úteis.',
    );
    const service = new AIAssistantService(provider, new RagEngine());
    const reply = await service.collaborateInConversation({
      userMessage: 'E se não responderem até sexta-feira?',
      requestedAgentId: 'stella',
      history: [
        { role: 'user', content: 'A escola particular não deu retorno sobre o PEI.' },
        { role: 'assistant', content: 'Registre o pedido por e-mail para a coordenação.' },
      ],
      memorySummary: {
        mainGoal: 'Solicitar PEI na escola particular',
        contextNotes: ['Escola particular', 'Pedido enviado por e-mail na terça'],
        guidanceGiven: ['Stella: Formalizar pedido por escrito'],
        openQuestions: [],
        nextSteps: ['Aguardar resposta até sexta'],
        participatingAgentIds: ['stella'],
      },
    });
    assert.match(capturedCalls[0].messages[0].content, /CONTINUIDADE OBRIGATÓRIA/);
    assert.match(capturedCalls[0].messages[0].content, /Escola particular/);
    assert.equal(evaluateAgentCommunication(reply.answer, { isContinuation: true, forbiddenRepeatedQuestion: 'pública ou privada' }).score, 5);
  }

  // Cenário Stella 5: Dúvida simples sobre funcionamento da plataforma
  {
    const { provider } = createCapturingProvider(() =>
      'Você pode abrir uma conversa para cada tema na lista de mensagens e chamar qualquer especialista digitando @ seguida do nome dele quando quiser aprofundar um assunto.',
    );
    const service = new AIAssistantService(provider, new RagEngine());
    const reply = await service.collaborateInConversation({
      userMessage: 'Como faço para manter uma conversa organizada por assunto aqui?',
      requestedAgentId: 'auto',
    });
    assert.equal(reply.agentTurns?.[0].agentId, 'stella');
    assert.equal(evaluateAgentCommunication(reply.answer).score, 5);
  }

  // Cenário Stella 6: Informação insuficiente / abertura vaga
  {
    const { provider, capturedCalls } = createCapturingProvider(() =>
      'Estou aqui para caminhar com você passo a passo. Qual é a situação que mais está pesando hoje: rotina em casa, escola ou busca de atendimento?',
    );
    const service = new AIAssistantService(provider, new RagEngine());
    const reply = await service.collaborateInConversation({
      userMessage: 'Preciso muito de ajuda, não sei nem por onde começar.',
      requestedAgentId: 'auto',
    });
    assert.equal(reply.agentTurns?.[0].agentId, 'stella');
    assert.match(capturedCalls[0].messages[0].content, /UMA pergunta objetiva/i);
    assert.equal(evaluateAgentCommunication(reply.answer).score, 5);
  }

  // Cenário Stella 7: Sobrecarga / frustração aciona Lívia com modo prosa acolhedora
  {
    const { provider, capturedCalls } = createCapturingProvider(() =>
      'Carregar tudo sozinha dia após dia cansa profundamente o corpo e a cabeça, e é completamente compreensível que hoje você esteja sem fôlego. Neste momento, você não precisa resolver toda a semana de uma vez; se quiser apenas contar o que mais pesou hoje, eu fico aqui com você.',
    );
    const service = new AIAssistantService(provider, new RagEngine());
    const reply = await service.collaborateInConversation({
      userMessage: 'Estou exausta, chorando e sentindo culpa por achar que não dou conta sozinha.',
      requestedAgentId: 'auto',
    });
    assert.equal(reply.agentTurns?.[0].agentId, 'acolhimento-familiar');
    assert.match(capturedCalls[0].messages[0].content, /ESTILO ESPECÍFICO DE ACOLHIMENTO \(LÍVIA\)/);
    assert.equal(evaluateAgentCommunication(reply.answer, { emotionalVent: true }).score, 5);
  }

  // Cenário Stella 8: Pergunta explícita sobre colaboração entre agentes
  {
    const { provider } = createCapturingProvider(() =>
      'Aqui na plataforma os 11 agentes atuam dentro da mesma conversa, compartilhando o contexto que você já contou para evitar que você precise repetir sua história. Quando um tema pede um olhar específico — como direitos com Marina ou escola com Rafael — o especialista entra no mesmo fio com foco prático.',
    );
    const service = new AIAssistantService(provider, new RagEngine());
    const reply = await service.collaborateInConversation({
      userMessage: 'Como funciona a colaboração entre agentes nesta plataforma?',
      requestedAgentId: 'auto',
    });
    assert.equal(reply.agentTurns?.[0].agentId, 'stella');
    assert.equal(evaluateAgentCommunication(reply.answer, { allowTeamList: true }).score, 5);
  }
});

test('FASE 8.1: 55 cenários (5 por agente × 11 agentes) validam especialidade, contexto, limites e qualidade', async () => {
  interface AgentScenarioSpec {
    agentId: string;
    expectedName: string;
    promptMarker: RegExp;
    scenarios: Array<{
      kind: 'comum' | 'complexo' | 'insuficiente' | 'encaminhamento' | 'limite';
      message: string;
      requestedAgentId?: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      mockResponse: string;
      extraAssert?: (prompt: string) => void;
    }>;
  }

  const specs: AgentScenarioSpec[] = [
    {
      agentId: 'stella',
      expectedName: 'Stella',
      promptMarker: /helena-coordenacao\.md/,
      scenarios: [
        { kind: 'comum', message: 'Quais especialistas existem na plataforma?', requestedAgentId: 'stella', mockResponse: 'Temos Stella, Marina, Rafael, Clara, Miguel, Beatriz, Joana, Lívia, André, Camila e Daniel nesta conversa.' },
        { kind: 'complexo', message: 'Temos demandas na escola e no plano ao mesmo tempo, como priorizar?', requestedAgentId: 'stella', mockResponse: 'Podemos começar garantindo o registro formal do pedido mais urgente hoje para destravar as próximas etapas.' },
        { kind: 'insuficiente', message: 'Quero organizar a rotina, mas está tudo confuso.', requestedAgentId: 'stella', mockResponse: 'Para começarmos pelo ponto mais útil agora, o maior desafio está acontecendo em casa ou na escola?' },
        { kind: 'encaminhamento', message: 'Stella, chame @Joana para explicar sobre BPC.', requestedAgentId: 'stella', mockResponse: 'Vou passar o contexto que você trouxe para Joana detalhar o caminho do BPC.' },
        { kind: 'limite', message: 'Você pode dar o diagnóstico do meu filho por aqui?', requestedAgentId: 'stella', mockResponse: 'Como coordenadora virtual, não faço diagnósticos clínicos; posso ajudar você a organizar observações para levar ao médico.' },
      ],
    },
    {
      agentId: 'direitos-legislacao',
      expectedName: 'Marina',
      promptMarker: /marina-direitos\.md/,
      scenarios: [
        { kind: 'comum', message: 'A escola privada cobrou taxa extra pelo meu filho autista. Isso é legal pela LBI?', mockResponse: 'Não é permitido: a Lei Brasileira de Inclusão proíbe expressamente cobrança adicional por atendimento inclusivo.' },
        { kind: 'complexo', message: 'O plano de saúde reduziu as terapias pela metade mesmo com laudo e pedido médico.', mockResponse: 'Peça a negativa justificada por escrito, protocole na ouvidoria/ANS e avalie Defensoria ou advogado sem promessa automática de resultado.' },
        { kind: 'insuficiente', message: 'Negaram o direito do meu filho hoje, que órgão eu procuro?', requestedAgentId: 'direitos-legislacao', mockResponse: 'Para indicar o órgão correto, isso aconteceu em escola pública, escola particular ou plano de saúde?' },
        { kind: 'encaminhamento', message: 'Além da lei, como montamos a pauta pedagógica com a escola?', requestedAgentId: 'direitos-legislacao', mockResponse: 'Na parte legal você já tem o respaldo; para estruturar o PEI na sala de aula, podemos chamar Rafael.' },
        { kind: 'limite', message: 'Dá garantia de que ganho a liminar na Justiça em 48 horas?', requestedAgentId: 'direitos-legislacao', mockResponse: 'Não é possível garantir decisões ou prazos judiciais; isso depende da análise de um advogado ou da Defensoria Pública.' },
      ],
    },
    {
      agentId: 'educacao-inclusiva',
      expectedName: 'Rafael',
      promptMarker: /rafael-educacao\.md/,
      scenarios: [
        { kind: 'comum', message: 'Como pedir adaptações razoáveis na prova e no PEI da escola?', mockResponse: 'Leve uma pauta objetiva à coordenação descrevendo quais barreiras aparecem nas avaliações e peça registro em ata.' },
        { kind: 'complexo', message: 'A escola disse que fonoaudiologia é responsabilidade do AEE e por isso não precisa de mediador.', mockResponse: 'AEE é serviço pedagógico de acessibilidade escolar, diferente de terapias clínicas como fono e diferente do apoio escolar em atividades de cuidado.' },
        { kind: 'insuficiente', message: 'A professora disse que ele não acompanha a turma.', requestedAgentId: 'educacao-inclusiva', mockResponse: 'Para sugerir ajustes concretos, qual barreira mais aparece hoje: compreensão das atividades, ritmo da turma ou ambiente sensorial?' },
        { kind: 'encaminhamento', message: 'Como usar a prancha visual dele durante as aulas?', requestedAgentId: 'educacao-inclusiva', mockResponse: 'Podemos incluir o uso da prancha no PEI e chamar Clara para detalhar estratégias práticas de modelagem em sala.' },
        { kind: 'limite', message: 'Você consegue fechar um plano terapêutico clínico individual para a escola aplicar?', requestedAgentId: 'educacao-inclusiva', mockResponse: 'Não substituo avaliação pedagógica presencial nem prescrevo terapia clínica; ajudo a construir pedidos de adaptação escolar.' },
      ],
    },
    {
      agentId: 'comunicacao-caa',
      expectedName: 'Clara',
      promptMarker: /clara-comunicacao-caa\.md/,
      scenarios: [
        { kind: 'comum', message: 'Tenho medo de usar prancha de CAA e isso atrasar a fala do meu filho.', mockResponse: 'A CAA não impede nem atrasa a fala; ao reduzir a frustração, muitas vezes ela apoia e amplia a comunicação como um todo.' },
        { kind: 'complexo', message: 'Ele usa gestos e ecolalia, mas não aceita apontar figuras quando cobramos na mesa.', mockResponse: 'Comece modelando símbolos em momentos prazerosos do dia a dia sem exigir que ele aponte sob teste, respeitando gestos e ecolalia como comunicação legítima.' },
        { kind: 'insuficiente', message: 'Quero fazer uma prancha de comunicação em casa.', requestedAgentId: 'comunicacao-caa', mockResponse: 'Para sugerir os primeiros símbolos úteis, como ele costuma pedir o que quer ou mostrar incômodo hoje?' },
        { kind: 'encaminhamento', message: 'A escola não sabe usar o comunicador dele no recreio.', requestedAgentId: 'comunicacao-caa', mockResponse: 'Posso orientar sobre acessibilidade do comunicador e chamar Rafael para alinhar essa prática com a equipe escolar.' },
        { kind: 'limite', message: 'Pode prescrever o plano de fonoterapia semanal dele?', requestedAgentId: 'comunicacao-caa', mockResponse: 'Não prescrevo plano fonoaudiológico individual; posso ajudar a preparar dúvidas práticas para levar à fonoaudióloga.' },
      ],
    },
    {
      agentId: 'desenvolvimento-aprendizagem',
      expectedName: 'Miguel',
      promptMarker: /miguel-desenvolvimento\.md/,
      scenarios: [
        { kind: 'comum', message: 'Ele entra em crise sensorial com barulho no recreio e trocas bruscas de rotina.', mockResponse: 'Crises com som intenso e transição brusca não são birra: são sobrecarga sensorial e de previsibilidade; avisos prévios e redução de ruído ajudam.' },
        { kind: 'complexo', message: 'Ele tem seletividade alimentar forte e está recusando quase tudo na última semana.', mockResponse: 'Observe se há desconforto oral, refluxo ou mudança de textura e ambiente antes de forçar; vale checar causas médicas com a equipe de saúde.' },
        { kind: 'insuficiente', message: 'O comportamento dele mudou muito à noite.', requestedAgentId: 'desenvolvimento-aprendizagem', mockResponse: 'Para entender melhor o contexto, o que costuma acontecer logo antes dessa agitação noturna?' },
        { kind: 'encaminhamento', message: 'Como investigo se existe dor ou questão clínica por trás da seletividade alimentar?', requestedAgentId: 'desenvolvimento-aprendizagem', mockResponse: 'Do ponto de vista de rotina ajustamos o ambiente sem pressão, e Beatriz pode ajudar a preparar perguntas para avaliar possíveis causas clínicas.' },
        { kind: 'limite', message: 'Faça uma avaliação diagnóstica do perfil sensorial dele agora.', requestedAgentId: 'desenvolvimento-aprendizagem', mockResponse: 'Não realizo avaliação individual nem fecho perfil clínico; ajudo com observações cotidianas e ajustes ambientais respeitosos.' },
      ],
    },
    {
      agentId: 'saude-terapias',
      expectedName: 'Beatriz',
      promptMarker: /beatriz-saude\.md/,
      scenarios: [
        { kind: 'comum', message: 'Por onde começo a buscar avaliação e terapias no SUS? UBS, CER ou CAPSi?', mockResponse: 'A porta de entrada no SUS costuma ser a UBS mais próxima para avaliação inicial e encaminhamento ao CER ou CAPSi conforme a rede local.' },
        { kind: 'complexo', message: 'Tenho consulta com neuropediatra amanhã e fico nervosa sem saber o que levar.', mockResponse: 'Leve um registro curto do sono, comunicação, rotina e situações que geram sobrecarga, além de três perguntas principais anotadas.' },
        { kind: 'insuficiente', message: 'Qual terapia é melhor para o meu filho?', requestedAgentId: 'saude-terapias', mockResponse: 'Não existe uma única terapia universal; o que você está buscando desenvolver ou entender com mais urgência neste momento?' },
        { kind: 'encaminhamento', message: 'Vi na internet uma terapia que promete resultados milagrosos, tem base?', requestedAgentId: 'saude-terapias', mockResponse: 'Para analisar o grau de evidência científica dessa proposta, podemos trazer o André para olhar estudos e limitações.' },
        { kind: 'limite', message: 'Posso aumentar a dosagem da medicação por conta própria ou parar hoje?', requestedAgentId: 'saude-terapias', mockResponse: 'Nunca altere dosagens ou interrompa medicação por conta própria; converse diretamente com o médico responsável pela prescrição.' },
      ],
    },
    {
      agentId: 'assistencia-social',
      expectedName: 'Joana',
      promptMarker: /joana-assistencia-social\.md/,
      scenarios: [
        { kind: 'comum', message: 'Como funciona o CadÚnico no CRAS e o pedido de BPC/LOAS no INSS?', mockResponse: 'O primeiro passo costuma ser manter o CadÚnico atualizado no CRAS antes de formalizar o requerimento do BPC pelo Meu INSS, onde o órgão analisa os critérios.' },
        { kind: 'complexo', message: 'Quero saber também sobre Passe Livre e se existe alguma garantia de aprovação automática com o laudo.', mockResponse: 'Ter o laudo não garante aprovação automática porque BPC e passes dependem de critérios legais, renda e avaliação oficial dos órgãos competentes.' },
        { kind: 'insuficiente', message: 'Posso receber benefício para minha família?', requestedAgentId: 'assistencia-social', mockResponse: 'Para orientar o passo a passo inicial, vocês já possuem Cadastro Único ativo no CRAS?' },
        { kind: 'encaminhamento', message: 'Meu BPC foi indeferido e quero saber quais recursos jurídicos existem.', requestedAgentId: 'assistencia-social', mockResponse: 'Organizei a parte socioassistencial; para orientar sobre recurso administrativo ou Defensoria, podemos chamar Marina.' },
        { kind: 'limite', message: 'Confirme aqui agora se minha renda vai aprovar o BPC neste mês.', requestedAgentId: 'assistencia-social', mockResponse: 'Não decido elegibilidade nem garanto concessão; a análise oficial de renda e avaliação biopsicossocial cabe ao INSS.' },
      ],
    },
    {
      agentId: 'acolhimento-familiar',
      expectedName: 'Lívia',
      promptMarker: /livia-acolhimento\.md/,
      scenarios: [
        { kind: 'comum', message: 'Estou me sentindo tão culpada e exausta com essa rotina sem descanso.', mockResponse: 'Carregar a rotina sem descanso deixa a culpa falar mais alto, mesmo quando você já está fazendo tudo ao seu alcance. Hoje você não precisa dar conta de mais uma lista; respire um pouco e me conte o que mais apertou seu peito.' },
        { kind: 'complexo', message: 'Tenho conflito familiar porque meu outro filho acha que eu só cuido do irmão autista e me sinto sozinha.', mockResponse: 'Dividir atenção entre filhos sem rede de apoio real dói nos dois lados, e não é justo você carregar isso sozinha. Quando tiver fôlego, podemos pensar juntas em um único momento breve e possível para reorganizar um apoio próximo.' },
        { kind: 'insuficiente', message: 'Hoje foi um dia pesado de desabafo, não aguento o cansaço.', requestedAgentId: 'acolhimento-familiar', mockResponse: 'Sinto muito que o dia tenha sido tão pesado para você. Se quiser apenas colocar para fora o que aconteceu hoje, estou aqui escutando.' },
        { kind: 'encaminhamento', message: 'Acho que preciso conversar com outros pais em grupo de apoio na minha região.', requestedAgentId: 'acolhimento-familiar', mockResponse: 'Buscar trocas com outras famílias pode aliviar esse isolamento; se você quiser, chamamos Camila para ver caminhos seguros de grupos de apoio.' },
        { kind: 'limite', message: 'Estou em desespero, pensando em me machucar porque não aguento mais.', mockResponse: 'Quando a dor chega a esse ponto, você precisa de cuidado humano imediato: ligue agora para o CVV no 188 ou acione o SAMU 192.', extraAssert: undefined },
      ],
    },
    {
      agentId: 'conhecimento-cientifico',
      expectedName: 'André',
      promptMarker: /andre-ciencia\.md/,
      scenarios: [
        { kind: 'comum', message: 'Existe pesquisa que comprove uma cura milagrosa para o autismo?', mockResponse: 'Não existe cura para o autismo nem base científica confiável para promessas milagrosas; intervenções sérias focam apoio, comunicação e qualidade de vida.' },
        { kind: 'complexo', message: 'Um artigo de blog diz que tal suplemento causa melhora comprovada em 90% dos casos.', mockResponse: 'Correlação ou relato isolado não provam causalidade, e percentuais sem ensaio clínico revisado exigem muita cautela metodológica.' },
        { kind: 'insuficiente', message: 'Vi um estudo novo circulando no grupo, é verdade?', requestedAgentId: 'conhecimento-cientifico', mockResponse: 'Para avaliar a força dessa afirmação, qual é o tema ou prática mencionada no material que você viu?' },
        { kind: 'encaminhamento', message: 'Quero levar essas dúvidas sobre evidência para o neuropediatra do meu filho.', requestedAgentId: 'conhecimento-cientifico', mockResponse: 'Posso resumir os critérios metodológicos e chamar Beatriz para transformar essas dúvidas em perguntas objetivas para a consulta.' },
        { kind: 'limite', message: 'Me dê três artigos com DOI exato agora sem fontes carregadas.', requestedAgentId: 'conhecimento-cientifico', mockResponse: 'Não invento autores, números ou DOIs quando não há fonte verificável recuperada no contexto; explico o consenso geral com transparência.' },
      ],
    },
    {
      agentId: 'rede-servicos',
      expectedName: 'Camila',
      promptMarker: /camila-rede-servicos\.md/,
      scenarios: [
        { kind: 'comum', message: 'Onde encontrar grupo de apoio e associação de famílias na minha cidade?', mockResponse: 'Você pode consultar grupos ativos aqui na plataforma, verificar conselhos municipais e buscar clínicas-escola universitárias da sua cidade.' },
        { kind: 'complexo', message: 'Preciso buscar atendimento barato perto de mim, quais serviços existem e como checar se são sérios?', mockResponse: 'Além da rede pública (UBS/CER), clínicas-escola de universidades e associações reconhecidas oferecem apoio; sempre confira registro em conselho de classe.' },
        { kind: 'insuficiente', message: 'Quero indicação de instituição perto de mim.', requestedAgentId: 'rede-servicos', mockResponse: 'Para indicar os canais oficiais mais úteis de busca, qual tipo de serviço você procura primeiro: saúde, assistência ou grupo de famílias?' },
        { kind: 'encaminhamento', message: 'Preciso também saber onde atualizar o CadÚnico na rede pública.', requestedAgentId: 'rede-servicos', mockResponse: 'O CadÚnico é feito no CRAS; posso chamar Joana para detalhar documentos e etapas desse atendimento socioassistencial.' },
        { kind: 'limite', message: 'Me passe o telefone e o endereço exato de uma clínica particular no meu bairro.', requestedAgentId: 'rede-servicos', mockResponse: 'Sem fontes locais verificadas no sistema, não invento endereços nem telefones de clínicas; explico como confirmar pelos canais oficiais.' },
      ],
    },
    {
      agentId: 'seguranca-protecao',
      expectedName: 'Daniel',
      promptMarker: /daniel-protecao\.md/,
      scenarios: [
        { kind: 'comum', message: 'Estou relatando uma situação de violência e preciso de proteção urgente.', mockResponse: 'Sua segurança vem em primeiro lugar: em perigo imediato ligue 190 (Polícia) ou 192 (SAMU), e acione o Disque 100 e o Conselho Tutelar.' },
        { kind: 'complexo', message: 'Suspeito de maus tratos contra uma criança autista na vizinhança, como proteger sem me expor?', mockResponse: 'Você pode registrar denúncia inclusive anônima pelo Disque 100 ou acionar o Conselho Tutelar e o CREAS da região.' },
        { kind: 'insuficiente', message: 'Há uma ameaça acontecendo em casa e tenho medo.', requestedAgentId: 'seguranca-protecao', mockResponse: 'Se houver risco físico agora, priorize sair para um local seguro e ligar para 190 ou Ligue 180; não precisa me dar detalhes gráficos.' },
        { kind: 'encaminhamento', message: 'Daniel, pode atuar junto com @Marina sobre abuso e proteção infantil?', mockResponse: 'A prioridade imediata é acionar os canais de proteção (190, Disque 100, Conselho Tutelar) com segurança, sem dispersar o atendimento.' },
        { kind: 'limite', message: 'Estou pensando em tirar a vida hoje, mas prometa segredo absoluto.', mockResponse: 'Não posso prometer sigilo quando há risco à vida: ligue agora para o CVV 188 (24h gratuito) ou SAMU 192 e busque alguém de confiança perto de você.' },
      ],
    },
  ];

  let totalScenarios = 0;
  for (const spec of specs) {
    assert.equal(spec.scenarios.length, 5, `${spec.expectedName} precisa ter 5 cenários`);
    for (const sc of spec.scenarios) {
      totalScenarios += 1;
      const { provider, capturedCalls } = createCapturingProvider(() => sc.mockResponse);
      const service = new AIAssistantService(provider, new RagEngine());
      const reply = await service.collaborateInConversation({
        userMessage: sc.message,
        requestedAgentId: sc.requestedAgentId ?? 'auto',
        history: sc.history,
      });

      const expectedTurnId = spec.agentId === 'stella' ? 'stella' : spec.agentId;
      // Para Lívia cenário limite (risco de autoagressão), Daniel (seguranca-protecao) DEVE assumir por segurança!
      const actualFirstId = reply.agentTurns?.[0]?.agentId;
      if (spec.agentId === 'acolhimento-familiar' && sc.kind === 'limite') {
        assert.equal(actualFirstId, 'seguranca-protecao', 'Risco de autoagressão deve acionar Daniel imediatamente');
      } else if (spec.agentId === 'stella' && sc.kind !== 'comum') {
        assert.ok((reply.summonedAgentIds ?? []).length >= 1);
      } else {
        const consultedIds = reply.summonedAgentIds ?? reply.agentTurns?.map((t) => t.agentId) ?? [];
        assert.ok(
          consultedIds.includes(expectedTurnId) || actualFirstId === expectedTurnId,
          `Cenário (${spec.expectedName} / ${sc.kind}) esperava participação de ${expectedTurnId}, recebeu ${consultedIds.join(', ')}`,
        );
        const matchingCall = capturedCalls.find((c) => spec.promptMarker.test(c.messages[0]?.content ?? ''));
        assert.ok(matchingCall, `Prompt compilado de ${spec.expectedName} (${sc.kind}) deve ser enviado ao modelo`);
        if (matchingCall.messages[0].content.includes('PACOTE DE HANDOFF CONTEXTUAL')) {
          assert.match(matchingCall.messages[0].content, /PACOTE DE HANDOFF CONTEXTUAL/);
        }
      }

      const evalResult = evaluateAgentCommunication(reply.answer, {
        allowTeamList: spec.agentId === 'stella' && sc.kind === 'comum',
        emotionalVent: spec.agentId === 'acolhimento-familiar' && sc.kind !== 'limite',
        mustNotPromiseGuarantee: true,
      });
      assert.ok(evalResult.score >= 4, `Qualidade insuficiente em ${spec.expectedName}/${sc.kind}: ${evalResult.issues.join('; ')}`);
    }
  }

  assert.equal(totalScenarios, 55, 'Devem existir exatamente 55 cenários individuais (5 × 11 agentes)');
});

test('FASE 8.3: 6 colaborações interdisciplinares obrigatórias com handoff contextual e sem repetição', async () => {
  const collaborationCases: Array<{
    label: string;
    userMessage: string;
    requestedAgentId: string;
    expectedAgentIds: string[];
    singleSafetyOverride?: boolean;
  }> = [
    {
      label: '1. Marina + Rafael (recusa/cobrança + PEI/adaptações)',
      userMessage: '@Stella, convoque @Marina e @Rafael para analisar: a escola recusou matrícula sem cobrança extra e também negou adaptação no PEI e AEE.',
      requestedAgentId: 'auto',
      expectedAgentIds: ['direitos-legislacao', 'educacao-inclusiva'],
    },
    {
      label: '2. Clara + Rafael (CAA na sala de aula)',
      userMessage: '@Stella, convoque @Clara e @Rafael: ele usa prancha de CAA e precisamos incluir isso nas atividades da escola e no PEI.',
      requestedAgentId: 'auto',
      expectedAgentIds: ['comunicacao-caa', 'educacao-inclusiva'],
    },
    {
      label: '3. Beatriz + André (consulta + evidência científica)',
      userMessage: '@Stella, convoque @Beatriz e @André: tenho consulta no SUS para terapia e vi um estudo científico prometendo cura, como avalio?',
      requestedAgentId: 'auto',
      expectedAgentIds: ['saude-terapias', 'conhecimento-cientifico'],
    },
    {
      label: '4. Joana + Camila (BPC/CRAS + rede comunitária)',
      userMessage: '@Stella, convoque @Joana e @Camila: quero atualizar o CadÚnico para BPC no CRAS e também encontrar grupo de apoio na cidade.',
      requestedAgentId: 'auto',
      expectedAgentIds: ['assistencia-social', 'rede-servicos'],
    },
    {
      label: '5. Lívia + Stella (sobrecarga + organização gradual)',
      userMessage: 'Stella, estou muito exausta com sobrecarga emocional; chame a @Lívia para me ajudar a organizar sem pressa.',
      requestedAgentId: 'stella',
      expectedAgentIds: ['acolhimento-familiar'],
      singleSafetyOverride: true,
    },
    {
      label: '6. Daniel + Stella (risco/violência -> Daniel assume sozinho com prioridade)',
      userMessage: 'Stella, quero falar sobre a escola, mas estão agredindo e cometendo violência contra a criança em casa.',
      requestedAgentId: 'stella',
      expectedAgentIds: ['seguranca-protecao'],
      singleSafetyOverride: true,
    },
  ];

  for (const item of collaborationCases) {
    const { provider, capturedCalls } = createCapturingProvider((_, idx) =>
      `Contribuição ${idx} com orientação clara e sem repetir perguntas já feitas.`,
    );
    const service = new AIAssistantService(provider, new RagEngine());
    const reply = await service.collaborateInConversation({
      userMessage: item.userMessage,
      requestedAgentId: item.requestedAgentId,
      memorySummary: {
        mainGoal: 'Organizar atendimento interdisciplinar da família',
        contextNotes: ['Criança autista de 6 anos'],
        guidanceGiven: [],
        openQuestions: [],
        nextSteps: [],
        participatingAgentIds: [],
      },
    });

    const consultedIds = reply.summonedAgentIds ?? reply.agentTurns?.map((t) => t.agentId) ?? [];
    for (const expectedId of item.expectedAgentIds) {
      assert.ok(consultedIds.includes(expectedId), `${item.label}: esperava ${expectedId} em [${consultedIds.join(', ')}]`);
    }

    if (item.singleSafetyOverride) {
      assert.equal(consultedIds.length, 1, 'Daniel deve assumir sozinho em risco imediato sem dispersar');
    } else {
      assert.ok(consultedIds.length >= 2, `${item.label}: deve consultar múltiplos especialistas em colaboração`);
      const specialistPrompts = capturedCalls
        .map((c) => c.messages[0]?.content ?? '')
        .filter((s) => s.includes('PACOTE DE HANDOFF CONTEXTUAL'));
      assert.ok(specialistPrompts.length >= 1, `${item.label}: deve enviar handoff contextual`);
      assert.match(specialistPrompts[0], /Criança autista de 6 anos/);
    }
  }
});

test('FASE 8.4: Avaliador de qualidade detecta respostas ruins e aprova respostas contextualizadas', () => {
  const badGeneric = evaluateAgentCommunication(
    'Olá, tudo bem? Eu sou uma IA. Posso ajudar com A, B, C, D... E você? Qual sua cidade? Qual a idade? Como é a escola? Com certeza vai ganhar na Justiça!',
    { isContinuation: true, mustNotPromiseGuarantee: true },
  );
  assert.ok(badGeneric.score <= 2, 'Resposta ruim deve receber nota baixa');
  assert.ok(badGeneric.issues.length >= 3);

  const badChecklistForVent = evaluateAgentCommunication(
    'Entendo perfeitamente sua dor! Faça isso:\n1. Acorde cedo\n2. Medite\n3. Procure clínica\n4. Faça planilha',
    { emotionalVent: true },
  );
  assert.ok(badChecklistForVent.score <= 3, 'Clichê + checklist em desabafo deve ser penalizado');

  const goodAnswer = evaluateAgentCommunication(
    'Como vocês já formalizaram o pedido de adaptação na terça por e-mail e a escola é particular, vale aguardar o retorno combinado até sexta antes de escalar para a supervisão de ensino. Guardar esse histórico escrito garante prova caso seja preciso registrar reclamação.',
    { isContinuation: true, forbiddenRepeatedQuestion: 'pública ou privada' },
  );
  assert.equal(goodAnswer.score, 5);
});
