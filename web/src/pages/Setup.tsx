import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PLAN_LIST, AI_MODEL_NAME, isPlanId } from '../../../shared/plans.ts';
import type { Bot } from '../../../shared/types.ts';
import { CrawlProgress } from '../components/CrawlProgress.tsx';
import { Install } from '../components/Install.tsx';
import { usePageTitle } from '../components/Layout.tsx';
import { ErrorText, Field, Loading } from '../components/ui.tsx';
import { UsageSettings } from '../components/UsageSettings.tsx';
import { api, isReading, useAction, useApi } from '../lib/api.ts';
import { formatNumber } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import { AnswersLeft, PlanChoice, useBuy } from './Billing.tsx';

const STEPS = ['Din hjemmeside', 'Sådan svarer botten', 'Sæt chatten på'] as const;

/**
 * The guide every new account goes through: the website, how the bot answers and what happens
 * when the answers run out, and then how to put the chat on the site. It can be run again any time.
 */
export function Setup() {
  usePageTitle('Kom i gang');
  const { me } = useSession();
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useApi<{ bots: Bot[] }>('/bots', ({ bots }) => bots.some(isReading) && 2000);
  if (!me || !data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;

  const bot = data.bots.find((b) => b.id === params.get('bot')) ?? data.bots[0];
  // Coming back from paying lands on the step where the plan was chosen.
  const step = Number(params.get('trin') ?? (params.get('betalt') ? 2 : bot ? 2 : 1));
  const go = (next: number) => {
    const keep = Object.fromEntries([...params].filter(([key]) => key === 'plan' || key === 'bot'));
    setParams({ ...keep, ...(bot && { bot: bot.id }), trin: String(next) });
    window.scrollTo(0, 0);
  };

  return (
    <div className="setup">
      <h1>Kom i gang</h1>
      <ol className="stepper">
        {STEPS.map((title, i) => (
          <li key={title} aria-current={step === i + 1 ? 'step' : undefined} className={step > i + 1 ? 'done' : ''}>
            {step > i + 1 && bot ? <button type="button" className="link" onClick={() => go(i + 1)}>{title}</button> : title}
          </li>
        ))}
      </ol>
      {step === 1 && <SiteStep bot={bot} onDone={async () => { await reload(); go(2); }} />}
      {step === 2 && bot && <AnswerStep onDone={() => go(3)} />}
      {step === 3 && bot && <InstallStep bot={bot} />}
    </div>
  );
}

function SiteStep({ bot, onDone }: { bot: Bot | undefined; onDone: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = new FormData(event.currentTarget).get('url');
    void run(async () => {
      await api<{ bot: Bot }>('/bots', 'POST', { url });
      await onDone();
    });
  };
  if (bot) {
    return (
      <section className="setup-step">
        <h2>Botten læser {bot.host}</h2>
        {isReading(bot) ? <CrawlProgress bot={bot} /> : (
          <p>Den har læst {formatNumber(bot.pageCount)} sider og er klar.</p>
        )}
        <p className="muted">Du kan fortsætte, mens den læser.</p>
        <button type="button" className="button" onClick={() => void onDone()}>Næste</button>
      </section>
    );
  }
  return (
    <section className="setup-step">
      <h2>Hvilken hjemmeside skal botten svare for?</h2>
      <form className="form inline" onSubmit={create}>
        <Field label="Din hjemmeside" hint="Brug kun en side, du selv har ansvar for.">
          <input name="url" inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="dinbutik.dk" required maxLength={500} />
        </Field>
        <button className="button" disabled={busy}>Næste</button>
        <ErrorText>{error}</ErrorText>
      </form>
    </section>
  );
}

function AnswerStep({ onDone }: { onDone: () => void }) {
  const { me } = useSession();
  const [params] = useSearchParams();
  const [choice, setChoice] = useState<'gratis' | 'ai'>(isPlanId(params.get('plan')) || (me && me.tier !== 'gratis') ? 'ai' : 'gratis');
  const { busy, error, choose } = useBuy('/app/kom-i-gang');
  if (!me) return null;
  const paying = me.tier !== 'gratis';
  return (
    <section className="setup-step">
      <h2>Hvordan skal botten svare dine kunder?</h2>
      {params.get('betalt') && <p className="notice good" role="status">Tak for købet. Svarene er klar om et øjeblik.</p>}
      <div className="choice-cards" role="radiogroup" aria-label="Slags bot">
        <label className={choice === 'gratis' ? 'picked' : ''}>
          <input type="radio" name="kind" checked={choice === 'gratis'} onChange={() => setChoice('gratis')} />
          <strong>Gratis AI</strong>
          <span>Kunderne skriver selv, og en mindre AI svarer ud fra din side. Den er langsommere og svarer enklere.</span>
        </label>
        <label className={choice === 'ai' ? 'picked' : ''}>
          <input type="radio" name="kind" checked={choice === 'ai'} onChange={() => setChoice('ai')} />
          <strong>{AI_MODEL_NAME.split(' fra ')[0]}</strong>
          <span>{AI_MODEL_NAME} svarer hurtigere og forstår mere. Fra {PLAN_LIST[0]!.price} kr. om måneden.</span>
        </label>
      </div>

      {choice === 'ai' && (
        <>
          {paying ? <div className="current-plan"><AnswersLeft me={me} /></div> : (
            <>
              <h3>Vælg en plan</h3>
              <p className="muted">Betal måned for måned, og stop når du vil. Er du i tvivl, så begynd med Start. Du kan altid skifte.</p>
              <PlanChoice me={me} busy={busy} onChoose={(plan) => void choose(plan)} />
              <ErrorText>{error}</ErrorText>
            </>
          )}
          <h3>Indstillinger</h3>
          <UsageSettings me={me} />
        </>
      )}

      <div className="actions">
        {choice === 'gratis' || paying ? (
          <button type="button" className="button" onClick={onDone}>Næste</button>
        ) : (
          <button type="button" className="button quiet" onClick={onDone}>Spring over, og brug den gratis AI indtil videre</button>
        )}
      </div>
    </section>
  );
}

function InstallStep({ bot }: { bot: Bot }) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const finish = () =>
    run(async () => {
      await api('/me', 'PATCH', { setupDone: true });
      await refresh();
      navigate(`/app/bot/${bot.id}`);
    });
  return (
    <section className="setup-step">
      <h2>Sæt chatten på din side</h2>
      <p>
        Kopiér linjen, og sæt den ind på {bot.host}. Vil du først se, hvordan den ser ud, eller ændre farve og navn, så gå til{' '}
        <Link to={`/app/bot/${bot.id}/udseende`}>Udseende</Link>.
      </p>
      <Install siteKey={bot.siteKey} host={bot.host} open />
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        <button type="button" className="button" disabled={busy} onClick={() => void finish()}>Færdig</button>
      </div>
    </section>
  );
}
