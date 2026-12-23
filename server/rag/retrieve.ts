import type { Db } from '../db/client.ts';
import { toVector, type Embedder } from './embed.ts';
import { expandQuery, keywords } from './language.ts';

export interface Hit {
  id: string;
  url: string;
  title: string;
  content: string;
  similarity: number;
  /** The similarity says the passage may be about the question; `sure` that it is. */
  near: boolean;
  sure: boolean;
  /** Share of the question's content words that occur in the passage. */
  overlap: number;
  score: number;
}

const CANDIDATES = 15;
const RRF_K = 20;

/**
 * Hybrid search. Embeddings find the meaning, Danish full-text search finds exact words such as
 * product names. Reciprocal rank fusion merges them without having to compare their scores.
 * If the embedding model can't be reached, the words alone must do.
 */
export async function retrieve(db: Db, embedder: Embedder, botId: string, question: string, limit: number): Promise<Hit[]> {
  const expansion = expandQuery(question);
  const vector = await embedder.query(question).then(toVector, (error: unknown) => {
    console.error('Searching by words only, because the embedding failed', error);
    return null;
  });
  const terms = [...new Set(keywords(`${question} ${expansion}`))].join(' | ');

  const rows = await db.query<Omit<Hit, 'overlap' | 'score' | 'near' | 'sure'> & { vrank: number | null; trank: number | null }>(
    `with q as (select $2::vector as v, to_tsquery('danish', $3) as t),
     v as (
       select id, row_number() over (order by embedding <=> q.v) as rank
       from chunks, q where bot_id = $1 and embedding_model = $4 and q.v is not null order by embedding <=> q.v limit ${CANDIDATES}
     ),
     t as (
       select id, row_number() over (order by ts_rank_cd(tsv, q.t, 1) desc) as rank
       from chunks, q where bot_id = $1 and tsv @@ q.t order by rank limit ${CANDIDATES}
     )
     select c.id, c.url, c.title, c.content, (case when c.embedding_model = $4 and q.v is not null then 1 - (c.embedding <=> q.v) else 0 end)::float8 as similarity,
            v.rank::int as vrank, t.rank::int as trank
     from chunks c cross join q left join v on v.id = c.id left join t on t.id = c.id
     where c.bot_id = $1 and (v.id is not null or t.id is not null)`,
    [botId, vector, terms, embedder.model],
  );

  const asked = [...new Set(keywords(question))];
  return rows
    .map(({ vrank, trank, ...hit }) => {
      const text = `${hit.title} ${hit.content}`.toLowerCase();
      const overlap = asked.length ? asked.filter((w) => text.includes(w)).length / asked.length : 0;
      const score = (vrank ? 1 / (RRF_K + vrank) : 0) + (trank ? 1 / (RRF_K + trank) : 0) + overlap * 0.02;
      return { ...hit, overlap, score, near: hit.similarity >= embedder.near, sure: hit.similarity >= embedder.sure };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
