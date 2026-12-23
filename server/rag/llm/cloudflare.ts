import { cloudflare, CloudflareError, type CloudflareAccount } from '../../lib/cloudflare.ts';
import type { Llm, LlmRequest, Price } from './types.ts';

const TIMEOUT_MS = 25_000;
/** Models that think before they answer unless told not to. Thinking costs neurons and time, and gains nothing here. */
const THINKS = /gemma-4|qwen3|glm-/;

/** From Cloudflare's price list. A model not listed counts as the dearest one, so the daily limit still holds. */
const PRICES: Record<string, Price> = {
  '@cf/google/gemma-4-26b-a4b-it': { input: 0.1, output: 0.3 },
  '@cf/qwen/qwen3-30b-a3b-fp8': { input: 0.051, output: 0.335 },
  '@cf/mistralai/mistral-small-3.1-24b-instruct': { input: 0.351, output: 0.555 },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { input: 0.293, output: 2.253 },
};
const UNKNOWN_PRICE: Price = { input: 1.4, output: 7 };

interface Chunk {
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  choices?: { delta?: { content?: string | null } }[];
  error?: unknown;
}

/** An open model at Cloudflare. It answers the free version and the demo on the landing page. */
export class CloudflareLlm implements Llm {
  readonly name = 'cloudflare';
  readonly model: string;
  readonly price: Price;
  readonly maxTokens = 400;
  #account: CloudflareAccount;

  constructor(account: CloudflareAccount, model: string) {
    this.#account = account;
    this.model = model;
    this.price = PRICES[model] ?? UNKNOWN_PRICE;
  }

  async *stream({ system, history, prompt, signal, onUsage }: LlmRequest): AsyncGenerator<string> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const response = await cloudflare(
      this.#account,
      '/chat/completions',
      {
        model: this.model,
        messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: prompt }],
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: this.maxTokens,
        temperature: 0,
        ...(THINKS.test(this.model) && { chat_template_kwargs: { enable_thinking: false } }),
      },
      signal ? AbortSignal.any([signal, timeout]) : timeout,
    );
    let said = false;
    for await (const data of events(response)) {
      const chunk = JSON.parse(data) as Chunk;
      if (chunk.error) throw new CloudflareError(response.status, data);
      const { prompt_tokens: input, completion_tokens: output } = chunk.usage ?? {};
      if (input && output) onUsage?.({ input, output });
      const text = chunk.choices?.[0]?.delta?.content;
      if (text) {
        said = true;
        yield text;
      }
    }
    // An empty answer is a fault, not a "don't know": the visitor should get the buttons.
    if (!said) throw new Error(`${this.model} answered nothing`);
  }
}

/** The data lines of a server-sent event stream, whole even when the network splits them. */
async function* events(response: Response): AsyncGenerator<string> {
  let rest = '';
  const decoder = new TextDecoder();
  for await (const part of response.body ?? []) {
    rest += decoder.decode(part as Uint8Array, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop()!;
    for (const line of lines) {
      const data = /^data:\s*(.+?)\s*$/.exec(line)?.[1];
      if (data === '[DONE]') return;
      if (data) yield data;
    }
  }
}
