import { useState } from 'react';
import { Users } from 'lucide-react';

interface AvatarProps {
  uid?: number | string | null;
  name: string;
  srcOverride?: string | null;
  isGroup?: boolean;
  online?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-24 h-24 text-3xl',
};

const PALETTE = [
  'bg-violet-600 text-white',
  'bg-purple-600 text-white',
  'bg-fuchsia-600 text-white',
  'bg-indigo-600 text-white',
  'bg-sky-600 text-white',
  'bg-rose-600 text-white',
];

function colorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export function Avatar({
  uid,
  name,
  srcOverride,
  isGroup = false,
  online = false,
  size = 'md',
  className = '',
}: AvatarProps) {
  const [failed, setFailed] = useState(false);

  const imgSrc = srcOverride || (uid ? `/avatar/${uid}` : null);
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';

  return (
    <div className={`relative inline-flex shrink-0 select-none ${className}`}>
      <div
        className={`${SIZE_CLASSES[size]} rounded-full overflow-hidden flex items-center justify-center font-display font-semibold ${
          isGroup ? 'bg-gradient-to-br from-[#7c3aed] to-[#a855f7] text-white' : colorForName(name || 'User')
        }`}
      >
        {imgSrc && !failed ? (
          <img
            src={imgSrc}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : isGroup ? (
          <Users className={size === 'xl' ? 'w-10 h-10' : size === 'lg' ? 'w-6 h-6' : 'w-4 h-4'} />
        ) : (
          <span>{initial}</span>
        )}
      </div>
      {online && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#22c55e] ring-2 ring-white dark:ring-[#100d1b]"
        />
      )}
    </div>
  );
}
