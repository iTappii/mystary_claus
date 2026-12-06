import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Ban, Gift, Sparkles, X } from 'lucide-react';
import { Currency, formatMoney } from '@mystery-claus/shared/constants';
import { triggerHaptic } from '../lib/telegram';
import { Avatar } from './Avatar';

export interface DrawCeremonyReceiver {
  displayName: string;
  avatarUrl: string | null;
  wishlist: {
    antiWishlist: string | null;
    sizes: string | null;
    notes: string | null;
    items: Array<{
      id: string;
      title: string;
      price: number | null;
      currency: Currency;
      fitsBudget: boolean | null;
    }>;
  } | null;
}

interface DrawCeremonyModalProps {
  open: boolean;
  groupTitle: string;
  receiver: DrawCeremonyReceiver | null;
  onClose: () => void;
  onGoToRecipient: () => void;
}

type CeremonyPhase = 'rustle' | 'pull' | 'unroll';

/** Santa's red velvet sleeve, white fur cuff, and gloved hand reaching deep into the drawstring sack */
function SantaHandSvg({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 110 130" fill="none" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="ceremony-sleeve" x1="20" y1="0" x2="88" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="65%" stopColor="#b91c1c" />
          <stop offset="100%" stopColor="#7f1d1d" />
        </linearGradient>
        <linearGradient id="ceremony-cuff" x1="18" y1="50" x2="92" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
        <radialGradient id="ceremony-glove" cx="42%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#f1f5f9" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </radialGradient>
      </defs>
      {/* Red velvet sleeve coming from top */}
      <path d="M29 0H81L76 58H34L29 0Z" fill="url(#ceremony-sleeve)" />
      {/* Subtle sleeve highlight */}
      <path d="M40 6L42 52" stroke="rgba(255,228,230,0.22)" strokeWidth="4" strokeLinecap="round" />
      {/* Fluffy white fur cuff */}
      <rect x="23" y="50" width="64" height="19" rx="9.5" fill="url(#ceremony-cuff)" stroke="#cbd5e1" strokeWidth="1" />
      {/* White gloved hand gripping the scroll */}
      <path
        d="M34 69C32 83 35 100 44 108C51 114 63 113 70 106C77 99 78 82 76 69H34Z"
        fill="url(#ceremony-glove)"
        stroke="#cbd5e1"
        strokeWidth="1"
      />
      {/* Thumb & fingers wrap */}
      <ellipse cx="36" cy="85" rx="8" ry="12" transform="rotate(-18 36 85)" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1" />
      <path d="M46 89V104M56 90V106M66 88V102" stroke="#cbd5e1" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Back layer (z-10) of the crimson velvet drawstring sack: cast shadow, back collar & dark hollow interior */
function MiniSantaSackBackSvg({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 180 170" fill="none" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="mini-sack-collar-back" x1="50" y1="16" x2="130" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#991b1b" />
          <stop offset="55%" stopColor="#7f1d1d" />
          <stop offset="100%" stopColor="#450a0a" />
        </linearGradient>
      </defs>
      {/* Ground cast shadow */}
      <ellipse cx="90" cy="156" rx="58" ry="9" fill="rgba(0,0,0,0.52)" />
      {/* Back ruffled velvet collar */}
      <path d="M48 26C60 14 120 14 132 26L120 54H60L48 26Z" fill="url(#mini-sack-collar-back)" />
      {/* Subtle rim highlight on back edge */}
      <path d="M52 26C64 17 116 17 128 26" stroke="rgba(254,202,202,0.22)" strokeWidth="2" strokeLinecap="round" />
      {/* Dark hollow interior opening */}
      <ellipse cx="90" cy="30" rx="39" ry="12" fill="#2b040b" />
      <ellipse cx="90" cy="33" rx="33" ry="9" fill="#160205" />
    </svg>
  );
}

/** Front layer (z-30) of the crimson velvet drawstring sack: front collar lip, velvet belly, snowflake & golden cord */
function MiniSantaSackFrontSvg({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 180 170" fill="none" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="mini-sack-collar-front" x1="52" y1="30" x2="128" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#dc2626" />
          <stop offset="55%" stopColor="#991b1b" />
          <stop offset="100%" stopColor="#6b0f1a" />
        </linearGradient>
        <radialGradient id="mini-sack-body" cx="38%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="50%" stopColor="#b91c1c" />
          <stop offset="100%" stopColor="#5c0712" />
        </radialGradient>
        <linearGradient id="mini-sack-cord" x1="50" y1="44" x2="130" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="55%" stopColor="#f5c451" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
      </defs>
      {/* Front velvet lip curving below the dark mouth opening to occlude the hand inside */}
      <path d="M51 30C64 41 116 41 129 30L120 52H60L51 30Z" fill="url(#mini-sack-collar-front)" />
      {/* Subtle front rim catch-light */}
      <path d="M54 32C67 41 113 41 126 32" stroke="rgba(255,228,230,0.28)" strokeWidth="1.6" strokeLinecap="round" />
      {/* Plump crimson velvet sack belly */}
      <path
        d="M60 49C34 62 22 94 33 124C42 147 67 154 90 154C113 154 138 147 147 124C158 94 146 62 120 49H60Z"
        fill="url(#mini-sack-body)"
      />
      {/* Velvet sheen */}
      <path
        d="M55 68C44 86 43 108 52 126"
        stroke="rgba(255,225,230,0.28)"
        strokeWidth="5"
        strokeLinecap="round"
      />
      {/* Golden embroidered snowflake */}
      <g stroke="#fde047" strokeWidth="2.2" strokeLinecap="round" opacity="0.78">
        <path d="M90 84V116M74 100H106M78.5 88.5L101.5 111.5M101.5 88.5L78.5 111.5" />
      </g>
      {/* Golden drawstring cord & tassels */}
      <rect x="57" y="45" width="66" height="9" rx="4.5" fill="url(#mini-sack-cord)" />
      <path d="M90 52C80 60 72 70 73 79M90 52C100 60 108 70 107 79" stroke="#f5c451" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="90" cy="49.5" r="5.5" fill="#fef08a" stroke="#b45309" strokeWidth="1" />
    </svg>
  );
}

/** Rolled parchment scroll tied with a festive red ribbon */
function RolledScrollSvg({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 72" fill="none" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="scroll-paper" x1="12" y1="14" x2="108" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fffbeb" />
          <stop offset="55%" stopColor="#fef3c7" />
          <stop offset="100%" stopColor="#e7cf9b" />
        </linearGradient>
      </defs>
      {/* Wooden roller knobs */}
      <circle cx="11" cy="36" r="7" fill="#92400e" stroke="#f5c451" strokeWidth="1.5" />
      <circle cx="109" cy="36" r="7" fill="#92400e" stroke="#f5c451" strokeWidth="1.5" />
      {/* Rolled parchment cylinder */}
      <rect x="14" y="16" width="92" height="40" rx="14" fill="url(#scroll-paper)" stroke="#d4b16a" strokeWidth="1.5" />
      <path d="M24 25H96" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" opacity="0.6" />
      {/* Red ribbon & golden wax seal */}
      <rect x="52" y="15" width="16" height="42" rx="2" fill="#dc2626" />
      <circle cx="60" cy="36" r="8.5" fill="#f5c451" stroke="#b45309" strokeWidth="1.2" />
      <text x="60" y="40" textAnchor="middle" fontSize="10" fill="#78350f" fontWeight="bold">★</text>
    </svg>
  );
}

const SPARKLES = [
  { id: 1, x: -95, y: -70, delay: 0.0, size: 10 },
  { id: 2, x: 92, y: -62, delay: 0.08, size: 12 },
  { id: 3, x: -115, y: 12, delay: 0.14, size: 8 },
  { id: 4, x: 112, y: 18, delay: 0.1, size: 9 },
  { id: 5, x: -64, y: -102, delay: 0.18, size: 11 },
  { id: 6, x: 68, y: -96, delay: 0.05, size: 10 },
  { id: 7, x: -78, y: 78, delay: 0.12, size: 9 },
  { id: 8, x: 84, y: 74, delay: 0.16, size: 11 },
];

export function DrawCeremonyModal({
  open,
  groupTitle,
  receiver,
  onClose,
  onGoToRecipient,
}: DrawCeremonyModalProps) {
  const { t, i18n } = useTranslation();
  const prefersReducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<CeremonyPhase>('rustle');

  useEffect(() => {
    if (!open || !receiver) return;

    if (prefersReducedMotion) {
      setPhase('unroll');
      return;
    }

    setPhase('rustle');
    triggerHaptic('light');

    const t1 = window.setTimeout(() => {
      setPhase('pull');
      triggerHaptic('light');
    }, 1600);

    const t2 = window.setTimeout(() => {
      setPhase('unroll');
      triggerHaptic('success');
    }, 2900);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [open, receiver, prefersReducedMotion]);

  if (!open || !receiver) return null;

  const wishlist = receiver.wishlist;
  const items = wishlist?.items ?? [];

  // Shared motion targets so Back (z-10) and Front (z-30) sack layers stay in pixel-perfect lockstep
  const sackInitial = { scale: 0.94, scaleX: 1, scaleY: 1, y: 0, rotate: 0, opacity: 1 };
  const sackAnimate =
    phase === 'rustle'
      ? {
          scale: 1,
          scaleX: [1, 1, 1.06, 0.96, 1.05, 0.98, 1.01],
          scaleY: [1, 1, 0.94, 1.03, 0.95, 1.02, 0.99],
          y: [0, 0, 5, 1, 5, 2, 0],
          rotate: [0, 0, -4, 4.5, -3.5, 3, -1],
          opacity: 1,
        }
      : {
          scale: [1, 1.02, 0.92, 0.78],
          scaleX: [1, 0.96, 1, 1],
          scaleY: [1, 1.05, 0.98, 1],
          y: [0, -3, 28, 110],
          rotate: [0, -1.5, 0, 0],
          opacity: [1, 1, 0.6, 0],
        };
  const sackTransition =
    phase === 'rustle'
      ? { duration: 1.55, times: [0, 0.28, 0.44, 0.6, 0.76, 0.9, 1], ease: 'easeInOut' as const }
      : { duration: 1.25, times: [0, 0.35, 0.55, 1], ease: [0.22, 1, 0.36, 1] as const };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-winter-950/90 p-4 backdrop-blur-md"
        role="dialog"
        aria-modal="true"
        aria-label={t('drawCeremony.title', { defaultValue: 'Результаты жеребьёвки' })}
      >
        {/* Soft golden radial aura behind ceremony */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(245,196,81,0.22),transparent_58%)]"
        />

        {/* Close / Skip button */}
        <button
          type="button"
          onClick={onClose}
          aria-label={t('profile.cancel', { defaultValue: 'Закрыть' })}
          className="absolute right-4 top-4 z-50 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-winter-900/85 text-slate-300 transition hover:bg-white/15 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        {/* === PHASE 1 & 2: SANTA PULLING SCROLL FROM SMALL VELVET SACK === */}
        {phase !== 'unroll' ? (
          <div className="relative flex w-full max-w-sm flex-col items-center justify-center py-8 text-center">
            <p className="mb-4 rounded-full border border-festive-gold/30 bg-festive-gold/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-festive-gold">
              ✨ {groupTitle}
            </p>

            <div className="relative flex h-72 w-72 items-center justify-center">
              {/* Golden sparkle burst from the sack opening as Santa pulls the scroll clear */}
              {phase === 'pull' &&
                SPARKLES.map((sp) => (
                  <motion.span
                    key={sp.id}
                    initial={{ opacity: 0, x: 0, y: 0, scale: 0.4 }}
                    animate={{ opacity: [0, 1, 0], x: sp.x, y: sp.y, scale: [0.4, 1.25, 0.6] }}
                    transition={{ duration: 0.9, delay: 0.18 + sp.delay, ease: 'easeOut' }}
                    className="pointer-events-none absolute top-[44%] z-[35] text-festive-gold"
                    style={{ fontSize: sp.size }}
                  >
                    ✦
                  </motion.span>
                ))}

              {/* 1. BACK LAYER (z-10): Cast shadow, back ruffled collar & dark hollow interior cavity */}
              <motion.div
                initial={sackInitial}
                animate={sackAnimate}
                transition={sackTransition}
                className="pointer-events-none absolute bottom-2 z-10"
              >
                <MiniSantaSackBackSvg className="h-48 w-48 drop-shadow-[0_18px_28px_rgba(0,0,0,0.7)]" />
              </motion.div>

              {/* 2. MIDDLE LAYER (z-20 -> z-40 on final zoom): Santa's gloved hand + attached rolled scroll */}
              <motion.div
                initial={{ y: -95, x: 0, rotate: -6, opacity: 0, zIndex: 20 }}
                animate={
                  phase === 'rustle'
                    ? {
                        y: [-95, 42, 48, 40, 46, 42, 44],
                        x: [0, 0, -5, 6, -4, 3, 0],
                        rotate: [-6, 0, -5, 5, -3, 2, 0],
                        opacity: [0, 1, 1, 1, 1, 1, 1],
                        zIndex: 20,
                      }
                    : {
                        y: [44, -56, -58, -62],
                        x: 0,
                        rotate: [0, -2, -1, 0],
                        opacity: 1,
                        zIndex: [20, 20, 40, 40],
                      }
                }
                transition={
                  phase === 'rustle'
                    ? { duration: 1.55, times: [0, 0.32, 0.48, 0.64, 0.8, 0.92, 1], ease: 'easeInOut' }
                    : { duration: 1.25, times: [0, 0.46, 0.5, 1], ease: [0.22, 1, 0.36, 1] }
                }
                className="pointer-events-none absolute top-6 flex flex-col items-center"
              >
                {/* Santa's red sleeve, fur cuff & gloved hand — releases and glides upward once scroll clears mouth */}
                <motion.div
                  animate={
                    phase === 'pull'
                      ? { y: [0, 0, -78], opacity: [1, 1, 0], rotate: [0, 0, -6] }
                      : { y: 0, opacity: 1, rotate: 0 }
                  }
                  transition={
                    phase === 'pull'
                      ? { duration: 1.25, times: [0, 0.48, 1], ease: [0.22, 1, 0.36, 1] }
                      : { duration: 0.2 }
                  }
                >
                  <SantaHandSvg className="h-32 w-28 drop-shadow-[0_10px_14px_rgba(0,0,0,0.55)]" />
                </motion.div>

                {/* Rolled parchment scroll — tucked hidden inside sack during rustle, carried out by glove, then zooms toward viewer */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.72, y: -38, rotate: -8 }}
                  animate={
                    phase === 'rustle'
                      ? { opacity: 0, scale: 0.72, y: -38, rotate: -8 }
                      : {
                          opacity: [1, 1, 1],
                          scale: [0.85, 1, 1.45],
                          y: [-38, -36, 48],
                          rotate: [-6, 2, 0],
                        }
                  }
                  transition={
                    phase === 'pull'
                      ? { duration: 1.25, times: [0, 0.48, 1], ease: [0.22, 1, 0.36, 1] }
                      : { duration: 0.2 }
                  }
                  className="relative"
                >
                  <RolledScrollSvg className="h-16 w-28 drop-shadow-[0_14px_24px_rgba(245,196,81,0.5)]" />
                </motion.div>
              </motion.div>

              {/* 3. FRONT LAYER (z-30): Crimson velvet belly, snowflake & golden drawstring cleanly occluding the hand & scroll inside */}
              <motion.div
                initial={sackInitial}
                animate={sackAnimate}
                transition={sackTransition}
                className="pointer-events-none absolute bottom-2 z-30"
              >
                <MiniSantaSackFrontSvg className="h-48 w-48" />
              </motion.div>
            </div>

            <motion.p
              key={phase}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-2 text-sm font-bold text-amber-100"
            >
              {phase === 'rustle'
                ? t('drawCeremony.rustling', {
                    defaultValue: '🎅 Дед Мороз вытягивает имя из мешочка...',
                  })
                : t('drawCeremony.pulling', {
                    defaultValue: '✨ Свиток с твоим получателем раскрывается...',
                  })}
            </motion.p>
          </div>
        ) : (
          /* === PHASE 3: FIRST-PERSON UNROLLING PARCHMENT SCROLL WITH NAME & WISHLIST === */
          <motion.div
            initial={{ opacity: 0, scale: 0.86, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="relative w-full max-w-md"
          >
            {/* Top Wooden Scroll Roller */}
            <div className="relative z-20 mx-auto flex h-6 w-[104%] -translate-x-[2%] items-center justify-between rounded-full border border-amber-300/50 bg-gradient-to-b from-amber-700 via-amber-800 to-amber-950 px-1.5 shadow-[0_6px_14px_rgba(0,0,0,0.6)]">
              <span className="h-4 w-4 rounded-full border border-amber-200/70 bg-gradient-to-br from-amber-300 to-amber-600" />
              <span className="h-1.5 flex-1 mx-2 rounded-full bg-amber-400/25" />
              <span className="h-4 w-4 rounded-full border border-amber-200/70 bg-gradient-to-br from-amber-300 to-amber-600" />
            </div>

            {/* Unrolling Illuminated Parchment Body (First-Person POV) */}
            <motion.div
              initial={{ scaleY: 0.08, opacity: 0.5 }}
              animate={{ scaleY: 1, opacity: 1 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              style={{ transformOrigin: 'top center' }}
              className="relative -my-2 max-h-[72dvh] overflow-y-auto border-x-4 border-amber-300/60 bg-gradient-to-b from-[#fffaf0] via-[#fef5e2] to-[#f8e7c5] px-5 py-6 text-slate-900 shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
            >
              {/* Festive wax seal header */}
              <div className="text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600/12 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-red-700">
                  <Sparkles className="h-3 w-3" />
                  <span>{t('group.recipient.youAreSantaFor', { defaultValue: 'Ты — Тайный Санта для:' })}</span>
                </span>

                <div className="mt-3 flex flex-col items-center gap-2">
                  <div className="rounded-full ring-4 ring-amber-400/55 shadow-lg">
                    <Avatar avatarUrl={receiver.avatarUrl} name={receiver.displayName} size="lg" />
                  </div>
                  <h2 className="text-2xl font-black tracking-tight text-slate-900">
                    {receiver.displayName}
                  </h2>
                </div>
              </div>

              {/* Divider */}
              <div className="my-4 flex items-center gap-2">
                <span className="h-px flex-1 bg-amber-900/20" />
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-900/70">
                  🎁 {t('group.recipient.wishlistTitle', { defaultValue: 'Вишлист получателя' })}
                </span>
                <span className="h-px flex-1 bg-amber-900/20" />
              </div>

              {/* Recipient's Wishlist right inside the scroll */}
              {items.length > 0 ? (
                <ul className="space-y-2">
                  {items.slice(0, 6).map((item, idx) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-amber-900/15 bg-white/80 px-3 py-2 shadow-sm"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-600/15 text-[10px] font-extrabold text-red-700">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-bold leading-snug text-slate-900">
                          {item.title}
                        </span>
                      </div>
                      {item.price !== null && (
                        <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                          {formatMoney(item.price, item.currency, i18n.language)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="rounded-xl border border-dashed border-amber-900/25 bg-white/55 px-3 py-3 text-center text-xs text-slate-600">
                  <Gift className="mx-auto mb-1 h-4 w-4 text-amber-700" />
                  {t('group.recipient.emptyWishlist', {
                    defaultValue:
                      'Получатель пока не добавил конкретные товары — можно спросить в анонимном чате!',
                  })}
                </div>
              )}

              {/* Interests, Sizes & Anti-Wishlist preview */}
              {(wishlist?.notes || wishlist?.sizes || wishlist?.antiWishlist) && (
                <div className="mt-3 space-y-1.5 text-[11px]">
                  {wishlist.notes && (
                    <div className="rounded-lg bg-amber-100/80 px-3 py-1.5 text-slate-800">
                      <span className="font-extrabold text-amber-950">
                        {t('group.recipient.notesTitle', { defaultValue: 'Интересы:' })}{' '}
                      </span>
                      {wishlist.notes}
                    </div>
                  )}
                  {wishlist.sizes && (
                    <div className="rounded-lg bg-amber-100/80 px-3 py-1.5 text-slate-800">
                      <span className="font-extrabold text-amber-950">
                        {t('group.recipient.sizesTitle', { defaultValue: 'Размеры:' })}{' '}
                      </span>
                      {wishlist.sizes}
                    </div>
                  )}
                  {wishlist.antiWishlist && (
                    <div className="flex items-start gap-1.5 rounded-lg border border-red-300/70 bg-red-50/90 px-3 py-1.5 text-red-900">
                      <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                      <span>
                        <strong>{t('group.recipient.antiWishlistTitle', { defaultValue: 'НЕ дарить:' })}</strong>{' '}
                        {wishlist.antiWishlist}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* CTA button */}
              <button
                type="button"
                onClick={onGoToRecipient}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-festive-red to-rose-700 px-4 py-3 text-xs font-extrabold text-white shadow-lg shadow-red-900/25 transition hover:brightness-110 active:scale-[0.98]"
              >
                <span>
                  {t('drawCeremony.openRecipientBtn', {
                    defaultValue: 'Открыть вишлист получателя',
                  })}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </motion.div>

            {/* Bottom Wooden Scroll Roller */}
            <div className="relative z-20 mx-auto flex h-6 w-[104%] -translate-x-[2%] items-center justify-between rounded-full border border-amber-300/50 bg-gradient-to-b from-amber-700 via-amber-800 to-amber-950 px-1.5 shadow-[0_8px_18px_rgba(0,0,0,0.65)]">
              <span className="h-4 w-4 rounded-full border border-amber-200/70 bg-gradient-to-br from-amber-300 to-amber-600" />
              <span className="h-1.5 flex-1 mx-2 rounded-full bg-amber-400/25" />
              <span className="h-4 w-4 rounded-full border border-amber-200/70 bg-gradient-to-br from-amber-300 to-amber-600" />
            </div>
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
