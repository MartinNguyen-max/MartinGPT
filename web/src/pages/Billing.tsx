import { useNavigate, useSearchParams } from 'react-router';
import { isPackId, PACK_LIST, PACKS, type PackId } from '../../../shared/plans.ts';
import type { Me } from '../../../shared/types.ts';
import { usePageTitle } from '../components/Layout.tsx';
import { lastsFor, PackPrice } from '../components/Pricing.tsx';
import { ErrorText } from '../components/ui.tsx';
import { UsageSettings } from '../components/UsageSettings.tsx';
import { api, useAction } from '../lib/api.ts';
import { formatNumber } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';

/** Sends the customer to pay: Stripe, or the test page until Stripe is connected. */
export function useBuy(returnTo: '/app/pakker' | '/app/kom-i-gang') {
  const navigate = useNavigate();
  const action = useAction();
  const buy = (pack: PackId) =>
    action.run(async () => {
      const { url } = await api<{ url: string }>('/billing/buy', 'POST', { pack, returnTo });
      if (url.startsWith('/')) navigate(url);
      else location.assign(url);
    });
  return { ...action, buy };
}

/** Answers left, as a meter, and how long they last at the customer's pace. */
export function AnswersLeft({ me }: { me: Me }) {
  if (me.tier === 'gratis' && me.answersLeft === 0) {
    return <p>Du bruger den gratis version, hvor en mindre AI svarer kunderne. Køb en pakke, så svarer Claude Haiku.</p>;
  }
  const time = lastsFor(me.answersLeft, me.usage.perMonth);
  return (
    <>
      <label>
        Du har <strong>{formatNumber(me.answersLeft)} AI-svar</strong> tilbage
        <meter min={0} max={Math.max(me.answersFilled, me.answersLeft, 1)} low={me.answersFilled * 0.21} optimum={me.answersFilled} value={me.answersLeft} />
      </label>
      {me.answersLeft === 0 ? (
        <p><strong>Svarene er brugt.</strong> {me.whenEmpty === 'skjul' ? 'Chatten er skjult på din side.' : 'Chatten svarer nu med den gratis AI.'}</p>
      ) : (
        me.usage.perMonth > 0 && (
          <p className="muted">
            Du bruger ca. {formatNumber(me.usage.perMonth)} svar om måneden, så de rækker {time}.
          </p>
        )
      )}
    </>
  );
}

/** Three packs to choose from, each with how long it lasts for this customer. */
export function PackChoice({ me, busy, onChoose, label = 'Køb' }: { me: Me; busy: boolean; onChoose: (pack: PackId) => void; label?: string }) {
  return (
    <div className="plans compact">
      {PACK_LIST.map((pack) => {
        const time = lastsFor(pack.answers, me.usage.perMonth);
        return (
          <article key={pack.id} className={`plan ${pack.id === 'mellem' ? 'suggested' : ''}`}>
            <h3>{pack.name}</h3>
            <PackPrice pack={pack} />
            <p className="muted small">{time ? `Rækker ${time} med dit forbrug` : pack.fits}</p>
            <button type="button" className={`button small ${pack.id === 'mellem' ? '' : 'outline'}`} disabled={busy} onClick={() => onChoose(pack.id)}>
              {label} {pack.name}
            </button>
          </article>
        );
      })}
    </div>
  );
}

export function Packs() {
  usePageTitle('Pakker');
  const { me } = useSession();
  const [params] = useSearchParams();
  const { busy, error, buy } = useBuy('/app/pakker');
  if (!me) return null;
  return (
    <>
      <h1>Pakker</h1>
      {params.get('betalt') && (
        <p className="notice good" role="status">Tak. Svarene er klar, så snart betalingen er bekræftet. Det tager normalt få sekunder.</p>
      )}
      <section className="current-plan">
        <AnswersLeft me={me} />
      </section>
      <section>
        <h2>Køb svar</h2>
        <p className="muted">Svarene lægges oven i dem, du har, og udløber ikke. Intet abonnement.</p>
        <PackChoice me={me} busy={busy} onChoose={(pack) => void buy(pack)} />
        <ErrorText>{error}</ErrorText>
      </section>
      <section>
        <h2>Indstillinger</h2>
        <UsageSettings me={me} />
      </section>
    </>
  );
}

/** Stands in for Stripe until it is connected. It never asks for card details. */
export function TestCheckout() {
  usePageTitle('Testbetaling');
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const wanted = params.get('pakke');
  const pack = PACKS[isPackId(wanted) ? wanted : 'lille'];
  const back = params.get('tilbage') === '/app/kom-i-gang' ? '/app/kom-i-gang' : '/app/pakker';
  const confirm = () =>
    run(async () => {
      await api('/billing/confirm-test', 'POST', { pack: pack.id });
      await refresh();
      navigate(`${back}?betalt=1`, { replace: true });
    });
  return (
    <main className="narrow">
      <h1>Testbetaling</h1>
      <p className="notice">
        Betaling er ikke koblet til endnu. Der bliver ikke trukket penge, og du skal ikke skrive kortoplysninger.
      </p>
      <table>
        <tbody>
          <tr>
            <td>MartinGPT {pack.name}, {formatNumber(pack.answers)} AI-svar</td>
            <td className="number">{formatNumber(pack.price)} kr.</td>
          </tr>
        </tbody>
      </table>
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        <button type="button" className="button" disabled={busy} onClick={() => void confirm()}>
          Gennemfør testbetaling
        </button>
        <button type="button" className="button quiet" onClick={() => navigate(back)}>
          Fortryd
        </button>
      </div>
    </main>
  );
}
