import { minimizePromptForExternalAI, sanitizeText, screenContent } from './moderation.ts';
import { aiProviderService, type AIProviderService } from './nvidia/AIProviderService.ts';
import type { AITaskKind, ChatMessageInput, CompletionResponse } from './nvidia/types.ts';
import { runMultidisciplinaryOrchestration, type OrchestrationExecutionRecord, type OrchestratorConfig } from './agents/orchestrator.ts';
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
  orchestrationTrace?: OrchestrationExecutionRecord;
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
      && params.requestedAgentId !== 'auto'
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
    conversationId?: string;
    userMessage: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    requestedAgentId?: string;
    activeAgentIds?: string[];
    taskKind?: AITaskKind;
    memorySummary?: ConversationMemorySummary;
    orchestratorConfig?: OrchestratorConfig;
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
    const memoryBlock = formatMemoryBlock(params.memorySummary);

    // Único caminho de execução: o pipeline completo de intenção, roteamento,
    // despacho, revisão e síntese. A lista de agentes ativos é contexto/disponibilidade,
    // nunca uma ordem para responder automaticamente.
    const orchestration = await runMultidisciplinaryOrchestration({
      conversationId: params.conversationId,
      question: cleanQuestion,
      minimizedQuestion,
      history: safeHistory,
      requestedAgentId: params.requestedAgentId || 'auto',
      activeAgentIds: params.activeAgentIds,
      memorySummary: params.memorySummary,
      sourcesBlock,
      memoryBlock,
      citations: ragResult.citations,
      aiService: {
        generateCompletion: (input) => this.aiService.generateCompletion(input),
      },
      taskKind: params.taskKind ?? 'general',
      config: params.orchestratorConfig,
    });

    const contributionTurns: AgentVisibleTurn[] = orchestration.consultedContributions.map((item) => ({
      agentId: item.agentId,
      agentName: item.agentName,
      specialty: item.specialty,
      content: item.content,
    }));
    const visibleTurns = contributionTurns.length > 0
      ? contributionTurns
      : [{
          agentId: orchestration.respondingAgent.id,
          agentName: orchestration.respondingAgent.name,
          specialty: orchestration.respondingAgent.specialty,
          content: orchestration.answer,
        }];

    const memoryTurns = [...contributionTurns];
    if (
      orchestration.respondingAgent.id === 'stella'
      && !memoryTurns.some((turn) => turn.agentId === 'stella')
    ) {
      memoryTurns.push({
        agentId: 'stella',
        agentName: 'Stella',
        specialty: orchestration.respondingAgent.specialty,
        content: orchestration.answer,
      });
    }
    const updatedMemorySummary = updateMemoryFromInteraction({
      previous: params.memorySummary,
      userMessage: cleanQuestion,
      turns: memoryTurns,
      autoSummonMuted: orchestration.intent.historySignals.userOptedOut,
      pendingSuggestedAgentId: orchestration.pendingSuggestedAgentId,
    });

    const timestamp = new Date().toISOString();
    const summonEvents: SummonEvent[] = [
      ...orchestration.trace.dispatches.filter((dispatch) => dispatch.agentId !== 'stella').map((dispatch) => ({
        agentId: dispatch.agentId,
        agentName: dispatch.agentName,
        reason: dispatch.rationale,
        status: (dispatch.status === 'completed' ? 'joined' : 'failed') as SummonEvent['status'],
        timestamp,
      })),
      ...orchestration.trace.skippedAgents.map((agent) => ({
        agentId: agent.agentId,
        agentName: agent.agentName,
        reason: agent.reason,
        status: (orchestration.intent.historySignals.userOptedOut ? 'skipped_opt_out' : 'limit_reached') as SummonEvent['status'],
        timestamp,
      })),
    ];

    return {
      answer: orchestration.answer,
      modelUsed: orchestration.trace.modelUsed,
      fallbackUsed: orchestration.trace.fallbackUsed,
      latencyMs: Date.now() - startedAt,
      citations: ragResult.citations,
      hasSufficientContext: ragResult.hasSufficientContext,
      specialistsUsed: orchestration.consultedContributions.map(
        (item) => `${item.agentName} — ${item.specialty}`,
      ),
      respondingAgent: {
        id: orchestration.respondingAgent.id,
        name: orchestration.respondingAgent.name,
      },
      agentTurns: visibleTurns,
      summonedAgentIds: orchestration.consultedContributions.map((item) => item.agentId),
      updatedMemorySummary,
      summonEvents,
      emergencyGuidance: screening.emergencyGuidance,
      orchestrationTrace: orchestration.trace,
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

