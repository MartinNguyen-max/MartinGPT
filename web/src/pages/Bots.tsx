import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { LIMITS } from '../../../shared/plans.ts';
import type { Bot } from '../../../shared/types.ts';
import { usePageTitle } from '../components/Layout.tsx';
import { ErrorText, Field, Loading } from '../components/ui.tsx';
import { api, isReading, useAction, useApi } from '../lib/api.ts';
import { formatDateTime, formatNumber, plural } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';

const STATUS: Record<Bot['status'], string> = {
  pending: 'Venter på at læse siden',
  crawling: 'Læser siden',
  ready: 'Svarer',
  failed: 'Kunne ikke læse siden',
};

const LAST_BOT = 'martingpt-bot';
export const rememberBot = (id: string) => {
  try { localStorage.setItem(LAST_BOT, id); } catch { /* private mode */ }
};

/** After logging in, the messages come first: straight to the inbox of the bot used last. */
export function AppHome() {
  const { me } = useSession();
  const { data, error } = useApi<{ bots: Bot[] }>('/bots');
  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;
  if (!data.bots.length || !me?.setupDone) return <Navigate to="/app/kom-i-gang" replace />;
  let last: string | null = null;
  try { last = localStorage.getItem(LAST_BOT); } catch { /* private mode */ }
  const bot = data.bots.find((b) => b.id === last) ?? data.bots[0]!;
  return <Navigate to={`/app/bot/${bot.id}`} replace />;
}

export function Bots() {
  usePageTitle('Mine botter');
  const { me } = useSession();
  const { data, error } = useApi<{ bots: Bot[] }>('/bots', ({ bots }) => bots.some(isReading) && 5000);
  const { busy, error: createError, run } = useAction();
  const navigate = useNavigate();
  if (!data || !me) return error ? <ErrorText>{error}</ErrorText> : <Loading />;

  const { bots } = data;
  const room = LIMITS[me.tier].bots - bots.length;
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = new FormData(event.currentTarget).get('url');
    void run(async () => {
      const { bot } = await api<{ bot: Bot }>('/bots', 'POST', { url });
      navigate(`/app/bot/${bot.id}/udseende`);
    });
  };

  return (
    <>
      <h1>{bots.length ? 'Dine botter' : 'Lav din første bot'}</h1>
      {bots.length > 0 && (
        <ul className="rows">
          {bots.map((bot) => (
            <li key={bot.id}>
              <Link to={`/app/bot/${bot.id}`}>
                <strong>{bot.company}</strong>
                <span>{bot.host}</span>
                <span className={`status ${bot.status}`}>{STATUS[bot.status]}</span>
                <span className="muted">
                  {bot.lastIndexedAt ? `${plural(bot.pageCount, 'side', 'sider')}, læst ${formatDateTime(bot.lastIndexedAt)}` : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {room > 0 ? (
        <form className="form inline" onSubmit={create}>
          <Field label={bots.length ? 'Tilføj en hjemmeside mere' : 'Hvilken hjemmeside skal botten svare for?'} hint="Brug kun en side, du selv har ansvar for.">
            <input name="url" inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="dinbutik.dk" required maxLength={500} />
          </Field>
          <button className="button" disabled={busy}>Lav bot</button>
          <ErrorText>{createError}</ErrorText>
        </form>
      ) : (
        <p>
          {me.tier === 'gratis'
            ? <>Den gratis version dækker én hjemmeside. <Link to="/app/pakker">Køb en pakke</Link> for at få op til {LIMITS.pakke.bots}.</>
            : `Du kan have ${plural(LIMITS.pakke.bots, 'hjemmeside', 'hjemmesider')}. Skriv til os, hvis du har brug for flere.`}
        </p>
      )}
      <p className="muted">
        {me.tier === 'gratis' && me.answersLeft === 0
          ? 'Du bruger den gratis version med en mindre AI.'
          : `Du har ${formatNumber(me.answersLeft)} AI-svar tilbage. Du har brugt ${formatNumber(me.usage.thisMonth)} i denne måned.`}
      </p>
    </>
  );
}
