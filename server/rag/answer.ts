import type { AnswerKind, Source } from '../../shared/types.ts';
import type { Db } from '../db/client.ts';
import { contradictsHours, fixPolarity, glossWeekdays, topicWeight, topicWords, unfoundedClaim } from './claims.ts';
import { Guard, SentenceBuffer } from './guard.ts';
import { danish, expandQuery, keywords, looksEnglish, words } from './language.ts';
import type { Llm, Turn } from './llm/types.ts';
import {
  formatSources, questionPrompt, sanitizeQuestion, shortQuestionPrompt, shortSystemPrompt, systemPrompt, UNKNOWN,
} from './prompt.ts';
import { retrieve, type Hit } from './retrieve.ts';
import { smalltalk, type BotVoice } from './smalltalk.ts';

export type AnswerEvent =
  | { type: 'reading'; title: string }
  | { type: 'text'; text: string }
  | { type: 'done'; kind: AnswerKind; sources: Source[]; askForEmail: boolean; usedAi: boolean };

export interface AnswerRequest {
  db: Db;
  llm: Llm | null;
  botId: string;
  voice: BotVoice;
  question: string;
  history: Turn[];
  signal?: AbortSignal | undefined;
  /** Overrides for the eval. */
  fullContextChars?: number;
  now?: Date;
}

/**
 * Below this size Claude simply gets the whole site: it costs a fraction of an øre and nothing can
 * be missed by the search. The free models always get search results: Cloudflare's free allowance is
 * counted in tokens, and the local model reads slowly.
 */
const FULL_CONTEXT_CHARS = 40_000;
const HITS = { claude: 12, cloudflare: 6, local: 3 };
const TURNS = { claude: 8, cloudflare: 4, local: 2 };
const LOCAL_SOURCE_CHARS = 900;
/** e5 similarities are squeezed into a narrow band. Below this, with no shared words, it is noise. */
const MIN_SIMILARITY = 0.775;

const unknownText = (company: string, english: boolean) =>
  english
    ? `I can't find that on the website, so I'd rather not guess. Leave your e-mail below and ${company} can get back to you.`
    : `Det kan jeg ikke finde på hjemmesiden, og jeg vil ikke gætte. Skriv din e-mail herunder, så kan ${company} vende tilbage til dig.`;

/** The small model sometimes repeats the visitor's "jeres" when it means "vores". */
const ourWords = (sentence: string) => sentence.replace(danish(/\bjeres\b/g), 'vores').replace(danish(/\bJeres\b/g), 'Vores');

const REFERS_BACK = danish(/^(og|men|hvad med|hvad så|også|and|what about)\b|\b(det|den|dem|der|it|that|those)\b/i);
/** The agreed word, also when the small model misspells it or wraps it in a sentence. */
const DECLINED = new RegExp(
  `${UNKNOWN.replace('_', '[_ ]?')}|(fremgår|står|nævnes|oplyses) (det )?ikke|kan ikke (hjælpe|besvare|svare|finde)|ingen oplysninger|i teksten`,
  'i',
);

/** "Og hvad med børn?" only makes sense together with the question before it. */
function searchQuery(question: string, history: Turn[]): string {
  const previous = history.findLast((turn) => turn.role === 'user')?.content;
  const refersBack = REFERS_BACK.test(question);
  return previous && (keywords(question).length < 2 || (refersBack && words(question).length < 9)) ? `${previous} ${question}` : question;
}

async function wholeSite(db: Db, botId: string, maxChars: number): Promise<Hit[] | null> {
  const [size] = await db.query<{ total: number }>(
    'select coalesce(sum(length(content)), 0)::int as total from chunks where bot_id = $1',
    [botId],
  );
  if (!size || size.total === 0 || size.total > maxChars) return null;
  const rows = await db.query<Pick<Hit, 'id' | 'url' | 'title' | 'content'>>(
    'select id, url, title, content from chunks where bot_id = $1 order by url, id',
    [botId],
  );
  return rows.map((row) => ({ ...row, similarity: 1, overlap: 1, score: 1 }));
}

function trimHits(hits: Hit[], maxChars: number): Hit[] {
  const kept: Hit[] = [];
  let size = 0;
  for (const hit of hits) {
    if (kept.length && size + hit.content.length > maxChars) continue;
    kept.push(hit);
    size += hit.content.length;
  }
  return kept;
}

/** The pages the answer actually drew on: those sharing the most words and numbers with it. */
function citeSources(answer: string, hits: Hit[]): Source[] {
  const used = new Set([...keywords(answer), ...(answer.match(/\d+(?:[.,:]\d+)*/g) ?? [])]);
  const scored = hits
    .map((hit) => {
      const text = `${hit.title} ${hit.content}`.toLowerCase();
      return { hit, shared: [...used].filter((word) => text.includes(word)).length };
    })
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared);
  const best = scored[0]?.shared ?? 0;
  const sources = new Map<string, Source>();
  for (const { hit, shared } of scored) {
    if (shared >= best * 0.8 && sources.size < 2 && hit.url) sources.set(hit.url, { url: hit.url, title: hit.title });
  }
  return [...sources.values()];
}

/** Without a language model: quote the lines that match the question best, or nothing if none do. */
function quote(question: string, hits: Hit[]): string | null {
  const asked = glossWeekdays(question);
  const { found, missing } = topicWords(asked, hits.map((hit) => `${hit.title}\n${hit.content}`).join('\n'));
  const weight = (list: string[]) => list.reduce((sum, word) => sum + topicWeight(word), 0);
  if (weight(found) * 2 < weight(missing)) return null;
  const topic = found.map((word) => ({ term: keywords(word)[0]!, weight: topicWeight(word) }));
  const related = keywords(expandQuery(asked)).map((term) => ({ term, weight: 0.5 }));
  const weigh = (text: string, terms: { term: string; weight: number }[]) =>
    terms.reduce((sum, { term, weight }) => sum + (text.toLowerCase().includes(term) ? weight : 0), 0);

  const [best] = hits
    .map((hit) => ({ hit, score: weigh(`${hit.title}\n${hit.content}`, topic) + weigh(hit.content, related) }))
    .filter(({ hit, score }) => score > 0 || hit.similarity > 0.85)
    .sort((a, b) => b.score - a.score);
  if (!best) return null;
  const lines = best.hit.content.split('\n').filter((line) => !line.startsWith('## '));
  const scores = lines.map((line) => weigh(line, topic));
  const top = Math.max(...scores);
  const picked = top > 0 ? lines.filter((_, i) => scores[i] === top).slice(0, 3) : lines.slice(0, 7);
  return picked.join('\n').slice(0, 500) || null;
}

/** A line that mentions everything the visitor asked about, for when the small model gives up too soon. */
function certainQuote(question: string, hits: Hit[]): string | null {
  const text = quote(question, hits);
  if (!text) return null;
  const { found, missing } = topicWords(question, text);
  return !missing.length && found.filter((word) => topicWeight(word) > 1).length >= 2 ? text : null;
}

const quoted = (text: string, english: boolean) => `${english ? 'This is what the website says' : 'Det her står på hjemmesiden'}:\n${text}`;

export async function* answer(request: AnswerRequest): AsyncGenerator<AnswerEvent> {
  const { db, llm, botId, voice, signal } = request;
  const question = sanitizeQuestion(request.question);
  const english = looksEnglish(question);

  const chat = smalltalk(question, voice);
  if (chat) {
    yield { type: 'text', text: chat.text };
    yield { type: 'done', kind: 'smalltalk', sources: [], askForEmail: chat.askForEmail, usedAi: false };
    return;
  }

  const history = request.history.slice(-TURNS[llm?.name ?? 'claude']);
  const full = llm?.name === 'claude' ? await wholeSite(db, botId, request.fullContextChars ?? FULL_CONTEXT_CHARS) : null;
  let hits = full ?? (await retrieve(db, botId, searchQuery(question, history), HITS[llm?.name ?? 'local']));
  if (!full) hits = hits.filter((hit) => hit.overlap > 0 || hit.similarity >= MIN_SIMILARITY);
  if (llm?.name === 'local') hits = trimHits(hits, LOCAL_SOURCE_CHARS);

  const giveUp = function* (usedAi: boolean): Generator<AnswerEvent> {
    yield { type: 'text', text: unknownText(voice.company, english) };
    yield { type: 'done', kind: 'unknown', sources: [], askForEmail: true, usedAi };
  };

  if (!hits.length) return yield* giveUp(false);

  if (!llm) {
    const text = quote(question, hits);
    if (!text) return yield* giveUp(false);
    yield { type: 'text', text: quoted(text, english) };
    yield { type: 'done', kind: 'answer', sources: citeSources(text, hits), askForEmail: false, usedAi: false };
    return;
  }

  if (!full) yield { type: 'reading', title: hits[0]!.title };
  const local = llm.name === 'local';
  /** Open models invent more than Claude, so their claims are checked against the page as well. */
  const strict = llm.name !== 'claude';
  const sources = local ? hits.map((hit) => hit.content).join('\n\n') : formatSources(hits);
  const now = request.now ?? new Date();
  const guard = new Guard(`${sources}\n${now.getFullYear()}`);
  const system = local ? shortSystemPrompt(voice) : systemPrompt(voice) + (full ? `\n\nKILDER:\n${sources}` : '');
  const prompt = local ? shortQuestionPrompt(glossWeekdays(question), sources, quote(question, hits)) : questionPrompt(question, full ? null : sources, now);
  const buffer = new SentenceBuffer();
  let said = '';
  let wrongHours = false;

  /** Returns the sentence if it may be shown, or null to stop the answer here. */
  const check = (sentence: string): string | null => {
    if (sentence.includes(UNKNOWN) || (strict && DECLINED.test(sentence)) || /^(KILDER|REGLER|TEKST|Kunde|Spørgsmål):/i.test(sentence.trim())) return null;
    if (guard.unsupported(sentence).length) return null;
    if (strict && unfoundedClaim(question, sentence, sources).length) return null;
    const fixed = strict ? ourWords(said ? sentence : fixPolarity(question, sentence)) : sentence;
    if (contradictsHours(fixed, sources)) {
      wrongHours = true;
      return null;
    }
    return fixed.replace(/^Svar:\s*/i, '').replace(/\*\*/g, '');
  };

  let stopped = false;
  for await (const piece of llm.stream({ system, history, prompt, signal })) {
    for (const sentence of buffer.push(piece)) {
      const safe = check(sentence);
      if (safe === null) {
        stopped = true;
        break;
      }
      said += safe;
      yield { type: 'text', text: safe };
    }
    if (stopped) break;
  }
  if (!stopped) {
    const last = check(buffer.flush());
    if (last?.trim()) {
      said += last;
      yield { type: 'text', text: last };
    }
  }

  // The answer is there, the model just misread it. Show the lines themselves.
  const lines = said.trim() ? null : wrongHours ? quote(question, hits) : strict ? certainQuote(question, hits) : null;
  if (lines) {
    said = quoted(lines, english);
    yield { type: 'text', text: said };
  }
  if (!said.trim()) return yield* giveUp(true);
  yield { type: 'done', kind: 'answer', sources: citeSources(said, hits), askForEmail: false, usedAi: true };
}
