import { FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import {
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { PRESET_AVATARS } from '@mystery-claus/shared/constants';
import { useAuth, AuthUser } from '../context/AuthContext';
import { apiRequest, getLocalizedErrorMessage } from '../lib/api';
import { openTelegramLink, triggerHaptic } from '../lib/telegram';

export function AuthPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawRedirect = searchParams.get('redirect') || '/';
  const redirectTo =
    rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') ? rawRedirect : '/';

  const { user, setSession, loginWithEmail, registerWithEmail } = useAuth();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string>(PRESET_AVATARS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Telegram Bot deep-link login state
  const [tgLoading, setTgLoading] = useState(false);
  const [tgBotUrl, setTgBotUrl] = useState<string | null>(null);
  const [tgToken, setTgToken] = useState<string | null>(null);
  const [tgExpired, setTgExpired] = useState(false);
  const pollTimerRef = useRef<number | null>(null);
  const pollInFlightRef = useRef(false);

  const displayNameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const loginTabId = useId();
  const registerTabId = useId();
  const formPanelId = useId();

  useEffect(() => {
    if (user) {
      navigate(redirectTo, { replace: true });
    }
  }, [user, navigate, redirectTo]);

  const stopTelegramPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setTgToken(null);
    setTgBotUrl(null);
    setTgExpired(false);
  }, []);

  useEffect(() => {
    if (!tgToken) return;

    let active = true;

    const poll = async () => {
      if (!active || pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        const res = await apiRequest<{
          status: 'PENDING' | 'EXPIRED' | 'CONFIRMED';
          token?: string;
          user?: AuthUser;
        }>(`/api/auth/telegram/poll/${tgToken}`);

        if (!active) return;

        if (res.status === 'CONFIRMED' && res.token && res.user) {
          triggerHaptic('success');
          setSession(res.token, res.user);
          setTgToken(null);
          setTgBotUrl(null);
          setTgExpired(false);
          navigate(redirectTo, { replace: true });
        } else if (res.status === 'EXPIRED') {
          triggerHaptic('error');
          setTgToken(null);
          setTgBotUrl(null);
          setTgExpired(true);
          setError(t('auth.telegramExpired'));
        }
      } catch {
        // Keep polling on transient network errors
      } finally {
        pollInFlightRef.current = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    };

    pollTimerRef.current = window.setInterval(() => void poll(), 2000);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [tgToken, setSession, navigate, redirectTo, t]);

  const handleTelegramStart = async () => {
    setError(null);
    setTgExpired(false);
    setTgLoading(true);
    try {
      const res = await apiRequest<{ token: string; botUrl: string }>('/api/auth/telegram/start', {
        method: 'POST',
      });
      setTgToken(res.token);
      setTgBotUrl(res.botUrl);
      triggerHaptic('light');
      openTelegramLink(res.botUrl);
    } catch (err) {
      triggerHaptic('error');
      setError(getLocalizedErrorMessage(err, t, 'auth.telegramStartFailed'));
    } finally {
      setTgLoading(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    const trimmedName = displayName.trim();

    if (!trimmedEmail || !password.trim() || password.length < 6) {
      triggerHaptic('error');
      setError(t('errors.VALIDATION_ERROR'));
      return;
    }

    if (mode === 'register' && trimmedName.length < 2) {
      triggerHaptic('error');
      setError(t('errors.VALIDATION_ERROR'));
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await loginWithEmail(trimmedEmail, password);
      } else {
        await registerWithEmail({
          email: trimmedEmail,
          password,
          displayName: trimmedName,
          avatarUrl,
          locale: (i18n.language as 'ru' | 'kk' | 'en') || 'ru',
        });
      }
      triggerHaptic('success');
      navigate(redirectTo, { replace: true });
    } catch (err) {
      triggerHaptic('error');
      setError(getLocalizedErrorMessage(err, t, 'auth.authFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-4">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-3xl p-6 sm:p-8 shadow-2xl"
      >
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-festive-red to-rose-700 text-3xl shadow-lg shadow-festive-red/30">
            <span aria-hidden="true">🎅</span>
          </div>
          <h1 className="text-2xl font-extrabold text-white">{t('auth.title')}</h1>
          <p className="mt-1 text-sm text-slate-300">{t('auth.subtitle')}</p>
        </div>

        {/* Recommended Telegram Login */}
        <div className="mt-6 rounded-2xl border border-sky-400/35 bg-gradient-to-br from-sky-500/15 to-winter-800/80 p-4">
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-festive-gold/15 px-2.5 py-0.5 text-[11px] font-semibold text-festive-gold">
            <Sparkles className="h-3 w-3" />
            <span>{t('auth.recommendedBadge')}</span>
          </div>
          <h2 className="text-base font-bold text-white">{t('auth.telegramTitle')}</h2>
          <p className="mt-1 text-xs text-slate-300">{t('auth.telegramDesc')}</p>

          {!tgToken ? (
            <button
              type="button"
              disabled={tgLoading}
              onClick={() => void handleTelegramStart()}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/25 transition hover:bg-sky-400 disabled:opacity-60"
            >
              {tgLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : tgExpired ? (
                <RefreshCw className="h-4 w-4" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{tgExpired ? t('auth.retryTelegram') : t('auth.telegramButton')}</span>
            </button>
          ) : (
            <div className="mt-3 space-y-2.5 rounded-xl border border-sky-400/25 bg-winter-950/60 p-3 text-center">
              <div className="flex items-center justify-center gap-2 text-xs font-medium text-sky-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{t('auth.telegramWaiting')}</span>
              </div>
              {tgBotUrl && (
                <button
                  type="button"
                  onClick={() => openTelegramLink(tgBotUrl)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-festive-gold underline transition hover:brightness-110"
                >
                  <span>{t('auth.telegramOpenAgain')}</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={tgLoading}
                  onClick={() => void handleTelegramStart()}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${tgLoading ? 'animate-spin' : ''}`} />
                  <span>{t('auth.retryTelegram')}</span>
                </button>
                <button
                  type="button"
                  onClick={stopTelegramPolling}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-winter-800/80 px-3 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:text-white"
                >
                  <X className="h-3 w-3" />
                  <span>{t('auth.cancelPolling')}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Divider */}
        <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
          <div className="h-px flex-1 bg-white/10" />
          <span>{t('auth.orEmail')}</span>
          <div className="h-px flex-1 bg-white/10" />
        </div>

        {/* Email Login / Register Tabs */}
        <div
          role="tablist"
          aria-label={t('auth.title')}
          className="mb-4 grid grid-cols-2 rounded-xl border border-white/10 bg-winter-950/60 p-1 text-sm"
        >
          <button
            id={loginTabId}
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            aria-controls={formPanelId}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-lg py-2 font-semibold transition ${
              mode === 'login' ? 'bg-festive-gold text-winter-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            {t('auth.loginTab')}
          </button>
          <button
            id={registerTabId}
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            aria-controls={formPanelId}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`rounded-lg py-2 font-semibold transition ${
              mode === 'register'
                ? 'bg-festive-gold text-winter-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            {t('auth.registerTab')}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-festive-red/40 bg-festive-red/15 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <form
          id={formPanelId}
          role="tabpanel"
          aria-labelledby={mode === 'login' ? loginTabId : registerTabId}
          onSubmit={handleEmailSubmit}
          className="space-y-3.5"
        >
          {mode === 'register' && (
            <>
              <div>
                <label
                  htmlFor={displayNameId}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  {t('auth.displayName')}
                </label>
                <input
                  id={displayNameId}
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t('auth.displayNamePlaceholder')}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                />
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-slate-300">
                  {t('auth.chooseAvatar')}
                </span>
                <div
                  role="group"
                  aria-label={t('auth.chooseAvatar')}
                  className="grid grid-cols-6 gap-2"
                >
                  {PRESET_AVATARS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      aria-label={`${t('auth.chooseAvatar')}: ${emoji}`}
                      aria-pressed={avatarUrl === emoji}
                      onClick={() => {
                        setAvatarUrl(emoji);
                        triggerHaptic('selection');
                      }}
                      className={`flex h-10 items-center justify-center rounded-xl border text-xl transition ${
                        avatarUrl === emoji
                          ? 'border-festive-gold bg-festive-gold/20 scale-105'
                          : 'border-white/10 bg-winter-950/50 hover:border-white/25'
                      }`}
                    >
                      <span aria-hidden="true">{emoji}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div>
            <label htmlFor={emailId} className="mb-1 block text-xs font-medium text-slate-300">
              {t('auth.email')}
            </label>
            <input
              id={emailId}
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="santa@example.com"
              className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor={passwordId} className="mb-1 block text-xs font-medium text-slate-300">
              {t('auth.password')}
            </label>
            <div className="relative">
              <input
                id={passwordId}
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 pr-11 text-sm text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                aria-pressed={showPassword}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-festive-red to-rose-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-festive-red/25 transition hover:brightness-110 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            <span>{mode === 'login' ? t('auth.loginSubmit') : t('auth.registerSubmit')}</span>
          </button>
        </form>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-400">
          {t('auth.emailNotifyHint')}
        </p>
      </motion.div>
    </div>
  );
}
