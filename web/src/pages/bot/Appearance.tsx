import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { LAUNCHER_ICONS, LAUNCHER_STYLES, type Launcher, type LauncherIcon } from '../../../../shared/launcher.ts';
import { PLANS } from '../../../../shared/plans.ts';
import type { ChatMode, Tone } from '../../../../shared/types.ts';
import { SitePreview } from '../../components/SitePreview.tsx';
import { ModeSwitch } from '../../components/Shopfront.tsx';
import { ConfirmButton, ErrorText, Field } from '../../components/ui.tsx';
import { api, useAction } from '../../lib/api.ts';
import { useSession } from '../../lib/session.tsx';
import { useBot } from '../BotPage.tsx';

const TONES: [Tone, string][] = [
  ['venlig', 'Venlig, siger “du”'],
  ['formel', 'Formel, siger “De”'],
  ['frisk', 'Frisk og uformel'],
];

const COLOURS = ['#143d33', '#2f6fb0', '#7b3f7a', '#c0392b', '#d0661e', '#1f8a8a', '#3d3d3d', '#b0306a'];

const GUIDES: [platform: string, steps: string][] = [
  ['WordPress', 'Installér et plugin, der kan indsætte kode i bunden af siden, fx WPCode. Sæt linjen ind under “Footer”, og gem.'],
  ['Shopify', 'Onlinebutik → Temaer → Rediger kode. Åbn theme.liquid, og sæt linjen ind lige før </body>.'],
  ['Wix', 'Indstillinger → Brugerdefineret kode. Tilføj linjen i body på alle sider. Kan kræve et betalt Wix-abonnement.'],
  ['Squarespace', 'Indstillinger → Code Injection. Sæt linjen ind under Footer.'],
  ['Andre', 'Sæt linjen ind lige før </body> på alle sider, eller send den til den, der laver din hjemmeside.'],
];

function LauncherIconSvg({ icon }: { icon: LauncherIcon }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="icon">
      {LAUNCHER_ICONS[icon].paths.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

function Install({ siteKey, host }: { siteKey: string; host: string }) {
  const [copied, setCopied] = useState(false);
  const snippet = `<script src="${location.origin}/widget.js" data-site-key="${siteKey}" defer></script>`;
  const copy = async () => {
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <details className="install">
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
    </details>
  );
}

export function Appearance() {
  const { bot, reload } = useBot();
  const { me, config } = useSession();
  const navigate = useNavigate();
  const save = useAction();
  const remove = useAction();
  const plan = me ? PLANS[me.plan] : PLANS.gratis;
  const [mode, setMode] = useState<ChatMode>(plan.chat);
  const [saved, setSaved] = useState(false);
  const [form, setForm] = useState({
    name: bot.name, company: bot.company, color: bot.color, tone: bot.tone, welcome: bot.welcome, notifyEmail: bot.notifyEmail,
    launcher: bot.launcher,
  });
  const set = (change: Partial<typeof form>) => {
    setSaved(false);
    setForm((current) => ({ ...current, ...change }));
  };
  const setLauncher = (change: Partial<Launcher>) => set({ launcher: { ...form.launcher, ...change } });
  const changed = JSON.stringify(form) !== JSON.stringify({
    name: bot.name, company: bot.company, color: bot.color, tone: bot.tone, welcome: bot.welcome, notifyEmail: bot.notifyEmail, launcher: bot.launcher,
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save.run(async () => {
      await api(`/bots/${bot.id}`, 'PATCH', form);
      await reload();
      setSaved(true);
    });
  };

  return (
    <>
      <div className="design">
        <form className="form design-form" onSubmit={submit}>
          <Field label="Bottens navn"><input value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={30} /></Field>

          <fieldset className="choose">
            <legend>Farve</legend>
            <div className="swatches">
              {COLOURS.map((colour) => (
                <label key={colour} className="swatch" style={{ background: colour }}>
                  <input type="radio" name="colour" checked={form.color.toLowerCase() === colour} onChange={() => set({ color: colour })} />
                  <span className="sr-only">{colour}</span>
                </label>
              ))}
              <label className="swatch custom" title="Vælg selv">
                <input type="color" value={form.color} onChange={(e) => set({ color: e.target.value })} />
                <span className="sr-only">Vælg selv</span>
              </label>
            </div>
          </fieldset>

          <fieldset className="choose">
            <legend>Knappen på siden</legend>
            <div className="switch small" role="radiogroup" aria-label="Slags knap">
              {LAUNCHER_STYLES.map(([style, label]) => (
                <label key={style}>
                  <input type="radio" name="style" checked={form.launcher.style === style} onChange={() => setLauncher({ style })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            {form.launcher.style !== 'text' && (
              <div className="icons">
                {(Object.keys(LAUNCHER_ICONS) as LauncherIcon[]).map((icon) => (
                  <label key={icon} title={LAUNCHER_ICONS[icon].label}>
                    <input type="radio" name="icon" checked={form.launcher.icon === icon} onChange={() => setLauncher({ icon })} />
                    <LauncherIconSvg icon={icon} />
                    <span className="sr-only">{LAUNCHER_ICONS[icon].label}</span>
                  </label>
                ))}
              </div>
            )}
            <div className="row">
              <Field label={form.launcher.style === 'icon' ? 'Tekst til skærmlæsere' : 'Tekst på knappen'}>
                <input value={form.launcher.text} onChange={(e) => setLauncher({ text: e.target.value })} required maxLength={24} />
              </Field>
              <Field label="Placering">
                <select value={form.launcher.side} onChange={(e) => setLauncher({ side: e.target.value as Launcher['side'] })}>
                  <option value="right">Nederst til højre</option>
                  <option value="left">Nederst til venstre</option>
                </select>
              </Field>
            </div>
          </fieldset>

          <details className="more">
            <summary>Mere</summary>
            <Field label="Virksomhedens navn"><input value={form.company} onChange={(e) => set({ company: e.target.value })} required maxLength={60} /></Field>
            <Field label="Send kundernes beskeder til" hint={config && !config.mail ? 'Mail er ikke sat op endnu. Beskederne ligger under Beskeder.' : undefined}>
              <input type="email" value={form.notifyEmail} onChange={(e) => set({ notifyEmail: e.target.value })} maxLength={200} />
            </Field>
            <Field label="AI-chattens velkomst"><textarea value={form.welcome} onChange={(e) => set({ welcome: e.target.value })} rows={3} required maxLength={200} /></Field>
            <Field label="AI-chattens tone">
              <select value={form.tone} onChange={(e) => set({ tone: e.target.value as Tone })}>
                {TONES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
          </details>

          <ErrorText>{save.error}</ErrorText>
          <div className="actions">
            <button className="button" disabled={save.busy || !changed}>Gem</button>
            {saved && !changed && <span role="status">Gemt</span>}
          </div>
        </form>

        <div className="design-preview">
          <SitePreview
            host={bot.host}
            mode={mode}
            bot={{
              siteKey: bot.siteKey, name: form.name || bot.name, company: form.company || bot.company, color: form.color,
              welcome: form.welcome, suggestions: bot.suggestions, branding: plan.branding, privacyUrl: `${location.origin}/privatliv`,
              mode, launcher: { ...form.launcher, text: form.launcher.text.trim() || bot.launcher.text },
            }}
          />
          <div className="preview-note">
            <ModeSwitch value={mode} onChange={setMode} aiReady={config ? config.engine !== 'extract' : true} />
            <span className="muted">Tryk på knappen, og prøv chatten.</span>
          </div>
        </div>
      </div>

      <Install siteKey={bot.siteKey} host={bot.host} />

      <details className="danger-zone">
        <summary>Slet botten</summary>
        <p>Alt indhold og alle samtaler forsvinder, og chatten holder op med at virke på din side.</p>
        <ErrorText>{remove.error}</ErrorText>
        <ConfirmButton confirm="Slet botten for altid" onConfirm={() => void remove.run(async () => {
          await api(`/bots/${bot.id}`, 'DELETE');
          navigate('/app/botter');
        })}>Slet botten</ConfirmButton>
      </details>
    </>
  );
}
