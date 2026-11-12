import type { ReactNode } from 'react';

// Renders the little Markdown a persona description section may hold: paragraphs, bullet or
// numbered lists, **bold** and *italics*. personaWriterOutputSchema already rejects headings, links,
// images and HTML, and everything here is React text, so nothing is ever injected as HTML.

const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((part, index) => {
    const key = `${index}-${part}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    return part;
  });

const listItem = /^\s*(?:[-*+]|\d+[.)])\s+/;

export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const blocks = text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      {blocks.map((block) => {
        const lines = block.split('\n');
        if (lines.every((line) => listItem.test(line))) {
          const ordered = /^\s*\d/.test(lines[0] ?? '');
          const items = lines.map((line) => (
            <li key={line}>{inline(line.replace(listItem, ''))}</li>
          ));
          return ordered ? (
            <ol key={block} className="m-0 flex list-decimal flex-col gap-1 pl-5">
              {items}
            </ol>
          ) : (
            <ul key={block} className="m-0 flex list-disc flex-col gap-1 pl-5">
              {items}
            </ul>
          );
        }
        return (
          <p key={block} className="m-0 text-pretty">
            {inline(lines.join(' '))}
          </p>
        );
      })}
    </div>
  );
}
