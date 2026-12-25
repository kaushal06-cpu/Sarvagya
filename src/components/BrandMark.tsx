import { useState } from 'react';
import { ImageOff } from 'lucide-react';

export { SarvagyaMonogram, SarvagyaWordmark } from './LogoConcepts';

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
