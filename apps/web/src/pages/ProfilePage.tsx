import { FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogOut,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { PRESET_AVATARS } from '@mystery-claus/shared';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';
import { Avatar } from '../components/Avatar';

export function ProfilePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, updateProfile, refreshUser, logout, deleteAccount } = useAuth();

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '🎅');
  const [locale, setLocaleState] = useState<'ru' | 'kk' | 'en'>(user?.locale || 'ru');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setAvatarUrl(user.avatarUrl || '🎅');
      setLocaleState(user.locale);
    }
  }, [user]);

  // Poll /api/me while waiting for Telegram link confirmation
  useEffect(() => {
    if (!linkUrl || user?.telegramLinked) return;
    const timer = window.setInterval(() => {
      void refreshUser();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [linkUrl, user?.telegramLinked, refreshUser]);

  if (!user) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);
    setSaving(true);
    try {
      await updateProfile({
        displayName,
        avatarUrl: avatarUrl.trim() || '🎅',
        locale,
      });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleConnectTelegram = async () => {
    setError(null);
    setLinking(true);
    try {
      const res = await apiRequest<{ botUrl: string }>('/api/auth/telegram/link', {
        method: 'POST',
      });
      setLinkUrl(res.botUrl);
      window.open(res.botUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start Telegram link');
    } finally {
      setLinking(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/auth', { replace: true });
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await deleteAccount();
      navigate('/auth', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete account');
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="glass-card rounded-3xl p-6 sm:p-8">
        <div className="flex items-center gap-4">
          <Avatar avatarUrl={avatarUrl} name={displayName} size="xl" />
          <div>
            <h1 className="text-2xl font-extrabold text-white">{t('profile.title')}</h1>
            <p className="text-sm text-slate-400">
              {user.email || (user.telegramUsername ? `@${user.telegramUsername}` : 'Telegram')}
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-festive-red/40 bg-festive-red/15 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {savedNotice && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4" />
            <span>{t('profile.saved')}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="mt-6 space-y-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              {t('profile.displayName')}
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium text-slate-300">
              {t('profile.avatar')}
            </label>
            <div className="grid grid-cols-6 gap-2 sm:grid-cols-12">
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

            <input
              type="url"
              value={avatarUrl.startsWith('http') ? avatarUrl : ''}
              onChange={(e) => setAvatarUrl(e.target.value || '🎅')}
              placeholder={t('profile.customAvatarUrl')}
              className="mt-2.5 w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              {t('profile.language')}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { code: 'ru', label: 'Русский' },
                { code: 'kk', label: 'Қазақша' },
                { code: 'en', label: 'English' },
              ] as const).map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setLocaleState(item.code)}
                  className={`rounded-xl border py-2 text-xs font-semibold transition ${
                    locale === item.code
                      ? 'border-festive-gold bg-festive-gold/20 text-festive-gold'
                      : 'border-white/10 bg-winter-950/50 text-slate-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-festive-gold px-4 py-3 text-sm font-bold text-winter-950 transition hover:brightness-105 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>{t('profile.save')}</span>
          </button>
        </form>
      </div>

      {/* Telegram Notification Link Card */}
      <div className="glass-card rounded-3xl p-6">
        <h2 className="text-base font-bold text-white">{t('profile.telegramSection')}</h2>
        {user.telegramLinked ? (
          <div className="mt-3 flex items-start gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <p className="text-sm font-semibold text-emerald-200">
                {t('profile.telegramConnected')}
                {user.telegramUsername ? ` (@${user.telegramUsername})` : ''}
              </p>
              <p className="mt-1 text-xs text-slate-300">{t('profile.telegramConnectedDesc')}</p>
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-2xl border border-sky-400/30 bg-sky-500/10 p-4">
            <p className="text-sm font-semibold text-sky-200">
              {t('profile.telegramNotConnected')}
            </p>
            <p className="mt-1 text-xs text-slate-300">{t('profile.telegramNotConnectedDesc')}</p>

            {!linkUrl ? (
              <button
                type="button"
                disabled={linking}
                onClick={handleConnectTelegram}
                className="mt-3 inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:opacity-60"
              >
                {linking ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>{t('profile.connectTelegram')}</span>
              </button>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-sky-300">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t('profile.linkingWaiting')}
                </span>
                <a
                  href={linkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-festive-gold underline"
                >
                  <span>Telegram</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Logout & Danger Zone */}
      <div className="glass-card rounded-3xl p-6 space-y-4">
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-winter-800/80 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:bg-winter-700"
        >
          <LogOut className="h-4 w-4" />
          <span>{t('profile.logout')}</span>
        </button>

        <div className="rounded-2xl border border-festive-red/30 bg-festive-red/10 p-4">
          <h3 className="text-sm font-bold text-rose-200">{t('profile.dangerZone')}</h3>
          <p className="mt-1 text-xs text-slate-300">{t('profile.deleteDesc')}</p>
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-festive-red px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('profile.deleteButton')}</span>
          </button>
        </div>
      </div>

      {/* Confirm Delete Modal */}
      {confirmDeleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="glass-card w-full max-w-sm rounded-3xl p-6">
            <h3 className="text-lg font-bold text-white">{t('profile.deleteConfirmTitle')}</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {t('profile.deleteConfirmBody')}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteOpen(false)}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5"
              >
                {t('profile.cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteAccount}
                className="inline-flex items-center gap-1.5 rounded-xl bg-festive-red px-4 py-2 text-xs font-bold text-white hover:bg-rose-600 disabled:opacity-60"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{t('profile.confirmDelete')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
