export interface ContentScreeningResult {
  allowed: boolean;
  flagged: boolean;
  severity: 'none' | 'warning' | 'blocked';
  reasons: string[];
  emergencyGuidance?: string;
}

const PROHIBITED_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /\b(cura milagrosa do autismo|mms para autismo|dióxido de cloro|di[oó]xido de cloro|terapia de quelação milagrosa)\b/i,
    reason: 'Conteúdo com alegação perigosa ou substância sem comprovação científica que coloca crianças em risco.',
  },
  {
    regex: /\b(odeio autistas|autista é atrasado|aberração|retardo mental como ofensa|escória)\b/i,
    reason: 'Discurso discriminatório, ofensivo ou capacitista incompatível com as diretrizes da comunidade.',
  },
  {
    regex: /\b(pare de dar o remédio|suspenda toda medicação agora|abandone o médico)\b/i,
    reason: 'Orientação direta para interrupção de tratamento médico sem avaliação profissional.',
  },
  {
    regex: /\b(compre já|clique no link|ganhe dinheiro fácil|aposta esportiva|tigrinho|pix premiado)\b/i,
    reason: 'Conteúdo caracterizado como spam ou divulgação comercial não autorizada.',
  },
];

const EMERGENCY_PATTERNS: RegExp[] = [
  /\b(suic[ií]dio|tirar a pr[oó]pria vida|não aguentei mais viver|me machucar|autoagress[aã]o)\b/i,
  /\b(viol[êe]ncia dom[eé]stica|abuso infantil|espancamento|agress[aã]o contra crian[çc]a)\b/i,
];

const SENSITIVE_PII_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/,
    reason: 'Possível número de CPF detectado em texto público. Por proteção da LGPD, remova documentos pessoais.',
  },
  {
    regex: /\b(rua|avenida|av\.|travessa)\s+[a-zá-ú0-9\s]+,\s*n[º°]?\s*\d+/i,
    reason: 'Possível endereço residencial completo detectado. Evite publicar endereços de crianças ou famílias.',
  },
];

export function sanitizeText(input: string): string {
  return input
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/javascript:/gi, '')
    .trim();
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl) return true;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return rawUrl.startsWith('/api/uploads/') || rawUrl.startsWith('/src/assets/');
  }
}

export function screenContent(text: string): ContentScreeningResult {
  const normalized = sanitizeText(text);
  const reasons: string[] = [];

  for (const rule of PROHIBITED_PATTERNS) {
    if (rule.regex.test(normalized)) {
      reasons.push(rule.reason);
    }
  }

  if (reasons.length > 0) {
    return {
      allowed: false,
      flagged: true,
      severity: 'blocked',
      reasons,
    };
  }

  const isEmergency = EMERGENCY_PATTERNS.some((rx) => rx.test(normalized));
  if (isEmergency) {
    return {
      allowed: true,
      flagged: true,
      severity: 'warning',
      reasons: ['Conteúdo sensível relacionado a crise emocional ou situação de risco detectado.'],
      emergencyGuidance:
        'Se você ou alguém próximo estiver em situação de risco imediato ou sofrimento intenso, procure apoio humano agora: CVV (ligue 188, gratuito 24h), SAMU (192), Polícia Militar (190) ou Disque 100 (Direitos Humanos). Você não está sozinho(a).',
    };
  }

  const piiWarnings: string[] = [];
  for (const pii of SENSITIVE_PII_PATTERNS) {
    if (pii.regex.test(normalized)) {
      piiWarnings.push(pii.reason);
    }
  }

  if (piiWarnings.length > 0) {
    return {
      allowed: false,
      flagged: true,
      severity: 'blocked',
      reasons: piiWarnings,
    };
  }

  return {
    allowed: true,
    flagged: false,
    severity: 'none',
    reasons: [],
  };
}

export function minimizePromptForExternalAI(text: string): string {
  return sanitizeText(text)
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[e-mail omitido]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[documento omitido]')
    .replace(/\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?\d{4,5}-?\d{4}\b/g, '[telefone omitido]');
}
