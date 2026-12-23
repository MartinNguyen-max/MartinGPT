import type { FeatureExtractionPipeline } from '@huggingface/transformers';
import { config } from '../config.ts';
import { cloudflare, type CloudflareAccount } from '../lib/cloudflare.ts';
import type { Price } from './llm/types.ts';

/** Turns text into vectors that lie close together when the meaning is alike. */
export interface Embedder {
  readonly engine: 'cloudflare' | 'local';
  readonly price: Price;
  /** Loads the model ahead of the first question. */
  warmUp?(): Promise<unknown>;
  /** Saved with every vector: vectors from two models can't be compared. */
  readonly model: string;
  /** Each model squeezes its similarities into its own band. Below `near`, with no shared words, it is noise. */
  readonly near: number;
  /** Above this the passage is about the same thing, even with no shared words. */
  readonly sure: number;
  passages(texts: string[]): Promise<number[][]>;
  query(text: string): Promise<number[]>;
}

/**
 * bge-m3 at Cloudflare handles Danish and costs almost nothing of the free allowance: about 20
 * neurons for a small site. Limits measured on the sites in eval/sites.ts with the same open model.
 */
export class CloudflareEmbedder implements Embedder {
  readonly engine = 'cloudflare';
  readonly price = { input: 0.012, output: 0 };
  readonly model = '@cf/baai/bge-m3';
  readonly near = 0.42;
  readonly sure = 0.62;
  #account: CloudflareAccount;

  constructor(account: CloudflareAccount) {
    this.#account = account;
  }

  async passages(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    const response = await cloudflare(this.#account, '/embeddings', { model: this.model, input: texts }, AbortSignal.timeout(20_000));
    const { data } = (await response.json()) as { data?: { index?: number; embedding: number[] }[] };
    if (data?.length !== texts.length) throw new Error(`Cloudflare returned ${data?.length ?? 0} vectors for ${texts.length} texts`);
    return data.toSorted((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((item) => item.embedding);
  }

  async query(text: string): Promise<number[]> {
    return (await this.passages([text]))[0]!;
  }
}

/**
 * multilingual-e5-small on our own CPU, for running without any accounts. Customer text stays on
 * the machine. It was trained with the "query: " and "passage: " prefixes.
 */
export class LocalEmbedder implements Embedder {
  readonly engine = 'local';
  readonly price = { input: 0, output: 0 };
  readonly model = 'multilingual-e5-small';
  readonly near = 0.775;
  readonly sure = 0.85;
  warmUp(): Promise<unknown> {
    return this.query('start');
  }

  static #pipeline: Promise<FeatureExtractionPipeline> | undefined;

  static async #load(): Promise<FeatureExtractionPipeline> {
    const { env, pipeline } = await import('@huggingface/transformers');
    env.cacheDir = config.modelsDir;
    return pipeline('feature-extraction', 'Xenova/multilingual-e5-small', { dtype: 'q8', device: 'cpu' });
  }

  async #embed(texts: string[]): Promise<number[][]> {
    LocalEmbedder.#pipeline ??= LocalEmbedder.#load().catch((error: unknown) => {
      LocalEmbedder.#pipeline = undefined;
      throw error;
    });
    const run = await LocalEmbedder.#pipeline;
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += 8) {
      const output = await run(texts.slice(i, i + 8), { pooling: 'mean', normalize: true });
      vectors.push(...(output.tolist() as number[][]));
    }
    return vectors;
  }

  passages(texts: string[]): Promise<number[][]> {
    return this.#embed(texts.map((text) => `passage: ${text}`));
  }

  async query(text: string): Promise<number[]> {
    return (await this.#embed([`query: ${text}`]))[0]!;
  }
}

export const createEmbedder = (): Embedder => (config.cloudflare && config.engine !== 'local' ? new CloudflareEmbedder(config.cloudflare) : new LocalEmbedder());

export const toVector = (values: number[]) => `[${values.join(',')}]`;
