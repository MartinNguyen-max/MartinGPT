import { useEffect, useRef } from 'react';
import type { ChatMode, PublicBot } from '../../../shared/types.ts';
import { createRoot, mountChat, type MountedChat } from '../../../widget/chat.ts';
import { launcherButton } from '../../../widget/launcher.ts';

/** Inside the preview the widget sits in the mock page instead of the browser window. */
const INSIDE = `
.launcher, .panel { position: absolute; pointer-events: auto; }
.panel { width: min(340px, calc(100% - 40px)); height: calc(100% - 40px); }
@media (max-width: 480px) { .panel { inset: 10px; width: auto; height: auto; border-radius: 14px; } }
`;

/**
 * A made-up page with the real widget in the corner, so the owner sees exactly what visitors get.
 * The chat works: open it and ask.
 */
export function SitePreview({ bot, mode, host }: { bot: PublicBot; mode: ChatMode; host: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const open = useRef(false);
  const key = JSON.stringify({ bot, mode });

  useEffect(() => {
    const current = JSON.parse(key) as { bot: PublicBot; mode: ChatMode };
    const root = createRoot(frame.current!, current.bot.color);
    root.append(Object.assign(document.createElement('style'), { textContent: INSIDE }));
    const launcher = launcherButton(current.bot.launcher);
    const panel = Object.assign(document.createElement('div'), { className: `panel ${current.bot.launcher.side}` });
    root.append(launcher, panel);
    let chat: MountedChat | undefined;
    const show = (value: boolean) => {
      open.current = value;
      panel.hidden = !value;
      launcher.hidden = value;
      if (value) chat ??= mountChat(root, panel, { bot: current.bot, mode: current.mode, base: '', onClose: () => show(false) });
    };
    launcher.onclick = () => show(true);
    show(open.current);
    return () => chat?.destroy();
  }, [key]);

  return (
    <div className="mock-browser" aria-label="Sådan ser chatten ud på din side">
      <div className="mock-bar" aria-hidden="true"><i /><i /><i /><span>{host}</span></div>
      <div className="mock-page">
        <div className="mock-nav" aria-hidden="true"><b>{bot.company}</b><span /><span /><span /></div>
        <div className="mock-hero" aria-hidden="true">
          <span className="l1" /><span className="l2" /><span className="l3" />
          <span className="cta" style={{ background: bot.color }} />
        </div>
        <div className="mock-cards" aria-hidden="true"><i /><i /><i /></div>
        <div ref={frame} className="mock-widget" />
      </div>
    </div>
  );
}
