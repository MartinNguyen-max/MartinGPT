import { Link, useNavigate } from 'react-router';
import { usePageTitle } from '../components/Layout.tsx';
import { ConfirmButton, ErrorText } from '../components/ui.tsx';
import { api, useAction } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';

export function Account() {
  usePageTitle('Konto');
  const { me, refresh } = useSession();
  const { error, run } = useAction();
  const navigate = useNavigate();
  const remove = () =>
    run(async () => {
      await api('/me', 'DELETE');
      // Leave first: the app pages send anyone without a session to the login page.
      navigate('/');
      await refresh();
    });
  return (
    <>
      <h1>Konto</h1>
      <p>
        Du er logget ind som <strong>{me?.email}</strong>.
      </p>
      <p>
        <Link to="/app/kom-i-gang?trin=1">Gå gennem opsætningen igen</Link>. Mails om dit forbrug styrer du under{' '}
        <Link to="/app/abonnement">Abonnement</Link>.
      </p>
      <section className="danger-zone">
        <h2>Slet konto</h2>
        <p>Alle dine botter, samtaler og beskeder bliver slettet med det samme, og et abonnement stopper. Det kan ikke fortrydes.</p>
        <ErrorText>{error}</ErrorText>
        <ConfirmButton confirm="Slet alt for altid" onConfirm={() => void remove()}>
          Slet konto
        </ConfirmButton>
      </section>
    </>
  );
}
