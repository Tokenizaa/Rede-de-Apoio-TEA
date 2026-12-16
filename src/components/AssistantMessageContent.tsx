import React from 'react';

interface Props {
  content: string;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^\`]+\`)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={`${keyPrefix}-strong-${index}`} className="font-semibold">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={`${keyPrefix}-code-${index}`} className="rounded bg-black/5 dark:bg-white/10 px-1 py-0.5 text-[0.92em]">{part.slice(1, -1)}</code>;
    }
    return part;
  });
}

/**
 * Small, dependency-free renderer for the restrained Markdown subset used by
 * assistant messages. It renders text as React nodes (never HTML injection).
 */
export const AssistantMessageContent: React.FC<Props> = ({ content }) => {
  const lines = content.replace(/\r\n/g, '\n').trim().split('\n');
  const blocks: Array<{ type: 'paragraph' | 'heading' | 'ul' | 'ol'; lines: string[] }> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = line.match(/^#{1,3}\s+(.+)$/);
    const bullet = line.match(/^(?:[-*•])\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    const type = heading ? 'heading' : bullet ? 'ul' : numbered ? 'ol' : 'paragraph';
    const value = heading?.[1] ?? bullet?.[1] ?? numbered?.[1] ?? line;
    const last = blocks[blocks.length - 1];

    if (last?.type === type && type !== 'heading') {
      last.lines.push(value);
    } else {
      blocks.push({ type, lines: [value] });
    }
  }

  return (
    <div className="assistant-message-content space-y-3 text-[16px] sm:text-[16.5px] leading-[1.75] break-words">
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          return <h3 key={index} className="pt-1 text-[16px] font-semibold leading-snug">{renderInline(block.lines[0], `h-${index}`)}</h3>;
        }
        if (block.type === 'ul' || block.type === 'ol') {
          const List = block.type === 'ul' ? 'ul' : 'ol';
          return (
            <List key={index} className={`${block.type === 'ul' ? 'list-disc' : 'list-decimal'} pl-6 space-y-1.5 marker:text-[#008069] dark:marker:text-[#4DB69F]`}>
              {block.lines.map((line, itemIndex) => <li key={itemIndex} className="pl-1">{renderInline(line, `l-${index}-${itemIndex}`)}</li>)}
            </List>
          );
        }
        return <p key={index} className="whitespace-pre-wrap">{renderInline(block.lines.join(' '), `p-${index}`)}</p>;
      })}
    </div>
  );
};
