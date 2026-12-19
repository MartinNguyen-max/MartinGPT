import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { isPlanId, PAID_PLANS, PLAN_LIST, PLANS, PREPAID, type Interval, type PlanId } from '../../../shared/plans.ts';
import { usePageTitle } from '../components/Layout.tsx';
import { IntervalSwitch, PlanFeatures, Prepaid, PriceTag } from '../components/Pricing.tsx';
import { ConfirmButton, ErrorText } from '../components/ui.tsx';
import { api, useAction } from '../lib/api.ts';
import { formatDate, formatKr, formatNumber, formatOre } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';

export function Billing() {
  usePageTitle('Abonnement');
  const { me, config, refresh } = useSession();
  const [params] = useSearchParams();
  const [interval, setInterval] = useState<Interval>(params.get('interval') === 'month' ? 'month' : 'year');
  const { busy, error, run } = useAction();
  const navigate = useNavigate();
  const wanted = params.get('plan');
  useEffect(() => {
    if (wanted === 'forbrug') document.getElementById('forbrug')?.scrollIntoView();
  }, [wanted]);
  if (!me) return null;
  const plan = PLANS[me.plan];
  const subscribed = (PAID_PLANS as readonly string[]).includes(me.plan);
  const answersLeft = Math.floor(me.balance / PREPAID.perAnswer);

  const choose = (id: PlanId) =>
    run(async () => {
      const { url } = await api<{ url: string }>('/billing/checkout', 'POST', { plan: id, interval });
      if (url.startsWith('/')) {
        await refresh();
        navigate(url);
      }
      else location.assign(url);
    });
  const deposit = () =>
    run(async () => {
      const { url } = await api<{ url: string }>('/billing/deposit', 'POST');
      if (url.startsWith('/')) navigate(url);
      else location.assign(url);
    });
  const refund = () =>
    run(async () => {
      await api('/billing/refund', 'POST');
      await refresh();
    });
  const change = (action: 'cancel' | 'resume') =>
    run(async () => {
      await api(`/billing/${action}`, 'POST');
      await refresh();
    });

  return (
    <>
      <h1>Abonnement</h1>
      {params.get('betalt') && (
        <p className="notice good" role="status">
          Tak. Dit abonnement er aktivt, så snart betalingen er bekræftet. Det tager normalt få sekunder.
        </p>
      )}
      {params.get('indbetalt') && (
        <p className="notice good" role="status">
          Tak. Pengene står på din saldo, så snart betalingen er bekræftet. Det tager normalt få sekunder.
        </p>
      )}
      <section className="current-plan">
        <p>
          Du har <strong>{plan.name}</strong>
          {me.interval && `, betalt ${me.interval === 'year' ? 'årligt' : 'månedligt'}`}.
        </p>
        {me.periodEnd && (
          <p>
            {me.cancelAtPeriodEnd ? 'Abonnementet stopper' : 'Fornyes'} {formatDate(me.periodEnd)}.
            {me.cancelAtPeriodEnd && ' Derefter har du Gratis.'}
          </p>
        )}
        {me.plan === 'forbrug' ? (
          <p>
            Saldo: <strong>{formatOre(me.balance)}</strong> Det rækker til ca. {formatNumber(answersLeft)} AI-svar.
            {' '}Brugt i denne måned: {formatNumber(me.usage.aiAnswers)} svar.
          </p>
        ) : (
          <label>
            {formatNumber(me.usage.aiAnswers)} af {formatNumber(me.usage.limit)} AI-svar brugt i denne måned
            <meter min={0} max={me.usage.limit} high={me.usage.limit * 0.8} value={me.usage.aiAnswers} />
          </label>
        )}
        {subscribed &&
          (me.cancelAtPeriodEnd ? (
            <button type="button" className="button outline" disabled={busy} onClick={() => void change('resume')}>
              Behold abonnementet
            </button>
          ) : (
            <ConfirmButton confirm="Opsig abonnementet" disabled={busy} onConfirm={() => void change('cancel')}>
              Opsig
            </ConfirmButton>
          ))}
        <ErrorText>{error}</ErrorText>
      </section>
      <section>
        <h2>Skift abonnement</h2>
        <IntervalSwitch value={interval} onChange={setInterval} />
        <div className="plans">
          {PLAN_LIST.filter((p) => p.id !== 'gratis').map((p) => {
            const current = p.id === me.plan && interval === me.interval;
            return (
              <article key={p.id} className={`plan ${p.id === wanted ? 'suggested' : ''}`}>
                <h3>{p.name}</h3>
                <p>{p.tagline}<small>{p.fits}</small></p>
                <PriceTag plan={p} interval={interval} />
                <PlanFeatures plan={p} />
                {/* With Stripe, switching charges the saved card at once, so ask first. */}
                {!current && subscribed && config?.payments === 'stripe' ? (
                  <ConfirmButton confirm="Skift nu, og betal forskellen" disabled={busy} onConfirm={() => void choose(p.id)}>
                    Skift til {p.name}
                  </ConfirmButton>
                ) : (
                  <button type="button" className="button" disabled={busy || current} onClick={() => void choose(p.id)}>
                    {current ? 'Det har du nu' : `Vælg ${p.name}`}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>
      <section>
        <Prepaid>
          {subscribed ? (
            <p className="muted">Du har et abonnement. Opsig det, hvis du hellere vil betale efter forbrug.</p>
          ) : (
            <button type="button" className="button" disabled={busy} onClick={() => void deposit()}>
              Betal {formatKr(PREPAID.deposit)} ind
            </button>
          )}
          {me.balance > 0 && (
            <ConfirmButton confirm={`Send ${formatOre(me.balance)} tilbage til mit kort`} disabled={busy} onConfirm={() => void refund()}>
              Få pengene tilbage ({formatOre(me.balance)})
            </ConfirmButton>
          )}
          <ErrorText>{error}</ErrorText>
        </Prepaid>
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
  const wanted = params.get('plan');
  const isDeposit = params.has('indbetaling');
  const plan = isPlanId(wanted) && wanted !== 'gratis' && wanted !== 'forbrug' ? PLANS[wanted] : PLANS.lille;
  const interval: Interval = params.get('interval') === 'month' ? 'month' : 'year';
  const amount = isDeposit ? PREPAID.deposit : interval === 'year' ? plan.yearly : plan.monthly;
  const confirm = () =>
    run(async () => {
      if (isDeposit) await api('/billing/confirm-deposit', 'POST');
      else await api('/billing/confirm-test', 'POST', { plan: plan.id, interval });
      await refresh();
      navigate(isDeposit ? '/app/abonnement?indbetalt=1' : '/app/abonnement?betalt=1', { replace: true });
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
            <td>
              {isDeposit ? 'MartinGPT Forbrug, indbetaling' : `MartinGPT ${plan.name}, ${interval === 'year' ? 'et år' : 'en måned'}`}
            </td>
            <td className="number">{formatNumber(amount)} kr.</td>
          </tr>
        </tbody>
      </table>
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        <button type="button" className="button" disabled={busy} onClick={() => void confirm()}>
          Gennemfør testbetaling
        </button>
        <button type="button" className="button quiet" onClick={() => navigate('/app/abonnement')}>
          Fortryd
        </button>
      </div>
    </main>
  );
}
