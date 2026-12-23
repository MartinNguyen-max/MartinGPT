export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmRequest {
  /** Stable per bot, so it can be cached. */
  system: string;
  history: Turn[];
  prompt: string;
  signal?: AbortSignal | undefined;
}

export interface Llm {
  readonly name: 'claude' | 'cloudflare' | 'local';
  stream(request: LlmRequest): AsyncGenerator<string>;
}
