import { danish, INTENTS, keywords, looksEnglish, words } from './language.ts';

/**
 * Small models like to agree: "Do you do nails?" becomes "Yes, we do nails". These checks are only
 * used for the local model. They would rather reject a correct answer than let a wrong one through.
 */

/** Words that are common in questions and say nothing about what the business offers. */
const GENERIC = new Set(
  keywords(
    'længe midt ude inde komme kommer kommet forbi gerne bruge bruger tage tager taget give giver hjælpe hjælper vide sige siger lave laver lavet ' +
      'købe køber købt sælge sælger tilbyde tilbyder finde finder starte slutte tro mulighed muligt spørgsmål ' +
      'time times gang gange dag dage uge måned år morgen aften nat formiddag eftermiddag weekend ' +
      'ny nye nyt god godt gode bedst stor store lille små hurtig hurtigt lang langt kort egen eget samme hele ' +
      'person personer folk kunde kunder kvinde mand børn barn hjemme hjem sted steder ting andet vælge passe klare ' +
      'hente henter møde møder ordne arbejde virksomhed butik firma side hjemmeside service forskel normal normalt ' +
      'help need want come make take offer have buy sell get open close time day week people',
  ),
);

const AGREES = danish(/^\s*(ja|jo|yes)\b/i);
const CLAIMS = danish(/\b(vi|we|de)\s+(\w+\s+)?(laver|tilbyder|har|sælger|installerer|udfører|kan|kommer|dækker|sender|fører|accepterer|offer|have|sell|do|provide)\b/i);
const DENIES = danish(/\b(ikke|nej|ingen|kun|not|no|don't|only)\b/i);

/** One way of paying or one allergen being mentioned says nothing about the others. */
const EXACT = /^(rater|afbetaling|faktura|kontant|dankort|mobilepay|vegan|vegetar|gluten|laktose|nødd)/i;
const isIntent = (word: string, intents = INTENTS) => !EXACT.test(word) && intents.some(({ ask }) => ask.test(word));

/** The words that say what the question is about, split by whether the sources mention them. */
export function topicWords(question: string, sources: string): { found: string[]; missing: string[] } {
  const text = sources.toLowerCase();
  // "klipper" should find "klip", and "lukker" should find "lukket".
  const mentioned = (key: string) => text.includes(key.length > 4 ? key.slice(0, Math.max(4, key.length - 2)) : key);
  const intents = INTENTS.filter(({ terms }) => terms.split(' ').some((term) => text.includes(term)));
  const found: string[] = [];
  const missing: string[] = [];
  for (const word of new Set(words(question))) {
    const [key] = keywords(word);
    if (!key || GENERIC.has(key)) continue;
    if (mentioned(key)) found.push(word);
    else if (!isIntent(word, intents)) missing.push(word);
  }
  return { found, missing };
}

/** "Koster" and "åbent" occur all over a site, so they say less about the topic than "varmepumpe". */
export const topicWeight = (word: string) => (isIntent(word) ? 1 : 3);

/**
 * Words the visitor asked about that the sources never mention, but the answer still confirms.
 * "No, we don't do nails" counts too: if the site doesn't say so, the honest answer is "I don't know".
 */
export function unfoundedClaim(question: string, sentence: string, sources: string): string[] {
  const agrees = AGREES.test(sentence) && !DENIES.test(sentence);
  if (!agrees && !CLAIMS.test(sentence)) return [];
  // An English question can't be matched word for word against Danish text.
  if (looksEnglish(question)) return [];
  const confirmed = sentence.toLowerCase();
  return topicWords(question, sources).missing.filter((word) => agrees || confirmed.includes(keywords(word)[0]!));
}

const CANNOT = danish(/\b(kan|må|skal) (vi |du |man )?ikke\b|\b(can't|cannot|must not)\b/i);
const ASKS_OPEN = danish(/\b(åbent?|open)\b/i);
const SAYS_CLOSED = danish(/\b(lukket|closed)\b/i);

/**
 * "Are you open on Monday?" - "Yes, we are closed on Monday." becomes a no.
 * "Is it nut-free?" - "Yes, but we can't guarantee it." loses its yes, which could be dangerous.
 */
export function fixPolarity(question: string, sentence: string): string {
  if (AGREES.test(sentence) && CANNOT.test(sentence)) {
    const rest = sentence.replace(/^\s*(ja|jo|yes)[,.!]?\s+(men\s+|but\s+)?/i, '');
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  if (!ASKS_OPEN.test(question) || !SAYS_CLOSED.test(sentence) || ASKS_OPEN.test(sentence)) return sentence;
  return sentence.replace(/^\s*ja\b/i, 'Nej').replace(/^\s*yes\b/i, 'No');
}

const WEEKDAYS: Record<string, string> = {
  monday: 'mandag', tuesday: 'tirsdag', wednesday: 'onsdag', thursday: 'torsdag', friday: 'fredag', saturday: 'lørdag', sunday: 'søndag',
};

/** The model mixes up weekdays when the question is in English and the opening hours are in Danish. */
export const glossWeekdays = (question: string) =>
  question.replace(/\b(mon|tues|wednes|thurs|fri|satur|sun)day\b/gi, (day) => `${day} (${WEEKDAYS[day.toLowerCase()]})`);

const DAYS = Object.values(WEEKDAYS);
const DAY = DAYS.map((day) => day.slice(0, -2)).join('|');
const DAY_RANGE = new RegExp(`(${DAY})\\p{L}*\\s*(?:-|–|—|til|to)\\s*(${DAY})`, 'giu');
const ONE_DAY = new RegExp(`(${DAY})(?:ag|ay)`, 'giu');
const dayNumber = (stem: string) => DAYS.findIndex((day) => day.startsWith(stem.toLowerCase()));

/** "tirsdag-torsdag" -> 1, 2, 3 (Monday is 0) */
export function weekdaysIn(text: string): Set<number> {
  const danishText = glossWeekdays(text).toLowerCase();
  const found = new Set<number>();
  for (const [, from, to] of danishText.matchAll(DAY_RANGE)) {
    for (let day = dayNumber(from!), left = 7; left > 0; day = (day + 1) % 7, left--) {
      found.add(day);
      if (day === dayNumber(to!)) break;
    }
  }
  for (const [, day] of danishText.matchAll(ONE_DAY)) found.add(dayNumber(day!));
  return found;
}

/** True if the sentence says "closed" about a day the sources list as open, or the other way round. */
export function contradictsHours(sentence: string, sources: string): boolean {
  const saysClosed = SAYS_CLOSED.test(sentence);
  if (saysClosed === ASKS_OPEN.test(sentence)) return false;
  const lines = sources.split('\n').map((line) => ({ days: weekdaysIn(line), closed: SAYS_CLOSED.test(line), open: /\d/.test(line) }));
  return [...weekdaysIn(sentence)].some((day) => {
    const about = lines.filter((line) => line.days.has(day) && line.closed !== line.open);
    return about.length > 0 && about.every((line) => line.closed !== saysClosed);
  });
}
