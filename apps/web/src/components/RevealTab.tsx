import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Camera, Heart, Loader2, Sparkles } from 'lucide-react';
import { ApiError, apiRequest, resolveAssetUrl } from '../lib/api';
import { Avatar } from './Avatar';
import { triggerHaptic } from '../lib/telegram';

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
  onRevealed: () => Promise<void>;
}

export function RevealTab({ groupId, status, isOrganizer, onRevealed }: RevealTabProps) {
  const { t } = useTranslation();
  const [mySanta, setMySanta] = useState<{ displayName: string; avatarUrl: string | null } | null>(
    null,
  );
  const [pairs, setPairs] = useState<RevealPair[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [loading, setLoading] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [thankYouText, setThankYouText] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [submittingThankYou, setSubmittingThankYou] = useState(false);
  const [thankYouSaved, setThankYouSaved] = useState(false);

  const loadReveal = useCallback(async () => {
    if (status !== 'REVEALED') return;
    setLoading(true);
    try {
      const res = await apiRequest<{
        mySanta: { displayName: string; avatarUrl: string | null } | null;
        myThankYou: { thankYouText: string | null; thankYouPhotoUrl: string | null } | null;
        pairs: RevealPair[];
      }>(`/api/groups/${groupId}/reveal`);
      setMySanta(res.mySanta);
      setPairs(res.pairs);
      if (res.myThankYou?.thankYouText) setThankYouText(res.myThankYou.thankYouText);
      if (res.myThankYou?.thankYouPhotoUrl) {
        setPhotoPreview(resolveAssetUrl(res.myThankYou.thankYouPhotoUrl));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('reveal.loadError'));
    } finally {
      setLoading(false);
    }
  }, [groupId, status, t]);

  useEffect(() => {
    void loadReveal();
  }, [loadReveal]);

  const handleStartReveal = async () => {
    setTriggering(true);
    setError(null);
    try {
      await apiRequest(`/api/groups/${groupId}/reveal`, { method: 'POST' });
      triggerHaptic('success');
      await onRevealed();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('reveal.triggerError'));
    } finally {
      setTriggering(false);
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
          body: JSON.stringify({ thankYouText: thankYouText.trim() }),
        });
      }
      setThankYouSaved(true);
      await loadReveal();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('reveal.thankYouError'));
    } finally {
      setSubmittingThankYou(false);
    }
  };

  if (status !== 'REVEALED') {
    return (
      <div className="glass-card rounded-3xl p-8 text-center space-y-4">
        <div className="text-4xl">🎭</div>
        <h2 className="text-lg font-extrabold text-white">{t('reveal.preTitle')}</h2>
        <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-300">
          {t('reveal.preDesc')}
        </p>

        {error && (
          <div className="rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {isOrganizer ? (
          <button
            type="button"
            disabled={triggering}
            onClick={handleStartReveal}
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-festive-gold to-amber-400 px-6 py-3 text-sm font-extrabold text-winter-950 shadow-lg shadow-festive-gold/25 transition hover:brightness-105 disabled:opacity-60"
          >
            {triggering ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>{t('reveal.openButton')}</span>
          </button>
        ) : (
          <p className="text-xs font-medium text-festive-gold">{t('reveal.waitingOrganizer')}</p>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-7 w-7 animate-spin text-festive-gold" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Interactive Flip Card revealing My Secret Santa */}
      {mySanta && (
        <div className="glass-card rounded-3xl p-6 text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-festive-gold">
            {t('reveal.festiveHeader')}
          </p>

          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => {
              setFlipped(true);
              triggerHaptic('success');
            }}
            className="mx-auto mt-4 w-full max-w-sm rounded-3xl border border-festive-gold/40 bg-gradient-to-br from-festive-red/30 via-winter-800 to-festive-gold/20 p-7 shadow-2xl"
          >
            {!flipped ? (
              <div className="space-y-2 py-4">
                <div className="text-5xl animate-bounce">🎁</div>
                <p className="text-base font-extrabold text-white">{t('reveal.tapToReveal')}</p>
                <p className="text-xs text-slate-300">{t('reveal.secretRevealing')}</p>
              </div>
            ) : (
              <motion.div
                initial={{ opacity: 0, scale: 0.85, rotateY: 90 }}
                animate={{ opacity: 1, scale: 1, rotateY: 0 }}
                transition={{ duration: 0.5 }}
                className="space-y-3 py-2"
              >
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
              </motion.div>
            )}
          </motion.button>
        </div>
      )}

      {/* Thank You + Gift Photo Form */}
      <form onSubmit={handleThankYouSubmit} className="glass-card rounded-3xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Heart className="h-4 w-4 text-festive-red" />
          <h3 className="text-sm font-bold text-white">{t('reveal.thankYouTitle')}</h3>
        </div>

        {error && (
          <div className="rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <textarea
          rows={2}
          required
          value={thankYouText}
          onChange={(e) => setThankYouText(e.target.value)}
          placeholder={t('reveal.thankYouPlaceholder')}
          className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-winter-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-festive-gold/40">
            <Camera className="h-4 w-4 text-festive-gold" />
            <span>{photoFile ? photoFile.name : t('reveal.attachPhoto')}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setPhotoFile(f);
                if (f) setPhotoPreview(URL.createObjectURL(f));
              }}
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

        {photoPreview && (
          <img
            src={photoPreview}
            alt={t('reveal.giftPhotoAlt')}
            className="mt-2 h-36 rounded-2xl object-cover border border-white/10"
          />
        )}
      </form>

      {/* Full Group Exchange Chain & Gratitude Wall */}
      <div className="glass-card rounded-3xl p-5 space-y-3">
        <h3 className="text-sm font-bold text-white">{t('reveal.chainTitle')}</h3>
        <div className="space-y-3">
          {pairs.map((p) => {
            const pairPhotoUrl = resolveAssetUrl(p.thankYouPhotoUrl);
            return (
              <div
                key={p.id}
                className="rounded-2xl border border-white/10 bg-winter-950/60 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center gap-2.5 text-sm">
                  <div className="flex items-center gap-2">
                    <Avatar avatarUrl={p.giver.avatarUrl} name={p.giver.displayName} size="sm" />
                    <span className="font-bold text-white">{p.giver.displayName}</span>
                  </div>
                  <span className="text-festive-gold font-bold">🎁 →</span>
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
                    <p className="italic">«{p.thankYouText}»</p>
                    {pairPhotoUrl && (
                      <img
                        src={pairPhotoUrl}
                        alt={t('reveal.giftPhotoAlt')}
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
