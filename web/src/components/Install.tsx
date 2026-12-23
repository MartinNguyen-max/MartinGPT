import { useState } from 'react';
import { CONTACT_EMAIL, CONTACT_PHONE } from '../../../shared/plans.ts';

export const GUIDES: [platform: string, steps: string][] = [
  ['WordPress', 'Installér et plugin, der kan indsætte kode i bunden af siden, fx WPCode. Sæt linjen ind under “Footer”, og gem.'],
  ['Shopify', 'Onlinebutik → Temaer → Rediger kode. Åbn theme.liquid, og sæt linjen ind lige før </body>.'],
  ['Wix', 'Indstillinger → Brugerdefineret kode. Tilføj linjen i body på alle sider. Kan kræve et betalt Wix-abonnement.'],
  ['Squarespace', 'Indstillinger → Code Injection. Sæt linjen ind under Footer.'],
  ['Egen kode', 'Har du selv bygget siden, fx med Next.js, React eller ren HTML, sætter du linjen ind lige før </body> i den fil, alle sider deler (index.html eller layoutet). I Next.js kan du bruge <Script> fra next/script i app/layout med de samme to felter.'],
  ['Andre', 'Sæt linjen ind lige før </body> på alle sider, eller send den til den, der laver din hjemmeside.'],
];

/** For anyone who gets stuck putting the chat on their site. */
export function Help() {
  return (
    <p className="help-box">
      <strong>Svært at få den på?</strong> Skriv til <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Hjælp til at sætte chatten på')}`}>{CONTACT_EMAIL}</a>
      {CONTACT_PHONE && <> eller ring på <a href={`tel:${CONTACT_PHONE.replace(/\s/g, '')}`}>{CONTACT_PHONE}</a></>}, så hjælper vi dig.
    </p>
  );
}

export function Install({ siteKey, host, open = false }: { siteKey: string; host: string; open?: boolean }) {
  const [copied, setCopied] = useState(false);
  const snippet = `<script src="${location.origin}/widget.js" data-site-key="${siteKey}" defer></script>`;
  const copy = async () => {
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <details className="install" open={open}>
      <summary>Sæt chatten på din side</summary>
      <p>Det gør du én gang. Kopiér linjen, og sæt den ind på din hjemmeside.</p>
      <pre className="snippet"><code>{snippet}</code></pre>
      <button type="button" className="button small" onClick={copy}>{copied ? 'Kopieret' : 'Kopiér linjen'}</button>
      <dl className="guides">
        {GUIDES.map(([platform, steps]) => (
          <div key={platform}><dt>{platform}</dt><dd>{steps}</dd></div>
        ))}
      </dl>
      <p className="muted">Den virker kun på {host}. Nævn chatten i din privatlivspolitik.</p>
      <Help />
    </details>
  );
}

