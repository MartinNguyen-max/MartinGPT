import { useEffect, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { api } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';
import { TestLoginButton } from './TestLogin.tsx';
import { Loading, Logo } from './ui.tsx';

export function TopBar() {
  const { me, config } = useSession();
  return (
    <header className="topbar">
      <Logo />
      <nav aria-label="Hovedmenu">
        <NavLink to="/saadan">Sådan virker det</NavLink>
        <a href="/#priser" className="wide-only">Priser</a>
        {config?.testLogin && !me && <TestLoginButton />}
        {me ? (
          <Link className="button small" to="/app">Mine botter</Link>
        ) : (
          <>
            <Link to="/login">Log ind</Link>
            <Link className="button small wide-only" to="/opret">Start gratis</Link>
          </>
        )}
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div>
        <Logo />
        <p>MartinGPT er et hobbyprojekt fra Aarhus. CVR: ikke registreret endnu.</p>
        <nav aria-label="Bundmenu">
          <Link to="/privatliv">Privatliv</Link>
          <Link to="/vilkaar">Vilkår</Link>
          <Link to="/databehandling">Databehandleraftale</Link>
          <a href="/eksempel/">Eksempel</a>
        </nav>
      </div>
    </footer>
  );
}

/** The frame for logged-in pages. */
export function AppLayout() {
  const { me, refresh } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  if (me === undefined) return <Loading />;
  if (me === null) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;

  const logout = async () => {
    await api('/auth/logout', 'POST').catch(() => undefined);
    navigate('/');
    await refresh();
  };
  return (
    <div className="app">
      <header className="topbar">
        <Logo to="/app" />
        <nav aria-label="Hovedmenu">
          <NavLink to="/app" end className={({ isActive }) => (isActive || location.pathname.startsWith('/app/bot/') ? 'active' : '')}>Beskeder</NavLink>
          <NavLink to="/app/botter">Hjemmesider</NavLink>
          <NavLink to="/app/abonnement">Abonnement</NavLink>
          <NavLink to="/app/konto">Konto</NavLink>
          <button type="button" className="link" onClick={logout}>Log ud</button>
        </nav>
      </header>
      {me.isTest && <p className="test-banner">Du er på testkontoen. De første samtaler er eksempler, og ingen betalinger er rigtige.</p>}
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}

export function NarrowPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <TopBar />
      <main className="narrow">
        <h1>{title}</h1>
        {children}
      </main>
    </>
  );
}

const DEFAULT_TITLE = 'MartinGPT: AI-kundeservice til din hjemmeside';

export function usePageTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} | MartinGPT` : DEFAULT_TITLE;
  }, [title]);
}

/** Scrolls to the top on navigation, or to the section named in the URL. */
export function ScrollToPlace() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const target = hash && document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}
