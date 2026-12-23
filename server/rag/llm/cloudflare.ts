import { cloudflare, CloudflareError, type CloudflareAccount } from '../../lib/cloudflare.ts';
import type { Llm, LlmRequest } from './types.ts';

const MAX_ANSWER_TOKENS = 400;
const TIMEOUT_MS = 25_000;
/** Models that think before they answer unless told not to. Thinking costs neurons and time, and gains nothing here. */
const THINKS = /gemma-4|qwen3|glm-/;

interface Chunk {
  choices?: { delta?: { content?: string | null } }[];
  error?: unknown;
}

/** An open model at Cloudflare. It answers the free version and the demo on the landing page. */
export class CloudflareLlm implements Llm {
  readonly name = 'cloudflare';
  readonly model: string;
  #account: CloudflareAccount;

  constructor(account: CloudflareAccount, model: string) {
    this.#account = account;
    this.model = model;
  }

  async *stream({ system, history, prompt, signal }: LlmRequest): AsyncGenerator<string> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const response = await cloudflare(
      this.#account,
      '/chat/completions',
      {
        model: this.model,
        messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: prompt }],
        stream: true,
        max_tokens: MAX_ANSWER_TOKENS,
        temperature: 0,
        ...(THINKS.test(this.model) && { chat_template_kwargs: { enable_thinking: false } }),
      },
      signal ? AbortSignal.any([signal, timeout]) : timeout,
    );
    let said = false;
    for await (const data of events(response)) {
      const chunk = JSON.parse(data) as Chunk;
      if (chunk.error) throw new CloudflareError(response.status, data);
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
