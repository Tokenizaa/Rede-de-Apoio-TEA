export const CHAT_PAGE_SIZE = 45;

export function mergeChronologicalMessages<T extends { id: string }>(older: T[], liveTail: T[]): T[] {
  if (older.length === 0) return liveTail;
  if (liveTail.length === 0) return older;
  const tailIds = new Set(liveTail.map((item) => item.id));
  const uniqueOlder = older.filter((item) => !tailIds.has(item.id));
  return [...uniqueOlder, ...liveTail];
}

export function normalizeMentionToken(value: string): string {
  return value
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export interface ActiveAtMentionMatch {
  query: string;
  startIndex: number;
  endIndex: number;
}

export function findActiveAtMentionQuery(
  text: string,
  caretPosition?: number,
): ActiveAtMentionMatch | null {
  const end = typeof caretPosition === 'number' && caretPosition >= 0 ? Math.min(caretPosition, text.length) : text.length;
  const slice = text.slice(0, end);
  const match = /(?:^|[\s(,.:;])@([^\s@]{0,40})$/.exec(slice);
  if (!match) return null;
  const query = match[1] ?? '';
  const startIndex = end - query.length - 1;
  if (startIndex < 0) return null;
  return {
    query,
    startIndex,
    endIndex: end,
  };
}

export function applyAtMentionReplacement(
  text: string,
  match: ActiveAtMentionMatch,
  mentionLabel: string,
): { nextText: string; nextCaret: number } {
  const cleanLabel = mentionLabel.trim();
  const prefix = text.slice(0, match.startIndex);
  const suffix = text.slice(match.endIndex);
  const inserted = `@${cleanLabel} `;
  const trimmedSuffix = suffix.startsWith(' ') ? suffix.slice(1) : suffix;
  const nextText = `${prefix}${inserted}${trimmedSuffix}`;
  return {
    nextText,
    nextCaret: prefix.length + inserted.length,
  };
}

export function extractMentionedUids(
  text: string,
  candidates: Array<{ uid: string; displayName: string }>,
  excludeUid?: string,
): string[] {
  const normalizedBody = normalizeMentionToken(text);
  if (!normalizedBody.includes('@')) return [];

  const sorted = [...candidates]
    .filter((c) => c.uid && c.uid !== excludeUid && c.displayName.trim().length > 0)
    .sort((a, b) => b.displayName.length - a.displayName.length);

  const matched = new Set<string>();

  for (const user of sorted) {
    const fullName = normalizeMentionToken(user.displayName);
    const firstName = fullName.split(/\s+/)[0] || '';
    if (!fullName) continue;

    const escapedFull = fullName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const fullPattern = new RegExp(`(?:^|[^\\w])${'@'}${escapedFull}(?=$|[\\s,.;:!?()\\]])`);
    if (fullPattern.test(normalizedBody)) {
      matched.add(user.uid);
      continue;
    }

    if (firstName.length >= 2) {
      const escapedFirst = firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const firstPattern = new RegExp(`(?:^|[^\\w])${'@'}${escapedFirst}(?=$|[\\s,.;:!?()\\]])`);
      if (firstPattern.test(normalizedBody)) {
        matched.add(user.uid);
      }
    }
  }

  return Array.from(matched);
}
