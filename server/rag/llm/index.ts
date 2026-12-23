import { config } from '../../config.ts';
import { ClaudeLlm } from './claude.ts';
import { CloudflareLlm } from './cloudflare.ts';
import { LocalLlm } from './local.ts';
import type { Llm } from './types.ts';

/** The free model: Cloudflare when there is a key, else the local model if it is downloaded, else null for buttons. */
function createOpenLlm(): Llm | null {
  const { engine, cloudflare, cloudflareModel } = config;
  if (engine === 'extract') return null;
  if (cloudflare && engine !== 'local') return new CloudflareLlm(cloudflare, cloudflareModel);
  return LocalLlm.isInstalled() ? new LocalLlm() : null;
}

/** Answers for bought answers: Claude when there is a key, else the free model. */
export function createLlm(): Llm | null {
  const { engine, anthropicKey, claudeModel, cloudflare } = config;
  if (engine === 'claude' || (engine === 'auto' && anthropicKey)) {
    if (!anthropicKey) throw new Error('AI_ENGINE=claude requires ANTHROPIC_API_KEY');
    return new ClaudeLlm(anthropicKey, claudeModel);
  }
  if (engine === 'cloudflare' && !cloudflare) throw new Error('AI_ENGINE=cloudflare requires CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN');
  if (engine === 'local' && !LocalLlm.isInstalled()) throw new Error('The local model is missing. Run "npm run setup".');
  return createOpenLlm();
}

/** The free version and the landing page demo. Without Claude it is the same model as the paid one, so it is made only once. */
export const createFreeLlm = (paid: Llm | null): Llm | null => (paid && paid.name !== 'claude' ? paid : createOpenLlm());
