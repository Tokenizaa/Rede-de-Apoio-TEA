import { minimizePromptForExternalAI, sanitizeText, screenContent } from './moderation.ts';
import { aiProviderService, type AIProviderService } from './nvidia/AIProviderService.ts';
import type { AITaskKind, ChatMessageInput, CompletionResponse } from './nvidia/types.ts';
import { ragEngine, type RagCitation, type RagEngine } from './rag/RagEngine.ts';
import {
  COORDINATOR_AGENT,
  routeSpecialistAgents,
  type SpecialistAgent,
} from './agents/specialistAgents.ts';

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
}

interface AgentContribution {
  agent: SpecialistAgent;
  content: string;
  completion: CompletionResponse;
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
              `[Fonte ${index + 1}] ${citation.title} (${citation.sourceName}${citation.technicalReviewer ? ` | Revisão: ${citation.technicalReviewer}` : ''})\nTrecho: ${citation.excerpt}`,
          )
          .join('\n\n')
      : 'Nenhuma fonte específica da biblioteca foi encontrada com alta relevância. Informe essa limitação e não invente referências.';

    const safeExtraContext = params.extraPublicContext
      ? minimizePromptForExternalAI(params.extraPublicContext).slice(0, 2500)
      : '';
    const safeHistory: ChatMessageInput[] = (params.history ?? [])
      .slice(-8)
      .map((message) => ({
        role: message.role,
        content: minimizePromptForExternalAI(message.content).slice(0, 1500),
      }));

    const isExplicitSpecialist = Boolean(
      params.requestedAgentId
      && params.requestedAgentId !== 'helena'
      && params.requestedAgentId !== 'orientacao-geral',
    );
    const agents = routeSpecialistAgents(
      cleanQuestion,
      3,
      isExplicitSpecialist ? params.requestedAgentId : undefined,
    );
    const sharedContext = [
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
    // A ordem é intencional para criar uma troca real, não apenas respostas paralelas.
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
            { role: 'user', content: `Pergunta original: ${minimizedQuestion}\n\nEntregue seu parecer final para a coordenadora Helena.` },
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

    // Helena sempre consolida, inclusive quando só um especialista foi necessário.
    const safetyOverride = successful.some((item) => item.agent.id === 'seguranca-protecao');
    let answer = successful[0].content;
    const finalPersonaPrompt = safetyOverride || isExplicitSpecialist
      ? `${successful[0].agent.systemPrompt}\n\nVocê recebeu a discussão interna como parecerista responsável. Escreva diretamente para a família na sua própria voz, com orientação clara e didática. Não diga que é Helena.`
      : COORDINATOR_AGENT.systemPrompt;
    try {
      const coordinated = await this.aiService.generateCompletion({
        messages: [
          {
            role: 'system',
            content: `${finalPersonaPrompt}\n\nFONTES DA BIBLIOTECA:\n${sourcesBlock}\n\nCONTRIBUIÇÕES E CONVERSA ENTRE ESPECIALISTAS:\n${buildDialogueContext(dialogue)}\n\nConsolide as contribuições em uma única resposta didática. Resolva redundâncias, preserve divergências importantes, não acrescente fatos sem sustentação e não exponha a conversa interna.`,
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
        : { id: 'helena', name: 'Helena' };

    return {
      answer,
      modelUsed,
      fallbackUsed,
      latencyMs: Date.now() - startedAt,
      citations: ragResult.citations,
      hasSufficientContext: ragResult.hasSufficientContext,
      specialistsUsed: successful.map((item) => `${item.agent.name} — ${item.agent.role}`),
      respondingAgent,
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
