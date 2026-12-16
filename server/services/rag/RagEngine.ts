import fs from 'fs';
import path from 'path';
import {
  getPublishedEditorialCatalog,
  resolveEffectiveEditorialStatus,
  type EditorialCatalogItem,
} from '../../../shared/editorialCatalog.ts';
import { sanitizeText } from '../moderation.ts';

const RAG_DATA_ROOT = process.env.VERCEL ? '/tmp/rede-apoio-tea' : process.cwd();
const RAG_CORPUS_PATH = path.resolve(RAG_DATA_ROOT, '.data', 'rag-corpus.json');

export interface RagDocumentInput {
  id: string;
  title: string;
  category: string;
  author: string;
  agentId?: string;
  isPlatformContent?: boolean;
  sourceName: string;
  sourceUrl?: string;
  publishedAt: string;
  technicalReviewer?: string;
  body: string;
}

export interface RagChunk {
  chunkId: string;
  docId: string;
  title: string;
  category: string;
  author: string;
  agentId?: string;
  isPlatformContent?: boolean;
  sourceName: string;
  sourceUrl?: string;
  publishedAt: string;
  technicalReviewer?: string;
  text: string;
  embedding?: number[];
}

export interface RagCitation {
  docId: string;
  title: string;
  category: string;
  author: string;
  agentId?: string;
  isPlatformContent?: boolean;
  sourceName: string;
  sourceUrl?: string;
  publishedAt: string;
  technicalReviewer?: string;
  excerpt: string;
  score: number;
}

export interface RagSearchResult {
  citations: RagCitation[];
  hasSufficientContext: boolean;
  embeddingProvider: 'nvidia-nim' | 'lexical-semantic-fallback';
}

const PT_STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas', 'de', 'do', 'da', 'dos', 'das',
  'em', 'no', 'na', 'nos', 'nas', 'por', 'para', 'com', 'sem', 'sob', 'sobre', 'entre',
  'e', 'ou', 'mas', 'que', 'se', 'como', 'quando', 'onde', 'qual', 'quais', 'quem',
  'meu', 'minha', 'seu', 'sua', 'isso', 'isto', 'aquilo', 'esta', 'este', 'esse', 'essa',
  'sao', 'ser', 'estar', 'ter', 'fazer', 'pode', 'podem', 'mais', 'muito', 'muita', 'tambem',
  'ao', 'aos', 'pela', 'pelo', 'pelas', 'pelos', 'numa', 'num', 'ate', 'ja', 'nao', 'sim',
]);

const TEA_SYNONYMS: Record<string, string[]> = {
  escola: ['escolar', 'inclusao', 'pei', 'aee', 'professor', 'sala', 'matricula', 'mediador'],
  inclusao: ['escola', 'escolar', 'lbi', 'pei', 'aee', 'acessibilidade'],
  direitos: ['lei', 'bpc', 'loas', 'ciptea', 'berenice', 'romeo', 'plano', 'saude', 'beneficio'],
  bpc: ['beneficio', 'loas', 'inss', 'renda', 'assistencial', 'direitos'],
  ciptea: ['carteira', 'identificacao', 'prioridade', 'romeo', 'mion', 'direitos'],
  comunicacao: ['fala', 'caa', 'pecs', 'alternativa', 'fonoaudiologia', 'linguagem', 'prancha'],
  alimentacao: ['seletividade', 'alimentar', 'sensorial', 'textura', 'nutricao', 'comer'],
  sensorial: ['hipersensibilidade', 'som', 'barulho', 'luz', 'textura', 'integracao', 'terapia'],
  diagnostico: ['laudo', 'sus', 'avaliacao', 'pediatra', 'neuropediatra', 'primeiros', 'sinais'],
  terapia: ['fonoaudiologia', 'terapia', 'ocupacional', 'psicologia', 'intervencao', 'aba'],
};

function normalizeTokens(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ');

  const rawTokens = cleaned.split(/\s+/).filter((t) => t.length >= 2 && !PT_STOPWORDS.has(t));
  const expanded: string[] = [];
  for (const token of rawTokens) {
    expanded.push(token);
    const syns = TEA_SYNONYMS[token];
    if (syns) {
      for (const s of syns) expanded.push(s);
    }
  }
  return expanded;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function chunkDocument(doc: RagDocumentInput, chunkSize = 620, overlap = 120): RagChunk[] {
  const text = sanitizeText(doc.body);
  if (!text) return [];

  const chunks: RagChunk[] = [];
  let start = 0;
  let idx = 0;

  while (start < text.length) {
    let end = Math.min(text.length, start + chunkSize);
    if (end < text.length) {
      const lastPeriod = text.lastIndexOf('.', end);
      const lastSpace = text.lastIndexOf(' ', end);
      if (lastPeriod > start + 240) {
        end = lastPeriod + 1;
      } else if (lastSpace > start + 200) {
        end = lastSpace;
      }
    }

    const slice = text.slice(start, end).trim();
    if (slice.length > 0) {
      chunks.push({
        chunkId: `${doc.id}#${idx}`,
        docId: doc.id,
        title: doc.title,
        category: doc.category,
        author: doc.author,
        agentId: doc.agentId,
        isPlatformContent: doc.isPlatformContent,
        sourceName: doc.sourceName,
        sourceUrl: doc.sourceUrl,
        publishedAt: doc.publishedAt,
        technicalReviewer: doc.technicalReviewer,
        text: slice,
      });
      idx += 1;
    }

    if (end >= text.length) break;
    start = Math.max(start + 1, end - overlap);
  }

  return chunks;
}

const INITIAL_VERIFIED_CORPUS: RagDocumentInput[] = [
  {
    id: 'lib-lei-berenice-piana',
    title: 'Lei Berenice Piana (Lei nº 12.764/2012) e Direitos Fundamentais no TEA',
    category: 'Direitos e benefícios',
    author: 'Equipe Editorial Stella',
    sourceName: 'Presidência da República — Lei nº 12.764/2012',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2012/lei/l12764.htm',
    publishedAt: '2025-03-10',
    technicalReviewer: 'Dra. Mariana Albuquerque (Direito e Saúde)',
    body: 'A Lei nº 12.764/2012 instituiu a Política Nacional de Proteção dos Direitos da Pessoa com Transtorno do Espectro Autista. Para todos os efeitos legais, a pessoa com TEA é considerada pessoa com deficiência. A lei assegura diagnóstico precoce, atendimento multiprofissional no SUS, acesso a medicamentos, inclusão escolar em ensino regular com direito a acompanhante especializado quando comprovada a necessidade, e proíbe que escolas particulares ou públicas recusem matrícula em razão da deficiência, prevendo multa ao gestor escolar em caso de recusa.',
  },
  {
    id: 'lib-ciptea-romeo-mion',
    title: 'CIPTEA — Carteira de Identificação da Pessoa com Transtorno do Espectro Autista (Lei nº 13.977/2020)',
    category: 'Direitos e benefícios',
    author: 'Núcleo de Orientação Social',
    sourceName: 'Presidência da República — Lei nº 13.977/2020 (Lei Romeo Mion)',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l13977.htm',
    publishedAt: '2025-04-02',
    technicalReviewer: 'Assistente Social Cláudia Nogueira (CRESS)',
    body: 'A Lei Romeo Mion (Lei nº 13.977/2020) criou a CIPTEA em todo o território nacional para garantir atenção integral, pronto atendimento e prioridade no atendimento e no acesso aos serviços públicos e privados, em especial nas áreas de saúde, educação e assistência social. A emissão é gratuita pelos órgãos estaduais ou municipais competentes, mediante apresentação de requerimento, relatório médico com indicação do código da CID e documentos pessoais.',
  },
  {
    id: 'lib-inclusao-escolar-lbi-pei',
    title: 'Inclusão Escolar, LBI (Lei 13.146/2015), PEI e Atendimento Educacional Especializado (AEE)',
    category: 'Escola e inclusão',
    author: 'Coordenação Pedagógica Inclusiva',
    sourceName: 'Lei Brasileira de Inclusão (Lei 13.146/2015) e Política Nacional de Educação Especial (MEC)',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm',
    publishedAt: '2025-05-14',
    technicalReviewer: 'Profa. Renata Vasconcelos (Psicopedagogia)',
    body: 'A Lei Brasileira de Inclusão (LBI, Art. 27 e 28) garante sistema educacional inclusivo em todos os níveis, vedando a cobrança de valores adicionais de qualquer natureza nas mensalidades escolares para custear profissional de apoio ou adaptações. O Plano Educacional Individualizado (PEI) e o Atendimento Educacional Especializado (AEE) no contraturno ajudam a planejar objetivos pedagógicos, adaptações de avaliações, comunicação visual e apoio sensorial de forma colaborativa entre família e escola.',
  },
  {
    id: 'lib-bpc-loas',
    title: 'BPC/LOAS: Benefício de Prestação Continuada para Famílias de Pessoas com TEA',
    category: 'Direitos e benefícios',
    author: 'Núcleo de Orientação Social',
    sourceName: 'Lei Orgânica da Assistência Social — Lei nº 8.742/1993 e INSS',
    sourceUrl: 'https://www.planalto.gov.br/ccivil_03/leis/l8742.htm',
    publishedAt: '2025-06-01',
    technicalReviewer: 'Assistente Social Cláudia Nogueira (CRESS)',
    body: 'O Benefício de Prestação Continuada (BPC/LOAS) garante um salário mínimo mensal à pessoa com deficiência (incluindo TEA) que comprove não possuir meios de prover a própria manutenção nem de tê-la provida por sua família. Para solicitar no Meu INSS ou CRAS, é indispensável manter o CadÚnico atualizado e passar por avaliação médica e social do INSS. O BPC é benefício assistencial, não exige contribuição prévia ao INSS e não gera 13º salário.',
  },
  {
    id: 'lib-comunicacao-alternativa-caa',
    title: 'Comunicação Aumentativa e Alternativa (CAA): Mitos, Pranchas Visuais e Autonomia',
    category: 'Comunicação',
    author: 'Fga. Beatriz Monteiro',
    sourceName: 'Diretrizes de Atenção à Reabilitação da Pessoa com TEA — Ministério da Saúde',
    sourceUrl: 'https://bvsms.saude.gov.br/bvs/publicacoes/diretrizes_atencao_reabilitacao_pessoa_autismo.pdf',
    publishedAt: '2025-07-08',
    technicalReviewer: 'Fga. Beatriz Monteiro (CRFa)',
    body: 'A Comunicação Aumentativa e Alternativa (CAA) inclui gestos, pranchas de figuras, sistemas de troca de imagens e aplicativos vocalizadores. Evidências clínicas demonstram que introduzir a CAA precocemente NÃO atrasa nem impede a fala oral; pelo contrário, reduz frustrações, amplia a autonomia comunicativa e favorece o desenvolvimento da linguagem em crianças não falantes ou com fala minimamente funcional.',
  },
  {
    id: 'lib-seletividade-alimentar',
    title: 'Seletividade Alimentar e Processamento Sensorial no TEA: Acolhimento Sem Pressão',
    category: 'Alimentação',
    author: 'Equipe Multiprofissional',
    sourceName: 'Sociedade Brasileira de Pediatria (SBP) — Guia de Orientação às Famílias',
    sourceUrl: 'https://www.sbp.com.br/',
    publishedAt: '2025-08-19',
    technicalReviewer: 'TO Lucas Ferreira (CREFITO)',
    body: 'A seletividade alimentar em crianças autistas frequentemente está ligada a particularidades sensoriais (textura, temperatura, cheiro, cor dos alimentos), rigidez de rotina ou desconfortos gastrointestinais. Forçar a alimentação ou punir pode aumentar a aversão. O acompanhamento com terapia ocupacional com abordagem em integração sensorial, fonoaudiologia e nutrição infantil busca ampliar gradualmente o repertório alimentar respeitando os sinais da criança.',
  },
  {
    id: 'lib-primeiros-passos-diagnostico',
    title: 'Primeiros Passos Após a Suspeita ou Diagnóstico de TEA na Infância',
    category: 'Primeiros passos',
    author: 'Dra. Helena Duarte',
    sourceName: 'Ministério da Saúde — Linha de Cuidado para Atenção às Pessoas com TEA no SUS',
    sourceUrl: 'https://linhasdecuidado.saude.gov.br/portal/transtorno-do-espectro-autista/',
    publishedAt: '2025-09-12',
    technicalReviewer: 'Dr. Rafael Tavares (Neuropediatria)',
    body: 'Ao notar sinais de alerta no desenvolvimento social, comunicação ou interesses restritos, os responsáveis não precisam esperar um laudo fechado para iniciar estimulação precoce. No SUS, o acompanhamento começa na Unidade Básica de Saúde (UBS) com encaminhamento para CER (Centro Especializado em Reabilitação) ou CAPSi. Anotar situações do cotidiano, vídeos curtos de comportamentos típicos e dúvidas em lista facilita muito a consulta com pediatra ou neuropediatra.',
  },
];

export class RagEngine {
  private chunks: RagChunk[] = [];
  private readonly docs = new Map<string, RagDocumentInput>();
  private readonly customDocIds = new Set<string>();
  private readonly persistToDisk: boolean;

  constructor(options?: { persistToDisk?: boolean }) {
    this.persistToDisk = Boolean(options?.persistToDisk);
    for (const doc of INITIAL_VERIFIED_CORPUS) {
      this.ingestDocumentSync(doc);
    }
    this.syncPublishedCatalog(getPublishedEditorialCatalog());
    if (this.persistToDisk) {
      this.loadCustomDocsFromDisk();
    }
  }

  private loadCustomDocsFromDisk(): void {
    try {
      if (!fs.existsSync(RAG_CORPUS_PATH)) return;
      const items = JSON.parse(fs.readFileSync(RAG_CORPUS_PATH, 'utf-8')) as RagDocumentInput[];
      if (Array.isArray(items)) {
        for (const d of items) {
          if (d && d.id && d.body) {
            this.customDocIds.add(d.id);
            this.ingestDocumentSync(d);
          }
        }
      }
    } catch {
      // ignore corrupted corpus cache
    }
  }

  private saveCustomDocsToDisk(): void {
    if (!this.persistToDisk) return;
    try {
      const dir = path.dirname(RAG_CORPUS_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const customDocs = Array.from(this.customDocIds)
        .map((id) => this.docs.get(id))
        .filter((d): d is RagDocumentInput => Boolean(d));
      fs.writeFileSync(RAG_CORPUS_PATH, JSON.stringify(customDocs, null, 2), 'utf-8');
    } catch {
      // non-fatal disk persistence error
    }
  }

  ingestDocumentSync(doc: RagDocumentInput): number {
    this.docs.set(doc.id, doc);
    this.chunks = this.chunks.filter((c) => c.docId !== doc.id);
    const created = chunkDocument(doc);
    this.chunks.push(...created);
    return created.length;
  }

  async ingestDocument(doc: RagDocumentInput): Promise<{ chunkCount: number; usedNvidiaEmbeddings: boolean }> {
    this.docs.set(doc.id, doc);
    this.chunks = this.chunks.filter((c) => c.docId !== doc.id);
    const created = chunkDocument(doc);

    const apiKey = process.env.NVIDIA_API_KEY?.trim();
    let usedNvidiaEmbeddings = false;

    if (apiKey && created.length > 0) {
      try {
        const embeddings = await this.fetchNvidiaEmbeddings(
          created.map((c) => c.text),
          'passage',
          apiKey,
        );
        if (embeddings && embeddings.length === created.length) {
          created.forEach((c, idx) => {
            c.embedding = embeddings[idx];
          });
          usedNvidiaEmbeddings = true;
        }
      } catch {
        usedNvidiaEmbeddings = false;
      }
    }

    this.chunks.push(...created);
    this.customDocIds.add(doc.id);
    this.saveCustomDocsToDisk();
    return { chunkCount: created.length, usedNvidiaEmbeddings };
  }

  listDocuments(): RagDocumentInput[] {
    return Array.from(this.docs.values());
  }

  removeDocument(id: string): boolean {
    const existed = this.docs.delete(id);
    this.chunks = this.chunks.filter((c) => c.docId !== id);
    if (this.customDocIds.delete(id)) {
      this.saveCustomDocsToDisk();
    }
    return existed;
  }

  syncPublishedCatalog(
    items: EditorialCatalogItem[],
    now: Date = new Date(),
  ): { added: number; removed: number } {
    let added = 0;
    let removed = 0;
    for (const item of items) {
      const effective = resolveEffectiveEditorialStatus(item, now);
      if (effective !== 'published' || item.isOutdated) {
        if (this.removeDocument(item.id)) {
          removed += 1;
        }
        continue;
      }
      this.ingestDocumentSync({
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
      });
      added += 1;
    }
    return { added, removed };
  }

  private async fetchNvidiaEmbeddings(
    inputs: string[],
    inputType: 'passage' | 'query',
    apiKey: string,
  ): Promise<number[][] | null> {
    const baseUrl = (process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
    const model = process.env.NVIDIA_EMBEDDING_MODEL || 'nvidia/nv-embedqa-e5-v5';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(`${baseUrl}/embeddings`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          input: inputs,
          model,
          input_type: inputType,
          encoding_format: 'float',
          truncate: 'END',
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
      const vectors = (json.data ?? []).map((item) => item.embedding).filter((v): v is number[] => Array.isArray(v));
      return vectors.length === inputs.length ? vectors : null;
    } catch {
      clearTimeout(timer);
      return null;
    }
  }

  async search(query: string, topK = 3): Promise<RagSearchResult> {
    const cleanedQuery = sanitizeText(query);
    if (!cleanedQuery || this.chunks.length === 0) {
      return { citations: [], hasSufficientContext: false, embeddingProvider: 'lexical-semantic-fallback' };
    }

    const apiKey = process.env.NVIDIA_API_KEY?.trim();
    const chunksWithEmbeddings = this.chunks.filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0);
    let embeddingProvider: RagSearchResult['embeddingProvider'] = 'lexical-semantic-fallback';
    let queryVector: number[] | null = null;

    if (apiKey && chunksWithEmbeddings.length > 0) {
      const vecs = await this.fetchNvidiaEmbeddings([cleanedQuery], 'query', apiKey);
      if (vecs && vecs[0]) {
        queryVector = vecs[0];
        embeddingProvider = 'nvidia-nim';
      }
    }

    const rawQueryTokens = Array.from(
      new Set(
        cleanedQuery
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 2 && !PT_STOPWORDS.has(t)),
      ),
    );
    const expandedQuerySet = new Set(normalizeTokens(cleanedQuery));
    const rawQuerySet = new Set(rawQueryTokens);

    const scored = this.chunks.map((chunk) => {
      if (queryVector && chunk.embedding) {
        const sim = cosineSimilarity(queryVector, chunk.embedding);
        return { chunk, score: sim };
      }

      const chunkTokens = normalizeTokens(`${chunk.title} ${chunk.category} ${chunk.text}`);
      const chunkSet = new Set(chunkTokens);
      let overlapScore = 0;
      let rawMatchedCount = 0;
      for (const qt of expandedQuerySet) {
        if (chunkSet.has(qt)) {
          if (rawQuerySet.has(qt)) {
            rawMatchedCount += 1;
            overlapScore += 1.0;
          } else {
            overlapScore += 0.35;
          }
        }
      }

      const titleLower = chunk.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      let titleBonus = 0;
      for (const qt of expandedQuerySet) {
        if (titleLower.includes(qt)) {
          titleBonus += rawQuerySet.has(qt) ? 0.45 : 0.15;
        }
      }

      const denom = Math.max(1, Math.sqrt(Math.max(1, rawQuerySet.size)) * 2.2);
      const singleTokenPenalty = rawQuerySet.size >= 3 && rawMatchedCount < 2 ? 0.4 : 1;
      const lowCoveragePenalty =
        rawQuerySet.size >= 4 && rawMatchedCount < 3 && rawMatchedCount / rawQuerySet.size < 0.4
          ? 0.35
          : 1;
      const score = Number((((overlapScore + titleBonus) / denom) * singleTokenPenalty * lowCoveragePenalty).toFixed(4));
      return { chunk, score };
    });

    scored.sort((a, b) => b.score - a.score);

    const seenDocs = new Set<string>();
    const topCitations: RagCitation[] = [];

    for (const item of scored) {
      if (item.score < 0.22) continue;
      if (seenDocs.has(item.chunk.docId)) continue;
      seenDocs.add(item.chunk.docId);
      topCitations.push({
        docId: item.chunk.docId,
        title: item.chunk.title,
        category: item.chunk.category,
        author: item.chunk.author,
        agentId: item.chunk.agentId,
        isPlatformContent: item.chunk.isPlatformContent,
        sourceName: item.chunk.sourceName,
        sourceUrl: item.chunk.sourceUrl,
        publishedAt: item.chunk.publishedAt,
        technicalReviewer: item.chunk.technicalReviewer,
        excerpt: item.chunk.text.slice(0, 260) + (item.chunk.text.length > 260 ? '…' : ''),
        score: item.score,
      });
      if (topCitations.length >= topK) break;
    }

    return {
      citations: topCitations,
      hasSufficientContext: topCitations.length > 0,
      embeddingProvider,
    };
  }
}

export const ragEngine = new RagEngine({ persistToDisk: true });
