import { useEffect } from 'react';
import { NavLink, Outlet, useOutletContext, useParams } from 'react-router';
import { rememberBot } from './Bots.tsx';
import type { Bot } from '../../../shared/types.ts';
import { CrawlProgress } from '../components/CrawlProgress.tsx';
import { usePageTitle } from '../components/Layout.tsx';
import { ErrorText, Loading } from '../components/ui.tsx';
import { api, useAction, useApi } from '../lib/api.ts';

interface BotContext {
  bot: Bot;
  reload: () => Promise<void>;
}

export const useBot = () => useOutletContext<BotContext>();

export function BotPage() {
  const { id } = useParams();
  const { data, error, reload } = useApi<{ bot: Bot }>(`/bots/${id}`, 2000);
  const retry = useAction();
  usePageTitle(data?.bot.company);
  useEffect(() => {
    if (id) rememberBot(id);
  }, [id]);
  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;

  const { bot } = data;
  const reading = bot.status === 'pending' || bot.status === 'crawling';
  const reindex = () => retry.run(async () => {
    await api(`/bots/${bot.id}/reindex`, 'POST');
    await reload();
  });

  return (
    <>
      <div className="bot-head">
        <h1>{bot.company}</h1>
        <a href={bot.url} target="_blank" rel="noopener">{bot.host}</a>
      </div>
      <nav className="tabs" aria-label="Bottens sider">
        <NavLink to="." end>Beskeder</NavLink>
        <NavLink to="svar">Svar</NavLink>
        <NavLink to="udseende">Udseende</NavLink>
        <NavLink to="statistik">Statistik</NavLink>
      </nav>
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
