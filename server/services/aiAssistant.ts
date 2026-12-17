import { minimizePromptForExternalAI, sanitizeText, screenContent } from './moderation.ts';
import { aiProviderService, type AIProviderService } from './nvidia/AIProviderService.ts';
import type { AITaskKind, ChatMessageInput, CompletionResponse } from './nvidia/types.ts';
import { ragEngine, type RagCitation, type RagEngine } from './rag/RagEngine.ts';
import {
  buildAgentDynamicDocBlock,
  COORDINATOR_AGENT,
  detectAgentOptOutIntent,
  detectSummonAcceptanceIntent,
  detectSummonedAgentIds,
  detectTeamOverviewIntent,
  getAgentByCanonicalId,
  getAgentSpecialty,
  getTeamRosterDescription,
  normalizeCanonicalAgentId,
  routeSpecialistAgentsWithContext,
  SPECIALIST_AGENTS,
  type SpecialistAgent,
} from './agents/specialistAgents.ts';

export interface ConversationMemorySummary {
  mainGoal: string;
  contextNotes: string[];
  guidanceGiven: string[];
  openQuestions: string[];
  nextSteps: string[];
  participatingAgentIds: string[];
  autoSummonMuted?: boolean;
  pendingSuggestedAgentId?: string;
  updatedAt?: string;
}

export interface SummonEvent {
  agentId: string;
  agentName: string;
  reason: string;
  status: 'joined' | 'skipped_opt_out' | 'failed' | 'limit_reached';
  timestamp: string;
}

export interface AgentVisibleTurn {
  agentId: string;
  agentName: string;
  specialty: string;
  content: string;
}

export interface AssistantReply {
  answer: string;
  modelUsed: string;
  fallbackUsed: boolean;
  latencyMs: number;
  citations: RagCitation[];
  hasSufficientContext: boolean;
  specialistsUsed: string[];
  emergencyGuidance?: string;
  respondingAgent: { id: string; name: string };
  agentTurns?: AgentVisibleTurn[];
  summonedAgentIds?: string[];
  updatedMemorySummary?: ConversationMemorySummary;
  summonEvents?: SummonEvent[];
}

interface AgentContribution {
  agent: SpecialistAgent;
  content: string;
  completion: CompletionResponse;
}

const MAX_AGENT_TURNS_PER_MESSAGE = 3;

/**
 * A coordenação automática amplia a equipe quando a pergunta exige análise integrada.
 * O limiar exige sinais de complexidade E pelo menos duas especialidades identificadas,
 * evitando convocar agentes extras em dúvidas simples ou apenas por tamanho da mensagem.
 */
function isComplexMultidisciplinaryQuestion(question: string, specialistCount: number): boolean {
  if (specialistCount < 2) return false;
  const normalized = question.toLocaleLowerCase('pt-BR');
  const questionCount = (question.match(/\?/g) ?? []).length;
  const hasIntegratedRequest =
    /\b(plano integrado|plano completo|orientacao completa|analise completa|de forma integrada|em conjunto|todas as frentes|passo a passo|prioridades|imediatamente|7 dias|30 dias|curto e medio prazo|direitos.*(escola|saude|beneficio)|escola.*(terapia|comunicacao|direitos)|crise.*(escola|sensorial|comunicacao))\b/i.test(normalized);
  return question.length >= 220 || questionCount >= 2 || hasIntegratedRequest;
}

export function sanitizeConversationMemorySummary(raw: unknown): ConversationMemorySummary | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const cleanStringList = (val: unknown, maxItems: number, maxLen: number): string[] => {
    if (!Array.isArray(val)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of val) {
      if (typeof item !== 'string') continue;
      const clean = minimizePromptForExternalAI(item).slice(0, maxLen).trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
      if (out.length >= maxItems) break;
    }
    return out;
  };

  const mainGoal =
    typeof obj.mainGoal === 'string'
      ? minimizePromptForExternalAI(obj.mainGoal).slice(0, 220).trim()
      : '';
  const participatingAgentIds = Array.isArray(obj.participatingAgentIds)
    ? Array.from(
        new Set(
          obj.participatingAgentIds
            .filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
            .map((id) => normalizeCanonicalAgentId(id.trim())),
        ),
      ).slice(0, 12)
    : [];

  return {
    mainGoal,
    contextNotes: cleanStringList(obj.contextNotes, 6, 180),
    guidanceGiven: cleanStringList(obj.guidanceGiven, 5, 180),
    openQuestions: cleanStringList(obj.openQuestions, 4, 180),
    nextSteps: cleanStringList(obj.nextSteps, 5, 180),
    participatingAgentIds,
    autoSummonMuted: Boolean(obj.autoSummonMuted),
    pendingSuggestedAgentId:
      typeof obj.pendingSuggestedAgentId === 'string' && obj.pendingSuggestedAgentId.trim()
        ? normalizeCanonicalAgentId(obj.pendingSuggestedAgentId.trim())
        : undefined,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt.slice(0, 40) : undefined,
  };
}

function formatMemoryBlock(summary?: ConversationMemorySummary): string {
  if (!summary) return '';
  const lines: string[] = [];
  if (summary.mainGoal) lines.push(`- Objetivo principal: ${summary.mainGoal}`);
  if (summary.contextNotes.length > 0) {
    lines.push(`- Fatos já informados pela família (NÃO pergunte novamente): ${summary.contextNotes.join(' | ')}`);
  }
  if (summary.guidanceGiven.length > 0) {
    lines.push(`- Orientações já entregues anteriormente: ${summary.guidanceGiven.join(' | ')}`);
  }
  if (summary.openQuestions.length > 0) {
    lines.push(`- Pontos ainda em aberto: ${summary.openQuestions.join(' | ')}`);
  }
  if (summary.nextSteps.length > 0) {
    lines.push(`- Próximos passos combinados: ${summary.nextSteps.join(' | ')}`);
  }
  if (summary.autoSummonMuted) {
    lines.push('- Preferência explícita do usuário: continuar apenas com o agente atual, sem chamar novos especialistas automaticamente.');
  }
  if (lines.length === 0) return '';
  return `MEMÓRIA CONTÍNUA DA CONVERSA (USE PARA CONTINUIDADE, SEM REPETIR PERGUNTAS):\n${lines.join('\n')}`;
}

function extractFirstQuestion(text: string): string | null {
  const sentences = text
    .split(/(?<=[?!.])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const question = sentences.find((s) => s.endsWith('?') && s.length >= 10 && s.length <= 200);
  return question ? minimizePromptForExternalAI(question).slice(0, 180) : null;
}

function extractActionSteps(text: string): string[] {
  const lines = text
    .split('\n')
    .map((l) => l.trim().replace(/^[-•*\d.)]+\s*/, ''))
    .filter((l) => l.length >= 16 && l.length <= 160 && !l.endsWith('?'));
  const actionLike = lines.filter((l) =>
    /\b(leve|peça|peca|solicite|agende|anote|compareça|compareca|procure|cadastre|organize|protocol|reúna|reuna|prepare|busque|acesse|registre)\b/i.test(
      l,
    ),
  );
  return (actionLike.length > 0 ? actionLike : lines.slice(0, 2))
    .slice(0, 3)
    .map((item) => minimizePromptForExternalAI(item).slice(0, 160));
}

function summarizeTurnSnippet(text: string): string {
  const clean = minimizePromptForExternalAI(text).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const firstSentence = clean.split(/(?<=[.!?])\s+/)[0] || clean;
  return firstSentence.slice(0, 160);
}

function mergeUnique(existing: string[], additions: string[], maxItems: number): string[] {
  const out = [...existing];
  for (const item of additions) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!out.some((x) => x.toLowerCase() === trimmed.toLowerCase())) {
      out.push(trimmed);
    }
  }
  return out.slice(-maxItems);
}

function updateMemoryFromInteraction(params: {
  previous?: ConversationMemorySummary;
  userMessage: string;
  turns: AgentVisibleTurn[];
  autoSummonMuted: boolean;
  pendingSuggestedAgentId?: string;
}): ConversationMemorySummary {
  const prev = params.previous;
  const safeQuestion = minimizePromptForExternalAI(params.userMessage).replace(/\s+/g, ' ').trim();
  const mainGoal =
    prev?.mainGoal && prev.mainGoal.length >= 12
      ? prev.mainGoal
      : safeQuestion.slice(0, 180);

  const isGreetingOnly = /^(oi|olá|ola|bom dia|boa tarde|boa noite|tudo bem)[!?. ]*$/i.test(safeQuestion);
  const newFacts =
    !isGreetingOnly && safeQuestion.length >= 12
      ? [safeQuestion.slice(0, 160)]
      : [];

  const newGuidance = params.turns
    .map((t) => `${t.agentName}: ${summarizeTurnSnippet(t.content)}`)
    .filter((s) => s.length > 12);

  const extractedSteps = params.turns.flatMap((t) => extractActionSteps(t.content));
  const lastTurnQuestion = params.turns.length > 0
    ? extractFirstQuestion(params.turns[params.turns.length - 1].content)
    : null;

  const participatingAgentIds = Array.from(
    new Set([
      ...(prev?.participatingAgentIds ?? []),
      ...params.turns.map((t) => normalizeCanonicalAgentId(t.agentId)),
    ]),
  ).slice(0, 12);

  return {
    mainGoal: mainGoal || 'Orientação contínua da família',
    contextNotes: mergeUnique(prev?.contextNotes ?? [], newFacts, 6),
    guidanceGiven: mergeUnique(prev?.guidanceGiven ?? [], newGuidance, 5),
    openQuestions: lastTurnQuestion ? [lastTurnQuestion] : [],
    nextSteps: mergeUnique(prev?.nextSteps ?? [], extractedSteps, 5),
    participatingAgentIds,
    autoSummonMuted: params.autoSummonMuted,
    pendingSuggestedAgentId: params.pendingSuggestedAgentId,
    updatedAt: new Date().toISOString(),
  };
}

function stripAgentSpeakerPrefix(content: string): string {
  return content
    .trim()
    .replace(/^(?:(?:stella|helena|marina|rafael|clara|miguel|beatriz|joana|l[ií]via|andr[eé]|camila|daniel)\s*:\s*)+/i, '')
    .trim();
}

function buildDialogueContext(entries: AgentContribution[]): string {
  if (entries.length === 0) return 'A conversa entre especialistas ainda não começou.';
  return entries.map((entry, index) =>
    `CONTRIBUIÇÃO ${index + 1} — ${entry.agent.name} (${entry.agent.role}):
${entry.content}`,
  ).join('\n\n');
}

function buildHandoffContextBlock(params: {
  question: string;
  agent: SpecialistAgent;
  reason?: string;
  memorySummary?: ConversationMemorySummary;
  history: ChatMessageInput[];
  priorTurnsText: string;
  nextColleagues: string[];
}): string {
  const userFactsFromHistory = params.history
    .filter((m) => m.role === 'user')
    .slice(-3)
    .map((m) => m.content.trim())
    .filter(Boolean);

  const factsKnown = Array.from(
    new Set([...(params.memorySummary?.contextNotes ?? []), ...userFactsFromHistory]),
  ).slice(0, 6);

  const goal = params.memorySummary?.mainGoal || params.question;
  const previousGuidance = params.memorySummary?.guidanceGiven ?? [];

  const lines = [
    'PACOTE DE HANDOFF CONTEXTUAL (NÃO REPITA PERGUNTAS JÁ RESPONDIDAS):',
    `- Pergunta atual da família: ${params.question}`,
    `- Objetivo identificado da conversa: ${goal}`,
    `- Fatos já informados: ${factsKnown.length > 0 ? factsKnown.join(' | ') : 'Nenhum fato prévio além da mensagem atual.'}`,
    `- Orientações anteriores já dadas: ${previousGuidance.length > 0 ? previousGuidance.join(' | ') : 'Nenhuma orientação prévia registrada.'}`,
    `- Motivo da sua entrada (${params.agent.name} — ${getAgentSpecialty(params.agent.id)}): ${params.reason || 'Atendimento direto dentro da sua especialidade.'}`,
    `- Ponto exato a responder agora: entregue orientação prática e fundamentada dentro da sua área (${params.agent.role}), aproveitando o histórico sem recomeçar o atendimento.${
      params.nextColleagues.length > 0
        ? ` Após você, ${params.nextColleagues.join(' e ')} irá(ão) complementar com o recorte dela(s); evite invadir o papel delas.`
        : ''
    }`,
  ];

  if (params.priorTurnsText) {
    lines.push('- Já existem contribuições anteriores neste turno; complemente sem repetir o que o colega já resolveu.');
  }

  return lines.join('\n');
}

export class AIAssistantService {
  private readonly aiService: AIProviderService;
  private readonly rag: RagEngine;

  constructor(aiService: AIProviderService = aiProviderService, rag: RagEngine = ragEngine) {
    this.aiService = aiService;
    this.rag = rag;
  }

  async chat(params: {
    userMessage: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    taskKind?: AITaskKind;
    extraPublicContext?: string;
    requestedAgentId?: string;
    memorySummary?: ConversationMemorySummary;
  }): Promise<AssistantReply> {
    const startedAt = Date.now();
    const cleanQuestion = sanitizeText(params.userMessage);
    const screening = screenContent(cleanQuestion);

    if (!screening.allowed) {
      throw new Error(screening.reasons[0] || 'Mensagem não permitida pelas diretrizes de segurança.');
    }

    const ragResult = await this.rag.search(cleanQuestion, 4);
    const minimizedQuestion = minimizePromptForExternalAI(cleanQuestion);
    const sourcesBlock = ragResult.hasSufficientContext
      ? ragResult.citations
          .map(
            (citation, index) =>
              `[Fonte ${index + 1}${citation.isPlatformContent ? ` | Conteúdo da Biblioteca Stella ID: ${citation.docId} | Publicado em: ${citation.publishedAt}` : ''}] ${citation.title} — ${citation.author} (${citation.sourceName}${citation.technicalReviewer ? ` | Revisão: ${citation.technicalReviewer}` : ''})\nTrecho: ${citation.excerpt}`,
          )
          .join('\n\n')
      : 'Nenhuma fonte específica da biblioteca foi encontrada com alta relevância. Informe essa limitação e não invente referências.';

    const safeExtraContext = params.extraPublicContext
      ? minimizePromptForExternalAI(params.extraPublicContext).slice(0, 2500)
      : '';
    const safeHistory: ChatMessageInput[] = (params.history ?? [])
      .slice(-16)
      .map((message) => ({
        role: message.role,
        content: minimizePromptForExternalAI(message.content).slice(0, 1500),
      }));

    const isExplicitSpecialist = Boolean(
      params.requestedAgentId
      && params.requestedAgentId !== 'stella'
      && params.requestedAgentId !== 'helena'
      && params.requestedAgentId !== 'orientacao-geral',
    );
    const isTeamOverviewQuestion = detectTeamOverviewIntent(cleanQuestion);
    const agents = routeSpecialistAgentsWithContext({
      question: cleanQuestion,
      history: safeHistory,
      memorySummary: params.memorySummary,
      maxAgents: 3,
      requestedAgentId: isExplicitSpecialist ? params.requestedAgentId : undefined,
    });
    const memoryBlock = formatMemoryBlock(params.memorySummary);
    const historySnippet = safeHistory.slice(-4).map((m) => m.content).join(' ');
    const sharedContext = [
      memoryBlock,
      `FONTES RECUPERADAS DA BIBLIOTECA CONFIÁVEL:\n${sourcesBlock}`,
      safeExtraContext ? `CONTEXTO PÚBLICO ADICIONAL:\n${safeExtraContext}` : '',
    ].filter(Boolean).join('\n\n');

    // Primeira rodada: cada especialista faz uma leitura independente da pergunta com fluxos e exemplos dinâmicos.
    const initialResults = await Promise.allSettled(
      agents.map(async (agent): Promise<AgentContribution> => {
        const dynamicDoc = buildAgentDynamicDocBlock(agent.id, cleanQuestion, historySnippet);
        const completion = await this.aiService.generateCompletion({
          messages: [
            {
              role: 'system',
              content: `${agent.systemPrompt}${dynamicDoc ? `\n\n${dynamicDoc}` : ''}\n\n${sharedContext}\n\nVocê está iniciando uma discussão técnica interna. Produza uma contribuição objetiva com: (1) orientação principal da sua especialidade; (2) limites ou riscos; (3) o que outro especialista deveria conferir. Não escreva ainda a resposta final à família.`,
            },
            ...safeHistory,
            { role: 'user', content: minimizedQuestion },
          ],
          taskKind: params.taskKind ?? 'general',
          temperature: 0.3,
          maxTokens: 1000,
        });
        return { agent, content: completion.content, completion };
      }),
    );

    const successful: AgentContribution[] = initialResults.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );

    if (successful.length === 0) {
      const firstFailure = initialResults.find((result) => result.status === 'rejected');
      throw firstFailure && firstFailure.status === 'rejected'
        ? firstFailure.reason
        : new Error('Não foi possível obter uma orientação especializada neste momento.');
    }

    let dialogue = [...successful];
    let fallbackUsed = successful.some((item) => item.completion.fallbackUsed);
    let modelUsed = successful[0].completion.modelUsed;

    // Rodada de conversa: cada agente lê o que os colegas disseram e responde.
    if (successful.length > 1) {
      for (let index = 1; index < successful.length; index += 1) {
        const current = successful[index];
        const peerContext = buildDialogueContext(dialogue);
        try {
          const reply = await this.aiService.generateCompletion({
            messages: [
              {
                role: 'system',
                content: `${current.agent.systemPrompt}\n\n${sharedContext}\n\nCONVERSA ENTRE COLEGAS:\n${peerContext}\n\nAgora participe da conversa. Leia as contribuições anteriores, responda a pontos relevantes, corrija algo se houver fundamento, indique concordâncias e divergências, e faça uma pergunta objetiva a um colega se faltar informação. Não repita sua primeira resposta. Não revele raciocínio privado passo a passo; compartilhe apenas conclusões verificáveis.`,
              },
              ...safeHistory,
              { role: 'user', content: `Pergunta original da família: ${minimizedQuestion}\n\nSua resposta deve ser uma contribuição complementar curta para os colegas.` },
            ],
            taskKind: params.taskKind ?? 'general',
            temperature: 0.25,
            maxTokens: 700,
          });
          dialogue.push({ agent: current.agent, content: reply.content, completion: reply });
          fallbackUsed = fallbackUsed || reply.fallbackUsed;
          modelUsed = reply.modelUsed;
        } catch {
          // Uma falha na rodada de diálogo não descarta a contribuição inicial do especialista.
        }
      }

      // Direito de resposta do primeiro agente: fecha o ciclo de conversa.
      const first = successful[0];
      try {
        const finalPeerReply = await this.aiService.generateCompletion({
          messages: [
            {
              role: 'system',
              content: `${first.agent.systemPrompt}\n\n${sharedContext}\n\nCONVERSA COMPLETA ENTRE ESPECIALISTAS:\n${buildDialogueContext(dialogue)}\n\nVocê iniciou esta discussão. Faça uma última revisão: responda a objeções ou perguntas dos colegas, corrija sua contribuição se necessário e registre apenas conclusões que ajudem a coordenadora. Não repita a resposta inicial nem revele raciocínio privado passo a passo.`,
            },
            ...safeHistory,
            { role: 'user', content: `Pergunta original: ${minimizedQuestion}\n\nEntregue seu parecer final para a coordenadora Stella.` },
          ],
          taskKind: params.taskKind ?? 'general',
          temperature: 0.2,
          maxTokens: 650,
        });
        dialogue.push({ agent: first.agent, content: finalPeerReply.content, completion: finalPeerReply });
        fallbackUsed = fallbackUsed || finalPeerReply.fallbackUsed;
        modelUsed = finalPeerReply.modelUsed;
      } catch {
        // Mantém as contribuições anteriores se o direito de resposta falhar.
      }
    }

    // Stella sempre consolida, inclusive quando só um especialista foi necessário.
    const safetyOverride = successful.some((item) => item.agent.id === 'seguranca-protecao');
    let answer = successful[0].content;
    const finalPersonaPrompt = safetyOverride || isExplicitSpecialist
      ? `${successful[0].agent.systemPrompt}\n\nVocê recebeu a discussão interna como parecerista responsável. Escreva diretamente para a família na sua própria voz, com orientação clara e didática. Não diga que é Stella.`
      : COORDINATOR_AGENT.systemPrompt;
    const teamOverviewHint = isTeamOverviewQuestion && !safetyOverride
      ? `\n\nATENÇÃO — PERGUNTA SOBRE A EQUIPE: A família perguntou diretamente sobre os profissionais/especialistas ou como a equipe funciona (mesmo que tenha citado um assunto como plano de saúde, SUS ou escola). Apresente nominalmente todos os 11 agentes da plataforma Stella abaixo, destacando quais especialistas atuam no assunto citado pela família:\n${getTeamRosterDescription()}`
      : '';
    const finalDynamicDoc = buildAgentDynamicDocBlock(
      safetyOverride || isExplicitSpecialist ? successful[0].agent.id : 'stella',
      cleanQuestion,
      historySnippet,
    );
    try {
      const coordinated = await this.aiService.generateCompletion({
        messages: [
          {
            role: 'system',
            content: `${finalPersonaPrompt}${finalDynamicDoc ? `\n\n${finalDynamicDoc}` : ''}${teamOverviewHint}\n\n${memoryBlock ? `${memoryBlock}\n\n` : ''}FONTES DA BIBLIOTECA:\n${sourcesBlock}\n\nCONTRIBUIÇÕES E CONVERSA ENTRE ESPECIALISTAS:\n${buildDialogueContext(dialogue)}\n\nConsolide as contribuições em uma única resposta natural, acolhedora e prática. Separe os parágrafos com uma linha em branco para preservar a legibilidade. Preserve a autoria conceitual, os limites, as ressalvas e eventuais divergências entre as especialidades sem atribuir a um agente afirmações de outro. Quando usar conteúdos da Biblioteca Stella acima, mencione claramente que a orientação se baseia no material da plataforma (citando o título). Não invente citações nem cite rascunhos ou materiais arquivados. Evite listas genéricas diante de dúvidas vagas, não repita perguntas já respondidas, resolva redundâncias e indique no máximo 1 pergunta objetiva apenas se faltar dado essencial.`,
          },
          ...safeHistory,
          { role: 'user', content: minimizedQuestion },
        ],
        taskKind: params.taskKind ?? 'general',
        temperature: 0.2,
        maxTokens: 2200,
      });
      answer = coordinated.content;
      modelUsed = coordinated.modelUsed;
      fallbackUsed = fallbackUsed || coordinated.fallbackUsed;
    } catch {
      // Fallback seguro: entrega a contribuição inicial mais relevante sem alegar síntese concluída.
    }

    const respondingAgent = safetyOverride
      ? { id: 'seguranca-protecao', name: 'Daniel' }
      : isExplicitSpecialist
        ? { id: successful[0].agent.id, name: successful[0].agent.name }
        : { id: 'stella', name: 'Stella' };

    const updatedMemorySummary = updateMemoryFromInteraction({
      previous: params.memorySummary,
      userMessage: cleanQuestion,
      turns: [
        {
          agentId: respondingAgent.id,
          agentName: respondingAgent.name,
          specialty: getAgentSpecialty(respondingAgent.id),
          content: answer,
        },
      ],
      autoSummonMuted: Boolean(params.memorySummary?.autoSummonMuted),
    });

    return {
      answer,
      modelUsed,
      fallbackUsed,
      latencyMs: Date.now() - startedAt,
      citations: ragResult.citations,
      hasSufficientContext: ragResult.hasSufficientContext,
      specialistsUsed: successful.map((item) => `${item.agent.name} — ${item.agent.role}`),
      respondingAgent,
      updatedMemorySummary,
      emergencyGuidance: screening.emergencyGuidance,
    };
  }

  async collaborateInConversation(params: {
    userMessage: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    requestedAgentId?: string;
    activeAgentIds?: string[];
    taskKind?: AITaskKind;
    memorySummary?: ConversationMemorySummary;
  }): Promise<AssistantReply> {
    const startedAt = Date.now();
    const cleanQuestion = sanitizeText(params.userMessage);
    const screening = screenContent(cleanQuestion);

    if (!screening.allowed) {
      throw new Error(screening.reasons[0] || 'Mensagem não permitida pelas diretrizes de segurança.');
    }

    const ragResult = await this.rag.search(cleanQuestion, 4);
    const minimizedQuestion = minimizePromptForExternalAI(cleanQuestion);
    const sourcesBlock = ragResult.hasSufficientContext
      ? ragResult.citations
          .map(
            (citation, index) =>
              `[Fonte ${index + 1}${citation.isPlatformContent ? ` | Conteúdo da Biblioteca Stella ID: ${citation.docId} | Publicado em: ${citation.publishedAt}` : ''}] ${citation.title} — ${citation.author} (${citation.sourceName}${citation.technicalReviewer ? ` | Revisão: ${citation.technicalReviewer}` : ''})\nTrecho: ${citation.excerpt}`,
          )
          .join('\n\n')
      : 'Nenhuma fonte específica da biblioteca foi encontrada com alta relevância. Informe essa limitação e não invente referências.';

    const safeHistory: ChatMessageInput[] = (params.history ?? [])
      .slice(-16)
      .map((message) => ({
        role: message.role,
        content: minimizePromptForExternalAI(message.content).slice(0, 1400),
      }));

    const userOptedOut = detectAgentOptOutIntent(cleanQuestion);
    const isTeamOverviewQuestion = detectTeamOverviewIntent(cleanQuestion);
    const explicitlySummoned = detectSummonedAgentIds(cleanQuestion).map((id) =>
      normalizeCanonicalAgentId(id),
    );
    // Mantém até três candidatos para identificar uma combinação real de competências.
    // A quantidade efetivamente convocada é decidida pela complexidade, pelo opt-out e pelo limite de turnos.
    const routedAgents = routeSpecialistAgentsWithContext({
      question: cleanQuestion,
      history: safeHistory,
      activeAgentIds: params.activeAgentIds,
      memorySummary: params.memorySummary,
      maxAgents: 3,
    });
    const safetyOverride = routedAgents.some((a) => a.id === 'seguranca-protecao');
    const requestedCanonical =
      params.requestedAgentId && params.requestedAgentId !== 'auto'
        ? normalizeCanonicalAgentId(params.requestedAgentId)
        : '';

    let nextAutoSummonMuted = Boolean(params.memorySummary?.autoSummonMuted);
    if (userOptedOut) {
      nextAutoSummonMuted = true;
    } else if (explicitlySummoned.length > 0) {
      nextAutoSummonMuted = false;
    }

    const summonEvents: SummonEvent[] = [];
    const reasonByAgentId = new Map<string, string>();
    const nowIso = new Date().toISOString();
    const orderedTurnIds: string[] = [];
    const pushTurnId = (id: string, reason?: string) => {
      const canonical = normalizeCanonicalAgentId(id);
      if (!canonical) return;
      if (orderedTurnIds.includes(canonical)) return;
      if (orderedTurnIds.length >= MAX_AGENT_TURNS_PER_MESSAGE) {
        summonEvents.push({
          agentId: canonical,
          agentName: getAgentByCanonicalId(canonical).name,
          reason: reason || 'Limite de turnos por mensagem atingido',
          status: 'limit_reached',
          timestamp: nowIso,
        });
        return;
      }
      orderedTurnIds.push(canonical);
      if (reason) {
        reasonByAgentId.set(canonical, reason);
        summonEvents.push({
          agentId: canonical,
          agentName: getAgentByCanonicalId(canonical).name,
          reason,
          status: 'joined',
          timestamp: nowIso,
        });
      }
    };

    const acceptedSuggestion =
      Boolean(params.memorySummary?.pendingSuggestedAgentId)
      && detectSummonAcceptanceIntent(cleanQuestion);

    if (safetyOverride) {
      pushTurnId('seguranca-protecao', 'Prioridade máxima de proteção e salvaguarda');
    } else if (isTeamOverviewQuestion && explicitlySummoned.length === 0) {
      pushTurnId('stella');
    } else if (userOptedOut) {
      const stayWithId = requestedCanonical || 'stella';
      pushTurnId(stayWithId);
      for (const candidate of routedAgents) {
        if (candidate.id !== 'orientacao-geral' && candidate.id !== stayWithId) {
          summonEvents.push({
            agentId: candidate.id,
            agentName: candidate.name,
            reason: 'Usuário optou por continuar sem novos agentes',
            status: 'skipped_opt_out',
            timestamp: nowIso,
          });
        }
      }
    } else {
      if (requestedCanonical) {
        const alreadyParticipating =
          requestedCanonical === 'stella'
          || (params.activeAgentIds ?? [])
            .map((id) => normalizeCanonicalAgentId(id))
            .includes(requestedCanonical);
        pushTurnId(
          requestedCanonical,
          alreadyParticipating ? undefined : 'Selecionado pela família para participar da conversa',
        );
      }

      if (acceptedSuggestion && params.memorySummary?.pendingSuggestedAgentId) {
        if (orderedTurnIds.length === 0) pushTurnId('stella');
        pushTurnId(
          params.memorySummary.pendingSuggestedAgentId,
          'Usuário confirmou convite ao especialista sugerido',
        );
      }

      for (const summoned of explicitlySummoned) {
        pushTurnId(summoned, 'Solicitação explícita na mensagem');
      }

      const isCoordinatorMode =
        orderedTurnIds.length === 0
        || requestedCanonical === 'stella'
        || params.requestedAgentId === 'auto';

      const nonGeneralRouted = routedAgents.filter((a) => a.id !== 'orientacao-geral');
      const isCrossDomainForDirectSpecialist =
        Boolean(requestedCanonical)
        && requestedCanonical !== 'stella'
        && nonGeneralRouted.length >= 2
        && nonGeneralRouted.some((a) => a.id !== requestedCanonical);

      if (isCoordinatorMode) {
        const automaticSelection = !requestedCanonical;
        const primarySpecialist = nonGeneralRouted[0];
        const isComplexRequest = isComplexMultidisciplinaryQuestion(cleanQuestion, nonGeneralRouted.length);

        if (orderedTurnIds.length === 0) {
          const activeSpecialist = (params.activeAgentIds ?? [])
            .map((id) => normalizeCanonicalAgentId(id))
            .find((id) => id !== 'stella' && SPECIALIST_AGENTS.some((agent) => agent.id === id));

          if (automaticSelection && primarySpecialist && isComplexRequest && !nextAutoSummonMuted) {
            pushTurnId('stella', 'Coordenação e síntese de uma solicitação multidisciplinar complexa');
            for (const specialist of nonGeneralRouted.slice(0, 2)) {
              pushTurnId(
                specialist.id,
                `Competência complementar selecionada automaticamente: ${getAgentSpecialty(specialist.id)}`,
              );
            }
          } else if (automaticSelection && primarySpecialist) {
            pushTurnId(primarySpecialist.id, 'Especialista principal selecionado pelo assunto da pergunta e contexto');
          } else if (automaticSelection && activeSpecialist && nonGeneralRouted.length === 0) {
            pushTurnId(activeSpecialist);
          } else {
            pushTurnId('stella');
          }
        } else if (
          requestedCanonical === 'stella'
          && isComplexRequest
          && !nextAutoSummonMuted
          && nonGeneralRouted.length > 0
        ) {
          for (const specialist of nonGeneralRouted.slice(0, 2)) {
            pushTurnId(
              specialist.id,
              `Competência complementar selecionada automaticamente: ${getAgentSpecialty(specialist.id)}`,
            );
          }
        }

        // Convites explícitos continuam sendo respeitados, sem duplicar participantes.
        if (!nextAutoSummonMuted && explicitlySummoned.length > 0) {
          for (const routed of explicitlySummoned.map((id) => getAgentByCanonicalId(id))) {
            pushTurnId(routed.id, 'Convite explícito da família');
          }
        }
      } else if (
        !nextAutoSummonMuted
        && isCrossDomainForDirectSpecialist
        && orderedTurnIds.length < MAX_AGENT_TURNS_PER_MESSAGE
      ) {
        const partner = nonGeneralRouted.find((a) => a.id !== requestedCanonical);
        if (partner) {
          pushTurnId(partner.id, 'Interseção de especialidade complementar');
        }
      }
    }

    const selectedIds = orderedTurnIds.slice(0, MAX_AGENT_TURNS_PER_MESSAGE);
    const fullTeamRoster = getTeamRosterDescription();
    const memoryBlock = formatMemoryBlock(params.memorySummary);
    const isOngoingConversation =
      safeHistory.length >= 2 || Boolean(params.memorySummary?.mainGoal);

    // Sugere opcionalmente um especialista para próxima mensagem se Stella respondeu sozinha a algo leve
    let nextPendingSuggestedAgentId: string | undefined;
    if (
      selectedIds.length === 1
      && selectedIds[0] === 'stella'
      && !nextAutoSummonMuted
      && !safetyOverride
      && !isTeamOverviewQuestion
    ) {
      const hintSpecialist = routedAgents.find((a) => a.id !== 'orientacao-geral');
      if (hintSpecialist) {
        nextPendingSuggestedAgentId = hintSpecialist.id;
      }
    }

    const turns: AgentVisibleTurn[] = [];
    let fallbackUsed = false;
    let modelUsed = 'nvidia/nemotron';

    for (let idx = 0; idx < selectedIds.length; idx += 1) {
      const agentId = selectedIds[idx];
      const agent = getAgentByCanonicalId(agentId);
      const specialty = getAgentSpecialty(agentId);
      const nextColleagues = selectedIds
        .slice(idx + 1)
        .map((id) => `${getAgentByCanonicalId(id).name} (${getAgentSpecialty(id)})`);
      const priorTurnsText = turns
        .map((t) => `${t.agentName} (${t.specialty}):\n${t.content}`)
        .join('\n\n');

      const handoffPacket = buildHandoffContextBlock({
        question: minimizedQuestion,
        agent,
        reason: reasonByAgentId.get(agentId),
        memorySummary: params.memorySummary,
        history: safeHistory,
        priorTurnsText,
        nextColleagues,
      });

      let roleInstructions = '';
      if (userOptedOut) {
        roleInstructions = `O usuário pediu expressamente para conversar apenas com você agora, sem chamar outros agentes. Respeite essa escolha de imediato, acolha e responda com profundidade e clareza na sua área (${specialty}), sem insistir em trazer colegas.`;
      } else if (agentId === 'stella' && isTeamOverviewQuestion && nextColleagues.length === 0) {
        roleInstructions = `Você é Stella, coordenadora da plataforma Stella. A pessoa perguntou diretamente quem compõe a equipe, quais profissionais/especialistas existem ou como funciona a colaboração (podendo ter citado também um assunto específico como plano de saúde, SUS ou escola). Apresente nominalmente TODOS os 11 agentes reais da plataforma Stella abaixo, explicando de forma clara o papel de cada um, destacando quem assume o assunto citado e explicando que qualquer especialista pode ser chamado aqui dentro desta mesma conversa:\n${fullTeamRoster}\nNão responda com evasivas nem diga que não conhece outros especialistas.`;
      } else if (agentId === 'stella' && nextColleagues.length > 0) {
        roleInstructions = `Você é Stella, coordenadora da plataforma Stella em conversa unificada onde pessoas e especialistas atuam juntos. Faça uma contextualização acolhedora e objetiva ligando o que já sabemos da família e convidando diretamente ${nextColleagues.join(' e ')} para contribuírem com os pontos práticos da(s) área(s) dela(s). Nunca diga que não consegue chamar colegas.`;
      } else if (nextColleagues.length > 0) {
        roleInstructions = `Você está respondendo diretamente às pessoas na conversa dentro da sua especialidade (${specialty}) e abrindo espaço para ${nextColleagues.join(' e ')} complementar logo a seguir com o recorte dela(s). Entregue ações práticas e evite invadir o papel do colega.`;
      } else if (priorTurnsText) {
        roleInstructions = `Você recebeu o encaminhamento para contribuir nesta conversa. Leia atentamente o pacote de handoff, a memória e o que o colega já publicou acima: NÃO repita o que já foi dito nem refaça perguntas já respondidas. Acrescente orientação prática, clara, verificável e próximos passos concretos da sua especialidade (${specialty}). Se faltar um dado decisivo, faça no máximo UMA pergunta objetiva.`;
      } else if (agentId === 'stella') {
        roleInstructions = `Você é Stella, coordenadora da plataforma Stella. Responda de forma humana, direta e personalizada. NÃO faça listagem genérica das coisas que você sabe fazer diante de pedidos amplos ou vagos. Se a dúvida inicial estiver ampla, acolha brevemente e faça UMA pergunta objetiva para definir a prioridade agora${
          nextPendingSuggestedAgentId
            ? ` (se fizer sentido, você pode perguntar se a pessoa gostaria de trazer ${getAgentByCanonicalId(nextPendingSuggestedAgentId).name} na próxima mensagem)`
            : ''
        }.`;
      } else {
        roleInstructions = `Você está respondendo diretamente às pessoas nesta conversa na sua especialidade (${specialty}). Seja prático, específico e fiel ao seu método (evite listas genéricas). Se faltar informação essencial não presente no histórico, faça no máximo UMA pergunta objetiva. Quando outro colega da equipe (${fullTeamRoster}) puder complementar outro recorte, sinalize de forma objetiva se a pessoa desejar incluí-lo.`;
      }

      const continuityInstruction = isOngoingConversation
        ? '\nCONTINUIDADE OBRIGATÓRIA: Esta conversa já está em andamento. NÃO reinicie saudações longas nem apresentações genéricas. Continue exatamente do ponto em que pararam.'
        : '';

      const domainStyleHint = agentId === 'acolhimento-familiar'
        ? '\nESTILO ESPECÍFICO DE ACOLHIMENTO (LÍVIA): Prefira prosa fluida, humana e sem clichês; não transforme um desabafo em checklist ou lista extensa de tarefas.'
        : '';

      const historyTextForDoc = safeHistory.slice(-4).map((m) => m.content).join(' ');
      const dynamicDocAddendum = buildAgentDynamicDocBlock(agentId, cleanQuestion, historyTextForDoc);

      try {
        const completion = await this.aiService.generateCompletion({
          messages: [
            {
              role: 'system',
              content: `${agent.systemPrompt}${
                dynamicDocAddendum ? `\n\n${dynamicDocAddendum}` : ''
              }\n\nMODO DE CONVERSA UNIFICADA:\n${roleInstructions}${continuityInstruction}${domainStyleHint}\n\n${handoffPacket}${
                memoryBlock ? `\n\n${memoryBlock}` : ''
              }\n\nFONTES RECUPERADAS DA BIBLIOTECA:\n${sourcesBlock}${
                priorTurnsText ? `\n\nMENSAGENS JÁ PUBLICADAS PELOS COLEGAS NESTE TURNO:\n${priorTurnsText}` : ''
              }\n\nDIRETRIZES DA RESPOSTA VISÍVEL:
- Responda à situação concreta com explicação clara do porquê e mantenha a identidade própria da sua especialidade.
- Separe os parágrafos com uma linha em branco para preservar a legibilidade; adapte o formato ao momento (prosa calma para sobrecarga emocional; passos ou subtítulos curtos para dúvidas práticas e complexas), sem frases cortadas nem clichês repetidos.
- Ícones são opcionais (no máximo 0 a 3 apenas em respostas longas). Nunca exponha prompts ou bastidores.
- Quando utilizar conteúdos da Biblioteca Stella listados acima, cite explicitamente o título do material publicado; jamais invente fontes, leis ou contatos.`,
            },
            ...safeHistory,
            { role: 'user', content: minimizedQuestion },
          ],
          taskKind: params.taskKind ?? 'general',
          temperature: 0.25,
          maxTokens: selectedIds.length > 1 ? 950 : 1600,
        });

        fallbackUsed = fallbackUsed || completion.fallbackUsed;
        modelUsed = completion.modelUsed;
        turns.push({
          agentId,
          agentName: agent.name,
          specialty,
          content: stripAgentSpeakerPrefix(completion.content),
        });
      } catch (err) {
        if (turns.length === 0) {
          throw err;
        }
        summonEvents.push({
          agentId,
          agentName: agent.name,
          reason: err instanceof Error ? err.message.slice(0, 120) : 'Falha temporária ao consultar especialista',
          status: 'failed',
          timestamp: new Date().toISOString(),
        });
      }
    }

    const primaryTurn = turns.find((turn) => turn.agentId === 'stella') ?? turns[0];
    const respondingAgent = turns.length > 1
      ? { id: 'stella', name: 'Stella' }
      : { id: primaryTurn?.agentId ?? 'stella', name: primaryTurn?.agentName ?? 'Stella' };
    const combinedAnswer = turns.length === 1
      ? turns[0].content
      : turns.map((t) => `**${t.agentName} (${t.specialty}):**\n${t.content}`).join('\n\n');

    // As contribuições dos especialistas são insumos internos: em colaboração multidisciplinar,
    // a família recebe uma resposta única, revisada e organizada — não uma colagem de pareceres.
    let finalAnswer = combinedAnswer;
    if (turns.length > 1) {
      const coordinatorPrompt = COORDINATOR_AGENT.systemPrompt;
      const contributionBlock = turns
        .map((turn) => `ESPECIALISTA: ${turn.agentName} — ${turn.specialty}\nCONTRIBUIÇÃO:\n${turn.content}`)
        .join('\n\n');
      try {
        const synthesis = await this.aiService.generateCompletion({
          messages: [
            {
              role: 'system',
              content: `${coordinatorPrompt}\n\nTAREFA DE SÍNTESE MULTIDISCIPLINAR:
Você recebeu contribuições reais dos agentes consultados nesta mensagem. Produza UMA resposta final para a família, em português brasileiro natural e acolhedor.
- Integre as áreas em uma orientação coerente; não cole pareceres nem repita a mesma recomendação.
- Explique o que fazer agora, em seguida e quais pontos dependem de avaliação/retorno de serviços.
- Preserve diferenças entre direito garantido, avaliação técnica, disponibilidade local e hipótese prática.
- Não invente leis, serviços, prazos, contatos, diagnósticos ou garantias.
- Não esconda lacunas: diga claramente quando uma informação precisa ser confirmada.
- Não faça perguntas que o histórico já respondeu; no máximo uma pergunta indispensável.
- Use subtítulos curtos e parágrafos separados quando a situação for complexa. Não exponha bastidores ou raciocínio privado.
\n\nCONTRIBUIÇÕES DOS AGENTES:
${contributionBlock}`,
            },
            ...safeHistory,
            { role: 'user', content: minimizedQuestion },
          ],
          taskKind: params.taskKind ?? 'general',
          temperature: 0.2,
          maxTokens: 2400,
        });
        finalAnswer = synthesis.content;
        modelUsed = synthesis.modelUsed;
        fallbackUsed = fallbackUsed || synthesis.fallbackUsed;
      } catch {
        // Se a síntese falhar, preserva as contribuições reais; não afirma que houve revisão final.
      }
    }

    const updatedMemorySummary = updateMemoryFromInteraction({
      previous: params.memorySummary,
      userMessage: cleanQuestion,
      turns,
      autoSummonMuted: nextAutoSummonMuted,
      pendingSuggestedAgentId: nextPendingSuggestedAgentId,
    });

    return {
      answer: finalAnswer,
      modelUsed,
      fallbackUsed,
      latencyMs: Date.now() - startedAt,
      citations: ragResult.citations,
      hasSufficientContext: ragResult.hasSufficientContext,
      specialistsUsed: turns.map((t) => `${t.agentName} — ${t.specialty}`),
      respondingAgent,
      agentTurns: turns,
      summonedAgentIds: turns.map((t) => t.agentId),
      updatedMemorySummary,
      summonEvents,
      emergencyGuidance: screening.emergencyGuidance,
    };
  }

  async summarizePublicDiscussion(params: {
    title: string;
    body: string;
    comments: string[];
  }): Promise<AssistantReply> {
    const publicText = `Título: ${params.title}\nRelato principal: ${params.body}\nComentários (${params.comments.length}):\n${params.comments.slice(0, 15).map((comment, index) => `- ${index + 1}. ${comment}`).join('\n')}`;

    return this.chat({
      userMessage:
        'Resuma esta discussão pública da comunidade em tópicos claros: (1) principal dúvida ou tema, (2) experiências práticas compartilhadas pelas famílias (identificando como relatos pessoais), e (3) próximos passos ou cuidados recomendados com equipe profissional quando aplicável.',
      extraPublicContext: publicText,
      taskKind: 'summary',
    });
  }

  async prepareConsultationQuestions(params: {
    specialty: string;
    observations: string;
  }): Promise<AssistantReply> {
    const cleanSpecialty = sanitizeText(params.specialty).slice(0, 80);
    const cleanObs = minimizePromptForExternalAI(params.observations).slice(0, 1500);

    return this.chat({
      userMessage: `Ajude a organizar uma lista objetiva e respeitosa de perguntas para levar a uma consulta com ${cleanSpecialty}. Considere apenas as observações abaixo (sem diagnosticar ou prescrever): ${cleanObs}`,
      taskKind: 'consultation_prep',
    });
  }
}

export const aiAssistantService = new AIAssistantService();

