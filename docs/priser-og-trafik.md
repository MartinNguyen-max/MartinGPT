# Priser, AI-udgifter og trafik

Research og overslag fra 17. december 2026. Tallene er skøn. Opdatér dem, når der er rigtige målinger fra kunder.

Priserne i koden står i `shared/plans.ts`. Ændrer du dem der, så ret også tabellen i afsnit 4.

## 1. Hvad koster et AI-svar?

Botten sender spørgsmålet og de relevante afsnit fra hjemmesiden til AI'en, ikke hele siden. Kun sider under 40.000 tegn sendes med i deres helhed. Derfor koster et svar næsten det samme, uanset om siden er lille eller stor.

Antagelse pr. svar: ca. 6.000 tokens ind og 500 ud. 1 dollar ≈ 6,5 kr. Ikke målt mod den rigtige tjeneste endnu.

| Model | Pris pr. 1 mio. tokens (ind / ud) | Pr. svar | Pr. samtale (3 svar) |
|---|---|---|---|
| Claude Haiku 5.5 | $0,10 / $0,50 | ca. 0,55 øre | ca. 1,7 øre |
| Claude Sonnet 5.5 | $2 / $10 | ca. 11 øre | ca. 33 øre |
| Claude Opus 5.5 | $4 / $20 | ca. 22 øre | ca. 66 øre |
| OpenAI gpt-6-luna | $0,10 / $0,50 | ca. 0,55 øre | ca. 1,7 øre |
| OpenAI gpt-6.1-terra | $1 / $5 | ca. 5,5 øre | ca. 17 øre |
| OpenAI gpt-6.2-sol | $2 / $10 | ca. 11 øre | ca. 33 øre |
| Gemini 2.5 Flash-Lite | $0,10 / $0,40 | ca. 0,5 øre | ca. 1,5 øre |
| Gemini 3.1 Flash-Lite | $0,25 / $1,50 | ca. 1,5 øre | ca. 4,5 øre |
| Gemini 3.8 Flash | $0,75 / $3,75 (fordobles 1. jan. 2027) | ca. 4 øre (8 øre) | ca. 12 øre (24 øre) |

Geminis gratis-udgave bruger data til at forbedre Googles produkter. Den må ikke bruges til kundernes samtaler.

Kun Claude er bygget ind i koden. Ingen af modellerne er målt på dansk med botten endnu (`npm run eval`).

## 2. Hvor mange chatter?

Tal fra chatbot-firmaer siger 2–5 % af de besøgende for en almindelig chatknap, 5–15 % for chats generelt og mere, når chatten selv springer op. Tallene er usikre og kommer mest fra firmaer, der sælger chatbots.

Vi regner med **3 % af de besøgende** og **3 spørgsmål pr. samtale**.

## 3. Eksempler på danske sider

Trafik: Ahrefs-skøn fra januar 2025, sandsynligvis kun besøgende fra Google, så den rigtige trafik er højere.

| Side | Besøgende/md | Samtaler/md (3 %) | AI pr. md, Haiku | AI pr. md, Sonnet |
|---|---|---|---|---|
| harald-nyborg.dk | 2.067.945 | 62.000 | ca. 1.020 kr. | ca. 20.500 kr. |
| elgiganten.dk | 1.998.726 | 60.000 | ca. 990 kr. | ca. 19.800 kr. |
| matas.dk | 1.467.572 | 44.000 | ca. 730 kr. | ca. 14.500 kr. |
| jysk.dk | 1.404.846 | 42.000 | ca. 700 kr. | ca. 13.900 kr. |
| yousee.dk | 1.167.162 | 35.000 | ca. 580 kr. | ca. 11.600 kr. |
| imerco.dk | 808.162 | 24.000 | ca. 400 kr. | ca. 8.000 kr. |
| proshop.dk | 538.220 | 16.000 | ca. 270 kr. | ca. 5.300 kr. |
| tivoli.dk | 240.425 | 7.200 | ca. 120 kr. | ca. 2.400 kr. |
| normal.dk | 143.389 | 4.300 | ca. 70 kr. | ca. 1.400 kr. |
| lagkagehuset.dk | 55.921 | 1.700 | ca. 30 kr. | ca. 550 kr. |
| Lille frisør (eget eksempel) | 2.000 | 60 | ca. 1 kr. | ca. 20 kr. |

**Værste fald:** 10 % chatter og stiller 5 spørgsmål. Det giver cirka 5–6 gange højere tal.

Formel: besøgende × 3 % × 3 svar × pris pr. svar.

## 4. Vores priser

**Fra 23. december 2026 sælger vi månedlige planer.** De forudbetalte pakker er væk. De nåede aldrig at blive solgt.

| Plan | Pr. måned | AI-svar | Ca. samtaler | Pr. svar | Hjemmesider | Udgift, alt brugt | Tilbage til os |
|---|---|---|---|---|---|---|---|
| Gratis | 0 kr. | gratis AI | | | 1 | | |
| Mini | 39 kr. | 1.000 | 330 | 3,9 øre | 1 | 7,89 kr. | 31 kr. |
| Lille | 79 kr. | 3.000 | 1.000 | 2,6 øre | 1 | 19,49 kr. | 60 kr. |
| Mellem | 159 kr. | 8.000 | 2.670 | 2,0 øre | 2 | 48,19 kr. | 111 kr. |
| Stor | 349 kr. | 20.000 | 6.670 | 1,7 øre | 3 | 117,04 kr. | 232 kr. |

Udgift = AI-svar med Haiku (0,55 øre, et skøn) + Stripes kortgebyr (1,5 % + 1,80 kr.). Tager Stripe også et gebyr for abonnementer, skal det trækkes fra. Tallene er før moms, skat og faste udgifter.

### Reglerne

- **Kun måned for måned.** Ingen årlig betaling og ingen binding, så vi aldrig skylder nogen et år, hvis vi lukker.
- **Hver måned starter forfra.** Ubrugte svar bliver ikke overført, heller ikke dem, der er købt ekstra.
- **Ved 80 % brugt** får kunden en mail, men kun hvis svarene ikke ser ud til at række. Så er der to valg:
  1. **Køb til resten af måneden.** Svar pr. dag indtil nu × dage tilbage − svar tilbage, rundet op til nærmeste 50. Prisen er planens egen pris pr. svar. Mindst 10 kr. og højst én hel plan ad gangen.
  2. **Skift til en større plan.** Der er intet gebyr. Kunden betaler forskellen i pris og får forskellen i svar med det samme.
- **Vi siger, hvad der er billigst for kunden,** også når vi tjener mindre på det.
- **En mindre plan** gælder fra næste måned. **Opsigelse** gælder fra månedens slutning.
- **Vi køber aldrig noget automatisk.** Gør kunden ingenting, svarer den gratis AI, eller chatten skjules.

Eksempel: Mini er brugt på 20 dage, altså 50 svar om dagen. Der er 10 dage tilbage, så tilkøbet er 500 svar for 20 kr. Et skift til Lille koster 40 kr. og giver 2.000 svar.

Regnestykkerne står i `shared/plans.ts`, betalingen i `server/billing/billing.ts` og mailene i `server/billing/usage.ts`.

### Hvorfor måned og ikke pakker?

- Faste indtægter, der dækker faste udgifter, også når kunden bruger lidt.
- 39 kr. om måneden er en lille beslutning for en lille virksomhed. En frisør med 2.000 besøgende bruger ca. 180 svar om måneden, så Mini rækker rigeligt.
- Ulempen er, at kunder med få besøg betaler for svar, de ikke bruger. For dem er den gratis version også et godt valg.

### Opsætningsguiden

Nye konti går gennem `/app/kom-i-gang`: hjemmeside → gratis eller en plan, og hvad der sker, når svarene er brugt → betal → sæt linjen på siden, med hjælp på mail (og telefon, når `CONTACT_PHONE` i `shared/plans.ts` er udfyldt). Konti fra før guiden tæller som færdige.

**Ikke bygget endnu:** kvittering fra os (Stripe kan sende dem, hvis det er slået til).

## 5. Hvad tager andre?

Research 17. december 2026. Tallene kommer mest fra udbydernes egne sider eller sammenligninger skrevet af konkurrenter, så de er kun vejledende.

| Hvem | Pris |
|---|---|
| Danske AI-chatbots, typisk | 199–1.500 kr. om måneden |
| JyskHub | Gratis, Start 299 kr., Pro 599 kr., Business 1.499 kr. om måneden |
| Aeterris | Fra 397 kr. om måneden |
| Specialbyggede danske løsninger | Oprettelse 2.000–25.000+ kr. Én udbyder tager 4.500 kr. om måneden og 25.000 kr. for oprettelsen |
| Bindingsfælde | En pris på 590 kr. om måneden kræver et år betalt forud; ellers er den 990 kr. |
| Intercom Fin | 0,99 dollar (ca. 6,40 kr.) pr. løst samtale, mindst 50 om måneden, plus 29–39 dollar pr. medarbejder |
| Chatbase | Fra ca. 32–40 dollar (ca. 210–260 kr.) om måneden |
| SiteGPT | 39–59 dollar (ca. 250–380 kr.) om måneden |
| Tidio | Fra ca. 24 dollar. AI'en Lyro fra 32,50 dollar for 50 samtaler |

Til sammenligning koster en samtale hos os ca. 5–12 øre, alt efter planen. Intercom tager ca. 6,40 kr. for én samtale.

Vi er så billige, fordi vi bruger en billig model, sender kun de relevante dele af siden og ikke regner timer med. Det kan vi altid hæve senere. Det er sværere at sætte prisen ned for kunder, der har vænnet sig til en høj pris.

## Kilder

- Claude-priser: https://platform.claude.com/docs/en/about-claude/pricing
- OpenAI-priser: https://developers.openai.com/api/docs/pricing
- Gemini-priser: https://aistudio.google.com/docs/pricing
- Trafik (Ahrefs-skøn, jan. 2025): https://larsbachmann.dk/projekter/top-1000-dk-hjemmesider
- Danske chatbot-priser: https://chatassist.dk/hvad-koster-en-ai-chatbot/, https://chatassist.dk/danske-ai-chatbots/, https://adbull.dk/viden/ai/hvad-koster-en-ai-chatbot/, https://aeterris.com/blog/da/hvad-koster-en-chatbot-priser-2026.html, https://jyskhub.dk/en/blog/hvad-koster-en-ai-chatbot-til-hjemmesiden
- Udenlandske chatbot-priser: https://chatthing.ai/guides/ai-chatbot-pricing, https://www.whisperchat.ai/pricing/ai-chatbot-pricing, https://insertchat.com/blog/chatbot-pricing
- Stripe-gebyrer i Danmark (tjek også Stripes egen side): https://jit.nu/betalingsgateway-priser-sammenligning/, https://www.approly.com/blog/stripe-vs-mollie-vs-quickpay-webshop-2026
- Chat-andel: https://zappiqai.com/blog/website-chatbot-statistics, https://greetnow.com/blog/chatbot-statistics, https://wonderchat.io/blog/b2b-website-conversion-report-2026

## Den gratis version

Den gratis version og prøven på forsiden svarer med en åben AI-model hos Cloudflare. Den er gratis op til 10.000 neurons i døgnet, cirka 400 svar for alle kunder tilsammen (overslag). Derefter viser chatten knapper. I de betalte planer svarer Claude Haiku i stedet, og den er ikke bundet af den gratis kvote. Når månedens svar er brugt, skifter chatten til den gratis AI, med mindre ejeren har valgt at skjule den.
