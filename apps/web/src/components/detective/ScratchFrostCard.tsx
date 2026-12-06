import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { Snowflake, Sparkles } from 'lucide-react';
import { triggerHaptic } from '../../lib/telegram';

interface ScratchFrostCardProps {
  title: string;
  rewardText: string;
  scratched: boolean;
  onScratched: () => Promise<void> | void;
}

export function ScratchFrostCard({
  title,
  rewardText,
  scratched,
  onScratched,
}: ScratchFrostCardProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDrawingRef = useRef(false);
  const revealedRef = useRef(scratched);
  const strokeCountRef = useRef(0);

  const [revealed, setRevealed] = useState(scratched);

  useEffect(() => {
    if (scratched) {
      revealedRef.current = true;
      setRevealed(true);
    }
  }, [scratched]);

  const drawFrostLayer = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || revealedRef.current) return;

    const rect = container.getBoundingClientRect();
    const width = Math.max(220, Math.round(rect.width));
    const height = Math.max(88, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.globalCompositeOperation = 'source-over';

    // Frosty ice gradient
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#c7e6ff');
    grad.addColorStop(0.45, '#93c5fd');
    grad.addColorStop(1, '#bae6fd');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle crystalline frost dots
    for (let i = 0; i < 65; i++) {
      const x = (i * 47) % width;
      const y = (i * 29) % height;
      const r = 1 + (i % 3);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.65)' : 'rgba(186,230,253,0.5)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center prompt text
    ctx.fillStyle = '#0f2942';
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `❄️ ${t('detective.scratchPrompt', { defaultValue: 'Сотри иней пальцем' })}`,
      width / 2,
      height / 2,
    );
  }, [t]);

  useEffect(() => {
    if (!revealed) {
      drawFrostLayer();
    }
  }, [revealed, drawFrostLayer]);

  const finishReveal = useCallback(() => {
    if (revealedRef.current) return;
    revealedRef.current = true;
    setRevealed(true);
    triggerHaptic('success');
    void onScratched();
  }, [onScratched]);

  const checkScratchProgress = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || revealedRef.current) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    try {
      const { width, height } = canvas;
      const imageData = ctx.getImageData(0, 0, width, height).data;
      let cleared = 0;
      let sampled = 0;
      // Sample every 16th pixel for fast performance on mobile
      for (let i = 3; i < imageData.length; i += 64) {
        sampled += 1;
        if (imageData[i] < 40) cleared += 1;
      }
      if (sampled > 0 && cleared / sampled >= 0.4) {
        finishReveal();
      }
    } catch {
      // Fallback if getImageData is restricted
      if (strokeCountRef.current > 18) {
        finishReveal();
      }
    }
  }, [finishReveal]);

  const scratchAt = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || revealedRef.current) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();

    strokeCountRef.current += 1;
    if (strokeCountRef.current % 6 === 0) {
      triggerHaptic('light');
      checkScratchProgress();
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-sky-200">
          {revealed ? (
            <Sparkles className="h-3 w-3 text-festive-gold" />
          ) : (
            <Snowflake className="h-3 w-3 text-sky-300" />
          )}
          <span>{title}</span>
        </span>
        {!revealed && (
          <button
            type="button"
            onClick={finishReveal}
            className="text-[10px] font-semibold text-sky-300/80 underline-offset-2 hover:text-sky-200 hover:underline"
          >
            {t('detective.scratchInstant', { defaultValue: 'Открыть сразу' })}
          </button>
        )}
      </div>

      <div
        ref={containerRef}
        className="detective-paper relative min-h-[86px] overflow-hidden rounded-xl p-3 text-slate-900 select-none"
      >
        <div className="flex min-h-[62px] flex-col items-center justify-center text-center">
          <p className="text-xs font-bold leading-relaxed text-slate-900">{rewardText}</p>
        </div>

        <AnimatePresence>
          {!revealed && (
            <motion.canvas
              ref={canvasRef}
              initial={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              onPointerDown={(e) => {
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // Ignore capture failure on touch browsers
                }
                isDrawingRef.current = true;
                scratchAt(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (!isDrawingRef.current) return;
                scratchAt(e.clientX, e.clientY);
              }}
              onPointerUp={() => {
                isDrawingRef.current = false;
                checkScratchProgress();
              }}
              onPointerCancel={() => {
                isDrawingRef.current = false;
              }}
              className="absolute inset-0 z-10 h-full w-full cursor-pointer touch-none rounded-xl"
            />
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
