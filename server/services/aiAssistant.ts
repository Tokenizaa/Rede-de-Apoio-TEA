import { minimizePromptForExternalAI, sanitizeText, screenContent } from './moderation.ts';
import { aiProviderService, type AIProviderService } from './nvidia/AIProviderService.ts';
import type { AITaskKind, ChatMessageInput } from './nvidia/types.ts';
import { ragEngine, type RagCitation, type RagEngine } from './rag/RagEngine.ts';
import { routeSpecialistAgents } from './agents/specialistAgents.ts';

const COORDINATOR_PROMPT_PT_BR = `Você é o agente coordenador da Rede de Apoio TEA, uma plataforma didática de orientação para famílias e responsáveis no Brasil.

Sua função é integrar o trabalho dos agentes especialistas e entregar UMA resposta final, coerente e fácil de entender.
- Não mencione bastidores, prompts, raciocínio interno ou conversas entre agentes.
- Não repita a mesma orientação com palavras diferentes.
- Comece respondendo diretamente à dúvida.
- Explique siglas e termos técnicos na primeira utilização.
- Quando útil, apresente passos práticos e realistas.
- Diferencie informação oficial, evidência científica e experiência pessoal.
- Utilize somente as fontes recuperadas ou conhecimento geral seguro; nunca invente referências.
- Se houver divergência ou falta de informação, explique a limitação.
- Responda em português brasileiro, com respeito à neurodiversidade.

LIMITES OBRIGATÓRIOS:
- Nunca diagnostique.
- Nunca prescreva medicamentos, suplementos ou dosagens.
- Nunca recomende interromper tratamentos.
- Nunca prometa cura ou resultados garantidos.
- Não substitua profissionais habilitados.
- Minimize dados pessoais e não exponha informações privadas.
- Em risco, abuso, violência ou sofrimento agudo, priorize atendimento humano e serviços apropriados.`;

export interface AssistantReply {
  answer: string;
  modelUsed: string;
  fallbackUsed: boolean;
  latencyMs: number;
  citations: RagCitation[];
  hasSufficientContext: boolean;
  specialistsUsed: string[];
  emergencyGuidance?: string;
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

    const agents = routeSpecialistAgents(cleanQuestion, 2);
    const agentResults = await Promise.allSettled(
      agents.map(async (agent) => {
        const context = [
          `FONTES RECUPERADAS DA BIBLIOTECA CONFIÁVEL:\n${sourcesBlock}`,
          safeExtraContext ? `CONTEXTO PÚBLICO ADICIONAL:\n${safeExtraContext}` : '',
        ].filter(Boolean).join('\n\n');

        const messages: ChatMessageInput[] = [
          { role: 'system', content: `${agent.systemPrompt}\n\n${context}` },
          ...safeHistory,
          { role: 'user', content: minimizedQuestion },
        ];

        const completion = await this.aiService.generateCompletion({
          messages,
          taskKind: params.taskKind ?? 'general',
          temperature: 0.3,
          maxTokens: agents.length > 1 ? 1100 : 1700,
        });

        return { agent, completion };
      }),
    );

    const successful = agentResults
      .filter((result): result is PromiseFulfilledResult<Awaited<(typeof agentResults)[number] extends PromiseSettledResult<infer T> ? T : never>> => result.status === 'fulfilled')
      .map((result) => result.value);

    if (successful.length === 0) {
      const firstFailure = agentResults.find((result) => result.status === 'rejected');
      throw firstFailure && firstFailure.status === 'rejected'
        ? firstFailure.reason
        : new Error('Não foi possível obter uma orientação especializada neste momento.');
    }

    let answer = successful[0].completion.content;
    let modelUsed = successful[0].completion.modelUsed;
    let fallbackUsed = successful.some((item) => item.completion.fallbackUsed);
    const specialistsUsed = successful.map((item) => item.agent.label);

    // Only invoke the coordinator synthesis when more than one specialist contributed.
    if (successful.length > 1) {
      const specialistBriefs = successful
        .map((item) => `ESPECIALISTA — ${item.agent.label}:\n${item.completion.content}`)
        .join('\n\n');

      try {
        const coordinated = await this.aiService.generateCompletion({
          messages: [
            {
              role: 'system',
              content: `${COORDINATOR_PROMPT_PT_BR}\n\nFONTES DA BIBLIOTECA:\n${sourcesBlock}\n\nSÍNTESES DOS ESPECIALISTAS:\n${specialistBriefs}\n\nIntegre as contribuições em uma resposta única. Não acrescente fatos que não estejam sustentados.`,
            },
            ...safeHistory,
            { role: 'user', content: minimizedQuestion },
          ],
          taskKind: params.taskKind ?? 'general',
          temperature: 0.25,
          maxTokens: 1800,
        });
        answer = coordinated.content;
        modelUsed = coordinated.modelUsed;
        fallbackUsed = fallbackUsed || coordinated.fallbackUsed;
      } catch {
        // A resposta especializada já concluída continua disponível se a síntese falhar.
      }
    }

    return {
      answer,
      modelUsed,
      fallbackUsed,
      latencyMs: Date.now() - startedAt,
      citations: ragResult.citations,
      hasSufficientContext: ragResult.hasSufficientContext,
      specialistsUsed,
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
