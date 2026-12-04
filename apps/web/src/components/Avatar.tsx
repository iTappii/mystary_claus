import { resolveAssetUrl } from '../lib/api';

interface AvatarProps {
  avatarUrl?: string | null;
  name?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES = {
  sm: 'h-8 w-8 text-base',
  md: 'h-10 w-10 text-xl',
  lg: 'h-14 w-14 text-2xl',
  xl: 'h-20 w-20 text-4xl',
};

export function Avatar({ avatarUrl, name, size = 'md', className = '' }: AvatarProps) {
  const resolvedUrl = resolveAssetUrl(avatarUrl);
  const isImageUrl = Boolean(
    resolvedUrl &&
      (resolvedUrl.startsWith('http://') ||
        resolvedUrl.startsWith('https://') ||
        resolvedUrl.startsWith('/')),
  );

  if (isImageUrl && resolvedUrl) {
    return (
      <img
        src={resolvedUrl}
        alt={name || 'Avatar'}
        className={`${SIZE_CLASSES[size]} rounded-full object-cover border border-festive-gold/30 bg-winter-800 ${className}`}
      />
    );
  }

  return (
    <div
      className={`${SIZE_CLASSES[size]} flex shrink-0 items-center justify-center rounded-full border border-festive-gold/30 bg-gradient-to-br from-winter-700 to-winter-900 select-none ${className}`}
    >
      <span>{avatarUrl || (name ? name.slice(0, 1).toUpperCase() : '🎅')}</span>
    </div>
  );
}
