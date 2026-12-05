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
      Array.from({ length: 24 }, (_, idx) => ({
        id: idx,
        left: `${(idx * 4.3 + (idx % 3) * 1.7) % 100}%`,
        size: 3 + (idx % 4) * 2,
        duration: 9 + (idx % 7) * 2.2,
        delay: -(idx * 0.9),
        opacity: 0.25 + (idx % 4) * 0.14,
      })),
    [],
  );

  if (!enabled) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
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
