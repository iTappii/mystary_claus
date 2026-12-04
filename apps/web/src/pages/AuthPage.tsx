import { FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { ExternalLink, Loader2, Mail, Send, Sparkles } from 'lucide-react';
import { PRESET_AVATARS } from '@mystery-claus/shared';
import { useAuth, AuthUser } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';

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
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string>(PRESET_AVATARS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Telegram Bot deep-link login state
  const [tgLoading, setTgLoading] = useState(false);
  const [tgBotUrl, setTgBotUrl] = useState<string | null>(null);
  const [tgToken, setTgToken] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (user) {
      navigate(redirectTo, { replace: true });
    }
  }, [user, navigate, redirectTo]);

  useEffect(() => {
    if (!tgToken) return;

    const poll = async () => {
      try {
        const res = await apiRequest<{
          status: 'PENDING' | 'EXPIRED' | 'CONFIRMED';
          token?: string;
          user?: AuthUser;
        }>(`/api/auth/telegram/poll/${tgToken}`);

        if (res.status === 'CONFIRMED' && res.token && res.user) {
          setSession(res.token, res.user);
          setTgToken(null);
          navigate(redirectTo, { replace: true });
        } else if (res.status === 'EXPIRED') {
          setTgToken(null);
          setTgBotUrl(null);
          setError(t('auth.telegramExpired'));
        }
      } catch {
        // Keep polling on transient errors
      }
    };

    pollTimerRef.current = window.setInterval(() => void poll(), 2000);
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, [tgToken, setSession, navigate, redirectTo, t]);

  const handleTelegramStart = async () => {
    setError(null);
    setTgLoading(true);
    try {
      const res = await apiRequest<{ token: string; botUrl: string }>('/api/auth/telegram/start', {
        method: 'POST',
      });
      setTgToken(res.token);
      setTgBotUrl(res.botUrl);
      window.open(res.botUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('auth.telegramStartFailed'));
    } finally {
      setTgLoading(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await loginWithEmail(email, password);
      } else {
        await registerWithEmail({
          email,
          password,
          displayName,
          avatarUrl,
          locale: (i18n.language as 'ru' | 'kk' | 'en') || 'ru',
        });
      }
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('auth.authFailed'));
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
            🎅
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
              onClick={handleTelegramStart}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/25 transition hover:bg-sky-400 disabled:opacity-60"
            >
              {tgLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{t('auth.telegramButton')}</span>
            </button>
          ) : (
            <div className="mt-3 space-y-2 rounded-xl border border-sky-400/25 bg-winter-950/60 p-3 text-center">
              <div className="flex items-center justify-center gap-2 text-xs font-medium text-sky-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{t('auth.telegramWaiting')}</span>
              </div>
              {tgBotUrl && (
                <a
                  href={tgBotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-festive-gold underline"
                >
                  <span>{t('auth.telegramOpenAgain')}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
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
        <div className="mb-4 grid grid-cols-2 rounded-xl border border-white/10 bg-winter-950/60 p-1 text-sm">
          <button
            type="button"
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
            type="button"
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
          <div className="mb-4 rounded-xl border border-festive-red/40 bg-festive-red/15 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {t('auth.displayName')}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t('auth.displayNamePlaceholder')}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  {t('auth.chooseAvatar')}
                </label>
                <div className="grid grid-cols-6 gap-2">
                  {PRESET_AVATARS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setAvatarUrl(emoji)}
                      className={`flex h-10 items-center justify-center rounded-xl border text-xl transition ${
                        avatarUrl === emoji
                          ? 'border-festive-gold bg-festive-gold/20 scale-105'
                          : 'border-white/10 bg-winter-950/50 hover:border-white/25'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              {t('auth.email')}
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="santa@example.com"
              className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              {t('auth.password')}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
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
