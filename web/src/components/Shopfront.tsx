import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { Bot, ChatMode, PublicBot } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';
import { ChatFrame } from './ChatFrame.tsx';
import { CrawlProgress } from './CrawlProgress.tsx';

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
  const [mode, setMode] = useState<ChatMode>('menu');
  const { config } = useSession();
  const aiReady = config ? config.engine !== 'extract' : true;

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
    <section className={`shop ${chat ? 'open' : ''}`} aria-label="Prøv botten">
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
          <ChatFrame bot={chat} mode={mode} className="window-chat" />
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
            <ModeSwitch value={mode} onChange={setMode} aiReady={aiReady} />
            <p>
              {mode === 'ai' && config?.engine === 'local' ? 'Testversion med en lille AI. Svarene bliver bedre med Claude. ' : ''}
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

export function ModeSwitch({ value, onChange, aiReady, aiNote }: { value: ChatMode; onChange: (mode: ChatMode) => void; aiReady: boolean; aiNote?: string }) {
  return (
    <fieldset className="switch small">
      <legend className="sr-only">Slags bot</legend>
      <label>
        <input type="radio" name="mode" checked={value === 'menu'} onChange={() => onChange('menu')} />
        <span>Knapper (gratis)</span>
      </label>
      <label title={aiReady ? undefined : 'AI er ikke sat op på serveren endnu'}>
        <input type="radio" name="mode" checked={value === 'ai'} disabled={!aiReady} onChange={() => onChange('ai')} />
        <span>AI-chat{aiNote ? ` ${aiNote}` : ''}</span>
      </label>
    </fieldset>
  );
}
