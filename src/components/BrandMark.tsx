import { useState } from 'react';
import { ImageOff } from 'lucide-react';

export function SarvagyaMonogram({
  size = 32,
  tone = 'auto',
}: {
  size?: number;
  tone?: 'auto' | 'light' | 'dark';
}) {
  const inkClass =
    tone === 'light'
      ? 'text-[#141416]'
      : tone === 'dark'
        ? 'text-[#EDEDEF]'
        : 'text-[#141416] dark:text-[#EDEDEF]';
  const goldClass =
    tone === 'light'
      ? 'text-[#9A7432]'
      : tone === 'dark'
        ? 'text-[#C9A461]'
        : 'text-[#9A7432] dark:text-[#C9A461]';

  // Permanent Sarvagya brand mark: Folio S
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      <line x1="11" y1="6.5" x2="29" y2="6.5" stroke="currentColor" strokeWidth="1.25" className={goldClass} />
      <path
        d="M26.8 13.6C25.3 11.3 22.7 10.2 19.6 10.2C15.4 10.2 12.6 12.5 12.6 15.6C12.6 18.8 15.3 20.1 20.1 21.1C24.7 22 27.6 23.4 27.6 26.8C27.6 30.3 24.4 32.8 19.7 32.8C16.1 32.8 13.2 31.4 11.6 28.9"
        stroke="currentColor"
        strokeWidth="2.35"
        strokeLinecap="round"
        className={inkClass}
      />
      <line x1="26.8" y1="10.4" x2="26.8" y2="14.2" stroke="currentColor" strokeWidth="1.4" className={inkClass} />
      <line x1="11.6" y1="28.3" x2="11.6" y2="32.2" stroke="currentColor" strokeWidth="1.4" className={inkClass} />
      <circle cx="31.5" cy="31.4" r="1.8" fill="currentColor" className={goldClass} />
    </svg>
  );
}

export function SarvagyaWordmark({
  size = 'md',
  tone = 'auto',
}: {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'auto' | 'light' | 'dark';
}) {
  const iconSizes = { sm: 24, md: 30, lg: 42, xl: 52 };
  const textSize = {
    sm: 'text-[19px] tracking-[-0.015em]',
    md: 'text-[22px] tracking-[-0.015em]',
    lg: 'text-[36px] tracking-[-0.02em]',
    xl: 'text-[48px] tracking-[-0.02em]',
  }[size];
  const inkClass =
    tone === 'light'
      ? 'text-[#141416]'
      : tone === 'dark'
        ? 'text-[#EDEDEF]'
        : 'text-[#141416] dark:text-[#EDEDEF]';

  return (
    <span className="inline-flex items-center gap-2 select-none">
      <SarvagyaMonogram size={iconSizes[size]} tone={tone} />
      <span className={`font-serif font-medium leading-none ${textSize} ${inkClass}`}>
        Sarvagya
      </span>
    </span>
  );
}

export function SafeThumbnail({
  src,
  alt,
  className = '',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#F3F1EC] dark:bg-[#17171A] text-[#8E8A82] dark:text-[#6E6D75] ${className}`}
        aria-label={alt}
      >
        <ImageOff className="w-5 h-5 opacity-60" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
