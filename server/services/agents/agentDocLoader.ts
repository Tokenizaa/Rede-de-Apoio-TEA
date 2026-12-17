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

export interface ParsedAgentDoc {
  agentId: string;
  filename: string;
  title: string;
  rawContent: string;
  sections: Record<string, string>;
}

const parsedCache = new Map<string, ParsedAgentDoc>();
const compiledCache = new Map<string, string>();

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

  const parsed: ParsedAgentDoc = {
    agentId,
    filename,
    title,
    rawContent,
    sections,
  };
  parsedCache.set(filename, parsed);
  return parsed;
}

function compactMarkdownSection(text: string, maxChars: number): string {
  if (!text) return '';
  const cleaned = text
    .replace(/\r/g, '')
    .replace(/^---$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length <= maxChars) return cleaned;

  const lines = cleaned.split('\n');
  const out: string[] = [];
  let total = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (total + trimmed.length + 1 > maxChars) break;
    out.push(trimmed);
    total += trimmed.length + 1;
  }
  return out.join('\n');
}

function extractAntiPatternRule(section8: string): string {
  if (!section8) return '';
  const markerIndex = section8.search(/###\s+Resposta inadequada/i);
  if (markerIndex === -1) return '';
  const slice = section8.slice(markerIndex).replace(/\n{3,}/g, '\n\n').trim();
  return compactMarkdownSection(slice, 520);
}

/**
 * Compila a documentação operacional do agente (docs/agents/*.md) para uso direto no prompt do runtime.
 * Prioriza domínio de conhecimento, método operacional, fluxos, comunicação, limites, colaboração,
 * antipadrões e critérios de qualidade sem transformar exemplos em respostas prontas engessadas.
 */
export function compileAgentDocContext(agentId: string): string {
  const filename = getAgentDocumentFilename(agentId);
  if (compiledCache.has(filename)) {
    return compiledCache.get(filename)!;
  }

  const parsed = parseAgentDocument(agentId);
  if (!parsed) {
    return '';
  }

  const blocks: Array<{ label: string; content: string }> = [
    {
      label: 'DOMÍNIO E NÍVEIS DE CERTEZA',
      content: compactMarkdownSection(parsed.sections['2'] ?? '', 680),
    },
    {
      label: 'MÉTODO DE ANÁLISE E RACIOCÍNIO',
      content: compactMarkdownSection(parsed.sections['3'] ?? '', 440),
    },
    {
      label: 'FLUXOS OPERACIONAIS DE ATENDIMENTO',
      content: compactMarkdownSection(parsed.sections['4'] ?? '', 620),
    },
    {
      label: 'PADRÃO ESPECÍFICO DE COMUNICAÇÃO',
      content: compactMarkdownSection(parsed.sections['5'] ?? '', 340),
    },
    {
      label: 'LIMITES INEGOCIÁVEIS E RESPONSABILIDADE',
      content: compactMarkdownSection(parsed.sections['6'] ?? '', 360),
    },
    {
      label: 'CRITÉRIOS DE COLABORAÇÃO E HANDOFF',
      content: compactMarkdownSection(parsed.sections['7'] ?? '', 360),
    },
    {
      label: 'ANTIPADRÃO PROIBIDO E CORREÇÃO DE QUALIDADE',
      content: extractAntiPatternRule(parsed.sections['8'] ?? ''),
    },
    {
      label: 'CRITÉRIOS DE QUALIDADE DA ENTREGA',
      content: compactMarkdownSection(parsed.sections['9'] ?? '', 300),
    },
  ];

  const compiled = [
    `DOCUMENTAÇÃO OPERACIONAL APLICADA (${parsed.filename} — ${parsed.title}):`,
    ...blocks
      .filter((b) => b.content.length > 0)
      .map((b) => `[${b.label}]\n${b.content}`),
  ].join('\n\n');

  compiledCache.set(filename, compiled);
  return compiled;
}

export function getLoadedAgentDocsSummary(): Array<{
  agentId: string;
  filename: string;
  loaded: boolean;
  sectionsPresent: string[];
  compiledChars: number;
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
    };
  });
}

export function clearAgentDocCacheForTesting(): void {
  parsedCache.clear();
  compiledCache.clear();
}
