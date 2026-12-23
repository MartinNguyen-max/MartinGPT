/**
 * The script customers paste on their site:
 *   <script src="https://martingpt.example/widget.js" data-site-key="sk_..." defer></script>
 *
 * It sets no cookies and stores nothing in the browser. The shadow root keeps the customer's CSS
 * out of the widget and the widget's CSS out of the page.
 */
import type { PublicBot } from '../shared/types.ts';
import { createRoot, mountChat, type MountedChat } from './chat.ts';
import { launcherButton } from './launcher.ts';

const script = document.currentScript as HTMLScriptElement | null;

async function start(): Promise<void> {
  const siteKey = script?.dataset.siteKey;
  if (!script || !siteKey) return console.warn('MartinGPT: data-site-key mangler på script-tagget.');
  const base = new URL(script.src).origin;

  const response = await fetch(`${base}/api/widget/${encodeURIComponent(siteKey)}`, { credentials: 'omit' });
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as { error?: string } | null;
    return console.warn(`MartinGPT: ${data?.error ?? response.status}`);
  }
  const bot = (await response.json()) as PublicBot;
  // The owner chose to hide the chat while they have no AI answers left.
  if (bot.hidden) return;

  const host = document.createElement('div');
  const root = createRoot(host, bot.color);
  const launcher = launcherButton(bot.launcher);
  launcher.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('div');
  panel.className = `panel ${bot.launcher.side}`;
  panel.hidden = true;
  root.append(launcher, panel);
  document.body.append(host);

  let chat: MountedChat | undefined;
  const toggle = (open: boolean) => {
    panel.hidden = !open;
    launcher.hidden = open;
    launcher.setAttribute('aria-expanded', String(open));
    if (open) {
      chat ??= mountChat(root, panel, { bot, base, onClose: () => toggle(false) });
      chat.focus();
    } else launcher.focus();
  };
  launcher.onclick = () => toggle(true);
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') toggle(false);
  });
}

const run = () => void start().catch(() => console.warn('MartinGPT: chatten kunne ikke hentes.'));
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
else run();
