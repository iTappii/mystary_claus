import { lazy, ReactNode, Suspense, useEffect, useRef } from 'react';
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Layout } from './components/Layout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageSkeleton } from './components/Skeleton';
import { AuthProvider, useAuth } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import {
  getTelegramStartParam,
  initTelegramWebApp,
  isTelegramWebApp,
  setTelegramBackButton,
} from './lib/telegram';

const AuthPage = lazy(() =>
  import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })),
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const GroupPage = lazy(() =>
  import('./pages/GroupPage').then((m) => ({ default: m.GroupPage })),
);
const JoinGroupPage = lazy(() =>
  import('./pages/JoinGroupPage').then((m) => ({ default: m.JoinGroupPage })),
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);

const START_PARAM_SESSION_KEY = 'mc_tg_start_param_handled';

function resolveStartParamRoute(startParam: string): string | null {
  if (startParam.startsWith('join_')) {
    const code = startParam.slice('join_'.length).trim();
    if (code) {
      return `/join/${encodeURIComponent(code)}`;
    }
  }
  if (startParam.startsWith('group_')) {
    const groupId = startParam.slice('group_'.length).trim();
    if (groupId) {
      return `/groups/${encodeURIComponent(groupId)}`;
    }
  }
  return null;
}

function TelegramNavigationBridge() {
  const location = useLocation();
  const navigate = useNavigate();
  const startParamHandledRef = useRef(false);

  // Wire Telegram Mini App BackButton on nested routes
  useEffect(() => {
    const isNestedRoute =
      location.pathname.startsWith('/groups/') ||
      location.pathname.startsWith('/join/') ||
      location.pathname === '/profile' ||
      location.pathname === '/notifications';

    if (!isNestedRoute) {
      return setTelegramBackButton(false);
    }

    return setTelegramBackButton(true, () => {
      const historyIdx =
        typeof window !== 'undefined' &&
        window.history.state &&
        typeof (window.history.state as { idx?: unknown }).idx === 'number'
          ? (window.history.state as { idx: number }).idx
          : 0;

      if (historyIdx > 0) {
        navigate(-1);
      } else {
        navigate('/', { replace: true });
      }
    });
  }, [location.pathname, navigate]);

  // Handle Telegram Mini App start_param deep links once per session
  useEffect(() => {
    if (startParamHandledRef.current || !isTelegramWebApp()) return;
    startParamHandledRef.current = true;

    const startParam = getTelegramStartParam();
    if (!startParam) return;

    try {
      if (window.sessionStorage.getItem(START_PARAM_SESSION_KEY) === startParam) {
        return;
      }
      window.sessionStorage.setItem(START_PARAM_SESSION_KEY, startParam);
    } catch {
      // Proceed using ref guard only if sessionStorage is unavailable
    }

    const targetRoute = resolveStartParamRoute(startParam);
    if (targetRoute && location.pathname !== targetRoute) {
      navigate(targetRoute, { replace: true });
    }
  }, [location.pathname, navigate]);

  return null;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, tmaAuthError, retryTmaAuth } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();

  if (loading) {
    return <PageSkeleton />;
  }

  if (!user && isTelegramWebApp() && tmaAuthError) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return (
      <div className="flex min-h-[55vh] items-center justify-center p-4">
        <div className="glass-card w-full max-w-md rounded-3xl p-6 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-festive-gold/30 bg-festive-gold/15 text-festive-gold">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-extrabold text-white">
            {t('auth.tmaRetryTitle', {
              defaultValue: 'Не удалось войти через Telegram',
            })}
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            {t('auth.tmaRetryDesc', {
              defaultValue:
                'Сервер мог просыпаться или пропала связь. Нажмите «Повторить», чтобы войти автоматически.',
            })}
          </p>
          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void retryTmaAuth()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-festive-gold px-4 py-2.5 text-xs font-bold text-winter-950 transition hover:brightness-105"
            >
              <RefreshCw className="h-4 w-4" />
              <span>{t('auth.tmaRetryButton', { defaultValue: 'Повторить вход' })}</span>
            </button>
            <Link
              to={`/auth?redirect=${redirect}`}
              className="inline-flex w-full items-center justify-center rounded-xl border border-white/15 bg-winter-800/70 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:text-white"
            >
              {t('auth.orEmail', { defaultValue: 'Войти другим способом' })}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/auth?redirect=${redirect}`} replace />;
  }

  return <>{children}</>;
}

export function App() {
  useEffect(() => {
    initTelegramWebApp();
  }, []);

  return (
    <BrowserRouter>
      <TelegramNavigationBridge />
      <AuthProvider>
        <NotificationProvider>
          <Layout>
            <ErrorBoundary>
              <Suspense fallback={<PageSkeleton />}>
                <Routes>
                  <Route path="/auth" element={<AuthPage />} />
                  <Route
                    path="/"
                    element={
                      <RequireAuth>
                        <DashboardPage />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/join/:code"
                    element={
                      <RequireAuth>
                        <JoinGroupPage />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/groups/:id"
                    element={
                      <RequireAuth>
                        <GroupPage />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/notifications"
                    element={
                      <RequireAuth>
                        <NotificationsPage />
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
                        <Navigate to="/" replace />
                      </RequireAuth>
                    }
                  />
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </Layout>
        </NotificationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
