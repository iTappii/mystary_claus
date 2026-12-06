import { PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Crown, CheckCircle2, Lock, Pencil, Sparkles } from 'lucide-react';
import { Avatar } from './Avatar';
import { triggerHaptic } from '../lib/telegram';

export interface GraphMember {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  isOrganizer: boolean;
  hasWishlist: boolean;
}

export interface GraphExclusion {
  id: string;
  fromMemberId: string;
  toMemberId: string;
}

interface ParticipantsGraphProps {
  members: GraphMember[];
  myMemberId: string | null;
  isOrganizer: boolean;
  groupStatus: 'OPEN' | 'DRAWN' | 'REVEALED';
  exclusions?: GraphExclusion[];
  onEditClick: () => void;
}

interface SimNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
}

const NODE_RADIUS = 20;

const SNOW_SPECKS = [
  { x: 18, y: 26, r: 1.4, o: 0.7 },
  { x: 31, y: 15, r: 1.0, o: 0.55 },
  { x: 46, y: 22, r: 1.6, o: 0.8 },
  { x: 64, y: 14, r: 1.2, o: 0.6 },
  { x: 78, y: 24, r: 1.5, o: 0.75 },
  { x: 85, y: 40, r: 1.1, o: 0.5 },
  { x: 14, y: 45, r: 1.3, o: 0.65 },
  { x: 26, y: 38, r: 0.9, o: 0.45 },
  { x: 54, y: 34, r: 1.2, o: 0.55 },
  { x: 72, y: 37, r: 1.7, o: 0.75 },
  { x: 39, y: 49, r: 1.0, o: 0.5 },
  { x: 62, y: 52, r: 1.4, o: 0.65 },
  { x: 82, y: 58, r: 1.2, o: 0.55 },
  { x: 19, y: 62, r: 1.5, o: 0.7 },
  { x: 33, y: 69, r: 1.1, o: 0.6 },
  { x: 51, y: 66, r: 1.3, o: 0.55 },
  { x: 69, y: 68, r: 1.0, o: 0.5 },
  { x: 44, y: 11, r: 1.1, o: 0.65 },
  { x: 57, y: 19, r: 0.9, o: 0.45 },
  { x: 24, y: 54, r: 1.0, o: 0.5 },
];

function seedRandom(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

function getGlobeBounds(width: number, height: number) {
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) / 2;
  const maxRadius = Math.max(24, radius - NODE_RADIUS - 14);
  // Keep avatars gently above the snowy bottom drift
  const snowFloorY = Math.min(cy + maxRadius * 0.72, height * 0.75);
  return { cx, cy, maxRadius, snowFloorY };
}

function clampToGlobe(x: number, y: number, width: number, height: number) {
  const { cx, cy, maxRadius, snowFloorY } = getGlobeBounds(width, height);
  let clampedX = x;
  let clampedY = Math.min(y, snowFloorY);

  const dx = clampedX - cx;
  const dy = clampedY - cy;
  const distSq = dx * dx + dy * dy;

  if (distSq > maxRadius * maxRadius) {
    const dist = Math.sqrt(distSq) || 1;
    clampedX = cx + (dx / dist) * maxRadius;
    clampedY = Math.min(cy + (dy / dist) * maxRadius, snowFloorY);
  }

  return { x: clampedX, y: clampedY };
}

export function ParticipantsGraph({
  members,
  myMemberId,
  isOrganizer,
  groupStatus,
  onEditClick,
}: ParticipantsGraphProps) {
  const { t } = useTranslation();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 280, height: 280 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [disabledHint, setDisabledHint] = useState(false);

  const nodesRef = useRef<SimNode[]>([]);
  const dragRef = useRef<{ nodeId: string; offsetX: number; offsetY: number } | null>(null);
  const [, setTick] = useState(0);

  // Measure responsive circular dome size
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Synchronize physics nodes when members list or dome size changes
  useEffect(() => {
    const { width, height } = stageSize;
    const { cx, cy, maxRadius } = getGlobeBounds(width, height);
    const existingMap = new Map(nodesRef.current.map((n) => [n.id, n]));

    nodesRef.current = members.map((m, idx) => {
      const prev = existingMap.get(m.id);
      if (prev) {
        const clamped = clampToGlobe(prev.x, prev.y, width, height);
        prev.x = clamped.x;
        prev.y = clamped.y;
        return prev;
      }

      const angle = (idx / Math.max(1, members.length)) * Math.PI * 2 + seedRandom(m.id) * 0.5;
      const ringFactor = members.length > 6 && idx % 2 === 0 ? 0.42 : 0.68;
      const spread = maxRadius * ringFactor;
      const speed = 0.09 + seedRandom(`${m.id}-v`) * 0.07;
      const dir = seedRandom(`${m.id}-d`) * Math.PI * 2;
      const initial = clampToGlobe(
        cx + Math.cos(angle) * spread,
        cy - maxRadius * 0.08 + Math.sin(angle) * spread * 0.85,
        width,
        height,
      );

      return {
        id: m.id,
        x: initial.x,
        y: initial.y,
        vx: Math.cos(dir) * speed,
        vy: Math.sin(dir) * speed,
        phase: seedRandom(`${m.id}-p`) * Math.PI * 2,
      };
    });
  }, [members, stageSize]);

  // Smooth 60fps circular snow-globe physics loop
  useEffect(() => {
    let rafId = 0;
    let frameCount = 0;

    const step = (timeMs: number) => {
      const nodes = nodesRef.current;
      const { width, height } = stageSize;
      const { cx, cy, maxRadius, snowFloorY } = getGlobeBounds(width, height);
      const tSec = timeMs * 0.001;

      // Adapt minimum separation slightly when there are many participants
      const minDist = Math.max(
        NODE_RADIUS * 2.15,
        NODE_RADIUS * 2.65 - Math.max(0, nodes.length - 5) * 1.8,
      );

      // 1. Soft pairwise repulsion so avatars stay comfortably separated
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy;

          if (distSq > 0.01 && distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            const overlap = (minDist - dist) / minDist;
            const push = overlap * 0.022;
            const nx = dx / dist;
            const ny = dy / dist;
            if (dragRef.current?.nodeId !== a.id) {
              a.vx -= nx * push;
              a.vy -= ny * push;
            }
            if (dragRef.current?.nodeId !== b.id) {
              b.vx += nx * push;
              b.vy += ny * push;
            }
          }
        }
      }

      // 2. Gentle floaty drift constrained inside the circular glass dome & above snowbank
      for (const n of nodes) {
        if (dragRef.current?.nodeId === n.id) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }

        // Ultra-smooth harmonic float
        n.vx += Math.cos(tSec * 0.34 + n.phase) * 0.0011;
        n.vy += Math.sin(tSec * 0.29 + n.phase * 1.3) * 0.0011;

        // Gentle viscous damping
        n.vx *= 0.991;
        n.vy *= 0.991;

        // Soft cushion away from circular glass rim & bottom snowbank
        const dxBefore = n.x - cx;
        const dyBefore = n.y - cy;
        const distBefore = Math.hypot(dxBefore, dyBefore);
        if (distBefore > maxRadius - 14 && distBefore > 0.01) {
          const pull = 0.0065;
          n.vx -= (dxBefore / distBefore) * pull;
          n.vy -= (dyBefore / distBefore) * pull;
        }
        if (n.y > snowFloorY - 12) {
          n.vy -= 0.0065;
        }

        // Clamp speed to calm, snow-globe drift
        const speed = Math.hypot(n.vx, n.vy);
        const maxSpeed = 0.22;
        if (speed > maxSpeed) {
          n.vx = (n.vx / speed) * maxSpeed;
          n.vy = (n.vy / speed) * maxSpeed;
        }

        n.x += n.vx;
        n.y += n.vy;

        // Hard circular glass dome boundary with soft tangential bounce
        const dx = n.x - cx;
        const dy = n.y - cy;
        const distSq = dx * dx + dy * dy;
        if (distSq > maxRadius * maxRadius) {
          const dist = Math.sqrt(distSq) || 1;
          const nx = dx / dist;
          const ny = dy / dist;
          n.x = cx + nx * maxRadius;
          n.y = cy + ny * maxRadius;

          const outwardVel = n.vx * nx + n.vy * ny;
          if (outwardVel > 0) {
            n.vx -= 1.65 * outwardVel * nx;
            n.vy -= 1.65 * outwardVel * ny;
          }
        }

        // Keep above the snowy bottom drift
        if (n.y > snowFloorY) {
          n.y = snowFloorY;
          n.vy = -Math.abs(n.vy) * 0.6;
        }
      }

      frameCount++;
      setTick(frameCount);
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [stageSize]);

  const handleNodePointerDown = (nodeId: string, e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const node = nodesRef.current.find((n) => n.id === nodeId);
    if (!node) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      nodeId,
      offsetX: e.clientX - rect.left - node.x,
      offsetY: e.clientY - rect.top - node.y,
    };
    setSelectedId(nodeId);
    triggerHaptic('selection');
  };

  const handleNodePointerMove = (nodeId: string, e: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.nodeId !== nodeId) return;
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const node = nodesRef.current.find((n) => n.id === nodeId);
    if (!node) return;

    const rawX = e.clientX - rect.left - dragRef.current.offsetX;
    const rawY = e.clientY - rect.top - dragRef.current.offsetY;
    const clamped = clampToGlobe(rawX, rawY, stageSize.width, stageSize.height);
    node.x = clamped.x;
    node.y = clamped.y;
  };

  const handleNodePointerUp = (nodeId: string) => {
    if (dragRef.current?.nodeId === nodeId) {
      const node = nodesRef.current.find((n) => n.id === nodeId);
      if (node) {
        node.vx = (Math.random() - 0.5) * 0.4;
        node.vy = (Math.random() - 0.5) * 0.4;
      }
      dragRef.current = null;
    }
  };

  const handleEditPress = () => {
    if (!isOrganizer) {
      triggerHaptic('warning');
      setDisabledHint(true);
      window.setTimeout(() => setDisabledHint(false), 2400);
      return;
    }
    triggerHaptic('light');
    onEditClick();
  };

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const selectedMember = selectedId ? memberMap.get(selectedId) ?? null : null;

  return (
    <div className="mx-auto w-[85%] max-w-[310px] select-none">
      {/* Compact Top Row: Edit Button & Participant Count Pill */}
      <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
        <div className="relative flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleEditPress();
            }}
            aria-disabled={!isOrganizer}
            title={
              isOrganizer
                ? t('graph.editOrganizerTitle', {
                    defaultValue: 'Редактировать участников и исключения',
                  })
                : t('graph.editDisabledHint', {
                    defaultValue: 'Редактирование доступно только организатору',
                  })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition-all active:scale-95 ${
              isOrganizer
                ? 'border-[#b91c34]/80 bg-[#7c1625] text-rose-50 shadow-[0_6px_18px_-4px_rgba(124,22,37,0.85)] hover:bg-[#931c2e]'
                : 'border-slate-500/30 bg-slate-700/45 text-slate-400 opacity-80'
            }`}
          >
            {isOrganizer ? (
              <Pencil className="h-3.5 w-3.5 text-rose-200" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span>{t('graph.editButton', { defaultValue: 'Редактировать' })}</span>
          </button>

          {disabledHint && (
            <span className="whitespace-nowrap rounded-lg border border-white/10 bg-winter-950/95 px-2.5 py-1 text-[10px] font-medium text-slate-300 shadow-lg">
              {t('graph.organizerOnly', { defaultValue: 'Только организатор' })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-winter-950/70 px-2.5 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur-md">
          <Sparkles className="h-3 w-3 text-festive-gold" />
          <span>
            {members.length}
            {groupStatus === 'OPEN' && members.length < 3 ? ' / 3' : ''}
          </span>
        </div>
      </div>

      {/* Winter Glass Snow Globe + Cozy Wooden Pedestal */}
      <div className="relative flex flex-col items-center">
        {/* Circular Glass Dome */}
        <div
          ref={stageRef}
          onClick={() => setSelectedId(null)}
          className="relative z-10 aspect-square w-full overflow-hidden rounded-full border-2 border-sky-200/35 bg-[radial-gradient(circle_at_50%_35%,#102847_0%,#0b1b32_58%,#060f1d_100%)] shadow-[0_18px_40px_-10px_rgba(0,0,0,0.75),inset_0_0_26px_rgba(186,230,253,0.22)]"
        >
          {/* Decorative Floating Snow Specks & Starry Twinkle */}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            className="pointer-events-none absolute inset-0 z-0 h-full w-full"
          >
            {SNOW_SPECKS.map((s, idx) => (
              <circle
                key={idx}
                cx={s.x}
                cy={s.y}
                r={s.r * 0.55}
                fill={idx % 4 === 0 ? '#bae6fd' : '#ffffff'}
                opacity={s.o}
              />
            ))}
          </svg>

          {/* Soft Snowy Drift / Snowbank Mound at Bottom Inside Curve */}
          <svg
            aria-hidden="true"
            viewBox="0 0 300 96"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[28%] w-full"
          >
            <defs>
              <linearGradient id="snow-mound-back" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#93c5fd" stopOpacity="0.95" />
              </linearGradient>
              <linearGradient id="snow-mound-front" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
                <stop offset="65%" stopColor="#e0f2fe" stopOpacity="0.98" />
                <stop offset="100%" stopColor="#bae6fd" stopOpacity="1" />
              </linearGradient>
            </defs>
            <path
              d="M -10,56 Q 75,18 165,42 T 310,36 L 310,96 L -10,96 Z"
              fill="url(#snow-mound-back)"
            />
            <path
              d="M -10,48 Q 85,22 155,46 T 310,44 L 310,96 L -10,96 Z"
              fill="url(#snow-mound-front)"
            />
          </svg>

          {/* Floating Circular Avatar Bubbles */}
          {nodesRef.current.map((node) => {
            const m = memberMap.get(node.id);
            if (!m) return null;
            const isMe = m.id === myMemberId;
            const isSelected = selectedId === m.id;

            return (
              <button
                key={m.id}
                type="button"
                onPointerDown={(e) => handleNodePointerDown(m.id, e)}
                onPointerMove={(e) => handleNodePointerMove(m.id, e)}
                onPointerUp={() => handleNodePointerUp(m.id)}
                onPointerCancel={() => handleNodePointerUp(m.id)}
                onClick={(e) => e.stopPropagation()}
                style={{
                  transform: `translate3d(${node.x - NODE_RADIUS}px, ${node.y - NODE_RADIUS}px, 0)`,
                  width: NODE_RADIUS * 2,
                  height: NODE_RADIUS * 2,
                }}
                className={`absolute left-0 top-0 z-20 flex flex-col items-center justify-center rounded-full touch-none cursor-grab active:cursor-grabbing focus:outline-none ${
                  isSelected ? 'z-30' : ''
                }`}
                aria-label={m.displayName}
              >
                <div
                  className={`relative rounded-full p-0.5 transition-shadow ${
                    isSelected
                      ? 'ring-2 ring-festive-gold shadow-[0_0_22px_rgba(245,196,81,0.75)]'
                      : isMe
                        ? 'ring-2 ring-festive-gold/80 shadow-[0_0_16px_rgba(245,196,81,0.4)]'
                        : m.isOrganizer
                          ? 'ring-2 ring-festive-red/80 shadow-[0_0_14px_rgba(230,57,70,0.4)]'
                          : 'ring-1 ring-white/30 shadow-[0_6px_14px_rgba(0,0,0,0.5)]'
                  }`}
                >
                  <Avatar
                    avatarUrl={m.avatarUrl}
                    name={m.displayName}
                    size="md"
                    className="!h-9 !w-9 !border-0"
                  />

                  {/* Organizer Crown Badge */}
                  {m.isOrganizer && (
                    <span
                      aria-hidden="true"
                      className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-festive-red text-white shadow"
                    >
                      <Crown className="h-2.5 w-2.5" />
                    </span>
                  )}

                  {/* Wishlist Ready Dot */}
                  {m.hasWishlist && (
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-winter-950 text-emerald-400"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                    </span>
                  )}
                </div>

                {/* Subtle Compact Name Label under Bubble */}
                <span className="mt-0.5 max-w-[66px] truncate rounded-full bg-winter-950/80 px-1.5 py-0.5 text-[9px] font-semibold leading-none text-slate-100 backdrop-blur-sm">
                  {m.displayName.split(' ')[0]}
                </span>
              </button>
            );
          })}

          {/* Glossy Glass Reflection Highlight Arc & Rim Glint */}
          <svg
            aria-hidden="true"
            viewBox="0 0 300 300"
            className="pointer-events-none absolute inset-0 z-30 h-full w-full"
          >
            <defs>
              <linearGradient id="globe-glass-glare" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.48" />
                <stop offset="60%" stopColor="#e0f2fe" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="globe-rim-reflect" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#bae6fd" stopOpacity="0" />
                <stop offset="50%" stopColor="#e0f2fe" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.06" />
              </linearGradient>
            </defs>

            {/* Top-left curved specular highlight arc */}
            <path
              d="M 42,132 A 118,118 0 0,1 146,28"
              fill="none"
              stroke="url(#globe-glass-glare)"
              strokeWidth="12"
              strokeLinecap="round"
            />
            <ellipse
              cx="62"
              cy="64"
              rx="14"
              ry="7"
              transform="rotate(-42 62 64)"
              fill="#ffffff"
              opacity="0.28"
            />

            {/* Subtle bottom-right rim reflection */}
            <path
              d="M 262,174 A 118,118 0 0,1 186,262"
              fill="none"
              stroke="url(#globe-rim-reflect)"
              strokeWidth="6"
              strokeLinecap="round"
            />
          </svg>
        </div>

        {/* Cozy Wooden & Gold-Trimmed Snow Globe Pedestal Base */}
        <div
          aria-hidden="true"
          className="pointer-events-none relative z-20 -mt-5 flex w-[72%] flex-col items-center"
        >
          {/* Upper Golden Collar cradling the glass sphere */}
          <div className="h-2.5 w-[76%] rounded-full border border-amber-100/45 bg-gradient-to-r from-[#7c5115] via-[#f5c451] to-[#7c5115] shadow-[0_3px_10px_rgba(0,0,0,0.55)]" />

          {/* Trapezoidal Dark-Mahogany Wood Base */}
          <div
            className="relative -mt-0.5 flex h-10 w-full items-center justify-center border-t border-amber-300/35 bg-gradient-to-b from-[#54221a] via-[#34130f] to-[#1e0a08] shadow-[0_14px_24px_-6px_rgba(0,0,0,0.85)]"
            style={{
              clipPath: 'polygon(11% 0%, 89% 0%, 100% 100%, 0% 100%)',
            }}
          >
            {/* Subtle wood highlight sheen */}
            <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(255,255,255,0.03)_0%,rgba(255,220,170,0.12)_32%,rgba(0,0,0,0.18)_75%,rgba(0,0,0,0.35)_100%)]" />

            {/* Golden Nameplate Accent */}
            <div className="relative flex h-4 w-14 items-center justify-center rounded-[3px] border border-amber-100/55 bg-gradient-to-b from-[#fde68a] via-[#d99b26] to-[#8a5a10] shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),0_2px_6px_rgba(0,0,0,0.5)]">
              <span className="h-[1.5px] w-7 rounded-full bg-[#5c3607]/60" />
            </div>
          </div>

          {/* Lower Gold-Trimmed Foot Rim */}
          <div className="h-1.5 w-[104%] rounded-full border border-amber-200/40 bg-gradient-to-r from-[#5a390e] via-[#e9b949] to-[#5a390e] shadow-[0_6px_14px_rgba(0,0,0,0.7)]" />
        </div>

        {/* Selected Member Info Pill (floats cleanly over pedestal without clipping) */}
        {selectedMember && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-1 left-1/2 z-40 flex max-w-[96%] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-festive-gold/40 bg-winter-950/95 px-3 py-1 text-[11px] text-white shadow-xl backdrop-blur-md"
          >
            <span className="max-w-[120px] truncate font-bold">{selectedMember.displayName}</span>
            {selectedMember.isOrganizer && (
              <span className="rounded-full bg-festive-red/25 px-1.5 py-0.5 text-[9px] font-bold text-rose-200">
                {t('home.organizerBadge')}
              </span>
            )}
            <span
              className={`text-[10px] ${
                selectedMember.hasWishlist ? 'text-emerald-300' : 'text-slate-400'
              }`}
            >
              {selectedMember.hasWishlist
                ? t('group.members.wishlistFilled')
                : t('group.members.wishlistEmpty')}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
