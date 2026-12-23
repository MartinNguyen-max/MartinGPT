# Det mangler, før siden kan åbnes for rigtige kunder

Opdateret 20. december 2026.

## Kontakt

- **Telefonnummer.** Skriv det i `CONTACT_PHONE` i `shared/plans.ts`. Det vises i hjælpeboksen under "Sæt chatten på din side", så snart det er udfyldt.
- **Rigtig e-mail.** `CONTACT_EMAIL` i `shared/plans.ts` er en pladsholder (`hej@martingpt.example`). Den står i hjælpeboksen, under "Brug for mere?" ved priserne og i mailene.
- **Afsender på mails.** `MAIL_FROM` og `SMTP_URL` i `.env`. Uden dem bliver mails kun skrevet i terminalen.

## Betaling

- **Stripe.** `STRIPE_SECRET_KEY` og `STRIPE_WEBHOOK_SECRET`, og webhooken (se README).
- **Prøv automatisk optankning med Stripes testkort**, også et kort, der kræver godkendelse fra banken. Det er kun testet mod en efterligning af Stripe.
- **Moms.** Beslut, om priserne er med eller uden moms, og skriv det ved priserne. Se `docs/priser-og-trafik.md`.

## Firma og jura

- **CVR-nummer** i bunden af siden og i vilkårene.
- **Hosting og database** under "Underleverandører" i privatlivspolitikken (står som "udfyldes, når de er valgt").

## Drift

- **Den gratis AI (Qwen) på serveren.** Den gratis version og prøven på forsiden svarer med den lokale model i `models/` (`npm run setup` henter den). Mangler den, får de knapper i stedet. Den kører på serverens processor og svarer på ét spørgsmål ad gangen, så mange gratis brugere på én gang giver kø. Hold øje med det, og overvej en større server eller en grænse pr. dag, hvis der kommer mange.

- **Chrome eller Chromium på serveren.** Uden en browser kan botten ikke læse sider, der tegner deres tekst med JavaScript, og forhåndsvisningen af kundens forside bliver tom for de sider.
