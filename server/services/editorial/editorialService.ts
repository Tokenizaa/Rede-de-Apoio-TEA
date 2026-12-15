import {
  auditEditorialCatalog,
  EDITORIAL_AGENT_LABELS,
  getPublishedEditorialCatalog,
  INITIAL_EDITORIAL_CATALOG,
  isEditorialTransitionAllowed,
  resolveEffectiveEditorialStatus,
  SENSITIVE_EDITORIAL_AGENT_IDS,
  type EditorialAuditReport,
  type EditorialCatalogItem,
  type EditorialContentType,
  type EditorialScheduleSlot,
  type EditorialStatus,
} from '../../../shared/editorialCatalog.ts';
import { getAgentByCanonicalId, normalizeCanonicalAgentId } from '../agents/specialistAgents.ts';
import { sanitizeText } from '../moderation.ts';
import { aiProviderService } from '../nvidia/AIProviderService.ts';
import { ragEngine, type RagDocumentInput } from '../rag/RagEngine.ts';

export function toRagDocumentInput(item: EditorialCatalogItem): RagDocumentInput {
  return {
    id: item.id,
    title: item.title,
    category: item.category,
    author: item.author,
    agentId: item.agentId,
    isPlatformContent: true,
    sourceName: item.sourceName,
    sourceUrl: item.sourceUrl,
    publishedAt: item.publishedAt,
    technicalReviewer: item.technicalReviewer,
    body: `${item.summary}\n\n${item.body}`,
  };
}

export function getResolvedEditorialCatalog(options?: {
  includeUnpublished?: boolean;
  now?: Date;
  overrides?: EditorialCatalogItem[];
}): EditorialCatalogItem[] {
  const now = options?.now ?? new Date();
  const baseMap = new Map<string, EditorialCatalogItem>();
  for (const item of INITIAL_EDITORIAL_CATALOG) {
    baseMap.set(item.id, item);
  }
  for (const custom of options?.overrides ?? []) {
    baseMap.set(custom.id, custom);
  }

  const resolved = Array.from(baseMap.values()).map((item) => ({
    ...item,
    status: resolveEffectiveEditorialStatus(item, now),
  }));

  if (options?.includeUnpublished) {
    return resolved;
  }
  return resolved.filter((item) => item.status === 'published' && !item.isOutdated);
}

export function publishDueEditorialContents(
  items: EditorialCatalogItem[] = INITIAL_EDITORIAL_CATALOG,
  now: Date = new Date(),
): {
  publishedIds: string[];
  archivedIds: string[];
  syncedRag: { added: number; removed: number };
} {
  const publishedIds: string[] = [];
  const archivedIds: string[] = [];

  for (const item of items) {
    const effective = resolveEffectiveEditorialStatus(item, now);
    if (effective === 'published' && !item.isOutdated) {
      publishedIds.push(item.id);
    } else if (effective === 'archived' || item.isOutdated) {
      archivedIds.push(item.id);
    }
  }

  const syncedRag = ragEngine.syncPublishedCatalog(items, now);
  return { publishedIds, archivedIds, syncedRag };
}

export async function generateDailyAgentDraft(params: {
  agentId: string;
  topic?: string;
  customInstructions?: string;
  contentType?: EditorialContentType;
}): Promise<EditorialCatalogItem> {
  const canonicalAgentId = normalizeCanonicalAgentId(params.agentId || 'stella');
  const agent = getAgentByCanonicalId(canonicalAgentId);
  const labelMeta = EDITORIAL_AGENT_LABELS[canonicalAgentId] ?? {
    name: agent.name,
    role: agent.role,
  };
  const requiresValidation = SENSITIVE_EDITORIAL_AGENT_IDS.has(canonicalAgentId);

  const cleanTopic = sanitizeText(params.topic || '').slice(0, 140)
    || `Orientação prática diária em ${labelMeta.role}`;
  const cleanExtra = sanitizeText(params.customInstructions || '').slice(0, 300);

  const today = new Date();
  const dateStr = today.toISOString().slice(0, 10);
  const uniqueId = `ed-daily-${canonicalAgentId}-${today.getTime().toString(36)}`;

  let title = cleanTopic;
  let summary = `Guia diário preparado por ${labelMeta.name} (${labelMeta.role}) para apoiar famílias no cotidiano com linguagem clara e referências verificadas.`;
  let body = `Este rascunho editorial foi estruturado na especialidade de ${labelMeta.role} (${labelMeta.name}) com foco em aplicação prática para famílias de pessoas autistas.\n\n1. Contexto cotidiano: ${cleanTopic}.\n2. Passos práticos: observar gatilhos, combinar expectativas com antecedência e manter comunicação acessível.\n3. Limites e encaminhamento: em dúvidas clínicas, jurídicas ou assistenciais específicas, validar previamente com fonte institucional e profissional habilitado.`;

  const ragContext = await ragEngine.search(`${cleanTopic} ${labelMeta.role}`, 3);
  const references = ragContext.citations.length > 0
    ? ragContext.citations.map((c) => `${c.title} — ${c.sourceName}`)
    : ['Ministério da Saúde — Linha de Cuidado TEA no SUS', 'Lei Federal nº 12.764/2012 (Política Nacional TEA)'];
  const sourceName = ragContext.citations[0]?.sourceName || 'Ministério da Saúde / Legislação Brasileira TEA';
  const sourceUrl = ragContext.citations[0]?.sourceUrl;

  if (process.env.NVIDIA_API_KEY?.trim()) {
    try {
      const completion = await aiProviderService.generateCompletion({
        messages: [
          {
            role: 'system',
            content: `${agent.systemPrompt}\n\nVocê está redigindo um RASCUNHO de conteúdo educativo diário para a biblioteca da plataforma Stella. Use exclusivamente fontes verificáveis brasileiras (SUS, LBI, Lei Berenice Piana, SBP, MEC, MDS/CRAS). Nunca invente estatísticas, URLs ou promessas de cura. Responda em JSON válido com os campos: title (string até 120 chars), summary (string 40-260 chars), body (string 400-1800 chars).`,
          },
          {
            role: 'user',
            content: `Tema solicitado: ${cleanTopic}.${cleanExtra ? ` Instruções adicionais: ${cleanExtra}` : ''}\nFontes de apoio:\n${references.join('\n')}`,
          },
        ],
        taskKind: 'general',
        temperature: 0.25,
        maxTokens: 1200,
      });

      const match = completion.content.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]) as { title?: string; summary?: string; body?: string };
        if (parsed.title && parsed.summary && parsed.body) {
          title = sanitizeText(parsed.title).slice(0, 160);
          summary = sanitizeText(parsed.summary).slice(0, 360);
          body = sanitizeText(parsed.body).slice(0, 8000);
        }
      }
    } catch {
      // fallback determinístico estruturado quando o provedor externo não responde
    }
  }

  const slot: EditorialScheduleSlot = '09:00';
  const related = getPublishedEditorialCatalog(today)
    .filter((i) => i.agentId === canonicalAgentId || i.themes.some((t) => cleanTopic.toLowerCase().includes(t)))
    .slice(0, 2)
    .map((i) => i.id);

  const fallbackCover = INITIAL_EDITORIAL_CATALOG.find((i) => i.agentId === canonicalAgentId);

  return {
    id: uniqueId,
    title,
    summary,
    body,
    category: labelMeta.role,
    contentType: params.contentType ?? 'guide',
    author: `${labelMeta.name} (${labelMeta.role})`,
    agentId: canonicalAgentId,
    themes: [labelMeta.role.toLowerCase(), 'produção diária', 'orientação prática'],
    sourceName,
    ...(sourceUrl ? { sourceUrl } : {}),
    publishedAt: dateStr,
    scheduledFor: `${dateStr}T${slot}:00-03:00`,
    scheduleSlot: slot,
    calendarDay: 19,
    status: requiresValidation ? 'in_review' : 'draft',
    requiresEditorialValidation: requiresValidation,
    validationStatus: requiresValidation ? 'pending' : 'validated',
    technicalReviewer: requiresValidation ? 'Aguardando validação editorial/técnica' : 'Revisão Editorial Stella',
    references,
    relatedContentIds: related.length > 0 ? related : ['ed-stella-1', 'ed-colab-57'],
    imageUrl: fallbackCover?.imageUrl ?? '/editorial-covers/ed-stella-1.svg',
    expandedImageUrl: fallbackCover?.expandedImageUrl ?? '/editorial-covers/ed-stella-1-wide.svg',
    editorialNote: requiresValidation
      ? 'Rascunho diário gerado em revisão técnica obrigatória antes da publicação.'
      : 'Rascunho diário aguardando aprovação editorial.',
    isOutdated: false,
    isDemo: false,
    createdByUid: 'editorial-team',
  };
}

export {
  auditEditorialCatalog,
  isEditorialTransitionAllowed,
  resolveEffectiveEditorialStatus,
  type EditorialAuditReport,
  type EditorialStatus,
};
