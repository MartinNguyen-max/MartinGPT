import { config } from '../../config.ts';
import { ClaudeLlm } from './claude.ts';
import { LocalLlm } from './local.ts';
import type { Llm } from './types.ts';

/** Claude when there is a key, else the free local model, else null: quote the best passage. */
export function createLlm(): Llm | null {
  const { engine, anthropicKey, claudeModel } = config;
  if (engine === 'claude' || (engine === 'auto' && anthropicKey)) {
    if (!anthropicKey) throw new Error('AI_ENGINE=claude requires ANTHROPIC_API_KEY');
    return new ClaudeLlm(anthropicKey, claudeModel);
  }
  if (engine === 'local' && !LocalLlm.isInstalled()) throw new Error('The local model is missing. Run "npm run setup".');
  if (engine !== 'extract' && LocalLlm.isInstalled()) return new LocalLlm();
  return null;
}
