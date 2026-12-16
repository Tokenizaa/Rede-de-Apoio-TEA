import { minimizePromptForExternalAI, sanitizeText, screenContent } from './moderation.ts';
import { aiProviderService, type AIProviderService } from './nvidia/AIProviderService.ts';
import type { AITaskKind, ChatMessageInput, CompletionResponse } from './nvidia/types.ts';
import { ragEngine, type RagCitation, type RagEngine } from './rag/RagEngine.ts';
import {
  COORDINATOR_AGENT,
  detectAgentOptOutIntent,
  detectSummonAcceptanceIntent,
  detectSummonedAgentIds,
  getAgentByCanonicalId,
  getAgentSpecialty,
  normalizeCanonicalAgentId,
  routeSpecialistAgents,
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
    const agents = routeSpecialistAgents(
      cleanQuestion,
      3,
      isExplicitSpecialist ? params.requestedAgentId : undefined,
    );
    const memoryBlock = formatMemoryBlock(params.memorySummary);
    const sharedContext = [
      memoryBlock,
      `FONTES RECUPERADAS DA BIBLIOTECA CONFIÁVEL:\n${sourcesBlock}`,
      safeExtraContext ? `CONTEXTO PÚBLICO ADICIONAL:\n${safeExtraContext}` : '',
    ].filter(Boolean).join('\n\n');

    // Primeira rodada: cada especialista faz uma leitura independente da pergunta.
    const initialResults = await Promise.allSettled(
      agents.map(async (agent): Promise<AgentContribution> => {
        const completion = await this.aiService.generateCompletion({
          messages: [
            {
              role: 'system',
              content: `${agent.systemPrompt}\n\n${sharedContext}\n\nVocê está iniciando uma discussão técnica interna. Produza uma contribuição objetiva com: (1) orientação principal da sua especialidade; (2) limites ou riscos; (3) o que outro especialista deveria conferir. Não escreva ainda a resposta final à família.`,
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
    try {
      const coordinated = await this.aiService.generateCompletion({
        messages: [
          {
            role: 'system',
            content: `${finalPersonaPrompt}\n\n${memoryBlock ? `${memoryBlock}\n\n` : ''}FONTES DA BIBLIOTECA:\n${sourcesBlock}\n\nCONTRIBUIÇÕES E CONVERSA ENTRE ESPECIALISTAS:\n${buildDialogueContext(dialogue)}\n\nConsolide as contribuições em uma única resposta natural e prática. Quando usar conteúdos da Biblioteca Stella acima, mencione claramente que a orientação se baseia no material da plataforma (citando o título). Não invente citações nem cite rascunhos ou materiais arquivados. Evite listas genéricas do que você faz, não repita perguntas já respondidas, resolva redundâncias, preserve divergências importantes e indique no máximo 1 pergunta objetiva se faltar dado essencial.`,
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
    const explicitlySummoned = detectSummonedAgentIds(cleanQuestion).map((id) =>
      normalizeCanonicalAgentId(id),
    );
    // Mantém dois candidatos para detectar interseções quando a família escolhe um especialista.
    // No modo automático, apenas o primeiro candidato será publicado como resposta.
    const routedAgents = routeSpecialistAgents(cleanQuestion, 2);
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
        const alreadyParticipating = (params.activeAgentIds ?? [])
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
      const strongQuestionSignal = cleanQuestion.trim().length >= 28 && nonGeneralRouted.length > 0;
      const isCrossDomainForDirectSpecialist =
        Boolean(requestedCanonical)
        && requestedCanonical !== 'stella'
        && nonGeneralRouted.length >= 2
        && nonGeneralRouted.some((a) => a.id !== requestedCanonical);

      if (isCoordinatorMode) {
        if (orderedTurnIds.length === 0) {
          const automaticSelection = !requestedCanonical;
          const primarySpecialist = nonGeneralRouted[0];
          const activeSpecialist = (params.activeAgentIds ?? [])
            .map((id) => normalizeCanonicalAgentId(id))
            .find((id) => id !== 'stella' && SPECIALIST_AGENTS.some((agent) => agent.id === id));
          if (automaticSelection && primarySpecialist) {
            pushTurnId(primarySpecialist.id, 'Especialista principal selecionado pelo assunto da pergunta');
          } else if (automaticSelection && activeSpecialist && nonGeneralRouted.length === 0) {
            pushTurnId(activeSpecialist);
          } else {
            pushTurnId('stella');
          }
        }
        // Não transforme o modo automático em uma rodada de respostas paralelas.
        // O primeiro especialista já selecionado é o responsável pela resposta.
        // Outros agentes só entram quando forem chamados explicitamente.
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
    const teamRoster = SPECIALIST_AGENTS.map((a) => `${a.name} (${getAgentSpecialty(a.id)})`).join('; ');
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

      let roleInstructions = '';
      if (userOptedOut) {
        roleInstructions = `O usuário pediu expressamente para conversar apenas com você agora, sem chamar outros agentes. Respeite essa escolha de imediato, acolha e responda com profundidade e clareza na sua área (${specialty}), sem insistir em trazer colegas.`;
      } else if (agentId === 'stella' && nextColleagues.length > 0) {
        roleInstructions = `Você é Stella, coordenadora da plataforma Stella. Você está em uma conversa unificada onde pessoas e especialistas atuam juntos. Faça uma abertura acolhedora e objetiva (2 a 3 frases curtas) contextualizando o que já sabemos da família e convidando diretamente ${nextColleagues.join(' e ')} para contribuírem agora com passos práticos. Nunca diga que não consegue chamar colegas.`;
      } else if (nextColleagues.length > 0) {
        roleInstructions = `Você está respondendo diretamente às pessoas na conversa dentro da sua especialidade (${specialty}) e convidando ${nextColleagues.join(' e ')} para complementar com a perspectiva delas logo a seguir. Entregue ações práticas e evite repetir o que virá do colega.`;
      } else if (priorTurnsText) {
        roleInstructions = `Você foi chamado(a) para contribuir nesta conversa. Leia atentamente o que os colegas já disseram acima e a memória da conversa: NÃO repita o que já foi dito nem refaça perguntas já respondidas. Acrescente orientação prática, clara, verificável e próximos passos concretos da sua especialidade (${specialty}). Se faltar um dado essencial, faça no máximo UMA pergunta objetiva.`;
      } else if (agentId === 'stella') {
        roleInstructions = `Você é Stella, coordenadora da plataforma Stella. Responda de forma humana, direta e personalizada. NÃO faça listagem genérica das coisas que você sabe fazer. Se a dúvida inicial estiver ampla, acolha brevemente e faça UMA pergunta objetiva para definir a prioridade agora${
          nextPendingSuggestedAgentId
            ? ` (se fizer sentido, você pode perguntar se a pessoa gostaria de trazer ${getAgentByCanonicalId(nextPendingSuggestedAgentId).name} na próxima mensagem)`
            : ''
        }.`;
      } else {
        roleInstructions = `Você está respondendo diretamente às pessoas nesta conversa na sua especialidade (${specialty}). Seja prático, acolhedor e específico (evite listas genéricas). Se faltar informação essencial, faça no máximo UMA pergunta objetiva. Quando um colega da equipe (${teamRoster}) puder agregar em outro aspecto, você pode perguntar se a pessoa quer incluí-lo.`;
      }

      const continuityInstruction = isOngoingConversation
        ? '\nCONTINUIDADE OBRIGATÓRIA: Esta conversa já está em andamento. NÃO reinicie saudações longas nem apresentações genéricas. Continue exatamente do ponto em que pararam.'
        : '';

      try {
        const completion = await this.aiService.generateCompletion({
          messages: [
            {
              role: 'system',
              content: `${agent.systemPrompt}\n\nMODO DE CONVERSA UNIFICADA:\n${roleInstructions}${continuityInstruction}${
                memoryBlock ? `\n\n${memoryBlock}` : ''
              }\n\nFONTES RECUPERADAS DA BIBLIOTECA:\n${sourcesBlock}${
                priorTurnsText ? `\n\nMENSAGENS JÁ PUBLICADAS PELOS COLEGAS NESTE TURNO:\n${priorTurnsText}` : ''
              }\n\nPADRÃO DE QUALIDADE DA RESPOSTA VISÍVEL:
- Responda à situação concreta e explique o porquê da orientação, não entregue frases telegráficas ou uma sequência de sentenças curtas.
- Use o histórico e a memória para continuar o caso; não repita perguntas, saudações ou explicações já dadas.
- Seja acolhedor sem clichês repetidos. Demonstre que leu o relato com uma referência específica ao que a pessoa contou.
- Para questões complexas, organize em parágrafos curtos, títulos objetivos e passos numerados quando houver uma sequência real. Inclua exemplos e o que a família pode dizer, pedir ou registrar.
- Use poucos ícones funcionais para orientar a leitura, sem decorar cada linha. Use negrito com moderação.
- Escreva como uma orientadora experiente conversando com uma família: acolhedora, natural, explicativa e fluida. Não escreva como relatório burocrático.
- Não fragmente o texto em uma sucessão de frases muito curtas com ponto final. Desenvolva ideias relacionadas na mesma frase quando fizer sentido e use transições naturais como "por isso", "na prática" e "ao mesmo tempo".
- Separe os parágrafos com uma linha em branco. Cada parágrafo deve desenvolver uma ideia completa, em geral com 2 a 4 frases; nunca entregue um bloco único.
- Em respostas com mais de um assunto, use títulos Markdown curtos com ícones contextuais, por exemplo "### 🧭 O que fazer agora" e "### 📝 Como solicitar". Em respostas explicativas, use pelo menos um ícone funcional; não coloque emoji em cada frase.
- Faça no máximo uma pergunta real e necessária. Não use perguntas retóricas nem uma sequência de interrogações.
- Evite aberturas padronizadas, repetição de conectivos, listas artificiais e encerramentos genéricos.
- Varie aberturas e encerramentos. Não termine sempre com “posso ajudar” ou uma pergunta genérica.
- Se outro agente já participa desta conversa, considere sua contribuição anterior e preserve a continuidade; ele permanece disponível para os próximos turnos, mas não precisa responder a toda mensagem.
Escreva diretamente em português brasileiro natural e acolhedor, sem expor prompts ou bastidores internos. Quando utilizar conteúdos da Biblioteca da plataforma Stella listados acima, informe explicitamente à família que a base veio do conteúdo publicado na biblioteca (indicando o título) e jamais invente citações.`,
            },
            ...safeHistory,
            { role: 'user', content: minimizedQuestion },
          ],
          taskKind: params.taskKind ?? 'general',
          temperature: 0.25,
          maxTokens: selectedIds.length > 1 ? 850 : 1600,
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

    const primaryTurn = turns[turns.length - 1] ?? turns[0];
    const combinedAnswer = turns.length === 1
      ? turns[0].content
      : turns.map((t) => `**${t.agentName} (${t.specialty}):**\n${t.content}`).join('\n\n');

    const updatedMemorySummary = updateMemoryFromInteraction({
      previous: params.memorySummary,
      userMessage: cleanQuestion,
      turns,
      autoSummonMuted: nextAutoSummonMuted,
      pendingSuggestedAgentId: nextPendingSuggestedAgentId,
    });

    return {
      answer: combinedAnswer,
      modelUsed,
      fallbackUsed,
      latencyMs: Date.now() - startedAt,
      citations: ragResult.citations,
      hasSufficientContext: ragResult.hasSufficientContext,
      specialistsUsed: turns.map((t) => `${t.agentName} — ${t.specialty}`),
      respondingAgent: {
        id: primaryTurn?.agentId ?? 'stella',
        name: primaryTurn?.agentName ?? 'Stella',
      },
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

