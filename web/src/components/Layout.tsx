import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { WARN_AT } from '../../../shared/plans.ts';
import type { Me } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatNumber } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import { TestLoginButton } from './TestLogin.tsx';
import { Loading, Logo } from './ui.tsx';

/**
 * The same header on every page: one menu when logged out, one when logged in, and the logo
 * always in the same place.
 */
/** A page's own menu, shown inside the top bar, so the app has one header and not a stack of them. */
const SectionContext = createContext<(section: ReactNode) => void>(() => undefined);

/** Puts this page's menu in the top bar while the page is shown. Pass a key that changes when the menu does. */
export function useTopBarSection(section: ReactNode, key: string) {
  const set = useContext(SectionContext);
  useEffect(() => {
    set(section);
    return () => set(null);
    // The menu is rebuilt only when its key changes; the node itself is new on every render.
  }, [set, key]);
}

export function TopBar({ section }: { section?: ReactNode } = {}) {
  const { me, config, refresh } = useSession();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const logout = async () => {
    await api('/auth/logout', 'POST').catch(() => undefined);
    navigate('/');
    await refresh();
  };
  const inBots = pathname === '/app' || pathname.startsWith('/app/bot') || pathname === '/app/botter';
  return (
    <header className="topbar-wrap">
      <div className="topbar">
        <Logo to={me ? '/app' : '/'} />
        {section}
        {me ? (
          <nav aria-label="Hovedmenu">
            {me.isTest && (
              <Link className="test-pill" to="/app/kom-i-gang?trin=1" title="Du er på testkontoen. Eksemplerne er opdigtede, og ingen betalinger er rigtige. Tryk for at prøve opsætningen.">
                Testkonto
              </Link>
            )}
            {!section && <NavLink to="/app" className={() => (inBots ? 'active' : '')}>Mine botter</NavLink>}
            <NavLink to="/app/pakker">Pakker</NavLink>
            <NavLink to="/app/konto">Konto</NavLink>
            <button type="button" className="link" onClick={() => void logout()}>Log ud</button>
          </nav>
        ) : (
          <nav aria-label="Hovedmenu">
            <NavLink to="/saadan">Sådan virker det</NavLink>
            {config?.testLogin && <TestLoginButton />}
            <NavLink to="/login">Log ind</NavLink>
            <Link className="button small wide-only" to="/opret">Start gratis</Link>
          </nav>
        )}
      </div>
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
  const { me } = useSession();
  const location = useLocation();
  const [section, setSection] = useState<ReactNode>(null);
  if (me === undefined) return <Loading />;
  if (me === null) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;

  return (
    <SectionContext.Provider value={setSection}>
      <div className="app">
        <TopBar section={section} />
        {location.pathname !== '/app/pakker' && <UsageBanner me={me} />}
        <main className="app-main">
          <Outlet />
        </main>
      </div>
    </SectionContext.Provider>
  );
}

/** Shown in the app when the answers are running out: the same moments as the mails. */
function UsageBanner({ me }: { me: Me }) {
  if (me.tier !== 'pakke' || me.answersFilled <= 0) return null;
  const left = me.answersLeft;
  if (left > Math.round(me.answersFilled * (1 - WARN_AT))) return null;
  // With automatic top-up the pack is bought before the answers run out; only an empty tank needs saying.
  if (me.autoRefill && left > 0) return null;
  const text = left === 0
    ? `Dine AI-svar er brugt, så chatten ${me.whenEmpty === 'skjul' ? 'er skjult på din side' : 'svarer med den gratis AI'}.`
    : `Du har ${formatNumber(left)} AI-svar tilbage.`;
  return (
    <p className="usage-banner" role="status">
      {text} <Link to="/app/pakker">Køb en pakke</Link>
    </p>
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
