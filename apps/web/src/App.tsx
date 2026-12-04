import { ReactNode, useEffect } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Gift, KeyRound, Loader2, Send, Sparkles } from 'lucide-react';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthPage } from './pages/AuthPage';
import { ProfilePage } from './pages/ProfilePage';
import { initTelegramMiniApp } from './lib/telegram';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-festive-gold" />
      </div>
    );
  }

  if (!user) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/auth?redirect=${redirect}`} replace />;
  }

  return <>{children}</>;
}

function DashboardPlaceholder() {
  const { t } = useTranslation();
  const { user } = useAuth();

  return (
    <div className="space-y-6">
      {user && !user.telegramLinked && (
        <Link
          to="/profile"
          className="flex items-center justify-between gap-3 rounded-2xl border border-sky-400/35 bg-sky-500/15 px-4 py-3 text-xs sm:text-sm text-sky-100 transition hover:bg-sky-500/20"
        >
          <span className="flex items-center gap-2">
            <Send className="h-4 w-4 shrink-0 text-sky-300" />
            <span>{t('home.connectTgBanner')}</span>
          </span>
          <span className="shrink-0 font-bold text-festive-gold">→</span>
        </Link>
      )}

      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-3xl p-6 sm:p-10 text-center"
      >
        <div className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full border border-festive-gold/30 bg-festive-gold/10 px-4 py-1.5 text-xs font-medium text-festive-gold">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Mystery Claus · Secret Santa</span>
        </div>

        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
          {t('home.welcome', { name: user?.displayName || '' })}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base text-slate-300">
          {t('home.subtitle')}
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-festive-gold/25 bg-gradient-to-br from-festive-red/20 to-winter-800/80 p-5 text-left">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-festive-red text-white">
              <Gift className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-white">{t('home.createGroup')}</h2>
            <p className="mt-1 text-sm text-slate-300">{t('home.createGroupDesc')}</p>
          </div>

          <div className="rounded-2xl border border-festive-pine/30 bg-gradient-to-br from-festive-pine/20 to-winter-800/80 p-5 text-left">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-festive-pine text-white">
              <KeyRound className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-white">{t('home.joinGroup')}</h2>
            <p className="mt-1 text-sm text-slate-300">{t('home.joinGroupDesc')}</p>
          </div>
        </div>
      </motion.section>
    </div>
  );
}

export function App() {
  useEffect(() => {
    initTelegramMiniApp();
  }, []);

  return (
    <BrowserRouter>
      <AuthProvider>
        <Layout>
          <Routes>
            <Route path="/auth" element={<AuthPage />} />
            <Route
              path="/"
              element={
                <RequireAuth>
                  <DashboardPlaceholder />
                </RequireAuth>
              }
            />
            <Route
              path="/profile"
              element={
                <RequireAuth>
                  <ProfilePage />
                </RequireAuth>
              }
            />
            <Route
              path="*"
              element={
                <RequireAuth>
                  <DashboardPlaceholder />
                </RequireAuth>
              }
            />
          </Routes>
        </Layout>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
