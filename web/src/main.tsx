import '@fontsource-variable/gabarito';
import '@fontsource-variable/schibsted-grotesk';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router';
import { AppLayout, NarrowPage, ScrollToPlace, usePageTitle } from './components/Layout.tsx';
import { SessionProvider } from './lib/session.tsx';
import { Account } from './pages/Account.tsx';
import { ForgotPassword, Login, ResetPassword, Signup } from './pages/Auth.tsx';
import { Subscription, TestCheckout } from './pages/Billing.tsx';
import { Setup } from './pages/Setup.tsx';
import { BotPage } from './pages/BotPage.tsx';
import { AppHome, Bots } from './pages/Bots.tsx';
import { HowItWorks } from './pages/HowItWorks.tsx';
import { Landing } from './pages/Landing.tsx';
import { DataProcessing, Privacy, Terms } from './pages/Legal.tsx';
import { Appearance } from './pages/bot/Appearance.tsx';
import { Content } from './pages/bot/Content.tsx';
import { Inbox } from './pages/bot/Inbox.tsx';
import { Statistics } from './pages/bot/Statistics.tsx';

function Home() {
  usePageTitle();
  return <Landing />;
}

function NotFound() {
  usePageTitle('Siden findes ikke');
  return (
    <NarrowPage title="Siden findes ikke">
      <p>
        Adressen er forkert, eller siden er flyttet. <Link to="/">Gå til forsiden</Link>
      </p>
    </NarrowPage>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <ScrollToPlace />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/saadan" element={<HowItWorks />} />
          <Route path="/login" element={<Login />} />
          <Route path="/opret" element={<Signup />} />
          <Route path="/glemt-adgangskode" element={<ForgotPassword />} />
          <Route path="/ny-adgangskode" element={<ResetPassword />} />
          <Route path="/privatliv" element={<Privacy />} />
          <Route path="/vilkaar" element={<Terms />} />
          <Route path="/databehandling" element={<DataProcessing />} />
          <Route path="/betaling" element={<TestCheckout />} />
          <Route path="/app" element={<AppLayout />}>
            <Route index element={<AppHome />} />
            <Route path="botter" element={<Bots />} />
            <Route path="abonnement" element={<Subscription />} />
            <Route path="pakker" element={<Navigate to="/app/abonnement" replace />} />
            <Route path="kom-i-gang" element={<Setup />} />
            <Route path="konto" element={<Account />} />
            <Route path="bot/:id" element={<BotPage />}>
              <Route index element={<Inbox />} />
              <Route path="svar" element={<Content />} />
              <Route path="udseende" element={<Appearance />} />
              <Route path="statistik" element={<Statistics />} />
              <Route path="proev" element={<Navigate to="../udseende" replace />} />
              <Route path="indstillinger" element={<Navigate to="../udseende" replace />} />
              {/* Older links, e.g. in e-mails already sent. */}
              <Route path="samtaler" element={<Navigate to=".." replace />} />
              <Route path="indbakke" element={<Navigate to=".." replace />} />
              <Route path="indhold" element={<Navigate to="../svar" replace />} />
              <Route path="installer" element={<Navigate to="../udseende" replace />} />
            </Route>
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
