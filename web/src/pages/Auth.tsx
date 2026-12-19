import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { isPlanId, PLANS } from '../../../shared/plans.ts';
import type { Bot } from '../../../shared/types.ts';
import { NarrowPage, usePageTitle } from '../components/Layout.tsx';
import { TestLoginButton } from '../components/TestLogin.tsx';
import { ErrorText, Field } from '../components/ui.tsx';
import { api, useAction } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';

const formData = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
};

/** Only paths on our own site, so a crafted link can't send people elsewhere after login. */
const safeNext = (next: string | null) => (next && /^\/[a-z]/i.test(next) ? next : '/app');

function TestLoginHint() {
  const { config } = useSession();
  return config?.testLogin ? (
    <p className="test-hint">
      Vil du bare se dig omkring? <TestLoginButton />
    </p>
  ) : null;
}

export function Login() {
  usePageTitle('Log ind');
  const { me, refresh } = useSession();
  const { busy, error, run } = useAction();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));

  useEffect(() => {
    if (me) navigate(next, { replace: true });
  }, [me, navigate, next]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    const data = formData(event);
    void run(async () => {
      await api('/auth/login', 'POST', data);
      await refresh();
    });
  };
  return (
    <NarrowPage title="Log ind">
      <form className="form" onSubmit={submit}>
        <Field label="E-mail"><input name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Adgangskode"><input name="password" type="password" autoComplete="current-password" required /></Field>
        <ErrorText>{error}</ErrorText>
        <button className="button" disabled={busy}>Log ind</button>
      </form>
      <p><Link to="/glemt-adgangskode">Glemt adgangskode?</Link></p>
      <p>Har du ikke en konto? <Link to="/opret">Opret en gratis</Link></p>
      <TestLoginHint />
    </NarrowPage>
  );
}

export function Signup() {
  usePageTitle('Opret konto');
  const { me, refresh } = useSession();
  const { busy, error, run } = useAction();
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const planParam = params.get('plan');
  const plan = isPlanId(planParam) && planParam !== 'gratis' ? planParam : null;
  const interval = params.get('interval') === 'month' ? 'month' : 'year';
  const url = params.get('url');

  // Someone who picked a plan while logged in should go straight to paying for it.
  useEffect(() => {
    if (me && !busy) navigate(plan ? `/app/abonnement?plan=${plan}&interval=${interval}` : '/app', { replace: true });
  }, [me, busy, plan, interval, navigate]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    const { email, password } = formData(event);
    void run(async () => {
      await api('/auth/signup', 'POST', { email, password });
      const created = url ? await api<{ bot: Bot }>('/bots', 'POST', { url }).catch(() => null) : null;
      await refresh();
      navigate(plan ? `/app/abonnement?plan=${plan}&interval=${interval}` : created ? `/app/bot/${created.bot.id}/udseende` : '/app');
    });
  };
  return (
    <NarrowPage title="Opret konto">
      <p>{plan ? `Opret en konto først. Derefter betaler du for ${PLANS[plan].name}.` : 'Det er gratis, og du skal ikke bruge betalingskort.'}</p>
      <form className="form" onSubmit={submit}>
        <Field label="E-mail"><input name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Adgangskode" hint="Mindst 10 tegn"><input name="password" type="password" autoComplete="new-password" minLength={10} required /></Field>
        <ErrorText>{error}</ErrorText>
        <button className="button" disabled={busy}>Opret konto</button>
        <p className="muted">Når du opretter en konto, accepterer du <Link to="/vilkaar">vilkårene</Link> og <Link to="/databehandling">databehandleraftalen</Link>.</p>
      </form>
      <p>Har du allerede en konto? <Link to="/login">Log ind</Link></p>
      <TestLoginHint />
    </NarrowPage>
  );
}

export function ForgotPassword() {
  usePageTitle('Glemt adgangskode');
  const { config } = useSession();
  const { busy, error, run } = useAction();
  const [sent, setSent] = useState(false);
  return (
    <NarrowPage title="Glemt adgangskode">
      {sent ? (
        <p role="status">Findes der en konto med den e-mail, har vi sendt et link. Det virker i en time.</p>
      ) : (
        <form className="form" onSubmit={(event) => {
          const data = formData(event);
          void run(async () => {
            await api('/auth/forgot', 'POST', data);
            setSent(true);
          });
        }}>
          <Field label="E-mail"><input name="email" type="email" autoComplete="email" required /></Field>
          <ErrorText>{error}</ErrorText>
          <button className="button" disabled={busy}>Send link</button>
        </form>
      )}
      {config && !config.mail && <p className="test-hint">Der er ikke sat en mailserver op endnu. Under udvikling står linket i serverens log.</p>}
    </NarrowPage>
  );
}

export function ResetPassword() {
  usePageTitle('Ny adgangskode');
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  return (
    <NarrowPage title="Vælg en ny adgangskode">
      <form className="form" onSubmit={(event) => {
        const { password } = formData(event);
        void run(async () => {
          await api('/auth/reset', 'POST', { password, token: params.get('token') ?? '' });
          await refresh();
          navigate('/app');
        });
      }}>
        <Field label="Ny adgangskode" hint="Mindst 10 tegn"><input name="password" type="password" autoComplete="new-password" minLength={10} required /></Field>
        <ErrorText>{error}</ErrorText>
        <button className="button" disabled={busy}>Gem adgangskode</button>
      </form>
    </NarrowPage>
  );
}
