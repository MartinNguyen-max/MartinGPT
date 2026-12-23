import type { ReactNode } from 'react';
import { DEMO_LIMITS, RETENTION_DAYS } from '../../../shared/plans.ts';
import { Footer, TopBar, usePageTitle } from '../components/Layout.tsx';
import { useSession } from '../lib/session.tsx';

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle(title);
  return (
    <>
      <TopBar />
      <main className="narrow prose">
        <h1>{title}</h1>
        <p className="notice">
          Udkast. Teksten skal gennemgås, og virksomhedens oplysninger skal udfyldes, før MartinGPT tager betaling.
        </p>
        {children}
      </main>
      <Footer />
    </>
  );
}

function AiProvider() {
  const { config } = useSession();
  const claude = config?.engine === 'claude';
  const cloudflare = config?.engine === 'cloudflare' || config?.freeEngine === 'cloudflare';
  if (!claude && !cloudflare) return <p>AI-modellen kører på vores egen server. Spørgsmålene sendes ikke videre til andre AI-firmaer.</p>;
  return (
    <>
      {claude && (
        <p>
          Har virksomheden købt AI-svar, sendes spørgsmålet og teksten fra hjemmesiden til Anthropic, som leverer
          AI-modellen Claude. Det kan ske uden for EU.
        </p>
      )}
      {cloudflare && (
        <p>
          Den gratis AI kører hos Cloudflare. Spørgsmålet og teksten fra hjemmesiden sendes dertil, og det kan ske uden
          for EU. Cloudflare gemmer dem ikke og træner ikke AI på dem.
        </p>
      )}
    </>
  );
}

export const Privacy = () => (
  <LegalPage title="Privatliv">
    <h2>Når du chatter på en virksomheds hjemmeside</h2>
    <p>Virksomheden er ansvarlig for dine oplysninger. MartinGPT behandler dem for virksomheden.</p>
    <ul>
      <li>Vi gemmer det, du skriver, og bottens svar. Virksomheden kan læse samtalen.</li>
      <li>Skriver du din e-mail, får virksomheden den, så den kan svare dig.</li>
      <li>Alt slettes automatisk efter {RETENTION_DAYS} dage.</li>
      <li>Chatten sætter ingen cookies. Din IP-adresse bruges til at stoppe misbrug. Den gemmes kun som en kode, der ikke kan læses, og slettes inden for to døgn.</li>
    </ul>
    <p>Skriv ikke CPR-nummer, helbredsoplysninger eller andet følsomt i chatten.</p>
    <AiProvider />
    <h2>Når du har en konto</h2>
    <p>
      Vi gemmer din e-mail, en hashet udgave af din adgangskode, dine botter og dine køb. Vi bruger én cookie, der
      holder dig logget ind. Du kan slette kontoen og alt indhold under Konto.
    </p>
    <h2>Når du prøver botten på forsiden</h2>
    <p>Vi læser den side, du skriver, og sletter prøven igen efter {DEMO_LIMITS.hours} timer.</p>
    <h2>Dine rettigheder</h2>
    <p>
      Du kan bede om at se, rette eller slette dine oplysninger, og du kan klage til Datatilsynet. Kontaktoplysninger:
      udfyldes før lancering.
    </p>
  </LegalPage>
);

export const Terms = () => (
  <LegalPage title="Vilkår">
    <p>MartinGPT drives som hobbyprojekt fra Aarhus. CVR: ikke registreret endnu.</p>
    <h2>Det får du</h2>
    <p>En chatbot, der svarer ud fra din hjemmeside og dine egne svar, og det antal AI-svar om måneden, som din plan giver.</p>
    <h2>Dit ansvar</h2>
    <p>
      Brug kun MartinGPT på hjemmesider, du selv har ansvar for. Hold øje med bottens svar, og ret dem, der er forkerte.
      En AI kan tage fejl, og svarene er vejledende.
    </p>
    <h2>Betaling og opsigelse</h2>
    <p>
      Du betaler forud for en måned ad gangen, og planen fornyes hver måned, til du opsiger den. Der er ingen binding.
      Opsiger du, kan du bruge resten af den betalte måned. AI-svar gælder i den måned, de hører til, også dem, du køber
      ekstra, og ubrugte svar bliver ikke overført eller betalt tilbage. Skifter du til en større plan, betaler du
      forskellen med det samme. En mindre plan gælder fra næste måned. Vi køber aldrig ekstra svar for dig.
    </p>
    <p>
      Lukker vi tjenesten, stopper vi betalingerne.
    </p>
    <h2>Drift</h2>
    <p>Vi gør os umage, men lover ikke, at tjenesten altid er oppe.</p>
  </LegalPage>
);

export const DataProcessing = () => (
  <LegalPage title="Databehandleraftale">
    <p>
      Du er dataansvarlig for dine kunders oplysninger. MartinGPT er databehandler og behandler dem kun for at levere
      chatten til dig.
    </p>
    <h2>Hvad behandles</h2>
    <p>Beskeder, som besøgende skriver i chatten, og e-mailadresser, de selv opgiver.</p>
    <h2>Hvor længe</h2>
    <p>Samtaler og beskeder slettes efter {RETENTION_DAYS} dage, eller når du sletter dem, botten eller kontoen.</p>
    <h2>Underleverandører</h2>
    <AiProvider />
    <p>Hosting og database: udfyldes, når de er valgt.</p>
    <h2>Sikkerhed</h2>
    <p>
      Hver kundes data er adskilt, adgangskoder gemmes aldrig i klar tekst, og chatten virker kun på dit eget domæne.
    </p>
  </LegalPage>
);
