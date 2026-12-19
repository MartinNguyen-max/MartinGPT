# Priser, AI-udgifter og trafik

Research og overslag fra 17. december 2026. Tallene er skøn. Opdatér dem, når der er rigtige målinger fra kunder.

Priserne i koden står i `shared/plans.ts`. Ændrer du dem der, så ret også tabellerne i afsnit 4.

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

Besluttet 17. december 2026. Lille blev hævet fra 29 til 39 kr. den 18. december: lidt mere luft, og stadig langt under konkurrenterne. Vi droppede idéen om en "introduktionspris" med banner; det gør siden mere forvirrende. Princippet er:

- **Mindst ca. 200 % avance i værste fald.** Værste fald er en kunde, der bruger alle sine AI-svar. Kunden betaler så cirka 3 gange det, svarene og betalingen koster os.
- **Din tid skal ikke betales.** Prisen dækker AI, Stripe og en bid af serveren, og intet andet.
- **Taget fra loftet over svar.** Når loftet er nået, skifter chatten til knapper, så en kunde aldrig kan koste mere end tabellen siger.

**Avance** = (pris − udgift) / udgift. 200 % betyder, at vi tjener det dobbelte af det, det koster os.
**Dækningsgrad** = (pris − udgift) / pris. Det er den andel af prisen, vi beholder.

### Faste planer

Udgifterne er AI-svar med Haiku (ca. 0,55 øre pr. svar) plus Stripe (1,5 % + 1,80 kr. pr. betaling). "Typisk" betyder, at kunden bruger 30 % af sine svar. Det er et gæt, indtil der er rigtige kunder.

| Plan | Pris/md | AI-svar | Ca. samtaler | Besøgende/md | Udgift, værste fald | Avance, værste fald | Avance, typisk |
|---|---|---|---|---|---|---|---|
| Gratis | 0 kr. | 25 (ejerens prøver) | knapper | | ca. 0,15 kr. | | |
| Lille | 39 kr. | 1.000 | 330 | op til 10.000 | 7,89 kr. | 394 % | ca. 865 % |
| Mellem | 99 kr. | 5.000 | 1.670 | op til 50.000 | 30,79 kr. | 222 % | ca. 760 % |
| Stor | 349 kr. | 20.000 | 6.670 | op til 200.000 | 117,04 kr. | 198 % | ca. 770 % |
| Efter aftale | | | | over 200.000 | | | |

Betalt årligt (2 måneder gratis): Lille 390 kr., Mellem 990 kr. og Stor 3.490 kr. om året. Stripe-gebyret bliver mindre, men kunden betaler også mindre. Avancen i værste fald er da Lille ca. 430 %, Mellem ca. 185 % og Stor ca. 155 %.

Udgift i værste fald, regnet ud for Lille, månedlig betaling:

- AI-svar: 1.000 × 0,55 øre = 5,50 kr.
- Stripe: 1,5 % af 39 kr. + 1,80 kr. = 2,39 kr.
- I alt 7,89 kr. Tilbage er 31,11 kr., og 31,11 / 7,89 = 394 %.

**Serveren** er ikke med i tabellen, fordi den er en fast udgift. Koster den for eksempel 100 kr. om måneden, skal der cirka 4 Lille-kunder til at betale den.

**Moms:** Du skal momsregistreres, når salget over 12 måneder passerer 50.000 kr. Tjek grænsen på skat.dk. Siden siger ikke, om priserne er med eller uden moms. Erhvervskunder forventer normalt priser uden moms.

**Skifter du til en dyrere model, holder tallene ikke.** Med Sonnet koster et svar cirka 20 gange mere. En Lille-kunde kunne så koste op til 110 kr. i AI, og du ville tabe penge. Sænk loftet eller hæv prisen før et modelskifte.

### Forbrug (betal efter forbrug)

- Kunden betaler 100 kr. ind på forhånd. Du lægger aldrig ud for AI'en.
- Hvert AI-svar trækker 3 øre fra saldoen. En samtale er cirka 9 øre.
- Når saldoen er brugt, svarer botten med knapper.
- Kunden kan til enhver tid trykke "Få pengene tilbage". Så sender vi resten tilbage til kortet, de nyeste betalinger først.
- Pengene udløber ikke.

Indstillingerne ligger i `PREPAID` i `shared/plans.ts`.

Stripe beholder gebyret (ca. 3,30 kr. af 100 kr.), også når vi betaler penge tilbage. Hvad tjener vi på en indbetaling på 100 kr.?

| Kunden bruger | Svar | Indtægt | AI | Stripe | Tilbage til os | Avance |
|---|---|---|---|---|---|---|
| Alle 100 kr. | 3.333 | 100 kr. | 18,33 kr. | 3,30 kr. | 78,37 kr. | 362 % |
| 30 kr., får 70 kr. tilbage | 1.000 | 30 kr. | 5,50 kr. | 3,30 kr. | 21,20 kr. | 241 % |
| 5 kr., får 95 kr. tilbage | 167 | 5 kr. | 0,92 kr. | 3,30 kr. | 0,78 kr. | 18 % |
| 0 kr., får alt tilbage | 0 | 0 kr. | 0 kr. | 3,30 kr. | −3,30 kr. | tab |

Vi går i nul, når kunden har brugt cirka 4 kr. (ca. 135 svar eller 45 samtaler). Den eneste risiko er gebyret på 3,30 kr., hvis nogen betaler ind og straks vil have alt tilbage. Bliver det et problem, kan gebyret trækkes fra tilbagebetalingen. Det skal så skrives tydeligt på siden.

**Forbrug eller Lille?** Med 3 % chat og 3 svar pr. samtale koster Forbrug 0,27 kr. pr. 100 besøgende om måneden. Ved ca. 14.400 besøgende koster Forbrug det samme som Lille (men Lille dækker kun op til ca. 10.000). Under det er Forbrug billigst, over det er en fast plan billigst. Regneren på forsiden siger det samme til kunden.

**Ikke bygget endnu:**

- Mail, når saldoen er ved at være brugt.
- Automatisk påfyldning.
- Kvittering fra os. Stripe kan sende kvitteringer, hvis det er slået til.

Stripe kan måske afvise at betale meget gamle betalinger tilbage, eller kortet kan være lukket. Så bliver pengene stående på saldoen, og kunden får besked om at skrive til os. Pengene må så overføres på en anden måde.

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

Til sammenligning koster en samtale hos os ca. 9 øre på Forbrug og under 9 øre på de faste planer. Intercom tager ca. 6,40 kr. for én samtale. Vores Lille til 39 kr. er cirka en femtedel af de billigste danske planer.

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
