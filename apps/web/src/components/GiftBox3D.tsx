import { PointerEvent, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { triggerHaptic } from '../lib/telegram';

export type GiftBoxState = 'idle' | 'charging' | 'opening';

interface GiftBox3DProps {
  state?: GiftBoxState;
  size?: number;
  onTap?: () => void;
}

interface BurstParticle {
  id: number;
  x: number;
  y: number;
  size: number;
  color: string;
  delay: number;
  rotate: number;
}

const BURST_COLORS = ['#FDE68A', '#F5C451', '#FFF7D6', '#F87171', '#34D399', '#FFFFFF'];

export function GiftBox3D({ state = 'idle', size = 148, onTap }: GiftBox3DProps) {
  const prefersReducedMotion = useReducedMotion();
  const [rot, setRot] = useState({ x: -18, y: -28 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; baseX: number; baseY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    baseX: -18,
    baseY: -28,
    moved: false,
  });

  const half = size / 2;
  const lidSize = size + 12;
  const lidHalf = lidSize / 2;
  const lidHeight = Math.round(size * 0.24);
  const ribbonWidth = Math.round(size * 0.19);

  const particles = useMemo<BurstParticle[]>(() => {
    return Array.from({ length: 28 }, (_, i) => {
      const spread = ((i / 27) - 0.5) * 240;
      const arcY = -110 - (i % 5) * 34;
      return {
        id: i,
        x: Math.round(spread + Math.sin(i * 1.9) * 24),
        y: Math.round(arcY),
        size: 5 + (i % 4) * 2.5,
        color: BURST_COLORS[i % BURST_COLORS.length],
        delay: (i % 7) * 0.035,
        rotate: (i % 2 === 0 ? 1 : -1) * (120 + i * 18),
      };
    });
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (state === 'opening') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      baseX: rot.x,
      baseY: rot.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    setRot({
      x: Math.max(-42, Math.min(8, dragRef.current.baseX - dy * 0.35)),
      y: dragRef.current.baseY + dx * 0.55,
    });
  };

  const handlePointerUp = () => {
    if (!dragRef.current.active) return;
    const wasTap = !dragRef.current.moved;
    dragRef.current.active = false;
    if (wasTap) {
      triggerHaptic('light');
      onTap?.();
    }
  };

  const isOpening = state === 'opening';
  const isCharging = state === 'charging';

  return (
    <div
      className="relative flex select-none items-center justify-center touch-none cursor-grab active:cursor-grabbing"
      style={{ width: size * 2.1, height: size * 1.95 }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      role="img"
      aria-label="3D Gift Box"
    >
      {/* Ambient Radial Back Glow */}
      <motion.div
        aria-hidden="true"
        animate={
          isOpening
            ? { scale: 1.85, opacity: 1 }
            : isCharging
              ? { scale: 1.25, opacity: 0.9 }
              : { scale: 1, opacity: 0.65 }
        }
        transition={{ duration: 0.7, ease: 'easeOut' }}
        className="gift-glow-aura pointer-events-none absolute rounded-full blur-3xl"
        style={{
          width: size * 1.65,
          height: size * 1.65,
          background: isOpening
            ? 'radial-gradient(circle, rgba(255,228,132,0.85) 0%, rgba(245,196,81,0.45) 38%, rgba(230,57,70,0.18) 70%, transparent 100%)'
            : 'radial-gradient(circle, rgba(245,196,81,0.34) 0%, rgba(214,40,57,0.22) 48%, transparent 74%)',
        }}
      />

      {/* Volumetric God-Rays erupting when Gift Opens */}
      <AnimatePresence>
        {isOpening && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.2 }}
            animate={{ opacity: 1, scale: 1.2 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.65, ease: 'easeOut' }}
            className="gift-rays pointer-events-none absolute left-1/2 top-[44%] z-10"
            style={{ width: size * 3.1, height: size * 3.1 }}
          />
        )}
      </AnimatePresence>

      {/* Upward Light Pillar Beam from inside box */}
      <AnimatePresence>
        {isOpening && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scaleY: 0.1, scaleX: 0.5 }}
            animate={{ opacity: [0, 1, 0.9], scaleY: 1, scaleX: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
            className="pointer-events-none absolute bottom-[44%] left-1/2 z-20 -translate-x-1/2 origin-bottom blur-xl"
            style={{
              width: size * 1.5,
              height: size * 1.8,
              background:
                'linear-gradient(180deg, rgba(255,250,210,0) 0%, rgba(255,232,140,0.68) 55%, rgba(255,255,245,0.98) 100%)',
              clipPath: 'polygon(12% 0%, 88% 0%, 66% 100%, 34% 100%)',
            }}
          />
        )}
      </AnimatePresence>

      {/* Ambient Floating Sparkles in Idle */}
      {!isOpening && !prefersReducedMotion && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {[
            { top: '16%', left: '20%', delay: '0s', scale: 1 },
            { top: '24%', right: '18%', delay: '0.8s', scale: 0.85 },
            { bottom: '24%', left: '16%', delay: '1.5s', scale: 0.7 },
            { bottom: '20%', right: '22%', delay: '2.1s', scale: 0.9 },
          ].map((sp, i) => (
            <span
              key={i}
              className="gift-sparkle absolute text-amber-200"
              style={{
                top: sp.top,
                left: sp.left,
                right: sp.right,
                bottom: sp.bottom,
                animationDelay: sp.delay,
                fontSize: `${12 * sp.scale}px`,
              }}
            >
              ✦
            </span>
          ))}
        </div>
      )}

      {/* Celebratory Burst Particles when Opening */}
      <AnimatePresence>
        {isOpening && !prefersReducedMotion && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-[46%] z-30"
          >
            {particles.map((p) => (
              <motion.span
                key={p.id}
                initial={{ x: 0, y: 0, opacity: 1, scale: 0.2, rotate: 0 }}
                animate={{
                  x: p.x,
                  y: [0, p.y, p.y + 42],
                  opacity: [0, 1, 1, 0],
                  scale: [0.3, 1.25, 0.7],
                  rotate: p.rotate,
                }}
                transition={{
                  duration: 1.55,
                  delay: p.delay,
                  ease: 'easeOut',
                }}
                style={{
                  position: 'absolute',
                  width: p.size,
                  height: p.id % 3 === 0 ? p.size : p.size * 0.65,
                  borderRadius: p.id % 3 === 0 ? '9999px' : '2px',
                  backgroundColor: p.color,
                  boxShadow: `0 0 10px ${p.color}`,
                }}
              />
            ))}
          </div>
        )}
      </AnimatePresence>

      {/* Ground Shadow */}
      <motion.div
        aria-hidden="true"
        animate={
          isOpening
            ? { scale: 1.2, opacity: 0.3 }
            : { scale: [0.92, 1.02, 0.92], opacity: [0.45, 0.3, 0.45] }
        }
        transition={{ duration: 3.4, repeat: isOpening ? 0 : Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute bottom-5 h-7 rounded-full bg-black/60 blur-lg"
        style={{ width: size * 1.15 }}
      />

      {/* 3D Perspective Stage */}
      <motion.div
        animate={
          isOpening
            ? { y: 18, scale: 1.04 }
            : isCharging
              ? { y: [0, -4, 2, -3, 0], rotateZ: [0, -2.5, 2.5, -2, 0], scale: 1.04 }
              : prefersReducedMotion
                ? { y: 0 }
                : { y: [-6, 6, -6] }
        }
        transition={
          isOpening
            ? { duration: 0.6, ease: 'easeOut' }
            : isCharging
              ? { duration: 0.45, repeat: Infinity }
              : { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
        }
        style={{ perspective: '900px', width: size, height: size }}
        className="relative z-20"
      >
        <motion.div
          animate={{
            rotateX: isOpening ? -22 : rot.x,
            rotateY: isOpening
              ? -24
              : prefersReducedMotion
                ? rot.y
                : [rot.y - 8, rot.y + 8, rot.y - 8],
          }}
          transition={
            isOpening
              ? { duration: 0.7, ease: 'easeOut' }
              : {
                  rotateX: { type: 'spring', stiffness: 120, damping: 18 },
                  rotateY: { duration: 7, repeat: Infinity, ease: 'easeInOut' },
                }
          }
          style={{
            width: size,
            height: size,
            transformStyle: 'preserve-3d',
            position: 'relative',
          }}
        >
          {/* === CUBE BODY FACES === */}
          {/* Front Face */}
          <div
            className="absolute inset-0 overflow-hidden rounded-[12px] border border-white/15"
            style={{
              transform: `translateZ(${half}px)`,
              background: 'linear-gradient(155deg, #d62839 0%, #9b1625 60%, #6f0d19 100%)',
              boxShadow: 'inset 0 2px 12px rgba(255,255,255,0.2)',
            }}
          >
            {/* Vertical Satin Gold Ribbon */}
            <div
              className="absolute inset-y-0 left-1/2 -translate-x-1/2"
              style={{
                width: ribbonWidth,
                background: 'linear-gradient(90deg, #c98d1a 0%, #fce08b 45%, #f5c451 65%, #b87b14 100%)',
                boxShadow: '0 0 12px rgba(0,0,0,0.3)',
              }}
            />
            {/* Horizontal Ribbon */}
            <div
              className="absolute inset-x-0 top-1/2 -translate-y-1/2"
              style={{
                height: ribbonWidth * 0.85,
                background: 'linear-gradient(180deg, #fce08b 0%, #f5c451 55%, #b87b14 100%)',
                boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
              }}
            />
          </div>

          {/* Back Face */}
          <div
            className="absolute inset-0 overflow-hidden rounded-[12px] border border-white/10"
            style={{
              transform: `rotateY(180deg) translateZ(${half}px)`,
              background: 'linear-gradient(155deg, #8b1322 0%, #580912 100%)',
            }}
          >
            <div
              className="absolute inset-y-0 left-1/2 -translate-x-1/2"
              style={{
                width: ribbonWidth,
                background: 'linear-gradient(90deg, #a67114 0%, #e6b842 50%, #9c6710 100%)',
              }}
            />
            <div
              className="absolute inset-x-0 top-1/2 -translate-y-1/2"
              style={{
                height: ribbonWidth * 0.85,
                background: 'linear-gradient(180deg, #e6b842 0%, #9c6710 100%)',
              }}
            />
          </div>

          {/* Right Face */}
          <div
            className="absolute inset-0 overflow-hidden rounded-[12px] border border-white/10"
            style={{
              transform: `rotateY(90deg) translateZ(${half}px)`,
              background: 'linear-gradient(160deg, #b81d2d 0%, #7d0f1d 65%, #590a14 100%)',
            }}
          >
            <div
              className="absolute inset-y-0 left-1/2 -translate-x-1/2"
              style={{
                width: ribbonWidth,
                background: 'linear-gradient(90deg, #b37a14 0%, #f7d678 48%, #a66f10 100%)',
              }}
            />
            <div
              className="absolute inset-x-0 top-1/2 -translate-y-1/2"
              style={{
                height: ribbonWidth * 0.85,
                background: 'linear-gradient(180deg, #f5ce69 0%, #b07713 100%)',
              }}
            />
          </div>

          {/* Left Face */}
          <div
            className="absolute inset-0 overflow-hidden rounded-[12px] border border-white/15"
            style={{
              transform: `rotateY(-90deg) translateZ(${half}px)`,
              background: 'linear-gradient(160deg, #e03445 0%, #a51828 65%, #750f1b 100%)',
              boxShadow: 'inset 0 2px 10px rgba(255,255,255,0.16)',
            }}
          >
            <div
              className="absolute inset-y-0 left-1/2 -translate-x-1/2"
              style={{
                width: ribbonWidth,
                background: 'linear-gradient(90deg, #c98d1a 0%, #fff0b8 50%, #c98d1a 100%)',
              }}
            />
            <div
              className="absolute inset-x-0 top-1/2 -translate-y-1/2"
              style={{
                height: ribbonWidth * 0.85,
                background: 'linear-gradient(180deg, #ffe8a3 0%, #c78b18 100%)',
              }}
            />
          </div>

          {/* Bottom Face */}
          <div
            className="absolute inset-0 rounded-[12px]"
            style={{
              transform: `rotateX(-90deg) translateZ(${half}px)`,
              background: '#3d060c',
            }}
          />

          {/* Glowing Inner Core (visible at top of cube when lid opens!) */}
          <div
            className="absolute inset-0 rounded-[10px] transition-all duration-500"
            style={{
              transform: `rotateX(90deg) translateZ(${half - 2}px)`,
              background: isOpening
                ? 'radial-gradient(circle, #ffffff 0%, #fff2b2 35%, #f5c451 75%, #b45309 100%)'
                : 'radial-gradient(circle, #fde68a 0%, #7c131f 75%)',
              boxShadow: isOpening
                ? '0 0 60px 24px rgba(255, 228, 132, 0.95)'
                : isCharging
                  ? '0 0 26px 8px rgba(245, 196, 81, 0.65)'
                  : 'none',
            }}
          />

          {/* === ARTICULATED 3D LID + RIBBON BOW === */}
          <motion.div
            animate={
              isOpening
                ? {
                    y: -size * 0.62,
                    z: -size * 0.22,
                    rotateX: 48,
                    rotateZ: -16,
                    opacity: 0.94,
                  }
                : isCharging
                  ? { y: [-3, -10, -3], rotateZ: [-1.5, 1.5, -1.5] }
                  : { y: 0, z: 0, rotateX: 0, rotateZ: 0, opacity: 1 }
            }
            transition={
              isOpening
                ? { type: 'spring', stiffness: 95, damping: 14 }
                : isCharging
                  ? { duration: 0.35, repeat: Infinity }
                  : { type: 'spring', stiffness: 120, damping: 18 }
            }
            style={{
              position: 'absolute',
              left: -6,
              top: -lidHeight + 8,
              width: lidSize,
              height: lidHeight,
              transformStyle: 'preserve-3d',
            }}
          >
            {/* Lid Top */}
            <div
              className="absolute rounded-[11px] border border-white/25"
              style={{
                width: lidSize,
                height: lidSize,
                top: -(lidHalf - lidHeight / 2),
                transform: `rotateX(90deg) translateZ(${lidHeight / 2}px)`,
                background: 'linear-gradient(135deg, #ef4757 0%, #b91c2c 60%, #891220 100%)',
                boxShadow: 'inset 0 2px 14px rgba(255,255,255,0.28)',
              }}
            >
              {/* Crossed Ribbons on Lid Top */}
              <div
                className="absolute inset-y-0 left-1/2 -translate-x-1/2"
                style={{
                  width: ribbonWidth,
                  background: 'linear-gradient(90deg, #c98d1a 0%, #fff0b8 50%, #c98d1a 100%)',
                }}
              />
              <div
                className="absolute inset-x-0 top-1/2 -translate-y-1/2"
                style={{
                  height: ribbonWidth,
                  background: 'linear-gradient(180deg, #fff0b8 0%, #f5c451 55%, #b87b14 100%)',
                }}
              />

              {/* Sculptural 3D Golden Bow */}
              <div
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                style={{ transformStyle: 'preserve-3d' }}
              >
                {/* Bow Loop Left */}
                <div
                  className="absolute -left-10 -top-4 h-9 w-11 rounded-full border-[5px] border-amber-200/95"
                  style={{
                    background: 'linear-gradient(135deg, #fde68a 0%, #d9971a 100%)',
                    transform: 'rotateX(-55deg) rotateY(-22deg) rotateZ(-18deg) translateZ(14px)',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
                  }}
                />
                {/* Bow Loop Right */}
                <div
                  className="absolute -right-10 -top-4 h-9 w-11 rounded-full border-[5px] border-amber-200/95"
                  style={{
                    background: 'linear-gradient(135deg, #fde68a 0%, #d9971a 100%)',
                    transform: 'rotateX(-55deg) rotateY(22deg) rotateZ(18deg) translateZ(14px)',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
                  }}
                />
                {/* Bow Loop Back-Left */}
                <div
                  className="absolute -left-8 -top-6 h-8 w-10 rounded-full border-[4px] border-amber-300/90"
                  style={{
                    background: 'linear-gradient(135deg, #f5c451 0%, #b57710 100%)',
                    transform: 'rotateX(-70deg) rotateZ(-42deg) translateZ(10px)',
                  }}
                />
                {/* Bow Loop Back-Right */}
                <div
                  className="absolute -right-8 -top-6 h-8 w-10 rounded-full border-[4px] border-amber-300/90"
                  style={{
                    background: 'linear-gradient(135deg, #f5c451 0%, #b57710 100%)',
                    transform: 'rotateX(-70deg) rotateZ(42deg) translateZ(10px)',
                  }}
                />
                {/* Center Ribbon Knot */}
                <div
                  className="relative h-6 w-6 rounded-full border border-amber-100"
                  style={{
                    background: 'radial-gradient(circle at 35% 35%, #fff7d6 0%, #f5c451 55%, #a86c0e 100%)',
                    transform: 'translateZ(18px)',
                    boxShadow: '0 4px 10px rgba(0,0,0,0.45)',
                  }}
                />
              </div>
            </div>

            {/* Lid Front Skirt */}
            <div
              className="absolute inset-0 overflow-hidden rounded-[6px] border border-white/20"
              style={{
                transform: `translateZ(${lidHalf}px)`,
                background: 'linear-gradient(180deg, #e63946 0%, #a51626 100%)',
                boxShadow: '0 6px 14px rgba(0,0,0,0.35)',
              }}
            >
              <div
                className="absolute inset-y-0 left-1/2 -translate-x-1/2"
                style={{
                  width: ribbonWidth,
                  background: 'linear-gradient(90deg, #c98d1a 0%, #fff0b8 50%, #c98d1a 100%)',
                }}
              />
            </div>

            {/* Lid Back Skirt */}
            <div
              className="absolute inset-0 overflow-hidden rounded-[6px]"
              style={{
                transform: `rotateY(180deg) translateZ(${lidHalf}px)`,
                background: '#730f1a',
              }}
            >
              <div
                className="absolute inset-y-0 left-1/2 -translate-x-1/2"
                style={{
                  width: ribbonWidth,
                  background: '#b87d16',
                }}
              />
            </div>

            {/* Lid Right Skirt */}
            <div
              className="absolute inset-0 overflow-hidden rounded-[6px]"
              style={{
                transform: `rotateY(90deg) translateZ(${lidHalf}px)`,
                background: 'linear-gradient(180deg, #c41d2e 0%, #7d0f1d 100%)',
              }}
            >
              <div
                className="absolute inset-y-0 left-1/2 -translate-x-1/2"
                style={{
                  width: ribbonWidth,
                  background: 'linear-gradient(90deg, #b37a14 0%, #f7d678 50%, #a66f10 100%)',
                }}
              />
            </div>

            {/* Lid Left Skirt */}
            <div
              className="absolute inset-0 overflow-hidden rounded-[6px] border border-white/15"
              style={{
                transform: `rotateY(-90deg) translateZ(${lidHalf}px)`,
                background: 'linear-gradient(180deg, #ed4252 0%, #b01828 100%)',
              }}
            >
              <div
                className="absolute inset-y-0 left-1/2 -translate-x-1/2"
                style={{
                  width: ribbonWidth,
                  background: 'linear-gradient(90deg, #c98d1a 0%, #fff0b8 50%, #c98d1a 100%)',
                }}
              />
            </div>
          </motion.div>
        </motion.div>
      </motion.div>
    </div>
  );
}
