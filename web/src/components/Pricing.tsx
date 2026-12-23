import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  aboutConversations, AI_MODEL_NAME, answersPerMonth, CHAT_SHARE, CONTACT_EMAIL, PACK_LIST, perAnswer, REFILL_AT, type Pack,
} from '../../../shared/plans.ts';
import { formatNumber } from '../lib/format.ts';
import { Info } from './Info.tsx';

/** "ca. 7 måneder" or "ca. 12 dage": how long a pack lasts at this many answers a month. */
export function lastsFor(answers: number, perMonth: number): string | null {
  if (perMonth <= 0) return null;
  const months = answers / perMonth;
  if (months >= 24) return 'over 2 år';
  if (months >= 1.5) return `ca. ${Math.round(months)} måneder`;
  return `ca. ${Math.max(Math.round(months * 30), 1)} dage`;
}

/** Price, size and price per answer: the same on the landing page, the pack page and in the guide. */
export function PackPrice({ pack }: { pack: Pack }) {
  return (
    <>
      <p className="price"><strong>{formatNumber(pack.price)} kr.</strong></p>
      <p className="plan-line">
        {formatNumber(pack.answers)} AI-svar, ca. {formatNumber(aboutConversations(pack.answers))} samtaler
        <small>{formatNumber(Math.round(perAnswer(pack) * 10) / 10)} øre pr. svar</small>
      </p>
    </>
  );
}

export function Pricing() {
  return (
    <div className="pricing">
      <div className="pricing-head">
        <h2 id="priser-titel">
          Priser
          <Info label="Hvordan virker pakkerne?">
            <p>Du køber et antal AI-svar, ligesom et taletidskort. Svarene udløber ikke, og en større pakke er billigere pr. svar.</p>
            <p>Du vælger selv, om vi skal købe en ny pakke automatisk, når {Math.round(REFILL_AT * 100)} % er brugt, eller om du vil gøre det selv. Så får du en mail, før de slipper op.</p>
            <p>Når svarene er brugt, skifter chatten til den gratis AI, eller den skjules. Det vælger du også selv.</p>
          </Info>
        </h2>
      </div>
      <p className="pricing-terms">Betal én gang, og svarene udløber ikke. Intet abonnement, ingen binding. Pakkernes svar laves af {AI_MODEL_NAME}.</p>
      <div className="plans compact">
        <article className="plan">
          <h3>Gratis</h3>
          <p className="price"><strong>0 kr.</strong></p>
          <p className="plan-line">Gratis AI-chat<small>En mindre AI, der svarer enklere</small></p>
          <Link className="button small outline" to="/opret">Start gratis</Link>
        </article>
        {PACK_LIST.map((pack) => (
          <article key={pack.id} className={`plan ${pack.id === 'mellem' ? 'suggested' : ''}`}>
            <h3>{pack.name}</h3>
            <PackPrice pack={pack} />
            <Link className={`button small ${pack.id === 'mellem' ? '' : 'outline'}`} to={`/opret?pakke=${pack.id}`}>
              Vælg {pack.name}
            </Link>
          </article>
        ))}
      </div>
      <p className="price-more">
        <HowLongButton />
        <span>
          Brug for mere?{' '}
          <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Pris til stor hjemmeside')}`}>Skriv til os</a>
        </span>
      </p>
    </div>
  );
}

/** The calculator lives behind a button, so the prices above stay simple. */
function HowLongButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="link" onClick={() => dialog.current?.showModal()}>Hvor længe rækker en pakke?</button>
      <dialog ref={dialog} className="sheet" onClick={(e) => e.target === dialog.current && dialog.current.close()}>
        <button type="button" className="sheet-close" aria-label="Luk" onClick={() => dialog.current?.close()}>×</button>
        <HowLong />
      </dialog>
    </>
  );
}

export function HowLong() {
  const id = useId();
  const [visitors, setVisitors] = useState(2_000);
  const perMonth = answersPerMonth(visitors);
  return (
    <section className="prepaid" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Hvor længe rækker en pakke?</h3>
      <div className="calculator">
        <label htmlFor={`${id}-visitors`}>Besøgende om måneden</label>
        <input
          id={`${id}-visitors`} type="number" inputMode="numeric" min={0} step={500} value={visitors}
          onChange={(event) => setVisitors(Math.max(0, Math.min(10_000_000, Number(event.target.value) || 0)))}
        />
      </div>
      <ul className="lasts" aria-live="polite">
        {PACK_LIST.map((pack) => (
          <li key={pack.id}><strong>{pack.name}</strong> rækker {lastsFor(pack.answers, perMonth) ?? 'for evigt'}</li>
        ))}
      </ul>
      <p className="muted">
        Vi regner med, at {formatNumber(CHAT_SHARE * 100)} % af de besøgende skriver, og at de stiller 3 spørgsmål.
      </p>
    </section>
  );
}
