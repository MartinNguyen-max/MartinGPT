/** Danish language knowledge used by search and by the answer checks. */

const LETTER = '[\\p{L}\\d_]';
const BOUNDARY = `(?:(?<!${LETTER})(?=${LETTER})|(?<=${LETTER})(?!${LETTER}))`;

/**
 * In JavaScript \b and \w only know a-z, so /\båben/ never matches "har I åbent?".
 * This rebuilds a pattern so that æ, ø and å count as letters.
 */
export function danish(pattern: RegExp): RegExp {
  const source = pattern.source.replaceAll('\\b', BOUNDARY).replaceAll('\\w', LETTER);
  return new RegExp(source, [...new Set([...pattern.flags, 'u'])].join(''));
}

export const STOPWORDS = new Set(
  ('ad af aldrig alle alt altid altså anden andet andre at bare begge blev blive bliver da de dem den denne der deres det ' +
    'dette dig din dine disse dit dog du efter eller en end endnu er et fik for fordi fra få får før gerne gik gør gøre ' +
    'ham han hans har havde have hej hende hendes her hos hun hvad hvem hver hvilke hvilken hvilket hvis hvor hvordan ' +
    'hvorfor hvornår i ikke ind ingen intet ja jeg jer jeres jo kan kom kommer kun kunne lidt lige man mange med meget men ' +
    'mere mig min mine mit mod må måske ned nej noget nogen nogle nok nu når og også om op os over på så sådan se selv sig ' +
    'sin sine sit skal skulle som stadig tak til ud uden under var ved vi vil ville vor vores være været synes findes ' +
    'the a an of to in is are do does you your i we it and or for on at with what how when where can my me').split(' '),
);

/**
 * How customers ask, mapped to the words businesses write. Embeddings cover much of this,
 * but short questions such as "har I åbent?" are exactly where a small model needs help.
 */
export const INTENTS: { ask: RegExp; terms: string }[] = (
  [
    { ask: /\b(åbent?|åbner|åbne|lukket?|lukker|åbningstid\w*|hvornår (kan|må) (jeg|man) komme|open|opening|close[sd]?)\b/i, terms: 'åbningstider åbent lukket mandag fredag lørdag søndag' },
    { ask: /\b(pris\w*|koster?|kostede|betaler?|dyrt?|billig\w*|gebyr\w*|takst\w*|price|cost|how much)\b/i, terms: 'pris priser kr koster' },
    { ask: /\b(hvad tager (i|de)|i timen|timepris\w*|timeløn\w*|per hour|hourly)\b/i, terms: 'timeløn timepris pris time kr' },
    { ask: /\b(hvor (ligger|holder|finder|bor|er)|adresse\w*|find(e)? (jer|vej)|beligg\w+|address|located|where)\b/i, terms: 'adresse find os vej' },
    { ask: /\b(telefon\w*|tlf|nummer|ringe?r?|kontakte?r?|mail|e-mail|skrive til|phone|call|contact)\b/i, terms: 'kontakt telefon e-mail' },
    { ask: /\b(parker\w*|p-plads\w*|parking)\b/i, terms: 'parkering p-plads parkere' },
    { ask: /\b(lever\w*|fragt\w*|sende[rs]?|forsend\w*|porto|delivery|shipping|ship)\b/i, terms: 'levering fragt forsendelse hverdage' },
    { ask: /\b(retur\w*|fortryd\w*|bytte?r?|ombyt\w*|penge(ne)? tilbage|refund|return)\b/i, terms: 'retur fortrydelsesret ombytning 14 dage' },
    { ask: /\b(book\w*|bestil\w*|reserver\w*|tidsbestil\w*|få en tid|en tid|appointment|reserve)\b/i, terms: 'booking bestil tid reservation' },
    { ask: /\b(aflys\w*|afbud|afmeld\w*|udeblive\w*|flytte (min|en) tid|cancel)\b/i, terms: 'aflysning afbud afbestilling' },
    { ask: /\b(betale|betaling\w*|mobilepay|kort|kontant\w*|dankort|faktura|rater|afbetaling|pay|card)\b/i, terms: 'betaling mobilepay kort kontant faktura' },
    { ask: /\b(vegan\w*|vegetar\w*|gluten\w*|laktose\w*|allergi\w*|nødder)\b/i, terms: 'allergi vegansk vegetarisk glutenfri laktosefri' },
    { ask: /\b(garanti\w*|reklam\w*|defekt|i stykker|warranty)\b/i, terms: 'garanti reklamation reklamationsret' },
    { ask: /\b(akut\w*|haster|døgnvagt|vagt|nødsituation|vandskade\w*|oversvøm\w*|utæt\w*|lækage|løber vand|emergency|urgent)\b/i, terms: 'akut døgnvagt vagt' },
    { ask: /\b(gavekort\w*|gift card)\b/i, terms: 'gavekort' },
    { ask: /\b(medarbejder\w*|ansatte?|hvem (er|arbejder|ejer)|indehaver|ejer\w*|team)\b/i, terms: 'medarbejdere team indehaver ejer om os' },
    { ask: /\b(tilbyder|laver i|kan i|sælger|ydelser?|behandlinger|services?|offer)\b/i, terms: 'ydelser behandlinger vi tilbyder' },
    { ask: /\b(område\w*|kører i|dækker|kommer i (ud )?til)\b/i, terms: 'område kører dækker omegn' },
  ] satisfies { ask: RegExp; terms: string }[]
).map(({ ask, terms }) => ({ ask: danish(ask), terms }));

export function expandQuery(question: string): string {
  return INTENTS.filter(({ ask }) => ask.test(question)).map(({ terms }) => terms).join(' ');
}

export function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
}

/** Content words, crudely stemmed so "priserne" matches "pris". */
export function keywords(text: string): string[] {
  return words(text).filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w)).map(stem);
}

export function stem(word: string): string {
  return word.length > 5 ? word.replace(/(erne|ernes|ene|ens|ets|ers|er|en|et|es|e|s|t)$/, '') : word.replace(/(e|s)$/, '');
}

const ENGLISH = danish(/\b(the|what|when|where|how|do you|are you|is there|can i|does|your|much|have)\b/i);
const DANISH = danish(/[æøå]|\b(jeg|hvad|hvor|hvornår|har|kan|er|det|ikke|og|til)\b/i);
export const looksEnglish = (text: string) => ENGLISH.test(text) && !DANISH.test(text);
