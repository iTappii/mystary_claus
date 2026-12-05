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

const BURST_COLORS = ['#FFF7D6', '#FDE68A', '#F5C451', '#FBBF24', '#F87171', '#FFFFFF'];

export function GiftBox3D({ state = 'idle', size = 144, onTap }: GiftBox3DProps) {
  const prefersReducedMotion = useReducedMotion();
  const [rot, setRot] = useState({ x: -20, y: -32 });
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    baseX: -20,
    baseY: -32,
    moved: false,
  });

  const half = size / 2;
  const seamHalf = half - 0.5; // Eliminates subpixel hairline gaps between 3D faces
  const lidSize = size + 10;
  const lidHalf = lidSize / 2;
  const lidSeamHalf = lidHalf - 0.5;
  const lidHeight = Math.round(size * 0.23);
  const ribbonWidth = Math.round(size * 0.18);

  const particles = useMemo<BurstParticle[]>(() => {
    return Array.from({ length: 32 }, (_, i) => {
      const spread = (i / 31 - 0.5) * 250;
      const arcY = -120 - (i % 6) * 32;
      return {
        id: i,
        x: Math.round(spread + Math.sin(i * 2.1) * 20),
        y: Math.round(arcY),
        size: 4 + (i % 4) * 2.5,
        color: BURST_COLORS[i % BURST_COLORS.length],
        delay: (i % 8) * 0.04,
        rotate: (i % 2 === 0 ? 1 : -1) * (140 + i * 16),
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
      x: Math.max(-42, Math.min(6, dragRef.current.baseX - dy * 0.32)),
      y: dragRef.current.baseY + dx * 0.5,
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

  const vRibbonStyle = {
    width: ribbonWidth,
    background:
      'linear-gradient(90deg, #b87c14 0%, #f5c451 22%, #fff3c4 50%, #f5c451 78%, #a66c0d 100%)',
    boxShadow: '0 0 10px rgba(0, 0, 0, 0.25)',
  };

  const hRibbonStyle = {
    height: Math.round(ribbonWidth * 0.85),
    background:
      'linear-gradient(180deg, #fff3c4 0%, #f5c451 45%, #c98d1a 88%, #9e670b 100%)',
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.28)',
  };

  return (
    <div
      className="relative flex select-none items-center justify-center touch-none cursor-grab active:cursor-grabbing"
      style={{ width: size * 2.15, height: size * 1.98 }}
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
            ? { scale: 1.95, opacity: 1 }
            : isCharging
              ? { scale: 1.28, opacity: 0.92 }
              : { scale: [0.96, 1.08, 0.96], opacity: [0.55, 0.8, 0.55] }
        }
        transition={
          isOpening
            ? { duration: 0.85, ease: [0.22, 1, 0.36, 1] }
            : { duration: 4.5, repeat: Infinity, ease: 'easeInOut' }
        }
        className="pointer-events-none absolute rounded-full blur-3xl"
        style={{
          width: size * 1.7,
          height: size * 1.7,
          background: isOpening
            ? 'radial-gradient(circle, rgba(255,236,158,0.92) 0%, rgba(245,196,81,0.48) 38%, rgba(230,57,70,0.18) 70%, transparent 100%)'
            : 'radial-gradient(circle, rgba(245,196,81,0.34) 0%, rgba(214,40,57,0.22) 48%, transparent 74%)',
        }}
      />

      {/* Volumetric God-Rays erupting when Gift Opens */}
      <AnimatePresence>
        {isOpening && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.25 }}
            animate={{ opacity: 1, scale: 1.28 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
            className="gift-rays pointer-events-none absolute left-1/2 top-[44%] z-10"
            style={{ width: size * 3.2, height: size * 3.2 }}
          />
        )}
      </AnimatePresence>

      {/* Upward Warm Light Cone from inside box */}
      <AnimatePresence>
        {isOpening && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scaleY: 0.08, scaleX: 0.45 }}
            animate={{ opacity: [0, 1, 0.92], scaleY: 1, scaleX: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute bottom-[43%] left-1/2 z-20 -translate-x-1/2 origin-bottom blur-xl"
            style={{
              width: size * 1.65,
              height: size * 1.9,
              background:
                'linear-gradient(180deg, rgba(255,250,210,0) 0%, rgba(255,232,140,0.72) 55%, rgba(255,255,245,1) 100%)',
              clipPath: 'polygon(10% 0%, 90% 0%, 66% 100%, 34% 100%)',
            }}
          />
        )}
      </AnimatePresence>

      {/* Gentle Floating Sparkles in Idle */}
      {!isOpening && !prefersReducedMotion && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {[
            { top: '14%', left: '20%', delay: '0s', size: 12 },
            { top: '22%', right: '18%', delay: '0.9s', size: 10 },
            { bottom: '24%', left: '16%', delay: '1.7s', size: 9 },
            { bottom: '18%', right: '22%', delay: '2.4s', size: 11 },
            { top: '10%', left: '52%', delay: '1.3s', size: 8 },
          ].map((sp, i) => (
            <span
              key={i}
              className="gift-sparkle absolute text-amber-200 drop-shadow-[0_0_6px_rgba(253,230,138,0.85)]"
              style={{
                top: sp.top,
                left: sp.left,
                right: sp.right,
                bottom: sp.bottom,
                animationDelay: sp.delay,
                fontSize: `${sp.size}px`,
              }}
            >
              ✦
            </span>
          ))}
        </div>
      )}

      {/* Celebratory Rising Stardust & Confetti Burst */}
      <AnimatePresence>
        {isOpening && !prefersReducedMotion && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-[46%] z-30"
          >
            {particles.map((p) => (
              <motion.span
                key={p.id}
                initial={{ x: 0, y: 0, opacity: 0, scale: 0.2, rotate: 0 }}
                animate={{
                  x: p.x,
                  y: [0, p.y, p.y + 38],
                  opacity: [0, 1, 1, 0],
                  scale: [0.3, 1.3, 0.75],
                  rotate: p.rotate,
                }}
                transition={{
                  duration: 1.85,
                  delay: p.delay,
                  ease: [0.16, 1, 0.3, 1],
                }}
                style={{
                  position: 'absolute',
                  width: p.size,
                  height: p.id % 3 === 0 ? p.size : p.size * 0.65,
                  borderRadius: p.id % 3 === 0 ? '9999px' : '2px',
                  backgroundColor: p.color,
                  boxShadow: `0 0 12px ${p.color}`,
                }}
              />
            ))}
          </div>
        )}
      </AnimatePresence>

      {/* Soft Elliptical Ground Shadow */}
      <motion.div
        aria-hidden="true"
        animate={
          isOpening
            ? { scale: 1.18, opacity: 0.28 }
            : { scale: [0.92, 1.04, 0.92], opacity: [0.48, 0.3, 0.48] }
        }
        transition={{ duration: 4.4, repeat: isOpening ? 0 : Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute bottom-5 h-7 rounded-full bg-black/65 blur-lg"
        style={{ width: size * 1.12 }}
      />

      {/* 3D Perspective Stage */}
      <motion.div
        animate={
          isOpening
            ? { y: 18, scale: 1.03 }
            : isCharging
              ? { y: [0, -5, 2, -4, 0], rotateZ: [0, -2, 2, -1.5, 0], scale: [1, 1.04, 0.99, 1.03, 1] }
              : prefersReducedMotion
                ? { y: 0 }
                : { y: [-7, 7, -7] }
        }
        transition={
          isOpening
            ? { duration: 0.75, ease: [0.22, 1, 0.36, 1] }
            : isCharging
              ? { duration: 0.48, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 4.4, repeat: Infinity, ease: 'easeInOut' }
        }
        style={{ perspective: '950px', width: size, height: size }}
        className="relative z-20"
      >
        <motion.div
          animate={{
            rotateX: isOpening ? -22 : rot.x,
            rotateY: isOpening
              ? -28
              : prefersReducedMotion
                ? rot.y
                : [rot.y - 10, rot.y + 10, rot.y - 10],
          }}
          transition={
            isOpening
              ? { duration: 0.8, ease: [0.22, 1, 0.36, 1] }
              : {
                  rotateX: { type: 'spring', stiffness: 100, damping: 18 },
                  rotateY: { duration: 9, repeat: Infinity, ease: 'easeInOut' },
                }
          }
          style={{
            width: size,
            height: size,
            transformStyle: 'preserve-3d',
            position: 'relative',
          }}
        >
          {/* === SEAMLESS 3D CUBE BODY FACES (Zero Corner Gaps) === */}
          {/* Front Face */}
          <div
            className="absolute inset-0 overflow-hidden"
            style={{
              transform: `translateZ(${seamHalf}px)`,
              background: 'linear-gradient(160deg, #dc2638 0%, #a51626 58%, #730d19 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -2px 12px rgba(0,0,0,0.35)',
            }}
          >
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2" style={hRibbonStyle} />
          </div>

          {/* Back Face */}
          <div
            className="absolute inset-0 overflow-hidden"
            style={{
              transform: `rotateY(180deg) translateZ(${seamHalf}px)`,
              background: 'linear-gradient(160deg, #8b1322 0%, #560912 100%)',
            }}
          >
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2" style={hRibbonStyle} />
          </div>

          {/* Right Face */}
          <div
            className="absolute inset-0 overflow-hidden"
            style={{
              transform: `rotateY(90deg) translateZ(${seamHalf}px)`,
              background: 'linear-gradient(165deg, #b51b2b 0%, #7d0f1d 62%, #550913 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12), inset 0 -2px 12px rgba(0,0,0,0.4)',
            }}
          >
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2" style={hRibbonStyle} />
          </div>

          {/* Left Face */}
          <div
            className="absolute inset-0 overflow-hidden"
            style={{
              transform: `rotateY(-90deg) translateZ(${seamHalf}px)`,
              background: 'linear-gradient(165deg, #e53848 0%, #ad1929 60%, #7c101d 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -2px 10px rgba(0,0,0,0.3)',
            }}
          >
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2" style={hRibbonStyle} />
          </div>

          {/* Bottom Face */}
          <div
            className="absolute inset-0"
            style={{
              transform: `rotateX(-90deg) translateZ(${seamHalf}px)`,
              background: '#3d060c',
            }}
          />

          {/* Glowing Inner Core (Radiant Gold when Lid Opens) */}
          <div
            className="absolute inset-0 transition-all duration-700"
            style={{
              transform: `rotateX(90deg) translateZ(${seamHalf - 1}px)`,
              background: isOpening
                ? 'radial-gradient(circle, #ffffff 0%, #fff4bd 35%, #f5c451 75%, #b45309 100%)'
                : 'radial-gradient(circle, #fde68a 0%, #7c131f 80%)',
              boxShadow: isOpening
                ? '0 0 70px 28px rgba(255, 230, 138, 0.95)'
                : isCharging
                  ? '0 0 28px 8px rgba(245, 196, 81, 0.65)'
                  : 'none',
            }}
          />

          {/* === SEAMLESS ARTICULATED 3D LID + SCULPTURAL 3D BOW === */}
          <motion.div
            animate={
              isOpening
                ? {
                    y: -size * 0.64,
                    z: -size * 0.24,
                    rotateX: 50,
                    rotateZ: -15,
                    opacity: 0.96,
                  }
                : isCharging
                  ? { y: [-2, -10, -2], rotateZ: [-1.5, 1.5, -1.5] }
                  : { y: 0, z: 0, rotateX: 0, rotateZ: 0, opacity: 1 }
            }
            transition={
              isOpening
                ? { type: 'spring', stiffness: 78, damping: 14 }
                : isCharging
                  ? { duration: 0.38, repeat: Infinity }
                  : { type: 'spring', stiffness: 110, damping: 18 }
            }
            style={{
              position: 'absolute',
              left: -5,
              top: -(lidHeight - 6),
              width: lidSize,
              height: lidHeight,
              transformStyle: 'preserve-3d',
            }}
          >
            {/* Lid Top Plane */}
            <div
              className="absolute"
              style={{
                width: lidSize,
                height: lidSize,
                top: -(lidHalf - lidHeight / 2),
                transform: `rotateX(90deg) translateZ(${lidHeight / 2 - 0.5}px)`,
                background: 'linear-gradient(135deg, #f24b5b 0%, #be1b2c 58%, #8f1220 100%)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.32), inset 0 0 18px rgba(0,0,0,0.18)',
                transformStyle: 'preserve-3d',
              }}
            >
              {/* Crossed Ribbons on Lid Top */}
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
              <div
                className="absolute inset-x-0 top-1/2 -translate-y-1/2"
                style={{ ...hRibbonStyle, height: ribbonWidth }}
              />

              {/* Sculptural 3D Multi-Loop Golden Bow standing upright off the lid */}
              <div
                className="absolute left-1/2 top-1/2"
                style={{
                  transform: 'translate(-50%, -50%) translateZ(2px)',
                  transformStyle: 'preserve-3d',
                }}
              >
                {/* 4 Upright 3D Arched Ribbon Loops */}
                {[0, 90, 180, 270].map((deg) => (
                  <div
                    key={deg}
                    className="absolute left-1/2 top-1/2"
                    style={{
                      transform: `translate(-50%, -50%) rotateZ(${deg + 45}deg)`,
                      transformStyle: 'preserve-3d',
                    }}
                  >
                    <div
                      style={{
                        width: Math.round(size * 0.3),
                        height: Math.round(size * 0.2),
                        borderRadius: '9999px 9999px 40% 40%',
                        border: '5px solid #fde68a',
                        background:
                          'linear-gradient(145deg, rgba(255,243,196,0.92) 0%, rgba(245,196,81,0.85) 55%, rgba(180,118,16,0.92) 100%)',
                        transform: 'translateX(14px) rotateX(-64deg) rotateY(-14deg) translateZ(14px)',
                        boxShadow: '0 6px 14px rgba(0,0,0,0.32)',
                      }}
                    />
                  </div>
                ))}

                {/* Central Satin Bow Knot */}
                <div
                  className="relative rounded-full"
                  style={{
                    width: Math.round(size * 0.17),
                    height: Math.round(size * 0.17),
                    background:
                      'radial-gradient(circle at 35% 32%, #fff9db 0%, #f5c451 55%, #a86c0e 100%)',
                    transform: 'translateZ(18px)',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.45), inset 0 1px 2px rgba(255,255,255,0.8)',
                  }}
                />
              </div>
            </div>

            {/* Lid Front Skirt */}
            <div
              className="absolute inset-0 overflow-hidden"
              style={{
                transform: `translateZ(${lidSeamHalf}px)`,
                background: 'linear-gradient(180deg, #eb3e4e 0%, #a81626 100%)',
                boxShadow: '0 8px 16px rgba(0,0,0,0.38), inset 0 1px 0 rgba(255,255,255,0.28)',
              }}
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            </div>

            {/* Lid Back Skirt */}
            <div
              className="absolute inset-0 overflow-hidden"
              style={{
                transform: `rotateY(180deg) translateZ(${lidSeamHalf}px)`,
                background: '#730f1a',
              }}
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            </div>

            {/* Lid Right Skirt */}
            <div
              className="absolute inset-0 overflow-hidden"
              style={{
                transform: `rotateY(90deg) translateZ(${lidSeamHalf}px)`,
                background: 'linear-gradient(180deg, #c41d2e 0%, #7d0f1d 100%)',
                boxShadow: '0 8px 14px rgba(0,0,0,0.35)',
              }}
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            </div>

            {/* Lid Left Skirt */}
            <div
              className="absolute inset-0 overflow-hidden"
              style={{
                transform: `rotateY(-90deg) translateZ(${lidSeamHalf}px)`,
                background: 'linear-gradient(180deg, #f24656 0%, #b31929 100%)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22)',
              }}
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            </div>
          </motion.div>
        </motion.div>
      </motion.div>
    </div>
  );
}
