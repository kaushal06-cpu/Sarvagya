import { useState } from 'react';
import { Globe } from 'lucide-react';

export function SarvagyaMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="16" cy="16" r="12.5" stroke="currentColor" strokeWidth="2" />
      <path
        d="M16 6.5L19.4 12.6L25.5 16L19.4 19.4L16 25.5L12.6 19.4L6.5 16L12.6 12.6L16 6.5Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="16" r="2.2" fill="currentColor" />
    </svg>
  );
}

export function SafeThumbnail({
  src,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel,
}: {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed || !/^(\/|https?:\/\/)/.test(src)) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-100 to-slate-200 px-3 text-center text-slate-500 dark:from-slate-800 dark:to-slate-900 dark:text-slate-400">
        <Globe className="h-5 w-5 opacity-70" aria-hidden="true" />
        <span className="line-clamp-2 text-xs font-medium">{fallbackLabel || alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
