import { load, type CheerioAPI } from 'cheerio';
import type { AnyNode, Element } from 'domhandler';

export interface Block {
  /** 1-6 for headings, 0 for body text. */
  level: number;
  text: string;
}

export interface ExtractedPage {
  title: string;
  siteName: string;
  blocks: Block[];
  facts: Facts;
  links: string[];
  noindex: boolean;
}

export interface Facts {
  phones: string[];
  emails: string[];
  addresses: string[];
  openingHours: string[];
}

const REMOVE = [
  'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas', 'nav', 'dialog', 'select', 'button',
  '[aria-hidden="true"]', '[hidden]', '[role="navigation"]', '[role="dialog"]',
  '[id*="cookie" i]', '[class*="cookie" i]', '[id*="consent" i]', '[class*="consent" i]', '#CybotCookiebotDialog',
].join(',');

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'dd', 'details', 'div', 'dl', 'dt', 'fieldset', 'figcaption',
  'figure', 'footer', 'form', 'header', 'hr', 'li', 'main', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'thead', 'ul',
]);

const clean = (text: string) => text.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
const unique = (list: string[]) => [...new Set(list.map(clean).filter(Boolean))];

/** Cloudflare hides e-mail addresses as XOR-ed hex in data-cfemail. */
function decodeCloudflareEmail(hex: string): string {
  const key = parseInt(hex.slice(0, 2), 16);
  let email = '';
  for (let i = 2; i < hex.length; i += 2) email += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return email;
}

/** Menus that aren't marked up as <nav>. Lists with prices or other numbers are kept. */
function removeMenus($: CheerioAPI): void {
  $('header, [class*="menu" i], [id*="menu" i], [class*="nav" i], [id*="nav" i]')
    .find('ul, ol, div')
    .addBack('ul, ol, div')
    .each((_, element) => {
      const links = $(element).find('a');
      const text = clean($(element).text());
      const linked = links.toArray().reduce((sum, a) => sum + clean($(a).text()).length, 0);
      if (links.length >= 3 && !/\d/.test(text) && linked > text.length * 0.85) $(element).remove();
    });
}

function toBlocks($: CheerioAPI): Block[] {
  const blocks: Block[] = [];
  let line = '';

  const flush = (level = 0) => {
    const text = clean(line);
    line = '';
    if (text && blocks.at(-1)?.text !== text) blocks.push({ level, text });
  };

  const visit = (node: AnyNode) => {
    if (node.type === 'text') {
      line += node.data;
      return;
    }
    if (node.type !== 'tag') return;
    const element = node as Element;
    const tag = element.tagName;

    const heading = /^h([1-6])$/.exec(tag);
    if (heading || tag === 'summary') {
      flush();
      // "Bestil parkering hjemmefra<br>og spar" must not become "hjemmefraog".
      $(element).find('br').replaceWith(' ');
      line = $(element).text();
      flush(heading ? Number(heading[1]) : 3);
      return;
    }
    if (tag === 'tr') {
      flush();
      const cells = $(element).children('th,td').toArray().map((cell) => clean($(cell).text())).filter(Boolean);
      line = cells.length === 2 ? `${cells[0]!.replace(/:$/, '')}: ${cells[1]}` : cells.join(' | ');
      flush();
      return;
    }
    if (tag === 'br') {
      flush();
      return;
    }
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) flush();
    for (const child of element.children) visit(child);
    if (isBlock) flush();
    else line += ' ';
  };

  const body = $('body').get(0);
  if (body) visit(body);
  flush();
  return blocks;
}

const DAYS: Record<string, string> = {
  monday: 'mandag', tuesday: 'tirsdag', wednesday: 'onsdag', thursday: 'torsdag', friday: 'fredag',
  saturday: 'lørdag', sunday: 'søndag',
  mo: 'mandag', tu: 'tirsdag', we: 'onsdag', th: 'torsdag', fr: 'fredag', sa: 'lørdag', su: 'søndag',
};
const dayName = (day: unknown) => {
  const key = String(day).split('/').pop()!.toLowerCase();
  return DAYS[key] ?? key;
};

type Json = Record<string, unknown>;
const asArray = (value: unknown): unknown[] => (value == null ? [] : Array.isArray(value) ? value : [value]);

/** Reads schema.org data, which is usually the most reliable place for hours, address and FAQs. */
function readStructuredData($: CheerioAPI, facts: Facts): Block[] {
  const blocks: Block[] = [];

  const visit = (value: unknown, depth = 0) => {
    if (depth > 6 || value == null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    const item = value as Json;
    if (typeof item.telephone === 'string') facts.phones.push(item.telephone);
    if (typeof item.email === 'string') facts.emails.push(item.email.replace(/^mailto:/i, ''));

    for (const address of asArray(item.address)) {
      if (typeof address === 'string') facts.addresses.push(address);
      else if (address && typeof address === 'object') {
        const a = address as Json;
        const city = [a.postalCode, a.addressLocality].filter(Boolean).join(' ');
        const full = [a.streetAddress, city].filter(Boolean).join(', ');
        if (a.streetAddress) facts.addresses.push(full);
      }
    }
    for (const spec of asArray(item.openingHoursSpecification)) {
      const s = spec as Json;
      if (!s?.opens || !s.closes) continue;
      const days = asArray(s.dayOfWeek).map(dayName).join(', ');
      const time = (t: unknown) => String(t).slice(0, 5);
      if (days) facts.openingHours.push(`${days}: ${time(s.opens)}-${time(s.closes)}`);
    }
    for (const hours of asArray(item.openingHours)) {
      if (typeof hours === 'string') {
        facts.openingHours.push(hours.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su)\b/g, (d) => dayName(d)));
      }
    }
    if (item['@type'] === 'Question' && typeof item.name === 'string') {
      const answer = (asArray(item.acceptedAnswer)[0] as Json | undefined)?.text;
      if (typeof answer === 'string') {
        blocks.push({ level: 3, text: clean(item.name) }, { level: 0, text: clean(load(answer).text()) });
      }
    }
    for (const key of ['@graph', 'mainEntity', 'itemListElement', 'publisher', 'location', 'department']) {
      visit(item[key], depth + 1);
    }
  };

  $('script[type="application/ld+json"]').each((_, script) => {
    try {
      visit(JSON.parse($(script).text()));
    } catch {
      // Broken JSON-LD is common and never worth failing a page for.
    }
  });
  return blocks;
}

const PHONE = /(?:\+45[\s.]?)?\b\d{2}[\s.]?\d{2}[\s.]?\d{2}[\s.]?\d{2}\b/g;
const PHONE_CONTEXT = /(tlf|telefon|mobil|ring|phone|\+45)/i;

export function extractPage(html: string, baseUrl: string): ExtractedPage {
  const $ = load(html);
  const facts: Facts = { phones: [], emails: [], addresses: [], openingHours: [] };

  const links: string[] = [];
  const base = $('base[href]').attr('href');
  const linkBase = base && URL.canParse(base, baseUrl) ? new URL(base, baseUrl).href : baseUrl;
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href')!.trim();
    if (/^tel:/i.test(href)) facts.phones.push(safeDecode(href.slice(4)));
    else if (/^mailto:/i.test(href)) facts.emails.push(safeDecode(href.slice(7).split('?')[0]!));
    else if ($(a).attr('rel')?.includes('nofollow')) return;
    else if (URL.canParse(href, linkBase)) links.push(new URL(href, linkBase).href);
  });
  $('[data-cfemail]').each((_, el) => {
    const email = decodeCloudflareEmail($(el).attr('data-cfemail')!);
    facts.emails.push(email);
    $(el).text(email);
  });

  const title = clean($('title').first().text()) || clean($('h1').first().text()) || baseUrl;
  const siteName = clean($('meta[property="og:site_name"]').attr('content') ?? '');
  const description = clean($('meta[name="description"]').attr('content') ?? '');
  const noindex = /noindex/i.test($('meta[name="robots"]').attr('content') ?? '');

  const structured = readStructuredData($, facts);
  $(REMOVE).remove();
  removeMenus($);
  const body = toBlocks($);

  for (const { text } of body) {
    if (PHONE_CONTEXT.test(text)) facts.phones.push(...(text.match(PHONE) ?? []));
    facts.emails.push(...(text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []));
  }

  const known = new Set(body.map((b) => b.text));
  const blocks = [
    ...(description && !known.has(description) ? [{ level: 0, text: description }] : []),
    ...body,
    ...structured.filter((b) => !known.has(b.text)),
  ];

  return {
    title,
    siteName,
    blocks,
    facts: {
      phones: uniquePhones(facts.phones),
      emails: unique(facts.emails.map((e) => e.toLowerCase())),
      addresses: unique(facts.addresses),
      openingHours: unique(facts.openingHours),
    },
    links: [...new Set(links)],
    noindex,
  };
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function uniquePhones(phones: string[]): string[] {
  const seen = new Map<string, string>();
  for (const phone of phones) {
    const digits = phone.replace(/\D/g, '').replace(/^(00)?45(?=\d{8}$)/, '');
    if (digits.length >= 8 && digits.length <= 15 && !seen.has(digits)) {
      seen.set(digits, digits.length === 8 ? digits.replace(/(\d\d)(?=\d)/g, '$1 ') : clean(phone));
    }
  }
  return [...seen.values()];
}
