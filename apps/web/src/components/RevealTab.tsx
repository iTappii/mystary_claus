import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Camera, Heart, Loader2, Sparkles, X } from 'lucide-react';
import { apiRequest, getLocalizedErrorMessage, resolveAssetUrl } from '../lib/api';
import { triggerHaptic } from '../lib/telegram';
import { Avatar } from './Avatar';
import { ConfirmModal } from './ConfirmModal';
import { GroupSkeleton } from './Skeleton';

interface RevealPair {
  id: string;
  giver: { displayName: string; avatarUrl: string | null; isMe: boolean };
  receiver: { displayName: string; avatarUrl: string | null; isMe: boolean };
  thankYouText: string | null;
  thankYouPhotoUrl: string | null;
}

interface RevealTabProps {
  groupId: string;
  status: 'OPEN' | 'DRAWN' | 'REVEALED';
  isOrganizer: boolean;
  progress?: {
    total: number;
    bought?: number;
    received: number;
  };
  onRevealed: () => Promise<void>;
}

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

interface ConfettiSpec {
  id: number;
  x: number;
  y: number;
  rotate: number;
  color: string;
  size: number;
  delay: number;
}

const CONFETTI_COLORS = ['#F5C451', '#E63946', '#2A9D8F', '#38BDF8', '#FDE68A', '#F472B6'];

const CONFETTI_PARTICLES: ConfettiSpec[] = Array.from({ length: 24 }, (_, idx) => {
  const angle = (idx / 24) * Math.PI * 2;
  const radius = 85 + (idx % 4) * 32;
  return {
    id: idx,
    x: Math.round(Math.cos(angle) * radius),
    y: Math.round(Math.sin(angle) * radius - 30),
    rotate: (idx % 2 === 0 ? 1 : -1) * (140 + (idx % 5) * 45),
    color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
    size: 6 + (idx % 3) * 3,
    delay: (idx % 5) * 0.03,
  };
});

function formatLocalizedQuote(text: string, lang: string): string {
  if (lang.toLowerCase().startsWith('en')) {
    return `“${text}”`;
  }
  return `«${text}»`;
}

export function RevealTab({ groupId, status, isOrganizer, progress, onRevealed }: RevealTabProps) {
  const { t, i18n } = useTranslation();
  const prefersReducedMotion = useReducedMotion();

  const [mySanta, setMySanta] = useState<{ displayName: string; avatarUrl: string | null } | null>(
    null,
  );
  const [pairs, setPairs] = useState<RevealPair[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirmRevealOpen, setConfirmRevealOpen] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [thankYouText, setThankYouText] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [previewBroken, setPreviewBroken] = useState(false);
  const [brokenPairPhotos, setBrokenPairPhotos] = useState<Record<string, boolean>>({});
  const [submittingThankYou, setSubmittingThankYou] = useState(false);
  const [thankYouSaved, setThankYouSaved] = useState(false);

  const objectUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const confettiTimerRef = useRef<number | null>(null);

  const revokeObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeObjectUrl();
      if (confettiTimerRef.current !== null) {
        window.clearTimeout(confettiTimerRef.current);
      }
    };
  }, [revokeObjectUrl]);

  const loadReveal = useCallback(async () => {
    if (status !== 'REVEALED') return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        mySanta: { displayName: string; avatarUrl: string | null } | null;
        myThankYou: { thankYouText: string | null; thankYouPhotoUrl: string | null } | null;
        pairs: RevealPair[];
      }>(`/api/groups/${groupId}/reveal`);
      setMySanta(res.mySanta);
      setPairs(res.pairs);
      if (res.myThankYou?.thankYouText) setThankYouText(res.myThankYou.thankYouText);
      revokeObjectUrl();
      setPhotoFile(null);
      setPhotoRemoved(false);
      setPreviewBroken(false);
      setPhotoPreview(resolveAssetUrl(res.myThankYou?.thankYouPhotoUrl));
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'reveal.loadError'));
    } finally {
      setLoading(false);
    }
  }, [groupId, status, t, revokeObjectUrl]);

  useEffect(() => {
    void loadReveal();
  }, [loadReveal]);

  const handleStartReveal = async () => {
    setTriggering(true);
    setError(null);
    try {
      await apiRequest(`/api/groups/${groupId}/reveal`, { method: 'POST' });
      triggerHaptic('success');
      setConfirmRevealOpen(false);
      await onRevealed();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'reveal.triggerError'));
      setConfirmRevealOpen(false);
    } finally {
      setTriggering(false);
    }
  };

  const handleFlipCard = () => {
    if (!flipped) {
      setFlipped(true);
      triggerHaptic('success');
      if (!prefersReducedMotion) {
        setShowConfetti(true);
        if (confettiTimerRef.current !== null) {
          window.clearTimeout(confettiTimerRef.current);
        }
        confettiTimerRef.current = window.setTimeout(() => {
          setShowConfetti(false);
          confettiTimerRef.current = null;
        }, 1800);
      }
    }
  };

  const handlePhotoChange = (file: File | null) => {
    setError(null);
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setError(
        t('reveal.invalidImageType', {
          defaultValue: 'Поддерживаются только изображения JPG, PNG, WebP или GIF.',
        }),
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > MAX_PHOTO_BYTES) {
      setError(
        t('reveal.fileTooLarge', {
          defaultValue: 'Файл слишком большой. Максимальный размер — 5 МБ.',
        }),
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    revokeObjectUrl();
    const nextUrl = URL.createObjectURL(file);
    objectUrlRef.current = nextUrl;
    setPhotoFile(file);
    setPhotoPreview(nextUrl);
    setPhotoRemoved(false);
    setPreviewBroken(false);
  };

  const handleRemovePhoto = () => {
    revokeObjectUrl();
    setPhotoFile(null);
    setPhotoPreview(null);
    setPhotoRemoved(true);
    setPreviewBroken(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleThankYouSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!thankYouText.trim()) return;
    setSubmittingThankYou(true);
    setThankYouSaved(false);
    setError(null);

    try {
      if (photoFile) {
        const form = new FormData();
        form.append('thankYouText', thankYouText.trim());
        form.append('photo', photoFile);
        await apiRequest(`/api/groups/${groupId}/my-incoming/thank-you`, {
          method: 'POST',
          body: form,
        });
      } else {
        await apiRequest(`/api/groups/${groupId}/my-incoming/thank-you`, {
          method: 'POST',
          body: JSON.stringify({
            thankYouText: thankYouText.trim(),
            ...(photoRemoved ? { thankYouPhotoUrl: null } : {}),
          }),
        });
      }
      setThankYouSaved(true);
      triggerHaptic('success');
      await loadReveal();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'reveal.thankYouError'));
    } finally {
      setSubmittingThankYou(false);
    }
  };

  if (status !== 'REVEALED') {
    const receivedCount = progress?.received ?? 0;
    const totalCount = progress?.total ?? 0;
    const waitingAllGifts = totalCount > 0 && receivedCount < totalCount;

    return (
      <div className="glass-card rounded-3xl p-8 text-center space-y-4">
        <div className="text-4xl" aria-hidden="true">
          🎭
        </div>
        <h2 className="text-lg font-extrabold text-white">{t('reveal.preTitle')}</h2>
        <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-300">
          {t('reveal.preDesc')}
        </p>

        {totalCount > 0 && (
          <div className="mx-auto max-w-sm rounded-2xl border border-festive-gold/30 bg-festive-gold/10 px-4 py-3 space-y-2">
            <p className="text-xs font-extrabold text-festive-gold">
              🎁{' '}
              {t('detective.giftsNotAllReceivedTitle', {
                received: receivedCount,
                total: totalCount,
                defaultValue: `Получено подарков: ${receivedCount} из ${totalCount}`,
              })}
            </p>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-festive-gold to-emerald-400 transition-all duration-500"
                style={{
                  width: `${Math.round((receivedCount / totalCount) * 100)}%`,
                }}
              />
            </div>
            {waitingAllGifts && (
              <p className="text-[11px] leading-relaxed text-amber-100/90">
                {t('reveal.waitingAllGifts', {
                  received: receivedCount,
                  total: totalCount,
                  defaultValue: `Раскрытие откроется, как только все участники отметят, что получили подарок (${receivedCount} из ${totalCount}).`,
                })}
              </p>
            )}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {isOrganizer ? (
          <button
            type="button"
            disabled={triggering || waitingAllGifts}
            onClick={() => setConfirmRevealOpen(true)}
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-festive-gold to-amber-400 px-6 py-3 text-sm font-extrabold text-winter-950 shadow-lg shadow-festive-gold/25 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {triggering ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>{t('reveal.openButton')}</span>
          </button>
        ) : (
          <p className="text-xs font-medium text-festive-gold">
            {waitingAllGifts
              ? t('reveal.waitingAllGifts', {
                  received: receivedCount,
                  total: totalCount,
                  defaultValue: `Раскрытие откроется, как только все участники отметят, что получили подарок (${receivedCount} из ${totalCount}).`,
                })
              : t('reveal.waitingOrganizer')}
          </p>
        )}

        <ConfirmModal
          open={confirmRevealOpen}
          loading={triggering}
          title={t('reveal.confirmRevealTitle', {
            defaultValue: 'Открыть раскрытие для всей группы?',
          })}
          description={t('reveal.confirmRevealDesc', {
            defaultValue:
              'Все участники увидят, кто был их Тайным Сантой, и смогут оставить благодарность. Это действие нельзя отменить.',
          })}
          confirmLabel={t('reveal.confirmRevealAction', {
            defaultValue: 'Открыть раскрытие',
          })}
          cancelLabel={t('profile.cancel', { defaultValue: 'Отмена' })}
          onConfirm={handleStartReveal}
          onCancel={() => {
            if (!triggering) setConfirmRevealOpen(false);
          }}
        />
      </div>
    );
  }

  if (loading) {
    return <GroupSkeleton />;
  }

  return (
    <div className="space-y-6">
      {/* Interactive 3D Flip Card revealing My Secret Santa */}
      {mySanta && (
        <div className="glass-card relative overflow-hidden rounded-3xl p-6 text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-festive-gold">
            {t('reveal.festiveHeader')}
          </p>

          <div
            className="relative mx-auto mt-4 w-full max-w-sm"
            style={{ perspective: '1200px' }}
          >
            {/* Festive Confetti Burst */}
            <AnimatePresence>
              {showConfetti && !prefersReducedMotion && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-1/2 z-20"
                >
                  {CONFETTI_PARTICLES.map((p) => (
                    <motion.span
                      key={p.id}
                      initial={{ x: 0, y: 0, opacity: 1, scale: 0.4, rotate: 0 }}
                      animate={{
                        x: p.x,
                        y: [p.y, p.y + 90],
                        opacity: [1, 1, 0],
                        scale: [0.6, 1.15, 0.8],
                        rotate: p.rotate,
                      }}
                      exit={{ opacity: 0 }}
                      transition={{
                        duration: 1.4,
                        delay: p.delay,
                        ease: 'easeOut',
                      }}
                      style={{
                        position: 'absolute',
                        width: p.size,
                        height: p.size * 0.65,
                        backgroundColor: p.color,
                        borderRadius: '2px',
                      }}
                    />
                  ))}
                </div>
              )}
            </AnimatePresence>

            <button
              type="button"
              onClick={handleFlipCard}
              aria-pressed={flipped}
              aria-label={flipped ? `${t('reveal.yourSantaWas')} ${mySanta.displayName}` : t('reveal.tapToReveal')}
              className="block w-full text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-festive-gold rounded-3xl"
            >
              <motion.div
                animate={{ rotateY: flipped ? 180 : 0 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0.15 }
                    : { duration: 0.72, type: 'spring', stiffness: 115, damping: 16 }
                }
                whileHover={!flipped && !prefersReducedMotion ? { scale: 1.02 } : undefined}
                whileTap={!flipped && !prefersReducedMotion ? { scale: 0.98 } : undefined}
                className="grid w-full"
                style={{ transformStyle: 'preserve-3d' }}
              >
                {/* Front Face (Unflipped) */}
                <div
                  className="col-start-1 row-start-1 flex min-h-[210px] flex-col items-center justify-center rounded-3xl border border-festive-gold/40 bg-gradient-to-br from-festive-red/30 via-winter-800 to-festive-gold/20 p-7 shadow-2xl"
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                  }}
                >
                  <div className="space-y-2 py-2">
                    <div className="text-5xl animate-bounce" aria-hidden="true">
                      🎁
                    </div>
                    <p className="text-base font-extrabold text-white">{t('reveal.tapToReveal')}</p>
                    <p className="text-xs text-slate-300">{t('reveal.secretRevealing')}</p>
                  </div>
                </div>

                {/* Back Face (Revealed) */}
                <div
                  className="col-start-1 row-start-1 flex min-h-[210px] flex-col items-center justify-center rounded-3xl border border-festive-gold/60 bg-gradient-to-br from-festive-gold/25 via-winter-800 to-festive-pine/25 p-7 shadow-2xl"
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                  }}
                >
                  <div className="space-y-3 py-1">
                    <div className="flex justify-center">
                      <Avatar
                        avatarUrl={mySanta.avatarUrl}
                        name={mySanta.displayName}
                        size="xl"
                      />
                    </div>
                    <p className="text-xs font-semibold text-festive-gold">
                      {t('reveal.yourSantaWas')}
                    </p>
                    <p className="text-2xl font-extrabold text-white">{mySanta.displayName} 🎉</p>
                  </div>
                </div>
              </motion.div>
            </button>
          </div>
        </div>
      )}

      {/* Thank You + Gift Photo Form */}
      <form onSubmit={handleThankYouSubmit} className="glass-card rounded-3xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Heart className="h-4 w-4 text-festive-red" />
          <h3 className="text-sm font-bold text-white">{t('reveal.thankYouTitle')}</h3>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <textarea
          rows={2}
          required
          value={thankYouText}
          onChange={(e) => setThankYouText(e.target.value)}
          placeholder={t('reveal.thankYouPlaceholder')}
          aria-label={t('reveal.thankYouTitle')}
          className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-winter-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-festive-gold/40">
            <Camera className="h-4 w-4 text-festive-gold" />
            <span className="max-w-[180px] truncate">
              {photoFile ? photoFile.name : t('reveal.attachPhoto')}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => handlePhotoChange(e.target.files?.[0] || null)}
            />
          </label>

          <button
            type="submit"
            disabled={submittingThankYou || !thankYouText.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-festive-red px-4 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-60"
          >
            {submittingThankYou && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{thankYouSaved ? t('reveal.sentThankYou') : t('reveal.sendThankYou')}</span>
          </button>
        </div>

        {photoPreview && !previewBroken && (
          <div className="relative mt-2 inline-block">
            <img
              src={photoPreview}
              alt={t('reveal.giftPhotoAlt')}
              onError={() => setPreviewBroken(true)}
              className="h-36 rounded-2xl object-cover border border-white/10"
            />
            <button
              type="button"
              onClick={handleRemovePhoto}
              className="mt-2 inline-flex items-center gap-1 rounded-xl border border-white/15 bg-winter-800/90 px-2.5 py-1 text-[11px] font-semibold text-rose-200 transition hover:border-festive-red/40 hover:bg-festive-red/20"
            >
              <X className="h-3 w-3" />
              <span>{t('reveal.removePhoto', { defaultValue: 'Удалить фото' })}</span>
            </button>
          </div>
        )}
      </form>

      {/* Full Group Exchange Chain & Gratitude Wall */}
      <div className="glass-card rounded-3xl p-5 space-y-3">
        <h3 className="text-sm font-bold text-white">{t('reveal.chainTitle')}</h3>
        <div className="space-y-3">
          {pairs.map((p) => {
            const pairPhotoUrl = resolveAssetUrl(p.thankYouPhotoUrl);
            const involvesMe = p.giver.isMe || p.receiver.isMe;
            return (
              <div
                key={p.id}
                className={`rounded-2xl border p-4 space-y-2.5 ${
                  involvesMe
                    ? 'border-festive-gold/35 bg-festive-gold/5'
                    : 'border-white/10 bg-winter-950/60'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2.5 text-sm">
                  <div className="flex items-center gap-2">
                    <Avatar avatarUrl={p.giver.avatarUrl} name={p.giver.displayName} size="sm" />
                    <span className="font-bold text-white">{p.giver.displayName}</span>
                  </div>
                  <span className="text-festive-gold font-bold" aria-hidden="true">
                    🎁 →
                  </span>
                  <div className="flex items-center gap-2">
                    <Avatar
                      avatarUrl={p.receiver.avatarUrl}
                      name={p.receiver.displayName}
                      size="sm"
                    />
                    <span className="font-bold text-white">{p.receiver.displayName}</span>
                  </div>
                </div>

                {p.thankYouText && (
                  <div className="rounded-xl border border-festive-gold/20 bg-festive-gold/5 p-3 text-xs text-slate-200">
                    <p className="italic">{formatLocalizedQuote(p.thankYouText, i18n.language)}</p>
                    {pairPhotoUrl && !brokenPairPhotos[p.id] && (
                      <img
                        src={pairPhotoUrl}
                        alt={t('reveal.giftPhotoAlt')}
                        onError={() =>
                          setBrokenPairPhotos((prev) => ({ ...prev, [p.id]: true }))
                        }
                        className="mt-2 max-h-48 rounded-xl object-cover"
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
