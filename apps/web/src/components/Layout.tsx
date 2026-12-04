import { ReactNode, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, Gift, LogIn, Snowflake, User, X } from 'lucide-react';
import { Snowfall } from './Snowfall';
import { Avatar } from './Avatar';
import { setLocale } from '../lib/i18n';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const { user } = useAuth();
  const { unreadCount, activeToast, dismissToast } = useNotifications();
  const [snowEnabled, setSnowEnabled] = useState(true);

  const currentLang = (i18n.language || 'ru') as 'ru' | 'kk' | 'en';

  return (
    <div className="festive-gradient-bg relative min-h-dvh flex flex-col">
      <Snowfall enabled={snowEnabled} />

      <header className="sticky top-0 z-30 border-b border-festive-gold/15 bg-winter-900/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-festive-red to-rose-700 text-lg shadow-lg shadow-festive-red/25">
              🎅
            </span>
            <div>
              <span className="block text-base font-bold tracking-tight text-white">
                {t('app.name')}
              </span>
              <span className="hidden sm:block text-[11px] text-festive-gold/80">
                Secret Santa
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-white/10 bg-winter-800/80 p-0.5 text-xs">
              {(['ru', 'kk', 'en'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLocale(lang)}
                  className={`rounded-md px-2 py-1 font-medium uppercase transition ${
                    currentLang === lang
                      ? 'bg-festive-gold text-winter-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSnowEnabled((prev) => !prev)}
              title={t('nav.snow')}
              className={`rounded-lg border p-2 transition ${
                snowEnabled
                  ? 'border-festive-gold/40 bg-festive-gold/10 text-festive-gold'
                  : 'border-white/10 bg-winter-800/70 text-slate-400 hover:text-white'
              }`}
            >
              <Snowflake className="h-4 w-4" />
            </button>

            {user ? (
              <>
                <Link
                  to="/notifications"
                  title={t('nav.notifications')}
                  className="relative rounded-lg border border-white/10 bg-winter-800/70 p-2 text-slate-200 transition hover:border-festive-gold/40 hover:text-festive-gold"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[10px] font-bold text-white">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </Link>

                <Link
                  to="/profile"
                  title={t('nav.profile')}
                  className="flex items-center gap-2 rounded-xl border border-white/10 bg-winter-800/70 p-1 pr-2.5 transition hover:border-festive-gold/40"
                >
                  <Avatar avatarUrl={user.avatarUrl} name={user.displayName} size="sm" />
                  <span className="hidden sm:inline max-w-[110px] truncate text-xs font-semibold text-white">
                    {user.displayName}
                  </span>
                </Link>
              </>
            ) : (
              <Link
                to="/auth"
                className="inline-flex items-center gap-1.5 rounded-xl bg-festive-gold px-3 py-1.5 text-xs font-bold text-winter-950"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{t('nav.login')}</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Live Socket.IO In-App Notification Toast */}
      {activeToast && (
        <div className="fixed right-4 top-16 z-50 w-80 max-w-[calc(100vw-2rem)]">
          <div className="glass-card flex items-start gap-3 rounded-2xl border-festive-gold/45 p-4 shadow-2xl">
            <span className="text-xl">🔔</span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-festive-gold">{activeToast.title}</p>
              <p className="mt-0.5 text-xs text-slate-200 line-clamp-2">{activeToast.body}</p>
              {activeToast.linkUrl && (
                <Link
                  to={activeToast.linkUrl}
                  onClick={dismissToast}
                  className="mt-1.5 inline-block text-xs font-bold text-sky-300 underline"
                >
                  {t('nav.openToast')}
                </Link>
              )}
            </div>
            <button
              type="button"
              onClick={dismissToast}
              className="text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="relative z-10 mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-24 sm:pb-10">
        {children}
      </main>

      {user && (
        <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-festive-gold/15 bg-winter-900/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden">
          <div className="grid grid-cols-3 py-2 text-xs">
            <Link
              to="/"
              className={`flex flex-col items-center gap-1 py-1 ${
                location.pathname === '/' ? 'text-festive-gold' : 'text-slate-400'
              }`}
            >
              <Gift className="h-5 w-5" />
              <span>{t('nav.groups')}</span>
            </Link>
            <Link
              to="/notifications"
              className={`relative flex flex-col items-center gap-1 py-1 ${
                location.pathname === '/notifications' ? 'text-festive-gold' : 'text-slate-400'
              }`}
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute right-8 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[10px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
              <span>{t('nav.notifications')}</span>
            </Link>
            <Link
              to="/profile"
              className={`flex flex-col items-center gap-1 py-1 ${
                location.pathname === '/profile' ? 'text-festive-gold' : 'text-slate-400'
              }`}
            >
              <User className="h-5 w-5" />
              <span>{t('nav.profile')}</span>
            </Link>
          </div>
        </nav>
      )}
    </div>
  );
}
