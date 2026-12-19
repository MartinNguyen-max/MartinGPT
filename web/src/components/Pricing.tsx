import { useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  ANSWERS_PER_CONVERSATION, CHAT_SHARE, CONTACT_EMAIL, conversations, PAID_PLANS, PLAN_LIST, PLANS, PREPAID, prepaidMonthly,
  type Interval, type Plan,
} from '../../../shared/plans.ts';
import { formatKr, formatNumber, plural } from '../lib/format.ts';
import { Info } from './Info.tsx';

export function IntervalSwitch({ value, onChange }: { value: Interval; onChange: (value: Interval) => void }) {
  return (
    <fieldset className="switch small">
      <legend className="sr-only">Betaling</legend>
      {(['year', 'month'] as const).map((interval) => (
        <label key={interval}>
          <input type="radio" name="interval" checked={value === interval} onChange={() => onChange(interval)} />
          <span>{interval === 'year' ? 'Årligt, 2 md. gratis' : 'Månedligt'}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function PriceTag({ plan, interval }: { plan: Plan; interval: Interval }) {
  const perMonth = Math.round(interval === 'year' ? plan.yearly / 12 : plan.monthly);
  return (
    <p className="price">
      <strong>{formatNumber(perMonth)} kr.</strong> {plan.monthly > 0 && <span>/md.</span>}
    </p>
  );
}

/** One short line: what the customer gets. */
const planLine = (plan: Plan) => (plan.chat === 'menu' ? 'Knapper, uden AI' : `AI-chat, ca. ${formatNumber(conversations(plan))} samtaler/md.`);

/** The longer list, for the subscription page. */
export function PlanFeatures({ plan }: { plan: Plan }) {
  return (
    <ul>
      <li>{planLine(plan)}</li>
      {plan.chat === 'ai' && <li>Nok til ca. {formatNumber(plan.visitors)} besøgende/md.</li>}
      <li>{plural(plan.bots, 'hjemmeside', 'hjemmesider')}, op til {formatNumber(plan.pages)} sider</li>
      {plan.branding && <li>Viser “Lavet med MartinGPT”</li>}
    </ul>
  );
}

export function Pricing() {
  const [interval, setInterval] = useState<Interval>('year');
  return (
    <div className="pricing">
      <div className="pricing-head">
        <h2 id="priser-titel">
          Priser
          <Info label="Hvilken skal jeg vælge?">
            <p><strong>Gratis:</strong> kunderne trykker sig frem til svaret med knapper.</p>
            <p><strong>Lille</strong> passer til op til ca. 10.000 besøgende om måneden, <strong>Mellem</strong> til 50.000 og <strong>Stor</strong> til 200.000.</p>
            <p>Bruger kunderne alle svarene, skifter chatten til knapper resten af måneden. Du kan skifte når som helst.</p>
            <p>Betaler du årligt, får du 2 måneder gratis.</p>
          </Info>
        </h2>
        <IntervalSwitch value={interval} onChange={setInterval} />
      </div>
      <div className="plans compact">
        {PLAN_LIST.map((plan) => (
          <article key={plan.id} className={`plan ${plan.id === 'lille' ? 'suggested' : ''}`}>
            <h3>{plan.name}</h3>
            <PriceTag plan={plan} interval={interval} />
            <p className="plan-line">{planLine(plan)}</p>
            <Link
              className={`button small ${plan.id === 'lille' ? '' : 'outline'}`}
              to={plan.id === 'gratis' ? '/opret' : `/opret?plan=${plan.id}&interval=${interval}`}
            >
              {plan.id === 'gratis' ? 'Start gratis' : `Vælg ${plan.name}`}
            </Link>
          </article>
        ))}
      </div>
      <p className="price-more">
        <PrepaidButton />
        <span>
          Over {formatNumber(PLANS.stor.visitors)} besøgende?{' '}
          <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Pris til stor hjemmeside')}`}>Skriv til os</a>
        </span>
      </p>
    </div>
  );
}

/** Pay as you go lives behind a button, so the prices above stay simple. */
function PrepaidButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="link" onClick={() => dialog.current?.showModal()}>Hellere betale efter forbrug?</button>
      <dialog ref={dialog} className="sheet" onClick={(e) => e.target === dialog.current && dialog.current.close()}>
        <button type="button" className="sheet-close" aria-label="Luk" onClick={() => dialog.current?.close()}>×</button>
        <Prepaid>
          <Link className="button" to="/opret?plan=forbrug">Vælg Forbrug</Link>
        </Prepaid>
      </dialog>
    </>
  );
}

const perConversation = PREPAID.perAnswer * ANSWERS_PER_CONVERSATION;

/** Pay as you go in three facts and a calculator. */
export function Prepaid({ children }: { children?: ReactNode }) {
  const id = useId();
  const [visitors, setVisitors] = useState(2_000);
  const monthly = prepaidMonthly(visitors);
  const months = monthly > 0 ? Math.floor(PREPAID.deposit / monthly) : Infinity;
  const cheaper = PAID_PLANS.map((plan) => PLANS[plan]).find((plan) => plan.monthly < monthly && visitors <= plan.visitors);
  return (
    <section className="prepaid" id="forbrug" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Betal efter forbrug</h3>
      <dl className="facts">
        <div><dt>Du betaler ind</dt><dd>{formatKr(PREPAID.deposit)}</dd></div>
        <div><dt>Hvert AI-svar</dt><dd>{PREPAID.perAnswer} øre</dd></div>
        <div><dt>Det, du ikke bruger</dt><dd>Får du tilbage</dd></div>
      </dl>
      <div className="calculator">
        <label htmlFor={`${id}-visitors`}>Besøgende om måneden</label>
        <input
          id={`${id}-visitors`} type="number" inputMode="numeric" min={0} step={500} value={visitors}
          onChange={(event) => setVisitors(Math.max(0, Math.min(10_000_000, Number(event.target.value) || 0)))}
        />
        <p aria-live="polite">
          ≈ <strong>{formatKr(monthly)} om måneden</strong>
          {months === Infinity ? '' : months >= 1 ? `. ${formatKr(PREPAID.deposit)} rækker ${plural(months, 'måned', 'måneder')}.` : `. ${formatKr(PREPAID.deposit)} rækker under en måned.`}
          {cheaper && ` ${cheaper.name} er billigere for dig.`}
        </p>
      </div>
      <details>
        <summary>Sådan virker det</summary>
        <p>
          Hver gang AI’en svarer en kunde, trækkes {PREPAID.perAnswer} øre fra din saldo. En samtale er typisk {ANSWERS_PER_CONVERSATION} svar, altså
          ca. {perConversation} øre. Regneren går ud fra, at {formatNumber(CHAT_SHARE * 100)} % af de besøgende skriver.
        </p>
        <p>Er pengene brugt, svarer botten med knapper, til du betaler mere ind. Pengene udløber ikke, og trykker du “Få pengene tilbage”, sender vi resten til dit kort.</p>
      </details>
      {children}
    </section>
  );
}
