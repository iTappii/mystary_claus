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
  const [rot, setRot] = useState({ x: -24, y: -34 });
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

  const half = size / 2;
  const seamHalf = half - 0.5;
  const ribbonWidth = Math.round(size * 0.18);

  const particles = useMemo<BurstParticle[]>(() => {
    return Array.from({ length: 30 }, (_, i) => {
      const spread = (i / 29 - 0.5) * 240;
      const arcY = -125 - (i % 6) * 30;
      return {
        id: i,
        x: Math.round(spread + Math.sin(i * 2.1) * 18),
        y: Math.round(arcY),
        size: 4 + (i % 4) * 2.5,
        color: BURST_COLORS[i % BURST_COLORS.length],
        delay: 0.34 + (i % 7) * 0.045,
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
      x: Math.max(-44, Math.min(4, dragRef.current.baseX - dy * 0.32)),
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
    boxShadow: '0 0 8px rgba(0, 0, 0, 0.22)',
  };

  const hRibbonStyle = {
    height: Math.round(ribbonWidth * 0.85),
    background:
      'linear-gradient(180deg, #fff3c4 0%, #f5c451 45%, #c98d1a 88%, #9e670b 100%)',
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.25)',
  };

  // Smooth spring timing for the 4 hinged flaps unfolding outward
  const flapTransition = {
    duration: 0.72,
    ease: [0.22, 1, 0.36, 1] as const,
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
      {/* Ambient Radial Back Glow (intensifies AFTER flaps open) */}
      <motion.div
        aria-hidden="true"
        animate={
          isOpening
            ? { scale: 1.95, opacity: 1 }
            : isCharging
              ? { scale: 1.25, opacity: 0.9 }
              : { scale: [0.95, 1.07, 0.95], opacity: [0.5, 0.78, 0.5] }
        }
        transition={
          isOpening
            ? { duration: 0.9, delay: 0.28, ease: [0.22, 1, 0.36, 1] }
            : { duration: 4.5, repeat: Infinity, ease: 'easeInOut' }
        }
        className="pointer-events-none absolute rounded-full blur-3xl"
        style={{
          width: size * 1.7,
          height: size * 1.7,
          background: isOpening
            ? 'radial-gradient(circle, rgba(255,238,162,0.92) 0%, rgba(245,196,81,0.5) 38%, rgba(230,57,70,0.18) 70%, transparent 100%)'
            : 'radial-gradient(circle, rgba(245,196,81,0.32) 0%, rgba(214,40,57,0.2) 48%, transparent 74%)',
        }}
      />

      {/* Volumetric God-Rays erupting dead-center AFTER the 4 flaps open */}
      <AnimatePresence>
        {isOpening && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.25 }}
            animate={{ opacity: 1, scale: 1.18 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.85, delay: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute z-10"
            style={{
              width: size * 2.9,
              height: size * 2.9,
              left: '50%',
              top: '44%',
              marginLeft: -(size * 2.9) / 2,
              marginTop: -(size * 2.9) / 2,
            }}
          >
            <div className="gift-rays h-full w-full" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Upward Soft Feathered Golden Light Cone rising dead-center out of the opened box */}
      <AnimatePresence>
        {isOpening && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scaleY: 0.1, scaleX: 0.45 }}
            animate={{ opacity: 0.95, scaleY: 1, scaleX: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.8, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute z-30 origin-bottom blur-2xl"
            style={{
              width: size * 1.45,
              height: size * 1.65,
              left: '50%',
              bottom: '46%',
              marginLeft: -(size * 1.45) / 2,
              background:
                'radial-gradient(ellipse 60% 85% at 50% 92%, rgba(255,252,224,0.95) 0%, rgba(255,228,132,0.72) 38%, rgba(245,196,81,0.28) 68%, rgba(245,196,81,0) 100%)',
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

      {/* Celebratory Rising Stardust Burst (after flaps swing open) */}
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
                  scale: [0.3, 1.25, 0.7],
                  rotate: p.rotate,
                }}
                transition={{
                  duration: 1.8,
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
            ? { scale: 1.22, opacity: 0.3 }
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
            ? { y: 14, scale: 1.02 }
            : isCharging
              ? { y: [0, -5, 2, -4, 0], rotateZ: [0, -2, 2, -1.5, 0], scale: [1, 1.04, 0.99, 1.03, 1] }
              : prefersReducedMotion
                ? { y: 0 }
                : { y: [-7, 7, -7] }
        }
        transition={
          isOpening
            ? { duration: 0.7, ease: [0.22, 1, 0.36, 1] }
            : isCharging
              ? { duration: 0.48, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 4.4, repeat: Infinity, ease: 'easeInOut' }
        }
        style={{ perspective: '950px', width: size, height: size }}
        className="relative z-20"
      >
        <motion.div
          animate={{
            rotateX: isOpening ? -28 : rot.x,
            rotateY: isOpening
              ? -36
              : prefersReducedMotion
                ? rot.y
                : [rot.y - 10, rot.y + 10, rot.y - 10],
          }}
          transition={
            isOpening
              ? { duration: 0.75, ease: [0.22, 1, 0.36, 1] }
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
          {/* === 4 SIDE WALLS OF THE GIFT BOX === */}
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

          {/* Glowing Inner Core (deep inside top opening, illuminates as flaps swing open) */}
          <motion.div
            animate={{
              opacity: isOpening ? 1 : 0.2,
            }}
            transition={{ duration: 0.65, delay: isOpening ? 0.2 : 0 }}
            className="absolute inset-0"
            style={{
              transform: `rotateX(90deg) translateZ(${seamHalf - 3}px)`,
              background:
                'radial-gradient(circle, #ffffff 0%, #fff4bd 34%, #f5c451 72%, #9a3412 100%)',
              boxShadow: isOpening ? '0 0 65px 24px rgba(255, 232, 140, 0.95)' : 'none',
            }}
          />

          {/* === TOP PLANE CONTAINING 4 HINGED FLAPS THAT OPEN OUTWARD FROM ALL 4 SIDES === */}
          <div
            className="absolute inset-0"
            style={{
              transform: `rotateX(90deg) translateZ(${seamHalf}px)`,
              transformStyle: 'preserve-3d',
            }}
          >
            {/* 1. BACK FLAP (hinged at top edge y=0, swings backward outward) */}
            <motion.div
              animate={{ rotateX: isOpening ? 132 : 0 }}
              transition={flapTransition}
              className="absolute left-0 top-0 overflow-hidden"
              style={{
                width: size,
                height: half,
                transformOrigin: 'top center',
                background: 'linear-gradient(180deg, #b91c2c 0%, #e13244 100%)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), inset 0 -1px 0 rgba(0,0,0,0.25)',
                transformStyle: 'preserve-3d',
              }}
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            </motion.div>

            {/* 2. FRONT FLAP (hinged at bottom edge y=size, swings forward outward) */}
            <motion.div
              animate={{ rotateX: isOpening ? -132 : 0 }}
              transition={flapTransition}
              className="absolute bottom-0 left-0 overflow-hidden"
              style={{
                width: size,
                height: half,
                transformOrigin: 'bottom center',
                background: 'linear-gradient(180deg, #e53848 0%, #b51b2b 100%)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -1px 0 rgba(0,0,0,0.3)',
                transformStyle: 'preserve-3d',
              }}
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={vRibbonStyle} />
            </motion.div>

            {/* 3. LEFT FLAP (hinged at left edge x=0, swings left outward) */}
            <motion.div
              animate={{ rotateY: isOpening ? -132 : 0 }}
              transition={{ ...flapTransition, delay: isOpening ? 0.06 : 0 }}
              className="absolute left-0 top-0 overflow-hidden"
              style={{
                width: half,
                height: size,
                transformOrigin: 'left center',
                transform: 'translateZ(0.6px)',
                background: 'linear-gradient(90deg, #dc2638 0%, #f04656 100%)',
                boxShadow: 'inset 1px 0 0 rgba(255,255,255,0.25), inset -1px 0 0 rgba(0,0,0,0.22)',
                transformStyle: 'preserve-3d',
              }}
            >
              <div
                className="absolute inset-x-0 top-1/2 -translate-y-1/2"
                style={{ ...hRibbonStyle, height: ribbonWidth }}
              />
            </motion.div>

            {/* 4. RIGHT FLAP (hinged at right edge x=size, swings right outward) */}
            <motion.div
              animate={{ rotateY: isOpening ? 132 : 0 }}
              transition={{ ...flapTransition, delay: isOpening ? 0.06 : 0 }}
              className="absolute right-0 top-0 overflow-hidden"
              style={{
                width: half,
                height: size,
                transformOrigin: 'right center',
                transform: 'translateZ(0.6px)',
                background: 'linear-gradient(90deg, #e03445 0%, #a51626 100%)',
                boxShadow: 'inset -1px 0 0 rgba(255,255,255,0.18), inset 1px 0 0 rgba(0,0,0,0.25)',
                transformStyle: 'preserve-3d',
              }}
            >
              <div
                className="absolute inset-x-0 top-1/2 -translate-y-1/2"
                style={{ ...hRibbonStyle, height: ribbonWidth }}
              />
            </motion.div>

            {/* Sculptural 3D Multi-Loop Golden Bow on Top Center (dissolves gracefully as flaps open) */}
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
              {/* Outer lush layer: 4 big diagonal loops */}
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
                        'linear-gradient(145deg, rgba(255,248,214,0.98) 0%, rgba(245,196,81,0.94) 50%, rgba(168,104,12,0.97) 100%)',
                      transform: 'translateX(22px) rotateX(-52deg) rotateY(-8deg) translateZ(20px)',
                      boxShadow: '0 10px 20px rgba(0,0,0,0.38)',
                    }}
                  />
                </div>
              ))}
              {/* Inner puffy crown layer: 4 cardinal raised loops */}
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
                        'linear-gradient(145deg, rgba(255,251,226,0.98) 0%, rgba(250,204,88,0.94) 52%, rgba(180,116,16,0.96) 100%)',
                      transform: 'translateX(15px) rotateX(-64deg) rotateY(-10deg) translateZ(25px)',
                      boxShadow: '0 6px 14px rgba(0,0,0,0.32)',
                    }}
                  />
                </div>
              ))}
              {[28, -28].map((tailDeg) => (
                <div
                  key={tailDeg}
                  className="absolute left-1/2 top-1/2"
                  style={{
                    transform: `translate(-50%, -50%) rotateZ(${tailDeg + 90}deg)`,
                    transformStyle: 'preserve-3d',
                  }}
                >
                  <div
                    style={{
                      width: Math.round(size * 0.4),
                      height: Math.round(size * 0.13),
                      borderRadius: '4px 9999px 9999px 4px',
                      background:
                        'linear-gradient(90deg, #b87410 0%, #f5c451 45%, #fff0b3 85%, #d99b26 100%)',
                      transform: 'translateX(26px) rotateX(-14deg) translateZ(7px)',
                      boxShadow: '0 5px 12px rgba(0,0,0,0.3)',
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
                  boxShadow: '0 6px 16px rgba(0,0,0,0.5), inset 0 1px 3px rgba(255,255,255,0.9)',
                }}
              />
            </motion.div>
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}
