import { useEffect, useRef } from 'react';
import type { ChatMode, PublicBot } from '../../../shared/types.ts';
import { createRoot, mountChat } from '../../../widget/chat.ts';

/** Shows the real widget inside a page, so what you try is exactly what visitors get. */
export function ChatFrame({ bot, mode, className }: { bot: PublicBot; mode?: ChatMode; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const key = JSON.stringify({ bot, mode });

  useEffect(() => {
    const current = JSON.parse(key) as { bot: PublicBot; mode?: ChatMode };
    const root = createRoot(host.current!, current.bot.color);
    const container = document.createElement('div');
    container.style.height = '100%';
    root.append(container);
    const chat = mountChat(root, container, { bot: current.bot, mode: current.mode, base: '' });
    return () => chat.destroy();
  }, [key]);

  return <div ref={host} className={className} />;
}
