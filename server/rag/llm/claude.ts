import Anthropic from '@anthropic-ai/sdk';
import type { Llm, LlmRequest, Price } from './types.ts';

/** Input is priced as a cache write, the dearest kind. A model not listed counts as very dear, so the daily limit still holds. */
const PRICES: Record<string, Price> = {
  'claude-haiku-5-5': { input: 0.125, output: 0.5 },
  'claude-sonnet-5-5': { input: 2.5, output: 10 },
  'claude-sonnet-5-6': { input: 2.5, output: 10 },
  'claude-opus-5-5': { input: 5, output: 20 },
  'claude-opus-5-6': { input: 5, output: 20 },
};
const UNKNOWN_PRICE: Price = { input: 20, output: 100 };

export class ClaudeLlm implements Llm {
  readonly name = 'claude';
  readonly price: Price;
  readonly maxTokens = 600;
  #client: Anthropic;
  #model: string;

  constructor(apiKey: string, model: string, options: { baseURL?: string } = {}) {
    this.#client = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 1, ...options });
    this.#model = model;
    this.price = PRICES[model] ?? UNKNOWN_PRICE;
  }

  async *stream({ system, history, prompt, signal, onUsage }: LlmRequest): AsyncGenerator<string> {
    const stream = this.#client.messages.stream(
      {
        model: this.#model,
        max_tokens: this.maxTokens,
        // Short look-up answers gain nothing from thinking, and thinking is billed as output.
        thinking: { type: 'disabled' },
        output_config: { effort: 'low' },
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [...history, { role: 'user', content: prompt }],
      },
      { signal },
    );
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text;
    }
    const message = await stream.finalMessage();
    const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = message.usage;
    onUsage?.({ input: input_tokens + (cache_creation_input_tokens ?? 0) + (cache_read_input_tokens ?? 0), output: output_tokens });
    if (message.stop_reason === 'refusal') console.warn('Claude declined to answer', message.stop_details);
  }
}
