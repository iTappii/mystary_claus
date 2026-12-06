import { PointerEvent, useEffect, useMemo, useRef } from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from 'framer-motion';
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

  // MotionValues drive 3D rotation directly on the compositor with ZERO React re-renders!
  const rotX = useMotionValue(-24);
  const rotY = useMotionValue(-34);
  const idleAnimRef = useRef<ReturnType<typeof animate> | null>(null);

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
    baseX: -24,
    baseY: -34,
    moved: false,
  });

  const isOpening = state === 'opening';
  const isCharging = state === 'charging';

  // Gentle idle sway (pauses while dragging, smoothly resets on opening)
  useEffect(() => {
    idleAnimRef.current?.stop();

    if (isOpening) {
      animate(rotX, -28, { duration: 0.7, ease: [0.22, 1, 0.36, 1] });
      animate(rotY, -36, { duration: 0.7, ease: [0.22, 1, 0.36, 1] });
      return;
    }

    if (prefersReducedMotion) return;

    const baseY = rotY.get();
    idleAnimRef.current = animate(rotY, [baseY - 9, baseY + 9, baseY - 9], {
      duration: 9,
      repeat: Infinity,
      ease: 'easeInOut',
    });

    return () => {
      idleAnimRef.current?.stop();
    };
  }, [isOpening, prefersReducedMotion, rotX, rotY]);

  const half = size / 2;
  const seamHalf = half - 0.5;
  const ribbonWidth = Math.round(size * 0.18);

  const particles = useMemo<BurstParticle[]>(() => {
    return Array.from({ length: 20 }, (_, i) => {
      const spread = (i / 19 - 0.5) * 230;
      const arcY = -120 - (i % 5) * 28;
      return {
        id: i,
        x: Math.round(spread + Math.sin(i * 2.1) * 16),
        y: Math.round(arcY),
        size: 4 + (i % 4) * 2.5,
        color: BURST_COLORS[i % BURST_COLORS.length],
        delay: 0.32 + (i % 6) * 0.045,
        rotate: (i % 2 === 0 ? 1 : -1) * (140 + i * 16),
      };
    });
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (isOpening) return;
    idleAnimRef.current?.stop();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      baseX: rotX.get(),
      baseY: rotY.get(),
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
    rotX.set(Math.max(-44, Math.min(4, dragRef.current.baseX - dy * 0.34)));
    rotY.set(dragRef.current.baseY + dx * 0.55);
  };

  const restartIdleSway = () => {
    if (!isOpening && !prefersReducedMotion) {
      const curY = rotY.get();
      idleAnimRef.current = animate(rotY, [curY, curY + 10, curY - 10, curY], {
        duration: 10,
        repeat: Infinity,
        ease: 'easeInOut',
      });
    }
  };

  const handlePointerUp = () => {
    if (!dragRef.current.active) return;
    const wasTap = !dragRef.current.moved;
    dragRef.current.active = false;
    if (wasTap) {
      triggerHaptic('light');
      onTap?.();
    }
    restartIdleSway();
  };

  const handlePointerCancel = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    restartIdleSway();
  };

  const vRibbonStyle = {
    width: ribbonWidth,
    background:
      'linear-gradient(90deg, #b87c14 0%, #f5c451 22%, #fff3c4 50%, #f5c451 78%, #a66c0d 100%)',
  };

  const hRibbonStyle = {
    height: Math.round(ribbonWidth * 0.85),
    background:
      'linear-gradient(180deg, #fff3c4 0%, #f5c451 45%, #c98d1a 88%, #9e670b 100%)',
  };

  const flapTransition = {
    duration: 0.7,
    ease: [0.22, 1, 0.36, 1] as const,
  };

  return (
    <div
      className="relative flex select-none items-center justify-center touch-none cursor-grab active:cursor-grabbing"
      style={{ width: size * 2.1, height: size * 1.95 }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      role="img"
      aria-label="3D Gift Box"
    >
      {/* Lightweight Ambient Radial Back Glow (pure gradient — NO expensive blur filter!) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute rounded-full transition-transform duration-700"
        style={{
          width: size * 2.1,
          height: size * 2.1,
          transform: isOpening ? 'scale(1.35)' : isCharging ? 'scale(1.12)' : 'scale(1)',
          background: isOpening
            ? 'radial-gradient(circle, rgba(255,238,162,0.72) 0%, rgba(245,196,81,0.34) 34%, rgba(230,57,70,0.12) 60%, transparent 74%)'
            : 'radial-gradient(circle, rgba(245,196,81,0.24) 0%, rgba(214,40,57,0.15) 40%, transparent 70%)',
        }}
      />

      {/* Volumetric God-Rays erupting dead-center AFTER the 4 flaps open */}
      <AnimatePresence>
        {isOpening && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.3 }}
            animate={{ opacity: 1, scale: 1.15 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.8, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute z-10"
            style={{
              width: size * 2.7,
              height: size * 2.7,
              left: '50%',
              top: '44%',
              marginLeft: -(size * 2.7) / 2,
              marginTop: -(size * 2.7) / 2,
              willChange: 'transform, opacity',
            }}
          >
            <div className="gift-rays h-full w-full" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Upward Golden Light Cone rising out of the opened box (pure radial gradient) */}
      <AnimatePresence>
        {isOpening && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scaleY: 0.15, scaleX: 0.5 }}
            animate={{ opacity: 0.92, scaleY: 1, scaleX: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.75, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute z-30 origin-bottom"
            style={{
              width: size * 1.5,
              height: size * 1.65,
              left: '50%',
              bottom: '46%',
              marginLeft: -(size * 1.5) / 2,
              background:
                'radial-gradient(ellipse 55% 80% at 50% 92%, rgba(255,252,224,0.88) 0%, rgba(255,228,132,0.52) 38%, rgba(245,196,81,0.16) 66%, transparent 82%)',
              willChange: 'transform, opacity',
            }}
          />
        )}
      </AnimatePresence>

      {/* Gentle Floating Sparkles in Idle */}
      {!isOpening && !prefersReducedMotion && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {[
            { top: '14%', left: '20%', delay: '0s', size: 11 },
            { top: '22%', right: '18%', delay: '0.9s', size: 10 },
            { bottom: '24%', left: '16%', delay: '1.7s', size: 9 },
            { bottom: '18%', right: '22%', delay: '2.4s', size: 10 },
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
                fontSize: `${sp.size}px`,
              }}
            >
              ✦
            </span>
          ))}
        </div>
      )}

      {/* Celebratory Rising Stardust Burst */}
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
                  y: [0, p.y, p.y + 36],
                  opacity: [0, 1, 1, 0],
                  scale: [0.3, 1.2, 0.7],
                  rotate: p.rotate,
                }}
                transition={{
                  duration: 1.65,
                  delay: p.delay,
                  ease: [0.16, 1, 0.3, 1],
                }}
                style={{
                  position: 'absolute',
                  width: p.size,
                  height: p.id % 3 === 0 ? p.size : p.size * 0.65,
                  borderRadius: p.id % 3 === 0 ? '9999px' : '2px',
                  backgroundColor: p.color,
                  willChange: 'transform, opacity',
                }}
              />
            ))}
          </div>
        )}
      </AnimatePresence>

      {/* Soft Elliptical Ground Shadow (pure gradient — NO blur filter!) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-4 h-9 rounded-full"
        style={{
          width: size * 1.35,
          background:
            'radial-gradient(ellipse at center, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0.22) 48%, transparent 74%)',
        }}
      />

      {/* 3D Perspective Stage */}
      <motion.div
        animate={
          isOpening
            ? { y: 14, scale: 1.02 }
            : isCharging
              ? { y: [0, -5, 2, -4, 0], rotateZ: [0, -2, 2, -1.5, 0], scale: [1, 1.04, 0.99, 1.03, 1] }
              : prefersReducedMotion
                ? { y: 0 }
                : { y: [-6, 6, -6] }
        }
        transition={
          isOpening
            ? { duration: 0.7, ease: [0.22, 1, 0.36, 1] }
            : isCharging
              ? { duration: 0.48, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 4.4, repeat: Infinity, ease: 'easeInOut' }
        }
        style={{
          perspective: '950px',
          width: size,
          height: size,
          willChange: 'transform',
        }}
        className="relative z-20"
      >
        <motion.div
          style={{
            rotateX: rotX,
            rotateY: rotY,
            width: size,
            height: size,
            transformStyle: 'preserve-3d',
            position: 'relative',
            willChange: 'transform',
          }}
        >
          {/* === 4 SIDE WALLS OF THE GIFT BOX === */}
          {/* Front Face */}
          <div
            className="absolute inset-0 overflow-hidden"
            style={{
              transform: `translateZ(${seamHalf}px)`,
              backfaceVisibility: 'hidden',
              background: 'linear-gradient(160deg, #dc2638 0%, #a51626 58%, #730d19 100%)',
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
              backfaceVisibility: 'hidden',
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
              backfaceVisibility: 'hidden',
              background: 'linear-gradient(165deg, #b51b2b 0%, #7d0f1d 62%, #550913 100%)',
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
              backfaceVisibility: 'hidden',
              background: 'linear-gradient(165deg, #e53848 0%, #ad1929 60%, #7c101d 100%)',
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
              backfaceVisibility: 'hidden',
              background: '#3d060c',
            }}
          />

          {/* Glowing Inner Core */}
          <motion.div
            animate={{ opacity: isOpening ? 1 : 0.2 }}
            transition={{ duration: 0.6, delay: isOpening ? 0.2 : 0 }}
            className="absolute inset-0"
            style={{
              transform: `rotateX(90deg) translateZ(${seamHalf - 3}px)`,
              background:
                'radial-gradient(circle, #ffffff 0%, #fff4bd 34%, #f5c451 72%, #9a3412 100%)',
            }}
          />

          {/* === TOP PLANE WITH 4 HINGED FLAPS === */}
          <div
            className="absolute inset-0"
            style={{
              transform: `rotateX(90deg) translateZ(${seamHalf}px)`,
              transformStyle: 'preserve-3d',
            }}
          >
            {/* 1. BACK FLAP */}
            <motion.div
              animate={{ rotateX: isOpening ? 132 : 0 }}
              transition={flapTransition}
              className="absolute left-0 top-0 overflow-hidden"
              style={{
                width: size,
                height: half,
                transformOrigin: 'top center',
                background: 'linear-gradient(180deg, #b91c2c 0%, #e13244 100%)',
                transformStyle: 'preserve-3d',
              }}
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            </motion.div>

            {/* 2. FRONT FLAP */}
            <motion.div
              animate={{ rotateX: isOpening ? -132 : 0 }}
              transition={flapTransition}
              className="absolute bottom-0 left-0 overflow-hidden"
              style={{
                width: size,
                height: half,
                transformOrigin: 'bottom center',
                background: 'linear-gradient(180deg, #e53848 0%, #b51b2b 100%)',
                transformStyle: 'preserve-3d',
              }}
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            </motion.div>

            {/* 3. LEFT FLAP */}
            <motion.div
              animate={{ rotateY: isOpening ? -132 : 0 }}
              transition={{ ...flapTransition, delay: isOpening ? 0.06 : 0 }}
              className="absolute left-0 top-0 overflow-hidden"
              style={{
                width: half,
                height: size,
                transformOrigin: 'left center',
                z: 0.6,
                background: 'linear-gradient(90deg, #dc2638 0%, #f04656 100%)',
                transformStyle: 'preserve-3d',
              }}
            >
              <div
                className="absolute inset-x-0 top-1/2 -translate-y-1/2"
                style={{ ...hRibbonStyle, height: ribbonWidth }}
              />
            </motion.div>

            {/* 4. RIGHT FLAP */}
            <motion.div
              animate={{ rotateY: isOpening ? 132 : 0 }}
              transition={{ ...flapTransition, delay: isOpening ? 0.06 : 0 }}
              className="absolute right-0 top-0 overflow-hidden"
              style={{
                width: half,
                height: size,
                transformOrigin: 'right center',
                z: 0.6,
                background: 'linear-gradient(90deg, #e03445 0%, #a51626 100%)',
                transformStyle: 'preserve-3d',
              }}
            >
              <div
                className="absolute inset-x-0 top-1/2 -translate-y-1/2"
                style={{ ...hRibbonStyle, height: ribbonWidth }}
              />
            </motion.div>

            {/* Sculptural 3D Golden Bow (lightweight — zero heavy boxShadow on loops!) */}
            <motion.div
              animate={
                isOpening
                  ? { opacity: 0, scale: 0.4, z: 42 }
                  : { opacity: 1, scale: 1, z: 2 }
              }
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="pointer-events-none absolute left-1/2 top-1/2"
              style={{
                x: '-50%',
                y: '-50%',
                transformStyle: 'preserve-3d',
              }}
            >
              {[0, 90, 180, 270].map((deg) => (
                <div
                  key={`outer-${deg}`}
                  className="absolute left-1/2 top-1/2"
                  style={{
                    transform: `translate(-50%, -50%) rotateZ(${deg + 45}deg)`,
                    transformStyle: 'preserve-3d',
                  }}
                >
                  <div
                    style={{
                      width: Math.round(size * 0.48),
                      height: Math.round(size * 0.34),
                      borderRadius: '9999px 9999px 44% 44%',
                      border: '6px solid #fde68a',
                      background:
                        'linear-gradient(145deg, #fff8d6 0%, #f5c451 50%, #a8680c 100%)',
                      transform: 'translateX(22px) rotateX(-52deg) rotateY(-8deg) translateZ(20px)',
                    }}
                  />
                </div>
              ))}
              {[0, 90, 180, 270].map((deg) => (
                <div
                  key={`inner-${deg}`}
                  className="absolute left-1/2 top-1/2"
                  style={{
                    transform: `translate(-50%, -50%) rotateZ(${deg}deg)`,
                    transformStyle: 'preserve-3d',
                  }}
                >
                  <div
                    style={{
                      width: Math.round(size * 0.36),
                      height: Math.round(size * 0.25),
                      borderRadius: '9999px 9999px 42% 42%',
                      border: '5px solid #fef08a',
                      background:
                        'linear-gradient(145deg, #fffbe2 0%, #facc58 52%, #b47410 100%)',
                      transform: 'translateX(15px) rotateX(-64deg) rotateY(-10deg) translateZ(25px)',
                    }}
                  />
                </div>
              ))}
              <div
                className="relative rounded-full"
                style={{
                  width: Math.round(size * 0.24),
                  height: Math.round(size * 0.24),
                  background:
                    'radial-gradient(circle at 34% 30%, #fffbeb 0%, #f7cb5e 52%, #a86c0e 100%)',
                  transform: 'translateZ(28px)',
                }}
              />
            </motion.div>
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}
