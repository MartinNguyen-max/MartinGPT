# Det mangler, før siden kan åbnes for rigtige kunder

Opdateret 23. december 2026.

## Kontakt

- **Telefonnummer.** Skriv det i `CONTACT_PHONE` i `shared/plans.ts`. Det vises i hjælpeboksen under "Sæt chatten på din side", så snart det er udfyldt.
- **Rigtig e-mail.** `CONTACT_EMAIL` i `shared/plans.ts` er en pladsholder (`hej@martingpt.example`). Den står i hjælpeboksen, under "Brug for mere?" ved priserne og i mailene.
- **Afsender på mails.** `MAIL_FROM` og `SMTP_URL` i `.env`. Uden dem bliver mails kun skrevet i terminalen.

## Betaling

- **Stripe.** `STRIPE_SECRET_KEY` og `STRIPE_WEBHOOK_SECRET`, og webhooken (se README).
- **Prøv abonnementet i Stripes testtilstand:** køb, fornyelse, tilkøb, skift op og ned, opsigelse og et kort, der bliver afvist. Det er kun testet mod en efterligning af Stripe.
- **Moms.** Beslut, om priserne er med eller uden moms, og skriv det ved priserne. Se `docs/priser-og-trafik.md`.

## Firma og jura

- **CVR-nummer** i bunden af siden og i vilkårene.
- **Hosting og database** under "Underleverandører" i privatlivspolitikken (står som "udfyldes, når de er valgt").

## Drift

- **Vercel Pro, før du sælger.** Den gratis plan må kun bruges privat og ikke-kommercielt.
- **Mål den gratis AI på dansk** med din Cloudflare-nøgle. Se trin 3 i `docs/deployment.md`.
- **Bekræftelse af email,** før `SIGNUPS_OPEN` bliver stående på `true`.

- **Den gratis AI's kvote.** Cloudflare giver 10.000 neurons i døgnet, cirka 400 svar for alle kunder tilsammen. Derefter får de knapper resten af døgnet.

- **Sider, der tegner deres tekst med JavaScript.** På Vercel er der ingen Chrome, så de kan ikke læses, og forhåndsvisningen kan blive tom.
