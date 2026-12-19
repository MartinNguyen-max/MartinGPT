import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { RETENTION_DAYS } from '../../../shared/plans.ts';
import { Footer, TopBar, usePageTitle } from '../components/Layout.tsx';

const QUESTIONS: [question: string, answer: ReactNode][] = [
  ['Hvad er forskellen på knapper og AI-chat?', 'Med knapper trykker kunden sig frem til svaret. Det er gratis og kan ikke sige noget forkert. I AI-chatten skriver kunden selv, og en AI svarer ud fra din side.'],
  ['Hvad gør AI’en, når den ikke kender svaret?', 'Den siger det og tilbyder kunden at skrive til dig. Du svarer under Beskeder.'],
  ['Virker det med min hjemmeside?', 'Ja, med WordPress, Shopify, Wix, Squarespace og de fleste andre. Du får en vejledning til din slags side.'],
  ['Hvad hvis jeg ændrer min hjemmeside?', 'Botten læser siden igen hver uge, eller når du beder om det.'],
  ['Hvad gemmer I om mine kunder?', `Samtalerne, så du kan læse dem. De slettes efter ${RETENTION_DAYS} dage. Chatten sætter ingen cookies.`],
];

/** Three steps, each with a small picture of what you actually see. */
export function HowItWorks() {
  usePageTitle('Sådan virker det');
  return (
    <>
      <TopBar />
      <main className="how">
        <h1>Klar på få minutter</h1>
        <ol className="steps">
          <li>
            <div className="step-art" aria-hidden="true">
              <span className="fake-input">dinbutik.dk</span>
              <span className="fake-bar"><i /></span>
            </div>
            <h2>Skriv din adresse</h2>
            <p>Botten læser din hjemmeside. Det tager typisk under et minut.</p>
          </li>
          <li>
            <div className="step-art" aria-hidden="true">
              <span className="fake-plan">Gratis</span>
              <span className="fake-plan picked">Lille</span>
              <span className="fake-plan">Mellem</span>
            </div>
            <h2>Vælg gratis eller et abonnement</h2>
            <p>Gratis giver knapper. Med et abonnement svarer AI’en.</p>
          </li>
          <li>
            <div className="step-art" aria-hidden="true">
              <code className="fake-code">&lt;script src="…/widget.js"&gt;</code>
              <span className="fake-done">✓ Chatten er på siden</span>
            </div>
            <h2>Sæt én linje ind</h2>
            <p>Kopiér linjen ind på din side. Så er chatten klar med det samme.</p>
          </li>
        </ol>
        <p className="how-actions">
          <Link className="button" to="/opret">Start gratis</Link>
          <a href="/eksempel/">Se chatten på en eksempelside</a>
        </p>
        <section className="how-faq" aria-labelledby="faq-titel">
          <h2 id="faq-titel">Spørgsmål</h2>
          {QUESTIONS.map(([question, answer]) => (
            <details key={question}>
              <summary>{question}</summary>
              <div className="details-body">{answer}</div>
            </details>
          ))}
        </section>
      </main>
      <Footer />
    </>
  );
}
