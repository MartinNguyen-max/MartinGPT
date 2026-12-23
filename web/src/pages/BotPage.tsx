import { useEffect } from 'react';
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router';
import type { ReactNode } from 'react';
import { rememberBot } from './Bots.tsx';
import type { Bot } from '../../../shared/types.ts';
import { CrawlProgress } from '../components/CrawlProgress.tsx';
import { usePageTitle, useTopBarSection } from '../components/Layout.tsx';
import { ErrorText, Loading } from '../components/ui.tsx';
import { api, isReading, useAction, useApi } from '../lib/api.ts';

interface BotContext {
  bot: Bot;
  reload: () => Promise<void>;
}

export const useBot = () => useOutletContext<BotContext>();

export function BotPage() {
  const { id } = useParams();
  const { data, error, reload } = useApi<{ bot: Bot }>(`/bots/${id}`, ({ bot }) => isReading(bot) && 2000);
  const retry = useAction();
  usePageTitle(data?.bot.company);
  const company = data?.bot.company;
  const base = `/app/bot/${id}`;
  // The bot's name and tabs sit in the top bar: one header, and the rest of the screen for the page.
  const section: ReactNode = company ? (
    <nav className="topbar-section" aria-label="Bottens sider">
      <Link className="section-name" to="/app/botter" title="Alle dine hjemmesider">{company}</Link>
      <NavLink to={base} end>Beskeder</NavLink>
      <NavLink to={`${base}/svar`}>Svar</NavLink>
      <NavLink to={`${base}/udseende`}>Udseende</NavLink>
      <NavLink to={`${base}/statistik`}>Statistik</NavLink>
    </nav>
  ) : null;
  useTopBarSection(section, `${base}|${company ?? ''}`);
  useEffect(() => {
    if (id) rememberBot(id);
  }, [id]);
  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;

  const { bot } = data;
  const reading = isReading(bot);
  const reindex = () => retry.run(async () => {
    await api(`/bots/${bot.id}/reindex`, 'POST');
    await reload();
  });

  return (
    <>
      <h1 className="sr-only">{bot.company}</h1>
      {reading && <CrawlProgress bot={bot} />}
      {bot.statusMessage && (
        <div className="notice" role="alert">
          <p>{bot.statusMessage}</p>
          {bot.lastIndexedAt && <p>Botten svarer videre ud fra det, den læste sidst.</p>}
          <button type="button" className="button small" disabled={retry.busy} onClick={reindex}>Prøv igen</button>
        </div>
      )}
      <ErrorText>{retry.error}</ErrorText>
      {bot.lastIndexedAt && <Outlet context={{ bot, reload } satisfies BotContext} />}
    </>
  );
}
