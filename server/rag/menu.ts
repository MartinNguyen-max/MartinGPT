import type { MenuNode } from '../../shared/types.ts';
import { FACTS_HEADING } from './chunk.ts';

/**
 * The button bot: the site's own pages and sections as topics a visitor clicks through.
 * No AI is involved, so it costs nothing to run and can never say something the site doesn't.
 */

export interface MenuSource {
  company: string;
  /** In crawl order: key pages first. */
  pages: { url: string; title: string }[];
  /** Site chunks in crawl order, including the facts chunk. */
  chunks: { url: string; content: string }[];
  faqs: { question: string; answer: string }[];
}

export interface MenuItem {
  label: string;
  text?: string | undefined;
  url?: string | undefined;
  children: MenuItem[];
}

const PER_LEVEL = 8;
const LABEL = 56;
const TEXT = 650;

const clean = (text: string) => text.replace(/\s+/g, ' ').trim();

function shortLabel(text: string): string {
  const label = clean(text);
  if (label.length <= LABEL) return label;
  const cut = label.lastIndexOf(' ', LABEL - 1);
  return `${label.slice(0, cut > 20 ? cut : LABEL - 1)}…`;
}

/** Ends on a whole sentence where possible, so a cut answer still reads properly. */
export function shortText(text: string, max = TEXT): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  const head = trimmed.slice(0, max);
  const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'), head.lastIndexOf('! '), head.lastIndexOf('? '));
  if (sentence > max * 0.5) return `${head.slice(0, sentence + 1)} …`;
  return `${head.slice(0, head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : max)} …`;
}

function prettySegment(segment: string): string {
  let text = segment;
  try {
    text = decodeURIComponent(segment);
  } catch {
    // Keep the raw segment.
  }
  text = text.replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const pathOf = (url: string) => {
  try {
    return new URL(url).pathname.replace(/\/+$/, '') || '/';
  } catch {
    return '/';
  }
};

/** "Priser | Salon Saks" becomes "Priser"; the front page becomes "Om Salon Saks". */
export function pageLabel(title: string, url: string, company: string): string {
  const path = pathOf(url);
  if (path === '/') return shortLabel(`Om ${company}`);
  const name = company.toLowerCase();
  const parts = title.split(/\s+[|–—·•:-]\s+|\s*\|\s*/).map(clean).filter(Boolean);
  const own = (part: string) => part.toLowerCase().includes(name) || (part.length > 3 && name.includes(part.toLowerCase()));
  const pick = parts.find((part) => !own(part)) ?? prettySegment(path.split('/').at(-1) ?? '');
  return shortLabel(pick || title || path);
}

interface Section {
  label: string | null;
  lines: string[];
}

/** Splits a page's chunks back into its sections, in order. Split sections share their heading. */
function sections(chunks: { content: string }[]): Section[] {
  const result: Section[] = [];
  for (const { content } of chunks) {
    const [first = '', ...rest] = content.split('\n');
    const heading = first.startsWith('## ') ? first.slice(3).split(' > ').at(-1)!.trim() : null;
    const lines = heading === null ? [first, ...rest] : rest;
    const same = result.find((section) => section.label === heading);
    if (same) same.lines.push(...lines);
    else result.push({ label: heading, lines });
  }
  return result.filter((section) => section.lines.join(' ').trim().length >= 15);
}

function pageItem(page: { url: string; title: string }, chunks: { content: string }[], company: string): MenuItem | null {
  const label = pageLabel(page.title, page.url, company);
  const parts = sections(chunks);
  if (!parts.length) return null;
  const intro = parts.find((part) => part.label === null);
  const headed = parts.filter((part) => part.label !== null && part.label.toLowerCase() !== label.toLowerCase());
  const sameName = parts.find((part) => part.label?.toLowerCase() === label.toLowerCase());
  const lead = [intro, sameName].filter(Boolean).flatMap((part) => part!.lines).join('\n');
  if (!headed.length) return { label, text: shortText(lead), url: page.url, children: [] };
  if (headed.length === 1 && !lead) return { label, text: shortText(headed[0]!.lines.join('\n')), url: page.url, children: [] };
  return {
    label,
    text: lead ? shortText(lead, 320) : undefined,
    url: page.url,
    children: headed.map((part) => ({ label: shortLabel(part.label!), text: shortText(part.lines.join('\n')), url: page.url, children: [] })),
  };
}

function factItems(content: string): MenuItem[] {
  const lines = content.split('\n').slice(1);
  const hoursAt = lines.findIndex((line) => line.startsWith('Åbningstider:'));
  const hours = hoursAt >= 0 ? lines.slice(hoursAt + 1) : [];
  const contact = (hoursAt >= 0 ? lines.slice(0, hoursAt) : lines).filter(Boolean);
  const items: MenuItem[] = [];
  if (hours.length) items.push({ label: 'Åbningstider', text: hours.join('\n'), children: [] });
  if (contact.length) items.push({ label: 'Kontakt og adresse', text: contact.join('\n'), children: [] });
  return items;
}

/** Many pages under the same folder ("/produkter/...") become one topic. */
function groupPages(items: { item: MenuItem; url: string }[]): MenuItem[] {
  if (items.length <= PER_LEVEL) return items.map(({ item }) => item);
  const groups = new Map<string, { item: MenuItem; url: string }[]>();
  for (const entry of items) {
    const segment = pathOf(entry.url).split('/')[1] || '/';
    groups.set(segment, [...(groups.get(segment) ?? []), entry]);
  }
  return [...groups.entries()].flatMap(([segment, entries]) => {
    if (entries.length === 1 || segment === '/') return entries.map(({ item }) => item);
    const index = entries.find(({ url }) => pathOf(url) === `/${segment}`);
    return [{ label: index?.item.label ?? shortLabel(prettySegment(segment)), children: entries.map(({ item }) => item) }];
  });
}

/** Never more than a handful of buttons at once: the rest go under "Flere emner". */
function paginate(item: MenuItem): MenuItem {
  let children = item.children.map(paginate);
  if (children.length > PER_LEVEL) {
    const rest = children.slice(PER_LEVEL - 1);
    children = [...children.slice(0, PER_LEVEL - 1), paginate({ label: 'Flere emner', children: rest })];
  }
  return { ...item, children };
}

export function buildMenu({ company, pages, chunks, faqs }: MenuSource): MenuItem {
  const facts = chunks.find((chunk) => chunk.content.startsWith(FACTS_HEADING));
  const byUrl = new Map<string, { content: string }[]>();
  for (const chunk of chunks) {
    if (chunk === facts) continue;
    byUrl.set(chunk.url, [...(byUrl.get(chunk.url) ?? []), chunk]);
  }

  const seen = new Set<string>();
  const pageItems = pages.flatMap((page) => {
    const item = pageItem(page, byUrl.get(page.url) ?? [], company);
    const key = `${item?.label}\n${item?.text}`;
    if (!item || seen.has(key)) return [];
    seen.add(key);
    return [{ item, url: page.url }];
  });

  const faqItems: MenuItem[] = faqs.map((faq) => ({ label: shortLabel(faq.question), text: faq.answer, children: [] }));
  // A one-page site shows its sections right away instead of a single button.
  const pagesOrSections = groupPages(pageItems);
  const only = pagesOrSections.length === 1 ? pagesOrSections[0]! : null;
  const root: MenuItem = {
    label: company,
    children: [
      ...(facts ? factItems(facts.content) : []),
      ...(faqItems.length > 2 ? [{ label: 'Spørgsmål og svar', children: faqItems }] : faqItems),
      ...(only?.children.length
        ? [...(only.text ? [{ label: only.label, text: only.text, url: only.url, children: [] }] : []), ...only.children]
        : pagesOrSections),
    ],
  };
  return paginate(root);
}

/** Node ids are the path of positions from the top, such as "3.1". */
export function menuNode(root: MenuItem, id: string): MenuNode | null {
  let node: MenuItem | undefined = root;
  const path = id ? id.split('.') : [];
  for (const step of path) {
    if (!/^\d{1,3}$/.test(step)) return null;
    node = node.children[Number(step)];
    if (!node) return null;
  }
  return {
    id,
    label: node.label,
    ...(node.text && { text: node.text }),
    ...(node.url && { url: node.url }),
    children: node.children.map((child, i) => ({ id: path.length ? `${id}.${i}` : String(i), label: child.label })),
  };
}
