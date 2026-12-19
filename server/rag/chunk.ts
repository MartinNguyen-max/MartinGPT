import type { Block, Facts } from '../crawl/extract.ts';

export interface Chunk {
  url: string;
  title: string;
  content: string;
}

const TARGET = 450;
const MAX = 600;

function splitLong(text: string): string[] {
  if (text.length <= MAX) return [text];
  const parts: string[] = [];
  let current = '';
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if (current && current.length + sentence.length > TARGET) {
      parts.push(current);
      current = '';
    }
    current = current ? `${current} ${sentence}` : sentence;
    while (current.length > MAX) {
      const cut = current.lastIndexOf(' ', MAX);
      parts.push(current.slice(0, cut > 0 ? cut : MAX));
      current = current.slice(cut > 0 ? cut + 1 : MAX);
    }
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * One chunk per section, so the search can point at exactly the price list or the opening hours.
 * The heading carries its parents ("Priser > Klip"), and a section that is split keeps it on every piece.
 */
export function chunkPage(page: { url: string; title: string; blocks: Block[] }): Chunk[] {
  const chunks: Chunk[] = [];
  let path: { level: number; text: string }[] = [];
  let lines: string[] = [];
  let size = 0;

  const flush = () => {
    if (!lines.length) return;
    const heading = path.map((h) => h.text).join(' > ');
    chunks.push({ url: page.url, title: page.title, content: [heading && `## ${heading}`, ...lines].filter(Boolean).join('\n') });
    lines = [];
    size = 0;
  };

  for (const { level, text } of page.blocks) {
    if (level > 0) {
      flush();
      path = [...path.filter((h) => h.level < level), { level, text: text.slice(0, 120) }];
      continue;
    }
    for (const part of splitLong(text)) {
      if (size && size + part.length > TARGET) flush();
      lines.push(part);
      size += part.length + 1;
    }
  }
  flush();
  return chunks;
}

export const FACTS_HEADING = '## Kontakt og åbningstider for ';

/** Phone, e-mail, address and hours found anywhere on the site, gathered in one chunk. */
export function factsChunk(company: string, url: string, facts: Facts): Chunk | null {
  const lines = [
    facts.phones.length && `Telefon: ${facts.phones.join(', ')}`,
    facts.emails.length && `E-mail: ${facts.emails.join(', ')}`,
    facts.addresses.length && `Adresse: ${facts.addresses.join(' / ')}`,
    facts.openingHours.length && `Åbningstider:\n${facts.openingHours.join('\n')}`,
  ].filter(Boolean);
  if (!lines.length) return null;
  return { url, title: `Kontakt ${company}`, content: [`${FACTS_HEADING}${company}`, ...lines].join('\n') };
}
