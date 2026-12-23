import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import type { ChatHistoryItem, LlamaChat, LlamaContextSequence } from 'node-llama-cpp';
import { config } from '../../config.ts';
import type { Llm, LlmRequest } from './types.ts';

const CONTEXT_SIZE = 4096;
const MAX_ANSWER_TOKENS = 160;

interface Loaded {
  chat: LlamaChat;
  sequence: LlamaContextSequence;
}

/**
 * A small open model on our own CPU. Free and private, but slow and less capable than Claude.
 * It answers one visitor at a time; the rest wait in line.
 */
export class LocalLlm implements Llm {
  readonly name = 'local';
  readonly price = { input: 0, output: 0 };
  readonly maxTokens = MAX_ANSWER_TOKENS;
  #loaded: Promise<Loaded> | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  #file: string;

  static modelPath(file = config.localModel): string {
    return path.join(config.modelsDir, file);
  }

  static isInstalled(file = config.localModel): boolean {
    return existsSync(LocalLlm.modelPath(file));
  }

  constructor(file = config.localModel) {
    this.#file = file;
  }

  async #load(): Promise<Loaded> {
    const { getLlama, LlamaChat, QwenChatWrapper } = await import('node-llama-cpp');
    const llama = await getLlama({ gpu: false, logLevel: 'error' as never });
    const model = await llama.loadModel({ modelPath: LocalLlm.modelPath(this.#file) });
    // llama.cpp slows down sharply when its threads compete with other programs, so leave room.
    const threads = Math.max(2, Math.floor(availableParallelism() * 0.67));
    const context = await model.createContext({ contextSize: CONTEXT_SIZE, threads, sequences: 1 });
    const sequence = context.getSequence();
    return { sequence, chat: new LlamaChat({ contextSequence: sequence, chatWrapper: new QwenChatWrapper({ thoughts: 'discourage' }) }) };
  }

  warmUp(): Promise<unknown> {
    return this.#ready();
  }

  #ready(): Promise<Loaded> {
    this.#loaded ??= this.#load().catch((error: unknown) => {
      this.#loaded = undefined;
      throw error;
    });
    return this.#loaded;
  }

  async *stream({ system, history, prompt, signal }: LlmRequest): AsyncGenerator<string> {
    const previous = this.#queue;
    const turn = Promise.withResolvers<void>();
    this.#queue = turn.promise;
    await previous;

    const stop = new AbortController();
    const abort = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
    let generation: Promise<unknown> = Promise.resolve();
    try {
      if (signal?.aborted) return;
      const { chat } = await this.#ready();
      const items: ChatHistoryItem[] = [{ type: 'system', text: system }];
      for (const { role, content } of history) {
        items.push(role === 'user' ? { type: 'user', text: content } : { type: 'model', response: [content] });
      }
      items.push({ type: 'user', text: prompt }, { type: 'model', response: [] });

      const pieces: string[] = [];
      let wake: () => void = () => undefined;
      let done = false;
      let failure: unknown;
      generation = chat
        .generateResponse(items, {
          temperature: 0,
          maxTokens: MAX_ANSWER_TOKENS,
          signal: abort,
          stopOnAbortSignal: true,
          repeatPenalty: { lastTokens: 48, penalty: 1.05 },
          onTextChunk: (text) => {
            pieces.push(text);
            wake();
          },
        })
        .catch((error: unknown) => {
          failure = error;
        })
        .finally(() => {
          done = true;
          wake();
        });

      while (true) {
        if (pieces.length) yield pieces.splice(0).join('');
        else if (done) break;
        else await new Promise<void>((resolve) => (wake = resolve));
      }
      if (failure) throw failure;
    } finally {
      // Runs when the reader stops early too, so the next visitor never waits for an abandoned answer.
      stop.abort();
      await generation;
      turn.resolve();
    }
  }
}
