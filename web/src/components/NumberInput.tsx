import { useLayoutEffect, useRef, type ChangeEvent } from 'react';
import { formatNumber } from '../lib/format.ts';

/**
 * A whole number with dots while you type: 10.000. It may be empty (null), so there is never a zero
 * in the way, and the first click marks the number, so typing replaces it.
 */
export function NumberInput({ id, value, max, onChange }: { id: string; value: number | null; max: number; onChange: (value: number | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  // Dots come and go, so the cursor is kept by how many digits stand after it.
  const digitsAfter = useRef<number | null>(null);
  const text = value === null ? '' : formatNumber(value);

  useLayoutEffect(() => {
    if (digitsAfter.current === null || !input.current) return;
    let at = text.length;
    for (let left = digitsAfter.current; left > 0 && at > 0; at--) if (text[at - 1] !== '.') left--;
    input.current.setSelectionRange(at, at);
    digitsAfter.current = null;
  });

  const change = ({ target }: ChangeEvent<HTMLInputElement>) => {
    digitsAfter.current = target.value.slice(target.selectionStart ?? target.value.length).replace(/\D/g, '').length;
    const digits = target.value.replace(/\D/g, '');
    onChange(digits ? Math.min(Number(digits), max) : null);
  };
  return (
    <input
      ref={input} id={id} type="text" inputMode="numeric" autoComplete="off" value={text} onChange={change}
      onPointerDown={(event) => {
        // Focusing by hand keeps the browser from moving the cursor and dropping the selection.
        if (document.activeElement === event.currentTarget) return;
        event.preventDefault();
        event.currentTarget.focus();
      }}
      onFocus={(event) => event.currentTarget.select()}
    />
  );
}
