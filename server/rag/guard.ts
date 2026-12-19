/**
 * Deterministic check that runs on every sentence before the visitor sees it: numbers, e-mail
 * addresses and links must occur in the sources. A wrong price or phone number is the most
 * expensive mistake this bot can make, so it isn't left to the model.
 */

/** "1.200,00 kr." -> 1200, "kl. 9" / "09:00" -> 9, "17.30" -> 17.3 */
function canonical(token: string): string {
  let value = token;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(value)) value = value.replace(/\./g, '');
  value = value.replace(/[:,]/g, '.');
  const number = Number(value);
  return Number.isNaN(number) ? value : String(number);
}

const NUMBER = /\d+(?:[.:,]\d+)*/g;
const numbersIn = (text: string) => (text.match(NUMBER) ?? []).map(canonical);

const LINK = /(?:https?:\/\/|www\.)[^\s)>\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;

export class Guard {
  #numbers: Set<string>;
  #digits: string;
  #text: string;

  constructor(sources: string) {
    this.#text = sources.toLowerCase();
    this.#numbers = new Set(numbersIn(sources));
    this.#digits = sources.replace(/(?<=\d)[\s.-](?=\d)/g, '');
  }

  /** Returns what is not backed by the sources; an empty list means the sentence is safe. */
  unsupported(sentence: string): string[] {
    const bad: string[] = [];
    const links = sentence.match(LINK) ?? [];
    for (const link of links) {
      const bare = link.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[.,;:!?/]+$/, '');
      if (!this.#text.includes(bare)) bad.push(link);
    }
    let rest = sentence.replace(LINK, ' ');
    // Phone numbers may be grouped differently than in the source.
    rest = rest.replace(/(?:\+\d{2}\s?)?\d{2,4}(?:\s\d{2,4}){1,4}/g, (match) => {
      const digits = match.replace(/\D/g, '');
      if (digits.length >= 8 && this.#digits.includes(digits.slice(-8))) return ' ';
      return match;
    });
    for (const token of rest.match(NUMBER) ?? []) {
      if (this.#numbers.has(canonical(token))) continue;
      if (token.length >= 8 && this.#digits.includes(token)) continue;
      bad.push(token);
    }
    return bad;
  }
}

const NEVER_ENDS = /(?:^|[\s(])(?:kl|ca|nr|tlf|bl\.a|f\.eks|evt|inkl|ekskl|max|maks|min|pr|str|dvs|fx|d|mr|dr|\p{L})\.$/iu;
const ENDS_BEFORE_CAPITAL = /(?:\d|(?:^|[\s(])(?:kr|osv|mv|m\.m|stk|m2))\.$/iu;

/** Splits streamed text into complete sentences without breaking "kl. 9", "450 kr. for" or "17.30". */
export class SentenceBuffer {
  #buffer = '';

  push(text: string): string[] {
    this.#buffer += text;
    const sentences: string[] = [];
    let start = 0;
    for (const match of this.#buffer.matchAll(/[.!?]+[ \t]+(?=\S)|\s*\n\s*(?=\S)/g)) {
      const end = match.index + match[0].length;
      if (match[0].includes('.') && !match[0].includes('\n')) {
        const before = this.#buffer.slice(start, match.index + 1);
        if (NEVER_ENDS.test(before)) continue;
        if (ENDS_BEFORE_CAPITAL.test(before) && !/\p{Lu}/u.test(this.#buffer[end]!)) continue;
      }
      sentences.push(this.#buffer.slice(start, end));
      start = end;
    }
    this.#buffer = this.#buffer.slice(start);
    return sentences;
  }

  flush(): string {
    const rest = this.#buffer;
    this.#buffer = '';
    return rest;
  }
}
