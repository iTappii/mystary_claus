import { ChangeEvent, FormEvent, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogOut,
  RefreshCw,
  Save,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { isSafeAvatarUrl, PRESET_AVATARS } from '@mystery-claus/shared/constants';
import { AuthUser, useAuth } from '../context/AuthContext';
import { apiRequest, apiUpload, getLocalizedErrorMessage } from '../lib/api';
import { openTelegramLink, triggerHaptic } from '../lib/telegram';
import { Avatar } from '../components/Avatar';
import { ConfirmModal } from '../components/ConfirmModal';

const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_AVATAR_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const LINK_POLL_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

function isUrlAvatar(val: string | null | undefined): val is string {
  if (!val) return false;
  return val.startsWith('http://') || val.startsWith('https://') || val.startsWith('/uploads/');
}

export function ProfilePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, updateProfile, refreshUser, logout, deleteAccount } = useAuth();

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '🎅');
  const [customUrl, setCustomUrl] = useState(() =>
    isUrlAvatar(user?.avatarUrl) ? user.avatarUrl : '',
  );
  const [locale, setLocaleState] = useState<'ru' | 'kk' | 'en'>(user?.locale || 'ru');
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [linkTimedOut, setLinkTimedOut] = useState(false);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const wasLinkedRef = useRef<boolean>(Boolean(user?.telegramLinked));

  const displayNameId = useId();
  const customAvatarInputId = useId();

  const showNotice = (message: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice(message);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setAvatarUrl(user.avatarUrl || '🎅');
      setCustomUrl(isUrlAvatar(user.avatarUrl) ? user.avatarUrl : '');
      setLocaleState(user.locale);

      if (user.telegramLinked && !wasLinkedRef.current) {
        triggerHaptic('success');
        setLinkUrl(null);
        setLinkTimedOut(false);
      }
      wasLinkedRef.current = user.telegramLinked;
    }
  }, [user]);

  // Poll /api/me while waiting for Telegram link confirmation (with 5-min timeout & visibilitychange refresh)
  useEffect(() => {
    if (!linkUrl || user?.telegramLinked || linkTimedOut) return;

    const intervalId = window.setInterval(() => {
      void refreshUser();
    }, 2500);

    const timeoutId = window.setTimeout(() => {
      window.clearInterval(intervalId);
      setLinkTimedOut(true);
    }, LINK_POLL_TIMEOUT_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshUser();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [linkUrl, user?.telegramLinked, linkTimedOut, refreshUser]);

  if (!user) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedName = displayName.trim();
    if (trimmedName.length < 2) {
      triggerHaptic('error');
      setError(t('errors.VALIDATION_ERROR'));
      return;
    }

    const trimmedCustom = customUrl.trim();
    const finalAvatar = trimmedCustom || avatarUrl.trim() || '🎅';

    if (trimmedCustom && !isSafeAvatarUrl(trimmedCustom)) {
      triggerHaptic('error');
      setError(t('errors.VALIDATION_ERROR'));
      return;
    }

    setSaving(true);
    try {
      await updateProfile({
        displayName: trimmedName,
        avatarUrl: finalAvatar,
        locale,
      });
      triggerHaptic('success');
      showNotice(t('profile.saved'));
    } catch (err) {
      triggerHaptic('error');
      setError(getLocalizedErrorMessage(err, t, 'profile.updateFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setNotice(null);

    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      triggerHaptic('error');
      setError(t('errors.INVALID_FILE_TYPE'));
      e.target.value = '';
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      triggerHaptic('error');
      setError(t('errors.FILE_TOO_LARGE'));
      e.target.value = '';
      return;
    }

    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const res = await apiUpload<{ user?: AuthUser; avatarUrl?: string }>(
        '/api/me/avatar',
        formData,
      );
      const uploadedUrl = res?.user?.avatarUrl || res?.avatarUrl;
      if (uploadedUrl) {
        setAvatarUrl(uploadedUrl);
        if (isUrlAvatar(uploadedUrl)) {
          setCustomUrl(uploadedUrl);
        }
      }
      await refreshUser();
      triggerHaptic('success');
      showNotice(t('profile.avatarUploaded'));
    } catch (err) {
      triggerHaptic('error');
      setError(getLocalizedErrorMessage(err, t, 'profile.updateFailed'));
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleConnectTelegram = async () => {
    setError(null);
    setLinkTimedOut(false);
    setLinking(true);
    try {
      const res = await apiRequest<{ botUrl: string }>('/api/auth/telegram/link', {
        method: 'POST',
      });
      setLinkUrl(res.botUrl);
      triggerHaptic('light');
      openTelegramLink(res.botUrl);
    } catch (err) {
      triggerHaptic('error');
      setError(getLocalizedErrorMessage(err, t, 'profile.telegramLinkFailed'));
    } finally {
      setLinking(false);
    }
  };

  const handleCancelLink = () => {
    setLinkUrl(null);
    setLinkTimedOut(false);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/auth', { replace: true });
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await deleteAccount();
      triggerHaptic('success');
      navigate('/auth', { replace: true });
    } catch (err) {
      triggerHaptic('error');
      setError(getLocalizedErrorMessage(err, t, 'profile.deleteFailed'));
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  };

  const previewAvatar = isUrlAvatar(customUrl.trim()) ? customUrl.trim() : avatarUrl;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="glass-card rounded-3xl p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Avatar avatarUrl={previewAvatar} name={displayName} size="xl" />
            <div>
              <h1 className="text-2xl font-extrabold text-white">{t('profile.title')}</h1>
              <p className="text-sm text-slate-400">
                {user.email || (user.telegramUsername ? `@${user.telegramUsername}` : 'Telegram')}
              </p>
            </div>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(e) => void handleAvatarFileChange(e)}
              className="hidden"
              aria-label={t('profile.uploadAvatar')}
            />
            <button
              type="button"
              disabled={uploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-festive-gold/35 bg-festive-gold/10 px-3.5 py-2 text-xs font-semibold text-festive-gold transition hover:bg-festive-gold/20 disabled:opacity-60"
            >
              {uploadingAvatar ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
              <span>
                {uploadingAvatar ? t('profile.uploadingAvatar') : t('profile.uploadAvatar')}
              </span>
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-festive-red/40 bg-festive-red/15 px-4 py-2.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2.5 text-xs text-emerald-200"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="mt-6 space-y-5">
          <div>
            <label
              htmlFor={displayNameId}
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              {t('profile.displayName')}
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
              className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-2 block text-xs font-medium text-slate-300">
              {t('profile.avatar')}
            </span>
            <div
              role="group"
              aria-label={t('profile.avatar')}
              className="grid grid-cols-6 gap-2 sm:grid-cols-12"
            >
              {PRESET_AVATARS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`${t('profile.avatar')}: ${emoji}`}
                  aria-pressed={!customUrl.trim() && avatarUrl === emoji}
                  onClick={() => {
                    setAvatarUrl(emoji);
                    setCustomUrl('');
                    triggerHaptic('selection');
                  }}
                  className={`flex h-10 items-center justify-center rounded-xl border text-xl transition ${
                    !customUrl.trim() && avatarUrl === emoji
                      ? 'border-festive-gold bg-festive-gold/20 scale-105'
                      : 'border-white/10 bg-winter-950/50 hover:border-white/25'
                  }`}
                >
                  <span aria-hidden="true">{emoji}</span>
                </button>
              ))}
            </div>

            <label
              htmlFor={customAvatarInputId}
              className="mt-3 mb-1 block text-[11px] font-medium text-slate-400"
            >
              {t('profile.customAvatarUrl')}
            </label>
            <input
              id={customAvatarInputId}
              type="text"
              inputMode="url"
              value={customUrl}
              onChange={(e) => {
                const nextVal = e.target.value;
                setCustomUrl(nextVal);
                if (isUrlAvatar(nextVal.trim())) {
                  setAvatarUrl(nextVal.trim());
                }
              }}
              placeholder={t('profile.customAvatarPlaceholder')}
              className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-300">
              {t('profile.language')}
            </span>
            <div
              role="group"
              aria-label={t('profile.language')}
              className="grid grid-cols-3 gap-2"
            >
              {(
                [
                  { code: 'ru', label: 'Русский' },
                  { code: 'kk', label: 'Қазақша' },
                  { code: 'en', label: 'English' },
                ] as const
              ).map((item) => (
                <button
                  key={item.code}
                  type="button"
                  aria-pressed={locale === item.code}
                  onClick={() => {
                    setLocaleState(item.code);
                    triggerHaptic('selection');
                  }}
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
                onClick={() => void handleConnectTelegram()}
                className="mt-3 inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:opacity-60"
              >
                {linking ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>{t('profile.connectTelegram')}</span>
              </button>
            ) : linkTimedOut ? (
              <div className="mt-3 space-y-2.5 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3">
                <p className="text-xs text-amber-200">{t('profile.linkTimeout')}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={linking}
                    onClick={() => void handleConnectTelegram()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${linking ? 'animate-spin' : ''}`} />
                    <span>{t('profile.retryLink')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelLink}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-winter-800/80 px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{t('auth.cancelPolling')}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5 rounded-xl border border-sky-400/25 bg-winter-950/60 p-3">
                <div className="flex flex-wrap items-center gap-3 text-xs text-sky-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t('profile.linkingWaiting')}
                  </span>
                  <button
                    type="button"
                    onClick={() => openTelegramLink(linkUrl)}
                    className="inline-flex items-center gap-1 font-semibold text-festive-gold underline transition hover:brightness-110"
                  >
                    <span>Telegram</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={handleCancelLink}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-winter-800/80 px-3 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:text-white"
                  >
                    <X className="h-3 w-3" />
                    <span>{t('auth.cancelPolling')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Logout & Danger Zone */}
      <div className="glass-card rounded-3xl p-6 space-y-4">
        <button
          type="button"
          onClick={() => void handleLogout()}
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
      <ConfirmModal
        open={confirmDeleteOpen}
        variant="danger"
        title={t('profile.deleteConfirmTitle')}
        description={t('profile.deleteConfirmBody')}
        confirmLabel={t('profile.confirmDelete')}
        cancelLabel={t('profile.cancel')}
        loading={deleting}
        onConfirm={handleDeleteAccount}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </div>
  );
}
