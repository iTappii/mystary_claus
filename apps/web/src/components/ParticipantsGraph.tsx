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

interface ActiveEdge {
  fromId: string;
  toId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strength: number;
  isExcluded: boolean;
}

const NODE_RADIUS = 23;
const PADDING_X = 36;
const PADDING_TOP = 68;
const PADDING_BOTTOM = 44;
const CONNECT_DISTANCE = 155;

function seedRandom(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

export function ParticipantsGraph({
  members,
  myMemberId,
  isOrganizer,
  groupStatus,
  exclusions = [],
  onEditClick,
}: ParticipantsGraphProps) {
  const { t } = useTranslation();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 340, height: 268 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [disabledHint, setDisabledHint] = useState(false);

  const nodesRef = useRef<SimNode[]>([]);
  const dragRef = useRef<{ nodeId: string; offsetX: number; offsetY: number } | null>(null);
  const [, setTick] = useState(0);
  const edgesRef = useRef<ActiveEdge[]>([]);

  const excludedPairSet = useMemo(() => {
    const set = new Set<string>();
    for (const ex of exclusions) {
      const pair = [ex.fromMemberId, ex.toMemberId].sort().join('::');
      set.add(pair);
    }
    return set;
  }, [exclusions]);

  // Measure responsive stage width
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

  // Synchronize physics nodes when members list changes
  useEffect(() => {
    const { width, height } = stageSize;
    const cx = width / 2;
    const cy = (PADDING_TOP + (height - PADDING_BOTTOM)) / 2;
    const existingMap = new Map(nodesRef.current.map((n) => [n.id, n]));

    nodesRef.current = members.map((m, idx) => {
      const prev = existingMap.get(m.id);
      if (prev) return prev;

      const angle = (idx / Math.max(1, members.length)) * Math.PI * 2 + seedRandom(m.id) * 0.5;
      const spreadX = Math.min(width * 0.34, 118);
      const spreadY = Math.min((height - PADDING_TOP - PADDING_BOTTOM) * 0.34, 62);
      const speed = 0.1 + seedRandom(`${m.id}-v`) * 0.08;
      const dir = seedRandom(`${m.id}-d`) * Math.PI * 2;

      return {
        id: m.id,
        x: Math.max(PADDING_X, Math.min(width - PADDING_X, cx + Math.cos(angle) * spreadX)),
        y: Math.max(
          PADDING_TOP,
          Math.min(height - PADDING_BOTTOM, cy + Math.sin(angle) * spreadY),
        ),
        vx: Math.cos(dir) * speed,
        vy: Math.sin(dir) * speed,
        phase: seedRandom(`${m.id}-p`) * Math.PI * 2,
      };
    });
  }, [members, stageSize]);

  // Smooth 60fps physics loop + STRICT Max-Degree-2 proximity graph edges
  useEffect(() => {
    let rafId = 0;
    let frameCount = 0;

    const step = (timeMs: number) => {
      const nodes = nodesRef.current;
      const { width, height } = stageSize;
      const minX = PADDING_X;
      const maxX = Math.max(PADDING_X + 10, width - PADDING_X);
      const minY = PADDING_TOP;
      const maxY = Math.max(PADDING_TOP + 10, height - PADDING_BOTTOM);
      const tSec = timeMs * 0.001;

      // 1. Soft pairwise repulsion so avatars NEVER overlap each other
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy;
          const minDist = NODE_RADIUS * 3.15;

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

      // 2. Slow, silky zero-gravity gliding with cushioned walls (never behind Edit button)
      for (const n of nodes) {
        if (dragRef.current?.nodeId === n.id) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }

        // Ultra-smooth slow harmonic drift
        n.vx += Math.cos(tSec * 0.32 + n.phase) * 0.0011;
        n.vy += Math.sin(tSec * 0.28 + n.phase * 1.3) * 0.0011;

        // Gentle viscous damping for buttery motion
        n.vx *= 0.992;
        n.vy *= 0.992;

        // Soft steering away from edges before hitting them
        const edgeMargin = 18;
        if (n.x < minX + edgeMargin) n.vx += 0.006;
        if (n.x > maxX - edgeMargin) n.vx -= 0.006;
        if (n.y < minY + edgeMargin) n.vy += 0.006;
        if (n.y > maxY - edgeMargin) n.vy -= 0.006;

        // Clamp speed to calm, graceful drift
        const speed = Math.hypot(n.vx, n.vy);
        const maxSpeed = 0.24;
        if (speed > maxSpeed) {
          n.vx = (n.vx / speed) * maxSpeed;
          n.vy = (n.vy / speed) * maxSpeed;
        }

        n.x += n.vx;
        n.y += n.vy;

        if (n.x < minX) {
          n.x = minX;
          n.vx = Math.abs(n.vx) * 0.65;
        } else if (n.x > maxX) {
          n.x = maxX;
          n.vx = -Math.abs(n.vx) * 0.65;
        }

        if (n.y < minY) {
          n.y = minY;
          n.vy = Math.abs(n.vy) * 0.65;
        } else if (n.y > maxY) {
          n.y = maxY;
          n.vy = -Math.abs(n.vy) * 0.65;
        }
      }

      // 3. Compute proximity edges with STRICT max degree = 2 per bubble
      const candidates: Array<{ i: number; j: number; dist: number; isExcluded: boolean }> = [];
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dist = Math.hypot(nodes[j].x - nodes[i].x, nodes[j].y - nodes[i].y);
          if (dist <= CONNECT_DISTANCE) {
            const pairKey = [nodes[i].id, nodes[j].id].sort().join('::');
            candidates.push({
              i,
              j,
              dist,
              isExcluded: excludedPairSet.has(pairKey),
            });
          }
        }
      }

      candidates.sort((a, b) => a.dist - b.dist);

      const degree = new Int8Array(nodes.length);
      const nextEdges: ActiveEdge[] = [];

      for (const cand of candidates) {
        // Excluded pairs don't form festive golden connections (we only show dashed exclusion if organizer)
        if (cand.isExcluded) {
          if (isOrganizer) {
            nextEdges.push({
              fromId: nodes[cand.i].id,
              toId: nodes[cand.j].id,
              x1: nodes[cand.i].x,
              y1: nodes[cand.i].y,
              x2: nodes[cand.j].x,
              y2: nodes[cand.j].y,
              strength: Math.max(0.25, 1 - cand.dist / CONNECT_DISTANCE),
              isExcluded: true,
            });
          }
          continue;
        }

        // STRICT MAX 2 CONNECTIONS PER BUBBLE
        if (degree[cand.i] < 2 && degree[cand.j] < 2) {
          degree[cand.i]++;
          degree[cand.j]++;
          nextEdges.push({
            fromId: nodes[cand.i].id,
            toId: nodes[cand.j].id,
            x1: nodes[cand.i].x,
            y1: nodes[cand.i].y,
            x2: nodes[cand.j].x,
            y2: nodes[cand.j].y,
            strength: Math.max(0.15, 1 - cand.dist / CONNECT_DISTANCE),
            isExcluded: false,
          });
        }
      }

      edgesRef.current = nextEdges;
      frameCount++;
      // Re-render smoothly at ~60fps
      setTick(frameCount);
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [stageSize, excludedPairSet, isOrganizer]);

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

    const x = e.clientX - rect.left - dragRef.current.offsetX;
    const y = e.clientY - rect.top - dragRef.current.offsetY;
    node.x = Math.max(PADDING_X, Math.min(stageSize.width - PADDING_X, x));
    node.y = Math.max(PADDING_TOP, Math.min(stageSize.height - PADDING_BOTTOM, y));
  };

  const handleNodePointerUp = (nodeId: string) => {
    if (dragRef.current?.nodeId === nodeId) {
      const node = nodesRef.current.find((n) => n.id === nodeId);
      if (node) {
        node.vx = (Math.random() - 0.5) * 0.45;
        node.vy = (Math.random() - 0.5) * 0.45;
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
    <div
      ref={stageRef}
      onClick={() => setSelectedId(null)}
      className="relative h-[272px] w-full overflow-hidden rounded-[28px] border border-white/10 bg-[radial-gradient(ellipse_at_50%_40%,rgba(28,53,82,0.58),rgba(8,16,28,0.92))] shadow-2xl select-none"
    >
      {/* Subtle Starfield Grid Dots */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'radial-gradient(rgba(245, 196, 81, 0.35) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />

      {/* Top-Left Edit Button above the floating bubbles (Dark Crimson for Organizer, Gray for Members) */}
      <div className="absolute left-3.5 top-3.5 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleEditPress();
          }}
          aria-disabled={!isOrganizer}
          title={
            isOrganizer
              ? t('graph.editOrganizerTitle', { defaultValue: 'Редактировать участников и исключения' })
              : t('graph.editDisabledHint', { defaultValue: 'Редактирование доступно только организатору' })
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
          <span className="rounded-lg border border-white/10 bg-winter-950/90 px-2.5 py-1 text-[10px] font-medium text-slate-300 shadow-lg">
            {t('graph.organizerOnly', { defaultValue: 'Только организатор' })}
          </span>
        )}
      </div>

      {/* Top-Right Counter Pill */}
      <div className="pointer-events-none absolute right-3.5 top-3.5 z-30 flex items-center gap-1.5 rounded-xl border border-white/10 bg-winter-950/70 px-2.5 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur-md">
        <Sparkles className="h-3 w-3 text-festive-gold" />
        <span>
          {members.length}
          {groupStatus === 'OPEN' && members.length < 3 ? ' / 3' : ''}
        </span>
      </div>

      {/* SVG Graph Connection Lines (Strict Max 2 Connections per Bubble) */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 h-full w-full"
        width={stageSize.width}
        height={stageSize.height}
      >
        <defs>
          <linearGradient id="santa-edge-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F5C451" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#FDE68A" stopOpacity="1" />
            <stop offset="100%" stopColor="#E63946" stopOpacity="0.85" />
          </linearGradient>
        </defs>
        {edgesRef.current.map((edge) => (
          <line
            key={`${edge.fromId}-${edge.toId}-${edge.isExcluded ? 'x' : 'c'}`}
            x1={edge.x1}
            y1={edge.y1}
            x2={edge.x2}
            y2={edge.y2}
            stroke={edge.isExcluded ? '#E63946' : 'url(#santa-edge-grad)'}
            strokeWidth={edge.isExcluded ? 1.5 : 1.8 + edge.strength * 1.2}
            strokeOpacity={edge.isExcluded ? 0.55 : 0.25 + edge.strength * 0.65}
            strokeDasharray={edge.isExcluded ? '4 4' : undefined}
            strokeLinecap="round"
          />
        ))}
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
                  ? 'ring-2 ring-festive-gold shadow-[0_0_24px_rgba(245,196,81,0.75)]'
                  : isMe
                    ? 'ring-2 ring-festive-gold/80 shadow-[0_0_18px_rgba(245,196,81,0.4)]'
                    : m.isOrganizer
                      ? 'ring-2 ring-festive-red/80 shadow-[0_0_16px_rgba(230,57,70,0.4)]'
                      : 'ring-1 ring-white/25 shadow-[0_6px_16px_rgba(0,0,0,0.5)]'
              }`}
            >
              <Avatar
                avatarUrl={m.avatarUrl}
                name={m.displayName}
                size="md"
                className="!h-11 !w-11 !border-0"
              />

              {/* Organizer Crown Badge */}
              {m.isOrganizer && (
                <span
                  aria-hidden="true"
                  className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-festive-red text-white shadow"
                >
                  <Crown className="h-2.5 w-2.5" />
                </span>
              )}

              {/* Wishlist Ready Dot */}
              {m.hasWishlist && (
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-winter-950 text-emerald-400"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </span>
              )}
            </div>

            {/* Subtle Compact Name Label under Bubble */}
            <span className="mt-0.5 max-w-[74px] truncate rounded-full bg-winter-950/75 px-1.5 py-0.5 text-[9px] font-semibold text-slate-200 backdrop-blur-sm">
              {m.displayName.split(' ')[0]}
            </span>
          </button>
        );
      })}

      {/* Selected Member Info Pill at bottom */}
      {selectedMember && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-2.5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-festive-gold/35 bg-winter-950/90 px-3 py-1 text-[11px] text-white shadow-xl backdrop-blur-md"
        >
          <span className="font-bold">{selectedMember.displayName}</span>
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
  );
}
