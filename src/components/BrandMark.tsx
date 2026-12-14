import { useState } from 'react';
import { PhoneCall } from 'lucide-react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  label?: string;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'w-8 h-8 rounded-xl',
  md: 'w-10 h-10 rounded-xl',
  lg: 'w-14 h-14 rounded-2xl',
  xl: 'w-20 h-20 rounded-2xl',
};

export function BrandMark({
  size = 'md',
  showWordmark = false,
  label = 'Voxa',
  className = '',
}: BrandMarkProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <div
        className={`${SIZE_MAP[size]} relative overflow-hidden bg-[#120e1f] ring-1 ring-violet-400/45 shadow-[0_0_24px_rgba(139,92,246,0.32)] flex items-center justify-center shrink-0`}
      >
        {!imgError ? (
          <img
            src="/assets/aistudio/Voxa_Neon_Calling_App_Logo_77a899fe.png"
            alt={`${label} logo`}
            onError={() => setImgError(true)}
            className="w-full h-full object-cover block"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#7c3aed] via-[#8b5cf6] to-[#d946ef] text-white flex items-center justify-center">
            <PhoneCall className="w-1/2 h-1/2" />
          </div>
        )}
      </div>
      {showWordmark && (
        <span className="font-display font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
          {label}
        </span>
      )}
    </div>
  );
}
