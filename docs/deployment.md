# Sæt MartinGPT live på Vercel

Målet er https://martingpt.mmaxlab.com med Vercel, Neon og Cloudflare på deres gratis planer. Regn med en time første gang.

**Læs først:** Vercels gratis plan (Hobby) må kun bruges til "personal or non-commercial use" ([vilkår](https://vercel.com/legal/terms)). En lukket test uden salg er i orden. Før du sælger abonnementer, skal projektet over på Vercel Pro.

## Sådan hænger det sammen

- **Én almindelig Vercel Function** i Frankfurt kører hele serveren. Filer som `widget.js` ligger på Vercels CDN.
- **Hvorfor ikke en container?** Den er stadig beta hos Vercel og har de samme grænser: 2 GB hukommelse, 300 sekunder og 4 CPU-timer om måneden. Den giver kun mening, hvis Chrome og modelfiler skal med, og det skal de ikke.
- **Neon** (Postgres) gemmer alt, også køen af sider, der skal læses, og grænserne mod misbrug.
- **Cloudflare Workers AI** svarer i den gratis version og laver søgningen (`bge-m3`).

`npm run build:vercel` samler det hele i `.vercel/output`. Vercel kører den selv.

## 1. Neon

1. Opret et projekt på neon.com. Vælg **AWS** og regionen **Europe (Frankfurt)**. Lad Neon Auth være slået fra.
2. Tryk **Connect**, og slå **Connection pooling** til. Kopiér hele adressen med adgangskode. Det er `DATABASE_URL`.
3. Tjek, at værten indeholder `-pooler`, fx `ep-navn-123456-pooler.eu-central-1.aws.neon.tech`. Lad `?sslmode=require&channel_binding=require` blive stående.

Tabellerne og udvidelsen pgvector oprettes af sig selv ved første besøg.

**Databasen sover, når ingen bruger den.** Den gratis plan giver 100 CU-timer om måneden, cirka 400 timer på den mindste størrelse. Neon lukker databasen ned efter 5 minutter uden brug og vækker den på under et sekund. Er timerne eller de 5 GB trafik brugt, stopper databasen til næste måned. Derfor:

- Sæt **maximum compute** til 0,25 CU under **Branches, Computes, Edit**. En større rækker kortere.
- Jobbet i `vercel.json` kører én gang i døgnet. Sæt ikke et overvågningsprogram til at kalde `/api/cron/maintenance` eller `/api/widget/` hele tiden. Overvåg forsiden i stedet. Den rører ikke databasen.
- Vercels CDN husker widgetens opsætning i op til en time, så besøg på kundernes sider ikke vækker databasen. Ændringer i oversigten slår igennem med det samme.
- Oversigten henter kun nyt, mens nogen ser på den.

## 2. Cloudflare

1. Opret en konto på cloudflare.com. Bliv på **Workers Free**. Så kan den ikke koste noget: når kvoten er brugt, afviser Cloudflare kaldene, og chatten viser knapper.
2. Gå til **Workers AI**, **Use REST API**. Kopiér **Account ID**, og lav en token med **Create a Workers AI API Token**.

Kvoten er 10.000 neurons i døgnet og nulstilles kl. 00.00 UTC. Det rækker til cirka 400 svar om dagen. Det er et overslag, ikke en måling.

## 3. Mål den gratis AI på dansk

Gør det, før du går live. Skriv de to Cloudflare-værdier i `.env` på din egen computer, og kør:

```
AI_ENGINE=cloudflare npm run eval
AI_ENGINE=cloudflare npm run eval -- --split holdout
```

I PowerShell: `$env:AI_ENGINE='cloudflare'; npm run eval`

Den lokale Qwen fik 29 af 30 og 33 af 37 den 17. december. Er Cloudflare dårligere, så prøv en anden model i `CLOUDFLARE_MODEL`, fx `@cf/mistralai/mistral-small-3.1-24b-instruct`. Den koster cirka tre gange så meget af kvoten. Hver måling bruger også af dagens kvote.

## 4. Vercel

1. Tryk **Add New, Project** på vercel.com, og vælg GitHub-projektet MartinGPT. Byggeindstillingerne står i `vercel.json`, så lad dem være.
2. Skriv miljøvariablerne under **Environment Variables**, kun for **Production**. Ellers bruger forhåndsvisninger den samme database.

| Variabel | Værdi |
|---|---|
| `PUBLIC_URL` | `https://martingpt.mmaxlab.com` |
| `DATABASE_URL` | Fra trin 1 |
| `CLOUDFLARE_ACCOUNT_ID` | Fra trin 2 |
| `CLOUDFLARE_API_TOKEN` | Fra trin 2 |
| `CRON_SECRET` | Mindst 16 tilfældige bogstaver og tal |
| `SIGNUPS_OPEN` | `false` |

3. Tryk **Deploy**.

En ændret variabel virker først efter en ny deploy: **Deployments**, de tre prikker, **Redeploy**.

## 5. Domænet

1. Vercel: **Settings, Domains**, og tilføj `martingpt.mmaxlab.com`.
2. Vercel viser en CNAME-post. Opret den der, hvor `mmaxlab.com` styres, med navnet `martingpt`.
3. Vent på det grønne flueben. Vercel laver selv https-certifikatet.

Styres domænet hos Cloudflare, så sæt posten til **DNS only** (grå sky). Ellers ser vi Cloudflares adresse i stedet for den besøgendes, og alle deler samme grænse.

## 6. Første kørsel

Det daglige job opretter også den opdigtede frisør på forsiden. Kør det én gang selv:

```
curl -H "Authorization: Bearer DIN_CRON_SECRET" https://martingpt.mmaxlab.com/api/cron/maintenance
```

I PowerShell hedder kommandoen `curl.exe`. Svaret skal være `{"ok":true}`. Det kan tage et minut. Derefter kører Vercel det selv hver nat mellem kl. 03 og 04 UTC.

## 7. Din egen konto

1. Sæt `SIGNUPS_OPEN` til `true`, og lav en ny deploy.
2. Opret din konto på `/opret`.
3. Sæt den tilbage til `false`, og lav en ny deploy.

Emails bekræftes ikke endnu, så lad ikke siden stå åben, før det er bygget.

## 8. Tjek, at det virker

- Forsiden åbner, og "prøv en opdigtet frisør" svarer på "Hvad koster et herreklip?".
- Din egen side kan læses fra forsiden.
- `/opret` siger, at vi åbner snart, og der er intet testlogin.
- `/api/cron/maintenance` uden nøgle svarer 401.
- Vercels **Logs** viser ingen røde fejl.

## Når noget driller

| Det sker | Grunden er tit |
|---|---|
| "Noget gik galt hos os" overalt | `DATABASE_URL` er forkert, eller månedens timer hos Neon er brugt. Se Logs |
| Chatten viser kun knapper | Dagens loft eller kvote er brugt, eller Cloudflare-værdierne er forkerte |
| "Botten er ikke sat op til dette domæne" på forsiden | `PUBLIC_URL` passer ikke med adressen |
| Cron svarer 401 | `CRON_SECRET` mangler, eller der er ikke lavet en ny deploy, siden den blev ændret |

Se dagens forbrug i Neon under **SQL Editor**:

```sql
select day, calls, cost_micros / 1000000.0 as dollars, cloudflare_used_up from ai_days order by day desc limit 7;
```

Cloudflare tælles med til listepris, også mens det er gratis. Det rigtige beløb er altså lavere.

## Grænser på denne opsætning

- **Sider, der kun virker med JavaScript,** kan ikke læses, for der er ingen Chrome. Ejeren får en forklaring.
- **Højst 40 undersider pr. hjemmeside** (`MAX_PAGES`), så en læsning når at blive færdig.
- **Afbrydes en læsning,** tager en ny instans over efter to minutter, når nogen ser på siden, ellers ved næste natlige job. Efter tre afbrydelser får ejeren besked.
- **Uden `SMTP_URL`** sendes ingen mails, heller ikke "glemt adgangskode" og beskeder fra kunder. Beskederne ligger stadig i indbakken.
