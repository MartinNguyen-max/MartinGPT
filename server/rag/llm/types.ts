export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}

/** Dollars per million tokens. */
export interface Price {
  input: number;
  output: number;
}

export interface LlmRequest {
  /** Stable per bot, so it can be cached. */
  system: string;
  history: Turn[];
  prompt: string;
  signal?: AbortSignal | undefined;
  /** Called with the tokens used, when the engine tells. */
  onUsage?: ((tokens: { input: number; output: number }) => void) | undefined;
}

export interface Llm {
  readonly name: 'claude' | 'cloudflare' | 'local';
  readonly price: Price;
  /** The longest answer it may give. */
  readonly maxTokens: number;
  /** Loads the model ahead of the first question. */
  warmUp?(): Promise<unknown>;
  stream(request: LlmRequest): AsyncGenerator<string>;
}
