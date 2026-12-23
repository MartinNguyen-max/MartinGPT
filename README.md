# MartinGPT

En dansk chatbot til små virksomheders hjemmesider. Du skriver en webadresse, og botten læser siden. Den findes i to udgaver:

- **Knap-bot** (gratis-planen): kunden trykker sig frem gennem emner fra hjemmesiden og kan ikke skrive frit. Ingen AI, ingen udgift, og den kan ikke sige noget, der ikke står på siden (`server/rag/menu.ts`).
- **AI-chat** (pakkerne Lille, Mellem og Stor): ejeren køber AI-svar på forhånd, og de udløber ikke. Kunden skriver, og en AI svarer ud fra siden. Kender den ikke svaret, siger den det og tilbyder kunden at skrive en besked. Kan AI'en ikke svare (ingen model, svarene brugt, model nede), skifter chatten til knapperne i stedet for at gætte. Ejeren kan i stedet vælge at skjule chatten, når svarene er brugt.

Priserne og CVR-teksten er pladsholdere.

## Kom i gang

Kræver Node 24 eller nyere.

```
npm install
npm run setup     # henter de gratis AI-modeller (1,4 GB, kun første gang)
npm run build
npm start         # http://localhost:8787
```

Klik på **Testlogin** øverst på forsiden for at se hele siden som kunde. På `/eksempel/` ligger en opdigtet frisør med chatten sat på.

Under udvikling: `npm run dev` og åbn http://localhost:5173.

## Det skal du selv sætte op

Kopiér `.env.example` til `.env`. Intet af det er nødvendigt for at prøve siden på din egen computer.

| Hvad | Hvordan | Uden det |
|---|---|---|
| Claude (bedre og hurtigere svar) | `ANTHROPIC_API_KEY` | Den gratis model på serveren bruges |
| Supabase (database) | `DATABASE_URL` fra Connect, Transaction pooler. Tabellerne oprettes af sig selv | Databasen ligger i `data/` |
| Stripe (betaling) | `STRIPE_SECRET_KEY`. Webhook til `/api/billing/webhook` med `checkout.session.completed` (køb af pakker) og `payment_intent.succeeded` (automatisk optankning, som banken godkendte bagefter), og `STRIPE_WEBHOOK_SECRET` | Testbetaling uden penge |
| Mail | `SMTP_URL` og `MAIL_FROM` | Mails skrives i serverens log |
| Drift | `NODE_ENV=production`, `PUBLIC_URL=https://…`, `TRUST_PROXY=true` bag en proxy | Testlogin og testbetaling er slået til |

Login er bygget ind i selve appen, så du skal ikke sætte Supabase Auth op.

Før du tager imod betaling: få CVR, udfyld oplysningerne, og få gennemgået teksterne i `web/src/pages/Legal.tsx`. Claude-API'et kan ikke låses til EU, så det skal stå i databehandleraftalen.

## Sådan finder botten svar

1. **Læser siden** (`server/crawl`): robots.txt respekteres, private netværksadresser er spærret, og sider, der kræver JavaScript, åbnes i Chrome.
2. **Søger** (`server/rag/retrieve.ts`): ordsøgning på dansk og betydningssøgning sammen. Søgemodellen kører lokalt.
3. **Svarer** (`server/rag/answer.ts`) med en af tre motorer:
   - `claude` får hele siden med, når den er under 40.000 tegn.
   - `local` er Qwen3.5 2B på serverens egen processor. Den er gratis, men langsommere, svarer én kunde ad gangen og bruger ca. 1,5 GB hukommelse.
   - `extract` citerer siden uden sprogmodel. Den bruges kun i målingerne; kunderne får knap-botten i stedet.
4. **Tjekker svaret** (`guard.ts`, `claims.ts`), før kunden ser det: tal, links, mails og åbningstider skal passe med siden. Den lokale model må heller ikke love noget, siden ikke nævner.

Modellen er ikke finjusteret. Det, der er trænet, er søgning, instruktioner og tjek, målt på testspørgsmålene i `eval/sites.ts`.

## Test

```
npm test                              # automatiske tests
npm run typecheck
npm run eval                          # bottens svar på de opdigtede sider
npm run eval -- --split holdout       # sider, der ikke er brugt til at justere botten
npm run eval -- --search              # kun søgningen, hurtig
```

Seneste måling (17. december 2026), rigtige svar:

| Motor | dev | holdout | Tid pr. svar |
|---|---|---|---|
| `local` | 29 af 30 | 33 af 37 | ca. 6-7 sekunder |
| `extract` | 24 af 30 | 27 af 37 | under 1 sekund |

Claude er ikke målt endnu.

Når du ændrer botten, så justér efter `dev`, og brug kun `holdout` som kontrol til sidst.

## Sider, der afviser læseren

Nogle webhoteller (fx Simply.com med fejl 455) afviser automatiske besøg. Botten prøver ikke at snyde sig forbi; den forklarer, at ejeren kan tillade læseren `MartinGPTBot` hos sit webhotel.

## Ikke prøvet mod den rigtige tjeneste

Claude og Stripe er kun testet mod efterligninger, og Supabase kun mod en lokal Postgres, fordi der ikke var nøgler. Mail er ikke prøvet med en rigtig mailserver. Lav et køb i Stripes testtilstand, før du åbner for betaling.

## Det mangler

Se `docs/mangler.md`: telefonnummer og rigtig e-mail, Stripe, moms, CVR og andet, der skal på plads, før rigtige kunder kan komme til. Priser og fortjeneste står i `docs/priser-og-trafik.md`.
