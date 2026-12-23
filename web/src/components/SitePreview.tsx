import { useEffect, useRef, useState } from 'react';
import type { ChatMode, PublicBot } from '../../../shared/types.ts';
import { createRoot, mountChat, type MountedChat } from '../../../widget/chat.ts';
import { launcherButton } from '../../../widget/launcher.ts';

/** Inside the preview the widget sits in the mock page instead of the browser window. */
const INSIDE = `
.launcher, .panel { position: absolute; pointer-events: auto; }
.panel { width: min(340px, calc(100% - 40px)); height: calc(100% - 40px); }
@media (max-width: 480px) { .panel { inset: 10px; width: auto; height: auto; border-radius: 14px; } }
`;

/** The customer's front page for the preview: its address once it is ready, or why it can't be shown. */
export interface FrontPage { src: string | null; loading: boolean; error?: string }

/**
 * Fetches the customer's own front page. While it loads, or if the site won't let us in, the
 * made-up page is shown instead, with the reason. Nothing is fetched until it is wanted.
 */
export function useFrontPage(siteKey: string, wanted = true): FrontPage {
  const [page, setPage] = useState<FrontPage>({ src: null, loading: false });
  useEffect(() => {
    setPage({ src: null, loading: Boolean(siteKey && wanted) });
    if (!siteKey || !wanted) return;
    const url = `/api/side/${encodeURIComponent(siteKey)}`;
    const abort = new AbortController();
    // The server keeps the page for a while, so the iframe's own request is quick.
    fetch(url, { signal: abort.signal })
      .then(async (response) => {
        if (response.ok) return setPage({ src: url, loading: false });
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setPage({ src: null, loading: false, error: body.error ?? 'Vi kunne ikke vise forsiden lige nu.' });
      })
      .catch(() => !abort.signal.aborted && setPage({ src: null, loading: false, error: 'Vi kunne ikke vise forsiden lige nu.' }));
    return () => abort.abort();
  }, [siteKey, wanted]);
  return page;
}

/**
 * The customer's front page, or a made-up one, with the real widget in the corner, so the owner
 * sees exactly what visitors get. The page scrolls, and the chat works: open it and ask.
 */
export function SitePreview({ bot, mode, host, page, className = '' }: {
  bot: PublicBot; mode: ChatMode; host: string; page?: FrontPage; className?: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const src = page?.src;
  useEffect(() => setLoaded(false), [src]);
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
    <div className={`mock-browser ${className}`} aria-label="Sådan ser chatten ud på din side">
      <div className="mock-bar" aria-hidden="true"><i /><i /><i /><span>{host}</span></div>
      <div className={`mock-page ${src ? 'real' : ''}`}>
        {(page?.loading || (src && !loaded)) && <p className="mock-notice">Henter forsiden af {host} …</p>}
        {page?.error && (
          <p className="mock-notice" role="status">
            <b>Vi kan ikke vise din forside.</b> {page.error} Her ser du en opdigtet side i stedet. Chatten virker på samme måde.
          </p>
        )}
        {(!src || !loaded) && (
          <>
            <div className="mock-nav" aria-hidden="true"><b>{bot.company}</b><span /><span /><span /></div>
            <div className="mock-hero" aria-hidden="true">
              <span className="l1" /><span className="l2" /><span className="l3" />
              <span className="cta" style={{ background: bot.color }} />
            </div>
            <div className="mock-cards" aria-hidden="true"><i /><i /><i /></div>
          </>
        )}
        {src && (
          // No scripts, no forms, no links: only a picture of the page that can scroll.
          <iframe src={src} sandbox="" title={`Forsiden af ${host}`} className={loaded ? 'shown' : ''} onLoad={() => setLoaded(true)} />
        )}
        <div ref={frame} className="mock-widget" />
      </div>
    </div>
  );
}
