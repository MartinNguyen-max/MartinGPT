import Anthropic from '@anthropic-ai/sdk';
import type { Llm, LlmRequest } from './types.ts';

export class ClaudeLlm implements Llm {
  readonly name = 'claude';
  #client: Anthropic;
  #model: string;

  constructor(apiKey: string, model: string, options: { baseURL?: string } = {}) {
    this.#client = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 1, ...options });
    this.#model = model;
  }

  async *stream({ system, history, prompt, signal }: LlmRequest): AsyncGenerator<string> {
    const stream = this.#client.messages.stream(
      {
        model: this.#model,
        max_tokens: 600,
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
    if (message.stop_reason === 'refusal') console.warn('Claude declined to answer', message.stop_details);
  }
}
