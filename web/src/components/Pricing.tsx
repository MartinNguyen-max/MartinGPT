import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  aboutConversations, AI_MODEL_NAME, answersPerMonth, CHAT_SHARE, CONTACT_EMAIL, LIMITS, PLAN_LIST, planFor, SUGGESTED, visitorsFor, WARN_AT, type Plan,
} from '../../../shared/plans.ts';
import { formatNumber } from '../lib/format.ts';
import { Info } from './Info.tsx';
import { NumberInput } from './NumberInput.tsx';

/** Price and size: the same on the landing page, the plan page and in the guide. */
export function PlanPrice({ plan }: { plan: Plan }) {
  return (
    <>
      <p className="price"><strong>{formatNumber(plan.price)} kr.</strong> <span>/md.</span></p>
      <p className="plan-line">
        {formatNumber(plan.answers)} AI-svar
        <small>ca. {formatNumber(aboutConversations(plan.answers))} samtaler</small>
      </p>
    </>
  );
}

/** The small "i" in the corner of a plan: typical sites, so people can see which one is theirs. */
export function PlanInfo({ plan }: { plan: Plan }) {
  const { bots } = LIMITS[plan.id];
  return (
    <div className="plan-info">
      <Info label={`Hvem passer ${plan.name} til?`}>
        <p><strong>{plan.name}.</strong> {plan.fits}</p>
        <p>Det kan fx være:</p>
        <ul>{plan.examples.map((example) => <li key={example}>{example}</li>)}</ul>
        <p className="muted">
          Rækker typisk til {formatNumber(visitorsFor(plan))} besøgende om måneden
          {bots > 1 ? `, og du kan have chatten på ${bots} forskellige hjemmesider` : ''}.
        </p>
      </Info>
    </div>
  );
}

export function Pricing() {
  return (
    <div className="pricing">
      <div className="pricing-head">
        <h2 id="priser-titel">
          Priser
          <Info label="Hvordan virker planerne?">
            <p>Du betaler for en måned ad gangen og får et antal AI-svar. Hver måned starter forfra, så ubrugte svar bliver ikke gemt.</p>
            <p>Er du ved at løbe tør, skriver vi til dig, når {Math.round(WARN_AT * 100)} % er brugt. Så kan du købe lige det, du mangler til resten af måneden, eller skifte til en større plan og kun betale forskellen. Vi siger, hvad der er bedst for dig.</p>
            <p>Gør du ingenting, svarer den gratis AI, eller chatten skjules. Vi køber aldrig noget for dig.</p>
          </Info>
        </h2>
      </div>
      <p className="pricing-terms">Betal måned for måned, og stop når du vil. I de betalte planer svarer {AI_MODEL_NAME}.</p>
      <div className="plans compact five">
        <article className="plan">
          <div className="plan-info">
            <Info label="Hvem passer Gratis til?">
              <p><strong>Gratis.</strong> Til dig, der vil prøve det af, eller har en side uden mange spørgsmål.</p>
              <p>Det kan fx være:</p>
              <ul><li>Blog</li><li>Forening eller klub</li><li>Portfolio</li><li>Helt ny virksomhed</li></ul>
              <p className="muted">Den gratis AI deles af alle. Er der travlt, får kunden knapper i stedet for svar resten af dagen.</p>
            </Info>
          </div>
          <h3>Gratis</h3>
          <p className="price"><strong>0 kr.</strong></p>
          <p className="plan-line">Gratis AI-chat<small>En mindre AI, der svarer enklere</small></p>
          <Link className="button small outline" to="/opret">Start gratis</Link>
        </article>
        {PLAN_LIST.map((plan) => (
          <article key={plan.id} className={`plan ${plan.id === SUGGESTED ? 'suggested' : ''}`}>
            <PlanInfo plan={plan} />
            <h3>{plan.name}</h3>
            <PlanPrice plan={plan} />
            <Link className={`button small ${plan.id === SUGGESTED ? '' : 'outline'}`} to={`/opret?plan=${plan.id}`}>
              Vælg {plan.name}
            </Link>
          </article>
        ))}
      </div>
      <p className="price-more">
        <WhichPlanButton />
        <span>
          Brug for mere?{' '}
          <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Pris til stor hjemmeside')}`}>Skriv til os</a>
        </span>
      </p>
    </div>
  );
}

/** The calculator lives behind a button, so the prices above stay simple. */
function WhichPlanButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="link" onClick={() => dialog.current?.showModal()}>Hvilken plan passer til mig?</button>
      <dialog ref={dialog} className="sheet" onClick={(e) => e.target === dialog.current && dialog.current.close()}>
        <button type="button" className="sheet-close" aria-label="Luk" onClick={() => dialog.current?.close()}>×</button>
        <WhichPlan />
      </dialog>
    </>
  );
}

export function WhichPlan() {
  const id = useId();
  const [visitors, setVisitors] = useState<number | null>(2_000);
  const answers = Math.round(answersPerMonth(visitors ?? 0));
  const plan = planFor(answers);
  return (
    <section className="prepaid" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Hvilken plan passer til mig?</h3>
      <div className="calculator">
        <label htmlFor={`${id}-visitors`}>Besøgende om måneden</label>
        <NumberInput id={`${id}-visitors`} value={visitors} max={10_000_000} onChange={setVisitors} />
      </div>
      <p aria-live="polite">
        {visitors ? `Det giver ca. ${formatNumber(answers)} svar om måneden. ` : 'Skriv, hvor mange der besøger din side.'}
        {!visitors ? null : plan ? <><strong>{plan.name}</strong> til {plan.price} kr. er nok.</> : 'Det er mere end vores største plan. Skriv til os.'}
      </p>
      <p className="muted">
        Vi regner med, at {formatNumber(CHAT_SHARE * 100)} % af de besøgende skriver, og at de stiller 3 spørgsmål.
      </p>
    </section>
  );
}
