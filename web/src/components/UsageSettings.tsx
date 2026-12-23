import { WARN_AT, type WhenEmpty } from '../../../shared/plans.ts';
import type { Me } from '../../../shared/types.ts';
import { api, useAction } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';
import { ErrorText } from './ui.tsx';

export interface UsageChoice {
  whenEmpty: WhenEmpty;
  usageMails: boolean;
}

/** Saves at once on every change: there is no save button to forget. */
export function UsageSettings({ me }: { me: Me }) {
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const save = (change: Partial<UsageChoice>) =>
    run(async () => {
      await api('/me', 'PATCH', change);
      await refresh();
    });
  return (
    <div className="usage-settings">
      <fieldset>
        <legend>Når månedens svar er brugt</legend>
        <label className="check">
          <input type="radio" name="empty" checked={me.whenEmpty === 'knapper'} disabled={busy} onChange={() => void save({ whenEmpty: 'knapper' })} />
          <span>Skift til den gratis AI</span>
        </label>
        <label className="check">
          <input type="radio" name="empty" checked={me.whenEmpty === 'skjul'} disabled={busy} onChange={() => void save({ whenEmpty: 'skjul' })} />
          <span>Skjul chatten, til der er svar igen</span>
        </label>
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={me.usageMails} disabled={busy} onChange={(e) => void save({ usageMails: e.target.checked })} />
        <span>Send mig en mail, når {Math.round(WARN_AT * 100)} % er brugt og jeg ser ud til at løbe tør</span>
      </label>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
