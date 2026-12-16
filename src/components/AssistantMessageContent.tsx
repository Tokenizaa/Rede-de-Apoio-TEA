import React from 'react';

interface Props {
  content: string;
}

type Block = { type: 'paragraph' | 'heading' | 'ul' | 'ol'; lines: string[] };

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^\`]+`)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={`${keyPrefix}-strong-${index}`} className="font-semibold text-[#173F35] dark:text-[#E4F3EC]">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={`${keyPrefix}-code-${index}`} className="rounded bg-black/5 dark:bg-white/10 px-1 py-0.5 text-[0.92em]">{part.slice(1, -1)}</code>;
    }
    return part;
  });
}

function splitReadableParagraph(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // If the model ignored Markdown paragraph breaks and returned one wall of text,
  // create readable groups of two sentences without putting every sentence on its own line.
  const sentences = trimmed.split(/(?<=[.!?])\s+(?=[A-ZÁÀÂÃÉÊÍÓÔÕÚÜÇ“"'(])/u);
  if (sentences.length < 4 || trimmed.length < 360) return [trimmed];

  const paragraphs: string[] = [];
  for (let index = 0; index < sentences.length; index += 2) {
    paragraphs.push(sentences.slice(index, index + 2).join(' ').trim());
  }
  return paragraphs;
}

function headingIcon(text: string): string {
  const value = text.toLocaleLowerCase('pt-BR');
  if (/atenção|importante|cuidado|risco|urgente/.test(value)) return '📌';
  if (/próxim|começ|passo|caminho|agora|fazer/.test(value)) return '🧭';
  if (/direito|lei|document|pedido|solicita|registro/.test(value)) return '⚖️';
  if (/escola|educa|aprendiz/.test(value)) return '🎓';
  if (/saúde|terapia|consulta|profissional/.test(value)) return '🩺';
  if (/comunica|rotina|dia a dia|casa/.test(value)) return '💬';
  if (/resumo|em poucas palavras|conclus/.test(value)) return '✨';
  return '💡';
}

/**
 * Readable assistant renderer. Blank lines are semantic paragraph boundaries;
 * headings and lists remain distinct, and long unformatted prose is gently split.
 */
export const AssistantMessageContent: React.FC<Props> = ({ content }) => {
  const normalized = content.replace(/\r\n?/g, '\n').trim();
  const sourceLines = normalized.split('\n');
  const blocks: Block[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (!paragraphLines.length) return;
    const text = paragraphLines.join(' ').replace(/\s+/g, ' ').trim();
    for (const paragraph of splitReadableParagraph(text)) {
      blocks.push({ type: 'paragraph', lines: [paragraph] });
    }
    paragraphLines = [];
  };

  for (const rawLine of sourceLines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      continue;
    }

    const heading = line.match(/^#{1,3}\s+(.+)$/);
    const bullet = line.match(/^(?:[-*•])\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);

    if (heading || bullet || numbered) {
      flushParagraph();
      const type = heading ? 'heading' : bullet ? 'ul' : 'ol';
      const value = heading?.[1] ?? bullet?.[1] ?? numbered?.[1] ?? line;
      const last = blocks[blocks.length - 1];
      if (last?.type === type && type !== 'heading') last.lines.push(value);
      else blocks.push({ type, lines: [value] });
      continue;
    }

    // A deliberate single line break from the model also starts a new paragraph.
    if (paragraphLines.length > 0) flushParagraph();
    paragraphLines.push(line);
  }
  flushParagraph();

  const longAnswer = blocks.filter((block) => block.type === 'paragraph').length >= 2 ||
    blocks.some((block) => block.type === 'heading' || block.type === 'ul' || block.type === 'ol');

  return (
    <div className="assistant-message-content space-y-4 text-[17px] sm:text-[17.5px] leading-[1.8] tracking-[0.005em] break-words">
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          const title = block.lines[0];
          const hasIcon = /^[\p{Extended_Pictographic}]/u.test(title);
          return (
            <h3 key={index} className="flex items-start gap-2 pt-2 text-[16.5px] font-bold leading-snug text-[#087A63] dark:text-[#75D6B9]">
              <span aria-hidden="true" className="shrink-0">{hasIcon ? '' : headingIcon(title)}</span>
              <span>{renderInline(title, `h-${index}`)}</span>
            </h3>
          );
        }
        if (block.type === 'ul' || block.type === 'ol') {
          const List = block.type === 'ul' ? 'ul' : 'ol';
          return (
            <List key={index} className={`${block.type === 'ul' ? 'list-disc' : 'list-decimal'} pl-6 space-y-2 marker:text-[#008069] dark:marker:text-[#4DB69F]`}>
              {block.lines.map((line, itemIndex) => <li key={itemIndex} className="pl-1">{renderInline(line, `l-${index}-${itemIndex}`)}</li>)}
            </List>
          );
        }
        return (
          <p key={index} className="whitespace-pre-wrap text-[#263B35] dark:text-[#E2EAE6]">
            {longAnswer && index === 0 ? <span aria-hidden="true" className="mr-1.5">💬</span> : null}
            {renderInline(block.lines[0], `p-${index}`)}
          </p>
        );
      })}
    </div>
  );
};
