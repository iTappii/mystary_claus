import { ReactNode, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, Gift, LogIn, Snowflake, User, X } from 'lucide-react';
import { Snowfall } from './Snowfall';
import { Avatar } from './Avatar';
import { setLocale, type SupportedLocale } from '../lib/i18n';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';

interface LayoutProps {
  children: ReactNode;
}

const SNOW_STORAGE_KEY = 'mc_snow';

function getInitialSnowPreference(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(SNOW_STORAGE_KEY);
    if (saved === '0' || saved === 'false') return false;
    if (saved === '1' || saved === 'true') return true;
  } catch {
    // Ignore storage read errors
  }

  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
  } catch {
    // Ignore matchMedia errors
  }

  return true;
}

export function Layout({ children }: LayoutProps) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const { user, updateProfile } = useAuth();
  const { unreadCount, activeToast, dismissToast } = useNotifications();
  const [snowEnabled, setSnowEnabled] = useState<boolean>(getInitialSnowPreference);

  const currentLang = (i18n.language || 'ru') as SupportedLocale;
  const formattedUnread = unreadCount > 9 ? '9+' : String(unreadCount);

  const handleLanguageSwitch = (lang: SupportedLocale) => {
    setLocale(lang);
    if (user && user.locale !== lang) {
      void updateProfile({ locale: lang }).catch(() => {
        // Non-blocking sync: local selection remains active
      });
    }
  };

  const handleToggleSnow = () => {
    setSnowEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SNOW_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  };

  return (
    <div className="festive-gradient-bg relative min-h-dvh flex flex-col">
      <Snowfall enabled={snowEnabled} />

      <header
        className="sticky top-0 z-30 border-b border-festive-gold/15 bg-winter-900/80 pt-[env(safe-area-inset-top,0px)] backdrop-blur-md"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), var(--tg-safe-top, 0px))',
        }}
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4 sm:py-3">
          <Link to="/" className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-festive-red to-rose-700 text-base shadow-lg shadow-festive-red/25 sm:h-9 sm:w-9 sm:text-lg">
              🎅
            </span>
            <div className="min-w-0">
              <span className="block truncate text-sm font-bold tracking-tight text-white sm:text-base">
                {t('app.name')}
              </span>
              <span className="hidden max-w-[130px] truncate text-[11px] text-festive-gold/80 min-[380px]:block sm:max-w-[200px]">
                {t('app.tagline', { defaultValue: 'Secret Santa' })}
              </span>
            </div>
          </Link>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div
              role="group"
              aria-label={t('profile.language', { defaultValue: 'Language' })}
              className="flex rounded-lg border border-white/10 bg-winter-800/80 p-0.5 text-[11px] sm:text-xs"
            >
              {(['ru', 'kk', 'en'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => handleLanguageSwitch(lang)}
                  aria-pressed={currentLang === lang}
                  className={`rounded-md px-1.5 py-1 font-medium uppercase transition sm:px-2 ${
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
              onClick={handleToggleSnow}
              title={t('nav.snow')}
              aria-label={t('nav.snow')}
              aria-pressed={snowEnabled}
              className={`rounded-lg border p-1.5 transition sm:p-2 ${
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
                  aria-label={t('nav.notifications')}
                  className="relative rounded-lg border border-white/10 bg-winter-800/70 p-1.5 text-slate-200 transition hover:border-festive-gold/40 hover:text-festive-gold sm:p-2"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[10px] font-bold text-white">
                      {formattedUnread}
                    </span>
                  )}
                </Link>

                <Link
                  to="/profile"
                  title={t('nav.profile')}
                  aria-label={t('nav.profile')}
                  className="flex items-center gap-2 rounded-xl border border-white/10 bg-winter-800/70 p-0.5 transition hover:border-festive-gold/40 sm:p-1 sm:pr-2.5"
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
                className="inline-flex items-center gap-1.5 rounded-xl bg-festive-gold px-2.5 py-1.5 text-xs font-bold text-winter-950 sm:px-3"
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
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 top-16 z-50 w-80 max-w-[calc(100vw-2rem)]"
        >
          <div className="glass-card flex items-start gap-3 rounded-2xl border-festive-gold/45 p-4 shadow-2xl">
            <span aria-hidden="true" className="text-xl">
              🔔
            </span>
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
              aria-label={t('nav.dismissToast', { defaultValue: 'Close notification' })}
              className="rounded-md p-0.5 text-slate-400 transition hover:text-white"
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
        <nav
          aria-label={t('nav.mobileMenu', { defaultValue: 'Main navigation' })}
          className="fixed bottom-0 inset-x-0 z-30 border-t border-festive-gold/15 bg-winter-900/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden"
        >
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
              className={`flex flex-col items-center gap-1 py-1 ${
                location.pathname === '/notifications' ? 'text-festive-gold' : 'text-slate-400'
              }`}
            >
              <span className="relative inline-flex">
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[10px] font-bold text-white">
                    {formattedUnread}
                  </span>
                )}
              </span>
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
