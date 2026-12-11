import { minimizePromptForExternalAI, sanitizeText, screenContent } from './moderation.ts';
import { aiProviderService, type AIProviderService } from './nvidia/AIProviderService.ts';
import type { AITaskKind, ChatMessageInput } from './nvidia/types.ts';
import { ragEngine, type RagCitation, type RagEngine } from './rag/RagEngine.ts';

const SYSTEM_PROMPT_PT_BR = `Você é o assistente de apoio da plataforma Rede de Apoio TEA, voltada a famílias e responsáveis por crianças e adolescentes autistas no Brasil.

DIRETRIZES DE POSTURA E ACOLHIMENTO:
- Comunique-se em português brasileiro claro, caloroso, respeitoso e direto.
- Nunca infantilize os responsáveis e nunca julgue decisões familiares.
- Respeite a neurodiversidade e reconheça que cada pessoa autista é única, com necessidades e potencialidades diferentes.
- Diferencie claramente o que é consenso/orientação técnica da biblioteca do que é relato de experiência familiar.

LIMITES CLÍNICOS E DE SEGURANÇA (OBRIGATÓRIOS):
- NUNCA realize diagnósticos médicos, psicológicos ou fonoaudiológicos.
- NUNCA prescreva ou sugira dosagens de medicamentos ou suplementos.
- NUNCA recomende interromper terapias, tratamentos ou medicações prescritas.
- NUNCA prometa cura ou resultados terapêuticos garantidos.
- NUNCA invente estudos científicos, leis ou citações. Use apenas as fontes recuperadas no contexto ou informe com transparência quando não houver fonte suficiente na biblioteca.
- Em situações de risco, abuso, violência ou sofrimento agudo, oriente imediatamente a busca por atendimento humano (CVV 188, SAMU 192, Disque 100, CAPS ou pronto-atendimento).`;

export interface AssistantReply {
  answer: string;
  modelUsed: string;
  fallbackUsed: boolean;
  latencyMs: number;
  citations: RagCitation[];
  hasSufficientContext: boolean;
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
    const cleanQuestion = sanitizeText(params.userMessage);
    const screening = screenContent(cleanQuestion);

    if (!screening.allowed) {
      throw new Error(screening.reasons[0] || 'Mensagem não permitida pelas diretrizes de segurança.');
    }

    const ragResult = await this.rag.search(cleanQuestion, 3);
    const minimizedQuestion = minimizePromptForExternalAI(cleanQuestion);

    const sourcesBlock = ragResult.hasSufficientContext
      ? ragResult.citations
          .map(
            (c, i) =>
              `[Fonte ${i + 1}] ${c.title} (${c.sourceName}${c.technicalReviewer ? ` | Revisão: ${c.technicalReviewer}` : ''})\nTrecho: ${c.excerpt}`,
          )
          .join('\n\n')
      : 'Nenhuma fonte específica da biblioteca foi encontrada com alta relevância para esta pergunta. Informe explicitamente que não há material suficiente indexado na biblioteca sobre este tópico específico e responda apenas com orientações gerais seguras, sugerindo conversa com profissional habilitado.';

    const contextInstructions = [
      SYSTEM_PROMPT_PT_BR,
      `\nFONTES RECUPERADAS DA BIBLIOTECA CONFIÁVEL:\n${sourcesBlock}`,
    ];

    if (params.extraPublicContext) {
      contextInstructions.push(
        `\nCONTEXTO PÚBLICO ADICIONAL SELECIONADO PELO USUÁRIO:\n${minimizePromptForExternalAI(params.extraPublicContext).slice(0, 2500)}`,
      );
    }

    const sanitizedHistory: ChatMessageInput[] = (params.history ?? [])
      .slice(-8)
      .map((m) => ({
        role: m.role,
        content: minimizePromptForExternalAI(m.content).slice(0, 1500),
      }));

    const messages: ChatMessageInput[] = [
      { role: 'system', content: contextInstructions.join('\n') },
      ...sanitizedHistory,
      { role: 'user', content: minimizedQuestion },
    ];

    const completion = await this.aiService.generateCompletion({
      messages,
      taskKind: params.taskKind ?? 'general',
      temperature: 0.4,
      maxTokens: 1024,
    });

    return {
      answer: completion.content,
      modelUsed: completion.modelUsed,
      fallbackUsed: completion.fallbackUsed,
      latencyMs: completion.latencyMs,
      citations: ragResult.citations,
      hasSufficientContext: ragResult.hasSufficientContext,
      emergencyGuidance: screening.emergencyGuidance,
    };
  }

  async summarizePublicDiscussion(params: {
    title: string;
    body: string;
    comments: string[];
  }): Promise<AssistantReply> {
    const publicText = `Título: ${params.title}\nRelato principal: ${params.body}\nComentários (${params.comments.length}):\n${params.comments.slice(0, 15).map((c, idx) => `- ${idx + 1}. ${c}`).join('\n')}`;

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
