import { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, X } from 'lucide-react';
import { Snowfall } from './Snowfall';
import { useNotifications } from '../context/NotificationContext';

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const { activeToast, dismissToast } = useNotifications();

  const isImmersiveRoute =
    location.pathname === '/' || location.pathname.startsWith('/groups/');

  return (
    <div className="festive-gradient-bg relative flex min-h-dvh flex-col">
      <Snowfall enabled />

      {/* Minimal Secondary Route Top Bar (for /profile, /notifications, /join, /auth) */}
      {!isImmersiveRoute && (
        <header
          className="sticky top-0 z-30 border-b border-white/10 bg-winter-950/80 backdrop-blur-xl"
          style={{
            paddingTop: 'max(env(safe-area-inset-top, 0px), var(--tg-safe-top, 0px))',
          }}
        >
          <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3">
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-festive-gold/40 hover:text-festive-gold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t('app.name')}</span>
            </Link>
            <span className="text-xs font-bold tracking-tight text-festive-gold">
              🎅 {t('app.name')}
            </span>
          </div>
        </header>
      )}

      {/* Live Socket.IO In-App Notification Toast */}
      {activeToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 top-3 z-50 w-[calc(100vw-1.5rem)] max-w-md -translate-x-1/2"
          style={{
            top: 'calc(max(env(safe-area-inset-top, 0px), var(--tg-safe-top, 0px)) + 0.75rem)',
          }}
        >
          <div className="glass-card flex items-start gap-3 rounded-2xl border-festive-gold/40 p-3.5 shadow-2xl">
            <span aria-hidden="true" className="text-lg">
              🔔
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-festive-gold">{activeToast.title}</p>
              <p className="mt-0.5 line-clamp-2 text-xs text-slate-200">{activeToast.body}</p>
              {activeToast.linkUrl && (
                <Link
                  to={activeToast.linkUrl}
                  onClick={dismissToast}
                  className="mt-1 inline-block text-xs font-bold text-sky-300 underline"
                >
                  {t('nav.openToast')}
                </Link>
              )}
            </div>
            <button
              type="button"
              onClick={dismissToast}
              aria-label={t('nav.dismissToast', { defaultValue: 'Close notification' })}
              className="rounded-md p-0.5 text-slate-400 transition hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main
        className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col px-4"
        style={{
          paddingTop: isImmersiveRoute
            ? 'max(env(safe-area-inset-top, 0px), var(--tg-safe-top, 0px))'
            : '1.25rem',
          paddingBottom:
            'calc(max(env(safe-area-inset-bottom, 0px), var(--tg-safe-bottom, 0px)) + 1.5rem)',
        }}
      >
        {children}
      </main>
    </div>
  );
}
