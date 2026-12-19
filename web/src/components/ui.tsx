import { useState, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router';

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="logo">
      <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
        <rect x="3" y="13" width="26" height="16" rx="2" fill="var(--green)" />
        <path d="M2 4h28v9a3.5 3.5 0 0 1-7 0 3.5 3.5 0 0 1-7 0 3.5 3.5 0 0 1-7 0 3.5 3.5 0 0 1-7 0z" fill="#fff" stroke="var(--green)" />
        <path d="M2 4h7v9a3.5 3.5 0 0 1-7 0zM16 4h7v9a3.5 3.5 0 0 1-7 0z" fill="var(--red)" />
        <circle cx="12" cy="23" r="2" fill="var(--light)" />
        <circle cx="20" cy="23" r="2" fill="var(--light)" />
      </svg>
      MartinGPT
    </Link>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? (
    <p className="error" role="alert">
      {children}
    </p>
  ) : null;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Loading({ children = 'Henter' }: { children?: ReactNode }) {
  return (
    <p className="loading" role="status">
      {children}
    </p>
  );
}

/** Asks once more in place before something is removed. */
export function ConfirmButton({ children, confirm, onConfirm, ...props }: { confirm: string; onConfirm: () => void } & ComponentProps<'button'>) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="button quiet" {...props} onClick={() => setAsking(true)}>
        {children}
      </button>
    );
  }
  return (
    <span className="confirm">
      <button type="button" className="button danger" {...props} autoFocus onClick={() => { setAsking(false); onConfirm(); }}>
        {confirm}
      </button>
      <button type="button" className="button quiet" onClick={() => setAsking(false)}>
        Fortryd
      </button>
    </span>
  );
}
