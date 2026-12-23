import { PACK_LIST, REFILL_AT, WARN_AT, type PackId, type WhenEmpty } from '../../../shared/plans.ts';
import type { Me } from '../../../shared/types.ts';
import { api, useAction } from '../lib/api.ts';
import { formatNumber } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import { ErrorText } from './ui.tsx';

export interface UsageChoice {
  autoRefill: PackId | null;
  whenEmpty: WhenEmpty;
  usageMails: boolean;
}

/** Saves at once on every change: there is no save button to forget. */
export function UsageSettings({ me }: { me: Me }) {
  const { config, refresh } = useSession();
  const { busy, error, run } = useAction();
  const save = (change: Partial<UsageChoice>) =>
    run(async () => {
      await api('/me', 'PATCH', change);
      await refresh();
    });
  return (
    <div className="usage-settings">
      <fieldset>
        <legend>Når svarene er ved at slippe op</legend>
        <label className="check">
          <input type="radio" name="refill" checked={!me.autoRefill} disabled={busy} onChange={() => void save({ autoRefill: null })} />
          <span>Jeg køber selv en ny pakke. Mail mig, når {Math.round(WARN_AT * 100)} % er brugt.</span>
        </label>
        {PACK_LIST.map((pack) => (
          <label key={pack.id} className="check">
            <input type="radio" name="refill" checked={me.autoRefill === pack.id} disabled={busy} onChange={() => void save({ autoRefill: pack.id })} />
            <span>
              Køb automatisk {pack.name} ({formatNumber(pack.answers)} svar for {pack.price} kr.), når {Math.round(REFILL_AT * 100)} % er brugt
            </span>
          </label>
        ))}
        {me.autoRefill && config?.payments === 'stripe' && !me.cardSaved && (
          <p className="muted">Vi gemmer dit kort, når du køber din første pakke. Du får en kvittering på mail, hver gang vi fylder op.</p>
        )}
      </fieldset>
      <fieldset>
        <legend>Når svarene er brugt</legend>
        <label className="check">
          <input type="radio" name="empty" checked={me.whenEmpty === 'knapper'} disabled={busy} onChange={() => void save({ whenEmpty: 'knapper' })} />
          <span>Skift til den gratis AI</span>
        </label>
        <label className="check">
          <input type="radio" name="empty" checked={me.whenEmpty === 'skjul'} disabled={busy} onChange={() => void save({ whenEmpty: 'skjul' })} />
          <span>Skjul chatten, til jeg køber flere svar</span>
        </label>
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={me.usageMails} disabled={busy} onChange={(e) => void save({ usageMails: e.target.checked })} />
        <span>Send mig mails om mit forbrug</span>
      </label>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
