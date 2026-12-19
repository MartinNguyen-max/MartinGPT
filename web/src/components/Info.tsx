import { useId, type ReactNode } from 'react';

/** A small round "i": the extra text only shows when someone asks for it. */
export function Info({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <button type="button" className="info" popoverTarget={id} aria-label={label} title={label}>i</button>
      <div id={id} popover="auto" className="info-pop">
        <button type="button" className="info-close" popoverTarget={id} popoverTargetAction="hide" aria-label="Luk">×</button>
        {children}
      </div>
    </>
  );
}
