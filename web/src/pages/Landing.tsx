import { DEMO_LIMITS } from '../../../shared/plans.ts';
import { Info } from '../components/Info.tsx';
import { Footer, TopBar } from '../components/Layout.tsx';
import { Pricing } from '../components/Pricing.tsx';
import { Shopfront } from '../components/Shopfront.tsx';

export function Landing() {
  return (
    <>
      <TopBar />
      <main>
        <div className="hero">
          <div className="hero-text">
            <h1>
              Din hjemmeside kan selv svare kunderne
              <Info label="Hvad er MartinGPT?">
                <p>MartinGPT læser din hjemmeside og svarer dine kunder i en lille chat på siden. Også når du har lukket.</p>
                <p>Skriv din adresse i boksen, så kan du prøve det med det samme. Prøven læser op til {DEMO_LIMITS.pages} sider og slettes efter {DEMO_LIMITS.hours} timer.</p>
              </Info>
            </h1>
          </div>
          <Shopfront />
        </div>

        <section className="section" id="priser" aria-labelledby="priser-titel">
          <Pricing />
        </section>
      </main>
      <Footer />
    </>
  );
}
