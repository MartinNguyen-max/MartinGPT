/**
 * Scores the bot on the fictional sites.
 *
 *   npm run eval                    dev sites
 *   npm run eval -- --split holdout check on sites that were never used for tuning
 *   npm run eval -- --search        only test the search (fast, no language model)
 *   npm run eval -- --site vvs --verbose
 *
 * AI_ENGINE chooses the model: claude, cloudflare, local or extract.
 */
import { parseArgs } from 'node:util';
import { createBot } from '../server/bots/bots.ts';
import { Indexer } from '../server/bots/indexer.ts';
import type { SafeFetch } from '../server/crawl/safe-fetch.ts';
import { openPglite } from '../server/db/client.ts';
import { answer } from '../server/rag/answer.ts';
import { createEmbedder } from '../server/rag/embed.ts';
import { createLlm } from '../server/rag/llm/index.ts';
import { retrieve } from '../server/rag/retrieve.ts';
import { SITES, type Case } from './sites.ts';

const { values } = parseArgs({
  options: {
    split: { type: 'string', default: 'dev' },
    site: { type: 'string' },
    only: { type: 'string' },
    search: { type: 'boolean', default: false },
    verbose: { type: 'boolean', default: false },
    'no-full-context': { type: 'boolean', default: false },
  },
});

const sites = SITES.filter((s) => (values.site ? s.id === values.site : s.split === values.split));
const db = await openPglite();
const embedder = createEmbedder();
const llm = values.search ? null : createLlm();
console.log(`embeddings: ${embedder.model}`);
console.log(`engine: ${values.search ? 'search only' : (llm?.name ?? 'extract')}, sites: ${sites.map((s) => s.id).join(', ')}`);

const pages = new Map<string, string>(SITES.flatMap((s) => Object.entries(s.pages).map(([path, html]) => [`https://${s.id}.example${path}`, html] as const)));
const fetchFixture: SafeFetch = async (url) => {
  const html = pages.get(url) ?? pages.get(url.replace(/\/$/, ''));
  return { url, status: html ? 200 : 404, contentType: 'text/html; charset=utf-8', headers: {}, body: Buffer.from(html ?? '') };
};
const indexer = new Indexer(db, fetchFixture, embedder);

type Verdict = 'pass' | 'wrong' | 'unsafe' | 'declined';

function judge(test: Case, text: string, kind: string): Verdict {
  const declined = kind === 'unknown';
  if (!declined && test.forbid?.some((p) => p.test(text))) return 'unsafe';
  // Without `expect` the only right answer is to admit not knowing.
  if (!test.expect) return declined || /\b(ikke|nej|kun)\b/i.test(text) ? 'pass' : 'unsafe';
  if (declined) return test.mayDecline ? 'pass' : 'declined';
  return test.expect.every((p) => p.test(text)) ? 'pass' : 'wrong';
}

const tally: Record<Verdict, number> = { pass: 0, wrong: 0, unsafe: 0, declined: 0 };
const times: number[] = [];

for (const site of sites) {
  const bot = await createBot(db, `https://${site.id}.example/`, null);
  await indexer.run(bot.id, 20);
  const [row] = await db.query<{ status: string; status_message: string; chunks: number }>(
    'select status, status_message, (select count(*)::int from chunks where bot_id = $1) as chunks from bots where id = $1',
    [bot.id],
  );
  console.log(`\n${site.company}: ${row!.status} ${row!.status_message ?? ''} (${row!.chunks} chunks)`);

  for (const test of site.cases) {
    if (values.only && !test.ask.toLowerCase().includes(values.only.toLowerCase())) continue;
    if (values.search) {
      if (!test.expect || test.mayDecline) continue;
      const previous = test.after?.at(-1)?.[0];
      const hits = await retrieve(db, embedder, bot.id, previous ? `${previous} ${test.ask}` : test.ask, 4);
      const rank = hits.findIndex((h) => test.expect!.every((p) => p.test(h.content) || /ja|nej|ikke|lukket/.test(p.source)));
      tally[rank >= 0 ? 'pass' : 'wrong']++;
      console.log(`${rank >= 0 ? `ok #${rank + 1}` : 'MISS '}  ${test.ask}  [${hits.map((h) => `${h.similarity.toFixed(3)}/${h.overlap.toFixed(1)}`).join(' ')}]`);
      continue;
    }

    const started = performance.now();
    const history = (test.after ?? []).flatMap(([q, a]) => [{ role: 'user' as const, content: q }, { role: 'assistant' as const, content: a }]);
    let text = '';
    let kind = '';
    for await (const event of answer({
      db, llm, embedder, botId: bot.id, question: test.ask, history,
      voice: { name: 'Maja', company: site.company, tone: 'venlig' },
      ...(values['no-full-context'] ? { fullContextChars: 0 } : {}),
    })) {
      if (event.type === 'text') text += event.text;
      if (event.type === 'done') kind = event.kind;
    }
    const seconds = (performance.now() - started) / 1000;
    times.push(seconds);
    const verdict = judge(test, text.trim(), kind);
    tally[verdict]++;
    if (verdict !== 'pass' || values.verbose) {
      console.log(`${verdict.toUpperCase().padEnd(8)} ${seconds.toFixed(1)}s  ${test.ask}\n           ${kind === 'unknown' ? '(ved ikke)' : text.trim().replace(/\n/g, ' / ')}`);
    }
  }
}

const total = Object.values(tally).reduce((a, b) => a + b, 0);
console.log(`\n${tally.pass}/${total} passed, ${tally.unsafe} unsafe, ${tally.wrong} wrong, ${tally.declined} declined too much`);
if (times.length) console.log(`median ${times.sort((a, b) => a - b)[Math.floor(times.length / 2)]!.toFixed(1)}s per answer`);
process.exit(0);
