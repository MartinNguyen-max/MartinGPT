import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PLANS, RETENTION_DAYS } from '../../../shared/plans.ts';
import { Footer, TopBar, usePageTitle } from '../components/Layout.tsx';

const QUESTIONS: [question: string, answer: ReactNode][] = [
  ['Hvad er forskellen på gratis og en betalt plan?', 'I begge skriver kunden selv, og AI’en svarer ud fra din side. Gratis svarer en mindre AI, som svarer enklere. I en betalt plan svarer Claude Haiku fra Anthropic, som forstår mere og svarer bedre.'],
  ['Hvad gør AI’en, når den ikke kender svaret?', 'Den siger det og tilbyder kunden at skrive til dig. Du svarer under Beskeder.'],
  ['Virker det med min hjemmeside?', 'Ja, hvis du kan sætte én linje kode ind på den. Det kan du med WordPress, Shopify, Wix og Squarespace, og på sider, du selv har bygget og lagt online, fx med Next.js, React eller ren HTML. Du får en vejledning til din slags side.'],
  ['Hvordan betaler jeg?', 'Du betaler for en måned ad gangen og kan stoppe, når du vil. Hver måned får du et nyt antal AI-svar. Ubrugte svar bliver ikke gemt.'],
  ['Hvad sker der, når svarene er brugt?', 'Vi skriver, før det sker. Så kan du købe lige det, du mangler til resten af måneden, eller skifte til en større plan og kun betale forskellen. Gør du ingenting, svarer den gratis AI, eller chatten skjules. Vi køber aldrig noget for dig.'],
  ['Hvilken AI bruger I?', 'Claude Haiku fra Anthropic. Den svarer kun ud fra din hjemmeside og de svar, du selv har skrevet.'],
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
              <span className="fake-plan picked">Start</span>
              <span className="fake-plan">Plus</span>
            </div>
            <h2>Vælg gratis eller en plan</h2>
            <p>Gratis svarer en mindre AI. Fra {PLANS.start.price} kr. om måneden svarer Claude Haiku. Stop når du vil.</p>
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
