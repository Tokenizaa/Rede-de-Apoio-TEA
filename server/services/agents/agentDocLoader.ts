import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const AGENT_DOC_FILES: Record<string, string> = {
  stella: 'helena-coordenacao.md',
  helena: 'helena-coordenacao.md',
  coordenadora: 'helena-coordenacao.md',
  'orientacao-geral': 'helena-coordenacao.md',
  'direitos-legislacao': 'marina-direitos.md',
  'educacao-inclusiva': 'rafael-educacao.md',
  'comunicacao-caa': 'clara-comunicacao-caa.md',
  'desenvolvimento-aprendizagem': 'miguel-desenvolvimento.md',
  'saude-terapias': 'beatriz-saude.md',
  'assistencia-social': 'joana-assistencia-social.md',
  'acolhimento-familiar': 'livia-acolhimento.md',
  'conhecimento-cientifico': 'andre-ciencia.md',
  'rede-servicos': 'camila-rede-servicos.md',
  'seguranca-protecao': 'daniel-protecao.md',
};

export const REQUIRED_DOC_SECTION_NUMBERS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export type DocSubsectionKind =
  | 'flow'
  | 'common'
  | 'complex'
  | 'insufficient'
  | 'referral'
  | 'anti_pattern'
  | 'other';

export interface AgentDocSubsection {
  heading: string;
  content: string;
  kind: DocSubsectionKind;
}

export interface ParsedAgentDoc {
  agentId: string;
  filename: string;
  title: string;
  rawContent: string;
  sections: Record<string, string>;
  flows: AgentDocSubsection[];
  examples: AgentDocSubsection[];
}

const parsedCache = new Map<string, ParsedAgentDoc>();
const compiledCoreCache = new Map<string, string>();

function resolveDocsDirectory(): string {
  const cwdPath = path.resolve(process.cwd(), 'docs/agents');
  if (fs.existsSync(cwdPath)) {
    return cwdPath;
  }
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, '../../../docs/agents');
}

export function getAgentDocumentFilename(agentId: string): string {
  return AGENT_DOC_FILES[agentId] ?? 'helena-coordenacao.md';
}

function normalizeSectionKey(headingText: string): string {
  const numMatch = headingText.trim().match(/^(\d+)\./);
  if (numMatch) {
    return numMatch[1];
  }
  return headingText.trim().toLowerCase();
}

function classifySubsectionKind(sectionNum: string, heading: string): DocSubsectionKind {
  if (sectionNum === '4') return 'flow';
  const lower = heading.toLocaleLowerCase('pt-BR');
  if (/resposta inadequada/i.test(lower)) return 'anti_pattern';
  if (/atendimento comum/i.test(lower)) return 'common';
  if (/situa[çc][ãa]o complexa/i.test(lower)) return 'complex';
  if (/informa[çc][ãa]o insuficiente/i.test(lower)) return 'insufficient';
  if (/encaminhamento/i.test(lower)) return 'referral';
  return 'other';
}

function parseH3Subsections(sectionBody: string, sectionNum: string): AgentDocSubsection[] {
  if (!sectionBody) return [];
  const lines = sectionBody.split(/\r?\n/);
  const items: AgentDocSubsection[] = [];
  let currentHeading = '';
  let buffer: string[] = [];

  for (const line of lines) {
    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      if (currentHeading) {
        items.push({
          heading: currentHeading,
          content: buffer.join('\n').replace(/^---$/gm, '').trim(),
          kind: classifySubsectionKind(sectionNum, currentHeading),
        });
      }
      currentHeading = h3[1].trim();
      buffer = [];
    } else if (currentHeading) {
      buffer.push(line);
    }
  }
  if (currentHeading) {
    items.push({
      heading: currentHeading,
      content: buffer.join('\n').replace(/^---$/gm, '').trim(),
      kind: classifySubsectionKind(sectionNum, currentHeading),
    });
  }
  return items.filter((item) => item.content.length > 0);
}

export function parseAgentDocument(agentId: string): ParsedAgentDoc | null {
  const filename = getAgentDocumentFilename(agentId);
  if (parsedCache.has(filename)) {
    const cached = parsedCache.get(filename)!;
    return { ...cached, agentId };
  }

  const docsDir = resolveDocsDirectory();
  const fullPath = path.join(docsDir, filename);
  if (!fs.existsSync(fullPath)) {
    return null;
  }

  const rawContent = fs.readFileSync(fullPath, 'utf-8');
  const lines = rawContent.split(/\r?\n/);
  const titleLine = lines.find((line) => line.startsWith('# ')) ?? `# ${filename}`;
  const title = titleLine.replace(/^#\s+/, '').trim();

  const sections: Record<string, string> = {};
  let currentKey = '';
  let buffer: string[] = [];

  for (const line of lines) {
    const h2Match = line.match(/^##\s+(.+)$/);
    if (h2Match) {
      if (currentKey) {
        sections[currentKey] = buffer.join('\n').trim();
      }
      currentKey = normalizeSectionKey(h2Match[1]);
      buffer = [];
    } else if (currentKey) {
      buffer.push(line);
    }
  }
  if (currentKey) {
    sections[currentKey] = buffer.join('\n').trim();
  }

  const flows = parseH3Subsections(sections['4'] ?? '', '4');
  const examples = parseH3Subsections(sections['8'] ?? '', '8');

  const parsed: ParsedAgentDoc = {
    agentId,
    filename,
    title,
    rawContent,
    sections,
    flows,
    examples,
  };
  parsedCache.set(filename, parsed);
  return parsed;
}

function cleanSectionText(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/^---$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Compila o núcleo operacional permanente do agente (100% integral, sem cortes arbitrários):
 * - Domínio de conhecimento e níveis de certeza (seção 2)
 * - Método de análise e raciocínio operacional (seção 3)
 * - Índice completo dos fluxos disponíveis (seção 4 — fluxos completos entram dinamicamente conforme intenção)
 * - Padrões de comunicação (seção 5)
 * - Limites e responsabilidade (seção 6)
 * - Critérios de colaboração e handoff (seção 7)
 * - Antipadrão proibido e correção de qualidade (seção 8)
 * - Critérios de qualidade da entrega (seção 9)
 */
export function compileAgentDocContext(agentId: string): string {
  const filename = getAgentDocumentFilename(agentId);
  if (compiledCoreCache.has(filename)) {
    return compiledCoreCache.get(filename)!;
  }

  const parsed = parseAgentDocument(agentId);
  if (!parsed) {
    return '';
  }

  const flowIndex = parsed.flows
    .map((flow) => `- ${flow.heading}`)
    .join('\n');

  const antiPatternExample = parsed.examples.find((ex) => ex.kind === 'anti_pattern');

  const blocks: Array<{ label: string; content: string }> = [
    {
      label: 'DOMÍNIO DE CONHECIMENTO E NÍVEIS DE CERTEZA',
      content: cleanSectionText(parsed.sections['2'] ?? ''),
    },
    {
      label: 'MÉTODO DE ANÁLISE E RACIOCÍNIO OPERACIONAL',
      content: cleanSectionText(parsed.sections['3'] ?? ''),
    },
    {
      label: 'MAPA DE FLUXOS DE ATENDIMENTO DISPONÍVEIS',
      content: flowIndex,
    },
    {
      label: 'PADRÃO ESPECÍFICO DE COMUNICAÇÃO',
      content: cleanSectionText(parsed.sections['5'] ?? ''),
    },
    {
      label: 'LIMITES INEGOCIÁVEIS E RESPONSABILIDADE',
      content: cleanSectionText(parsed.sections['6'] ?? ''),
    },
    {
      label: 'CRITÉRIOS DE COLABORAÇÃO E HANDOFF',
      content: cleanSectionText(parsed.sections['7'] ?? ''),
    },
    {
      label: 'ANTIPADRÃO PROIBIDO E VERSÃO CORRIGIDA',
      content: antiPatternExample
        ? `### ${antiPatternExample.heading}\n${antiPatternExample.content}`
        : '',
    },
    {
      label: 'CRITÉRIOS DE QUALIDADE DA ENTREGA',
      content: cleanSectionText(parsed.sections['9'] ?? ''),
    },
  ];

  const compiled = [
    `NÚCLEO OPERACIONAL INTEGRAL (${parsed.filename} — ${parsed.title}):`,
    ...blocks
      .filter((b) => b.content.length > 0)
      .map((b) => `[${b.label}]\n${b.content}`),
  ].join('\n\n');

  compiledCoreCache.set(filename, compiled);
  return compiled;
}

const PT_STOPWORDS = new Set([
  'para', 'como', 'qual', 'quais', 'quem', 'onde', 'quando', 'porque', 'sobre', 'entre',
  'esta', 'este', 'essa', 'esse', 'isso', 'aqui', 'muito', 'mais', 'menos', 'ainda', 'mesmo',
  'meu', 'minha', 'meus', 'minhas', 'filho', 'filha', 'crianca', 'voce', 'voces', 'estou',
  'esta', 'sao', 'tem', 'tenho', 'pode', 'posso', 'quero', 'preciso', 'fazer', 'ajuda',
  'com', 'sem', 'por', 'uma', 'uns', 'umas', 'dos', 'das', 'nos', 'nas', 'pelo', 'pela',
]);

function tokenizeForMatching(text: string): string[] {
  const normalized = text
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ');

  return Array.from(
    new Set(
      normalized
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && !PT_STOPWORDS.has(t)),
    ),
  );
}

function scoreSubsectionByIntent(
  subsection: AgentDocSubsection,
  queryTokens: string[],
  rawQueryNormalized: string,
): number {
  const headingNorm = subsection.heading
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const contentNorm = subsection.content
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  let score = 0;
  for (const token of queryTokens) {
    if (headingNorm.includes(token)) score += 3;
    else if (contentNorm.includes(token)) score += 1;
  }

  // Sinais estruturais de intenção para seleção inteligente de exemplos e fluxos
  const isRiskQuery = /\b(violencia|abuso|agress|neglig|maus tratos|suicid|machucar|ameaca|emergencia|disque 100|risco)\b/.test(
    rawQueryNormalized,
  );
  const isShortOrVague = queryTokens.length <= 4;
  const isComplex = rawQueryNormalized.length >= 90 || queryTokens.length >= 9;
  const hasReferralCue = /\b(chamar|chame|encaminh|outro especialista|junto com|tambem quero|alem de)\b/.test(
    rawQueryNormalized,
  );
  const isTeamQuery = /\b(equipe|profissionais|especialistas|agentes|colaboracao|quem pode ajudar)\b/.test(
    rawQueryNormalized,
  );

  if (subsection.kind === 'flow') {
    if (isRiskQuery && /excepcional|risco|urgente|violencia|autoagressao/.test(headingNorm)) score += 6;
    if (isTeamQuery && /equipe|profissionais/.test(headingNorm)) score += 8;
  } else if (subsection.kind === 'insufficient' && isShortOrVague) {
    score += 4;
  } else if (subsection.kind === 'complex' && isComplex) {
    score += 3;
  } else if (subsection.kind === 'referral' && hasReferralCue) {
    score += 4;
  }

  return score;
}

/**
 * Seleciona dinamicamente os fluxos completos (seção 4) e exemplos operacionais pertinentes (seção 8)
 * conforme a intenção da mensagem atual e o histórico recente, evitando cortes cegos e mantendo
 * exemplos como referências comportamentais (não respostas prontas).
 */
export function compileContextualDocAddendum(params: {
  agentId: string;
  question: string;
  historyText?: string;
  maxFlows?: number;
  maxExamples?: number;
}): string {
  const parsed = parseAgentDocument(params.agentId);
  if (!parsed) return '';

  const combinedInput = [params.question, params.historyText ?? ''].filter(Boolean).join(' ');
  const rawQueryNormalized = combinedInput
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const queryTokens = tokenizeForMatching(combinedInput);

  const maxFlows = params.maxFlows ?? 2;
  const maxExamples = params.maxExamples ?? 3;

  const rankedFlows = parsed.flows
    .map((flow, index) => ({
      flow,
      index,
      score: scoreSubsectionByIntent(flow, queryTokens, rawQueryNormalized),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const selectedFlows = rankedFlows.slice(0, maxFlows).map((item) => item.flow);

  // Nunca incluímos o anti_pattern aqui porque ele já faz parte do núcleo permanente.
  const behavioralExamples = parsed.examples.filter((ex) => ex.kind !== 'anti_pattern');
  const rankedExamples = behavioralExamples
    .map((example, index) => ({
      example,
      index,
      score: scoreSubsectionByIntent(example, queryTokens, rawQueryNormalized),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const selectedExamples: AgentDocSubsection[] = [];
  for (const item of rankedExamples) {
    if (selectedExamples.length >= maxExamples) break;
    selectedExamples.push(item.example);
  }

  // Garante presença de pelo menos um exemplo de informação insuficiente em perguntas curtas
  if (queryTokens.length <= 4) {
    const insufficient = behavioralExamples.find((ex) => ex.kind === 'insufficient');
    if (insufficient && !selectedExamples.includes(insufficient)) {
      selectedExamples[selectedExamples.length - 1] = insufficient;
    }
  }

  const sections: string[] = [];

  if (selectedFlows.length > 0) {
    sections.push(
      `FLUXOS SELECIONADOS PARA ESTE ATENDIMENTO (${parsed.filename}):\n` +
        selectedFlows.map((f) => `### ${f.heading}\n${f.content}`).join('\n\n'),
    );
  }

  if (selectedExamples.length > 0) {
    sections.push(
      `EXEMPLOS DE REFERÊNCIA COMPORTAMENTAL (ADAPTE AO CASO REAL DA FAMÍLIA — NÃO COPIE LITERALMENTE):\n` +
        selectedExamples.map((ex) => `### ${ex.heading}\n${ex.content}`).join('\n\n'),
    );
  }

  return sections.join('\n\n');
}

export function auditAgentDocTransmission(agentId: string): {
  agentId: string;
  filename: string;
  fullChars: number;
  coreChars: number;
  coreRatio: number;
  missingCoreSections: string[];
  totalFlows: number;
  totalExamples: number;
} {
  const parsed = parseAgentDocument(agentId);
  const core = compileAgentDocContext(agentId);
  if (!parsed) {
    return {
      agentId,
      filename: getAgentDocumentFilename(agentId),
      fullChars: 0,
      coreChars: 0,
      coreRatio: 0,
      missingCoreSections: ['2', '3', '5', '6', '7', '9'],
      totalFlows: 0,
      totalExamples: 0,
    };
  }

  const requiredCore = ['2', '3', '5', '6', '7', '9'];
  const missingCoreSections = requiredCore.filter((sec) => {
    const raw = cleanSectionText(parsed.sections[sec] ?? '');
    return raw.length > 0 && !core.includes(raw);
  });

  return {
    agentId,
    filename: parsed.filename,
    fullChars: parsed.rawContent.length,
    coreChars: core.length,
    coreRatio: parsed.rawContent.length > 0 ? core.length / parsed.rawContent.length : 0,
    missingCoreSections,
    totalFlows: parsed.flows.length,
    totalExamples: parsed.examples.length,
  };
}

export function getLoadedAgentDocsSummary(): Array<{
  agentId: string;
  filename: string;
  loaded: boolean;
  sectionsPresent: string[];
  compiledChars: number;
  totalFlows: number;
  totalExamples: number;
}> {
  const canonicalIds = [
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

  return canonicalIds.map((agentId) => {
    const parsed = parseAgentDocument(agentId);
    const compiled = compileAgentDocContext(agentId);
    return {
      agentId,
      filename: getAgentDocumentFilename(agentId),
      loaded: Boolean(parsed),
      sectionsPresent: parsed ? Object.keys(parsed.sections) : [],
      compiledChars: compiled.length,
      totalFlows: parsed?.flows.length ?? 0,
      totalExamples: parsed?.examples.length ?? 0,
    };
  });
}

export interface ModularAgentDocs {
  agents: string;
  soul: string;
  heartbeat: string;
  tools: string;
  skills: Record<string, string>;
}

let cachedModularStellaDocs: ModularAgentDocs | null = null;

function readOptionalFile(filePath: string): string {
  try {
    if (!fs.existsSync(filePath)) return '';
    return fs.readFileSync(filePath, 'utf-8').trim();
  } catch {
    return '';
  }
}

export function loadModularStellaDocs(): ModularAgentDocs {
  if (cachedModularStellaDocs) return cachedModularStellaDocs;
  const baseDir = path.join(resolveDocsDirectory(), 'modular', 'stella');
  const skillsDir = path.join(baseDir, 'SKILLS');
  const skills: Record<string, string> = {};

  if (fs.existsSync(skillsDir)) {
    for (const entry of fs.readdirSync(skillsDir)) {
      if (entry.endsWith('.md')) {
        const key = entry.replace(/\.md$/, '');
        const content = readOptionalFile(path.join(skillsDir, entry));
        if (content) skills[key] = content;
      }
    }
  }

  cachedModularStellaDocs = {
    agents: readOptionalFile(path.join(baseDir, 'AGENTS.md')),
    soul: readOptionalFile(path.join(baseDir, 'SOUL.md')),
    heartbeat: readOptionalFile(path.join(baseDir, 'HEARTBEAT.md')),
    tools: readOptionalFile(path.join(baseDir, 'TOOLS.md')),
    skills,
  };
  return cachedModularStellaDocs;
}

export function compileModularStellaSynthesisContext(options?: {
  includeSchoolCrisisSkill?: boolean;
}): string {
  const docs = loadModularStellaDocs();
  const blocks: string[] = [];
  if (docs.agents) blocks.push(docs.agents);
  if (docs.soul) blocks.push(docs.soul);
  if (docs.heartbeat) blocks.push(docs.heartbeat);
  if (docs.skills['sintese-multidisciplinar']) {
    blocks.push(docs.skills['sintese-multidisciplinar']);
  }
  if (options?.includeSchoolCrisisSkill && docs.skills['plano-crise-escolar']) {
    blocks.push(docs.skills['plano-crise-escolar']);
  }
  return blocks.join('\n\n');
}

export function clearAgentDocCacheForTesting(): void {
  parsedCache.clear();
  compiledCoreCache.clear();
  cachedModularStellaDocs = null;
}

