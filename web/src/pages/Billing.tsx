import { useNavigate, useSearchParams } from 'react-router';
import { advice, isPlanId, isUpgrade, PLAN_LIST, PLANS, SUGGESTED, topUp, upgrade, type PlanId } from '../../../shared/plans.ts';
import type { Me } from '../../../shared/types.ts';
import { usePageTitle } from '../components/Layout.tsx';
import { PlanPrice } from '../components/Pricing.tsx';
import { ConfirmButton, ErrorText } from '../components/ui.tsx';
import { UsageSettings } from '../components/UsageSettings.tsx';
import { api, useAction } from '../lib/api.ts';
import { formatDay, formatNumber } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';

type ReturnTo = '/app/abonnement' | '/app/kom-i-gang';

/** Sends the customer to pay: Stripe, or the test page until Stripe is connected. */
export function useBuy(returnTo: ReturnTo) {
  const navigate = useNavigate();
  const { refresh } = useSession();
  const action = useAction();
  const go = (path: string, body?: unknown) =>
    action.run(async () => {
      const { url } = await api<{ url: string }>(path, 'POST', body ?? {});
      if (!url.startsWith('/')) return location.assign(url);
      await refresh();
      navigate(url);
    });
  return {
    ...action,
    choose: (plan: PlanId) => go('/billing/plan', { plan, returnTo }),
    buyExtra: () => go('/billing/topup'),
  };
}

/** The plan, this month's answers as a meter, and what happens at the end of the month. */
export function AnswersLeft({ me }: { me: Me }) {
  if (me.tier === 'gratis') {
    return <p>Du bruger den gratis version, hvor en mindre AI svarer kunderne. Vælg en plan, så svarer Claude Haiku.</p>;
  }
  const plan = PLANS[me.tier];
  const end = me.periodEnd && formatDay(me.periodEnd);
  return (
    <>
      <label>
        Du har <strong>{formatNumber(me.answersLeft)} af {formatNumber(me.answersFilled)} AI-svar</strong> tilbage på {plan.name}
        <meter min={0} max={Math.max(me.answersFilled, 1)} low={me.answersFilled * 0.21} optimum={me.answersFilled} value={me.answersLeft} />
      </label>
      {me.answersLeft === 0 && (
        <p><strong>Månedens svar er brugt.</strong> {me.whenEmpty === 'skjul' ? 'Chatten er skjult på din side.' : 'Chatten svarer nu med den gratis AI.'}</p>
      )}
      {end && (
        <p className="muted">
          {me.cancelled
            ? `Opsagt. ${plan.name} stopper den ${end}, og derefter er du på den gratis version.`
            : me.nextPlan
              ? `Den ${end} skifter du til ${PLANS[me.nextPlan].name} til ${PLANS[me.nextPlan].price} kr. om måneden.`
              : `Den ${end} får du ${formatNumber(plan.answers)} nye svar for ${plan.price} kr.`}
        </p>
      )}
    </>
  );
}

/** Shown when the answers are running out: buy enough for the month, or move up. The best one is marked. */
function MoreAnswers({ me, busy, onExtra, onPlan }: { me: Me; busy: boolean; onExtra: () => void; onPlan: (plan: PlanId) => void }) {
  const options = advice(me);
  if (!options || me.tier === 'gratis') return null;
  const { topUp: extra, plan, best } = options;
  const more = plan && upgrade(me.tier, plan.id);
  const cards = [
    <article key="extra" className={`plan ${best === 'topUp' ? 'suggested' : ''}`}>
      <h3>Køb til resten af måneden</h3>
      <p className="price"><strong>{extra.price} kr.</strong> <span>én gang</span></p>
      <p className="plan-line">{formatNumber(extra.answers)} ekstra svar<small>Beregnet ud fra dit forbrug indtil nu</small></p>
      <button type="button" className={`button small ${best === 'topUp' ? '' : 'outline'}`} disabled={busy} onClick={onExtra}>Køb {formatNumber(extra.answers)} svar</button>
    </article>,
    plan && more && (
      <article key="plan" className={`plan ${best === 'upgrade' ? 'suggested' : ''}`}>
        <h3>Skift til {plan.name}</h3>
        <p className="price"><strong>{more.price} kr.</strong> <span>nu</span></p>
        <p className="plan-line">
          {formatNumber(more.answers)} ekstra svar med det samme
          <small>Derefter {plan.price} kr. om måneden. Du kan gå ned igen når som helst.</small>
        </p>
        <button type="button" className={`button small ${best === 'upgrade' ? '' : 'outline'}`} disabled={busy} onClick={() => onPlan(plan.id)}>Skift til {plan.name}</button>
      </article>
    ),
  ];
  return (
    <section>
      <h2>Få flere svar nu</h2>
      {plan && <p className="muted">Den med rød kant er bedst for dig lige nu.</p>}
      <div className="plans compact">{best === 'upgrade' ? cards.reverse() : cards}</div>
    </section>
  );
}

/** The four plans. For someone on a plan the button says what the change costs and when it happens. */
export function PlanChoice({ me, busy, onChoose }: { me: Me; busy: boolean; onChoose: (plan: PlanId) => void }) {
  const { tier } = me;
  return (
    <div className="plans compact">
      {PLAN_LIST.map((plan) => {
        const current = tier === plan.id;
        const highlight = tier === 'gratis' ? plan.id === SUGGESTED : current;
        return (
          <article key={plan.id} className={`plan ${highlight ? 'suggested' : ''}`}>
            <h3>{plan.name}</h3>
            <PlanPrice plan={plan} />
            <p className="muted small">{plan.fits}</p>
            {current && !me.nextPlan ? <p><strong>Din plan</strong></p> : (
              <button type="button" className={`button small ${highlight ? '' : 'outline'}`} disabled={busy || me.nextPlan === plan.id} onClick={() => onChoose(plan.id)}>
                {current ? `Behold ${plan.name}`
                  : me.nextPlan === plan.id ? 'Fra næste måned'
                    : tier === 'gratis' ? `Vælg ${plan.name}`
                      : isUpgrade(tier, plan.id) ? `Skift nu for ${upgrade(tier, plan.id).price} kr.`
                        : 'Skift fra næste måned'}
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
}

export function Subscription() {
  usePageTitle('Abonnement');
  const { me, refresh } = useSession();
  const [params] = useSearchParams();
  const { busy, error, choose, buyExtra } = useBuy('/app/abonnement');
  const stop = useAction();
  if (!me) return null;
  const setCancelled = (cancelled: boolean) =>
    stop.run(async () => {
      await api(`/billing/${cancelled ? 'cancel' : 'resume'}`, 'POST', {});
      await refresh();
    });
  return (
    <>
      <h1>Abonnement</h1>
      {params.get('betalt') && (
        <p className="notice good" role="status">Tak. Svarene er klar, så snart betalingen er bekræftet. Det tager normalt få sekunder.</p>
      )}
      {params.get('aendret') && <p className="notice good" role="status">Din ændring er gemt.</p>}
      <section className="current-plan">
        <AnswersLeft me={me} />
      </section>
      <MoreAnswers me={me} busy={busy} onExtra={() => void buyExtra()} onPlan={(plan) => void choose(plan)} />
      <section>
        <h2>{me.tier === 'gratis' ? 'Vælg en plan' : 'Skift plan'}</h2>
        <p className="muted">
          {me.tier === 'gratis'
            ? 'Betal måned for måned, og stop når du vil. Svarene gælder i en måned.'
            : 'En større plan gælder med det samme, og du betaler kun forskellen. En mindre gælder fra næste måned.'}
        </p>
        <PlanChoice me={me} busy={busy} onChoose={(plan) => void choose(plan)} />
        <ErrorText>{error}</ErrorText>
      </section>
      <section>
        <h2>Indstillinger</h2>
        <UsageSettings me={me} />
      </section>
      {me.tier !== 'gratis' && (
        <section>
          <h2>Opsigelse</h2>
          {me.cancelled ? (
            <button type="button" className="button" disabled={stop.busy} onClick={() => void setCancelled(false)}>Fortryd opsigelsen</button>
          ) : (
            <>
              <p className="muted">Du kan bruge resten af måneden. Derefter fortsætter chatten gratis med en mindre AI.</p>
              <ConfirmButton confirm="Ja, opsig" onConfirm={() => void setCancelled(true)}>Opsig</ConfirmButton>
            </>
          )}
          <ErrorText>{stop.error}</ErrorText>
        </section>
      )}
    </>
  );
}

/** Stands in for Stripe until it is connected. It never asks for card details. */
export function TestCheckout() {
  usePageTitle('Testbetaling');
  const { me, refresh } = useSession();
  const { busy, error, run } = useAction();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const wanted = params.get('plan');
  const plan = isPlanId(wanted) ? PLANS[wanted] : null;
  const back: ReturnTo = params.get('tilbage') === '/app/kom-i-gang' ? '/app/kom-i-gang' : '/app/abonnement';
  if (!me) return null;
  const extra = plan ? me.tier !== 'gratis' && isUpgrade(me.tier, plan.id) && upgrade(me.tier, plan.id) : topUp(me);
  const line = !plan
    ? extra && { text: `${formatNumber(extra.answers)} ekstra AI-svar til resten af måneden`, price: extra.price }
    : extra
      ? { text: `Skift til ${plan.name}, ${formatNumber(extra.answers)} ekstra AI-svar i denne måned`, price: extra.price }
      : { text: `MartinGPT ${plan.name}, ${formatNumber(plan.answers)} AI-svar om måneden`, price: plan.price };
  const confirm = () =>
    run(async () => {
      await api('/billing/confirm-test', 'POST', plan ? { plan: plan.id } : {});
      await refresh();
      navigate(`${back}?betalt=1`, { replace: true });
    });
  return (
    <main className="narrow">
      <h1>Testbetaling</h1>
      <p className="notice">
        Betaling er ikke koblet til endnu. Der bliver ikke trukket penge, og du skal ikke skrive kortoplysninger.
      </p>
      {line && (
        <table>
          <tbody>
            <tr>
              <td>{line.text}</td>
              <td className="number">{formatNumber(line.price)} kr.</td>
            </tr>
          </tbody>
        </table>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        <button type="button" className="button" disabled={busy || !line} onClick={() => void confirm()}>
          Gennemfør testbetaling
        </button>
        <button type="button" className="button quiet" onClick={() => navigate(back)}>
          Fortryd
        </button>
      </div>
    </main>
  );
}
