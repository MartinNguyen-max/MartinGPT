import type { FeatureExtractionPipeline } from '@huggingface/transformers';
import { config } from '../config.ts';

/**
 * multilingual-e5-small runs on our own CPU: it is free, it handles Danish, and customer text
 * stays on the server. It was trained with the "query: " and "passage: " prefixes.
 */
const MODEL = 'Xenova/multilingual-e5-small';
export const EMBEDDING_SIZE = 384;
const BATCH = 8;

let pipeline: Promise<FeatureExtractionPipeline> | undefined;

async function load(): Promise<FeatureExtractionPipeline> {
  const { env, pipeline: create } = await import('@huggingface/transformers');
  env.cacheDir = config.modelsDir;
  return create('feature-extraction', MODEL, { dtype: 'q8', device: 'cpu' });
}

async function embed(texts: string[]): Promise<number[][]> {
  pipeline ??= load().catch((error: unknown) => {
    pipeline = undefined;
    throw error;
  });
  const run = await pipeline;
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const output = await run(texts.slice(i, i + BATCH), { pooling: 'mean', normalize: true });
    vectors.push(...(output.tolist() as number[][]));
  }
  return vectors;
}

export const embedPassages = (texts: string[]) => embed(texts.map((t) => `passage: ${t}`));
export const embedQuery = async (text: string) => (await embed([`query: ${text}`]))[0]!;
export const toVector = (values: number[]) => `[${values.join(',')}]`;
