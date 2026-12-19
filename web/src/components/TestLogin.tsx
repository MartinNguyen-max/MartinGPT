import { useNavigate } from 'react-router';
import { api, useAction } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';

/** Only rendered when the server says so; the server refuses the request in production. */
export function TestLoginButton() {
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const navigate = useNavigate();
  const login = () =>
    run(async () => {
      await api('/auth/test-login', 'POST');
      await refresh();
      navigate('/app');
    });
  return (
    <button type="button" className="button small test" disabled={busy} onClick={login} title={error}>
      {busy ? 'Logger ind' : error ? 'Prøv testlogin igen' : 'Testlogin'}
    </button>
  );
}
