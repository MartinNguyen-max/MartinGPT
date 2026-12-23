import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { Bot, PublicBot } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';
import { ChatFrame } from './ChatFrame.tsx';
import { CrawlProgress } from './CrawlProgress.tsx';
import { SitePreview, useFrontPage } from './SitePreview.tsx';

const EXAMPLE_KEY = 'sk_eksempel';

/**
 * The demo is a shop: the visitor writes their address on the sign, and the bot moves into the window.
 */
export function Shopfront() {
  const [url, setUrl] = useState('');
  const [demo, setDemo] = useState<Bot>();
  const [chat, setChat] = useState<PublicBot>();
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState(false);
  // The chat on its own first; their front page behind it is an extra, fetched only when asked for.
  const [view, setView] = useState<'side' | 'chat'>('chat');
  const page = useFrontPage(chat?.siteKey ?? '', view === 'side');
  const host = demo?.host ?? `${location.host}/eksempel`;
  const { config } = useSession();

  const reading = demo && !chat && !error;
  const siteKey = demo?.siteKey;

  const openChat = async (key: string) => setChat(await api<PublicBot>(`/widget/${key}`));

  useEffect(() => {
    if (!reading || !siteKey) return;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const { bot } = await api<{ bot: Bot }>(`/demo/${siteKey}`);
        if (stopped) return;
        setDemo(bot);
        if (bot.status === 'failed') setError(bot.statusMessage ?? 'Vi kunne ikke læse siden.');
        if (bot.status === 'ready') {
          clearInterval(timer);
          await openChat(bot.siteKey);
        }
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
    }, 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [reading, siteKey]);

  const reset = () => {
    setDemo(undefined);
    setChat(undefined);
    setError(undefined);
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    reset();
    setStarting(true);
    try {
      setDemo((await api<{ bot: Bot }>('/demo', 'POST', { url })).bot);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const tryExample = async () => {
    reset();
    try {
      await openChat(EXAMPLE_KEY);
      setUrl('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className={`shop ${chat ? 'open' : ''} ${chat && view === 'side' ? 'wide' : ''}`} aria-label="Prøv botten">
      <form className="sign" onSubmit={start}>
        <label htmlFor="site">Din hjemmeside</label>
        <div>
          <input
            id="site"
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="url"
            spellCheck={false}
            required
            maxLength={500}
            placeholder="dinbutik.dk"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button type="submit" disabled={starting || Boolean(reading)}>
            Prøv botten
          </button>
        </div>
      </form>
      <div className="awning" aria-hidden="true">
        {Array.from({ length: 11 }, (_, i) => (
          <i key={i} />
        ))}
      </div>
      <div className="window">
        {chat ? (
          view === 'side'
            ? <SitePreview bot={chat} mode={chat.mode} host={host} page={page} className="window-site" />
            : <ChatFrame bot={chat} className="window-chat" />
        ) : reading ? (
          <CrawlProgress bot={demo} />
        ) : (
          <div className="window-idle">
            {error ? (
              <p role="alert">{error}</p>
            ) : (
              <p>Skriv din adresse på skiltet.</p>
            )}
            <button type="button" onClick={tryExample}>
              Eller prøv en opdigtet frisør
            </button>
          </div>
        )}
      </div>
      <div className="shop-note">
        {chat ? (
          <>
            <div className="shop-switches">
              <ViewSwitch value={view} onChange={setView} />
            </div>
            <p>
              {view === 'side' ? 'Tryk på knappen i hjørnet, og prøv chatten. ' : ''}
              {chat.mode === 'ai' && (chat.siteKey === EXAMPLE_KEY && config?.engine === 'claude'
                ? 'Her svarer Claude Haiku, ligesom i de betalte planer. '
                : 'Her svarer den gratis AI. I de betalte planer svarer Claude Haiku, som er hurtigere og klogere. ')}
              {chat.siteKey === EXAMPLE_KEY
                ? <a href="/eksempel/">Se botten på frisørens side</a>
                : <Link to={`/opret?url=${encodeURIComponent(demo?.url ?? '')}`}>Behold botten gratis</Link>}
            </p>
          </>
        ) : null}
      </div>
    </section>
  );
}

function ViewSwitch({ value, onChange }: { value: 'side' | 'chat'; onChange: (view: 'side' | 'chat') => void }) {
  return (
    <fieldset className="switch small">
      <legend className="sr-only">Vis</legend>
      <label>
        <input type="radio" name="view" checked={value === 'chat'} onChange={() => onChange('chat')} />
        <span>Chat</span>
      </label>
      <label>
        <input type="radio" name="view" checked={value === 'side'} onChange={() => onChange('side')} />
        <span>Vis på din side</span>
      </label>
    </fieldset>
  );
}
