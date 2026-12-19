import type { CrawledSite } from '../crawl/crawler.ts';
import { danish } from './language.ts';

/**
 * Suggested questions are only offered when the site visibly holds the answer, so the first thing
 * a visitor clicks is never met with "I don't know".
 */
const TOPICS: { question: string; needs: RegExp }[] = [
  { question: 'Hvornår har I åbent?', needs: /\b((man|tirs|ons|tors|fre|lør|søn)(dag)?|alle (dage|hverdage)|hverdage)\b[^\n]{0,30}\d{1,2}([.:]\d{2})?\s*(-|–|til)\s*\d{1,2}/i },
  { question: 'Hvad koster det?', needs: /\d[\d.]*(,\d{2}|,-)?\s*(kr\b|dkk)|kr\.?\s*\d/i },
  { question: 'Hvordan bestiller jeg tid?', needs: /\b(book|bestil)\w*\b[^\n]{0,25}\btid/i },
  { question: 'Hvad er jeres leveringstid?', needs: /\blever(es|ing|ingstid)\b[^\n]{0,60}\b(dag|dage|hverdage)\b/i },
  { question: 'Kan jeg returnere en vare?', needs: /\b(returret|fortrydelsesret|returner\w*)\b/i },
  { question: 'Hvor kan jeg parkere?', needs: /\bparker(ing|e)\b/i },
  { question: 'Hvad er reglerne for afbud?', needs: /\b(afbud|aflys(ning|e|es))\b/i },
  { question: 'Hvor ligger I?', needs: /\b\d{4}\s+(København|Aarhus|Århus|Odense|Aalborg|[A-ZÆØÅ][a-zæøå]{2,})/ },
  { question: 'Hvordan kontakter jeg jer?', needs: /@|\b(tlf|telefon)\b/i },
];

export function suggestQuestions(site: CrawledSite): string[] {
  const { facts } = site;
  const text = [
    ...site.pages.flatMap((page) => page.blocks.map((b) => b.text)),
    ...facts.openingHours,
    ...facts.addresses,
    ...facts.emails,
    ...facts.phones.map((p) => `tlf ${p}`),
  ].join('\n');
  return TOPICS.filter(({ needs }) => danish(needs).test(text)).slice(0, 4).map(({ question }) => question);
}
