import { type CSSProperties, useMemo } from 'react';

interface SnowfallProps {
  enabled: boolean;
}

type SnowflakeStyle = CSSProperties & {
  '--flake-opacity': string;
};

export function Snowfall({ enabled }: SnowfallProps) {
  const flakes = useMemo(
    () =>
      Array.from({ length: 14 }, (_, idx) => ({
        id: idx,
        left: `${(idx * 7.1 + (idx % 3) * 2.1) % 100}%`,
        size: 3 + (idx % 3) * 2,
        duration: 10 + (idx % 6) * 2.2,
        delay: -(idx * 1.1),
        opacity: 0.22 + (idx % 4) * 0.12,
      })),
    [],
  );

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      style={{ contain: 'strict' }}
    >
      {flakes.map((flake) => {
        const style: SnowflakeStyle = {
          left: flake.left,
          width: `${flake.size}px`,
          height: `${flake.size}px`,
          '--flake-opacity': String(flake.opacity),
          animationDuration: `${flake.duration}s`,
          animationDelay: `${flake.delay}s`,
        };

        return (
          <span
            key={flake.id}
            className="snowflake rounded-full bg-white"
            style={style}
          />
        );
      })}
    </div>
  );
}
