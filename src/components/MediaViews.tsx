import { ArrowUpRight, Play } from 'lucide-react';
import type { ImageResultItem, NewsResultItem, VideoResultItem } from '../lib/types';
import { SafeThumbnail } from './BrandMark';

function formatShortDate(raw?: string): string | null {
  if (!raw) return null;
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(dt);
}

export function ImagesGrid({ items }: { items: ImageResultItem[] }) {
  if (items.length === 0) {
    return (
      <p className="py-12 text-[14.5px] text-[#6A6760] dark:text-[#8E8D96]">
        No live image results were returned for this query.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5 py-4">
      {items.map((item) => (
        <a
          key={item.id}
          href={item.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="group block min-w-0"
        >
          <div className="aspect-[4/3] w-full overflow-hidden rounded-sm border border-[#E5E2DC] dark:border-[#242428] bg-[#F3F1EC] dark:bg-[#17171A]">
            <SafeThumbnail
              src={item.imageUrl}
              alt={item.description || item.title}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
          </div>
          <p className="mt-2 text-[13px] leading-snug text-[#141416] dark:text-[#EDEDEF] line-clamp-2 group-hover:text-[#9A7432] dark:group-hover:text-[#C9A461] transition-colors">
            {item.title}
          </p>
          <p className="mt-0.5 text-[11.5px] text-[#7A766E] dark:text-[#7E7D86] truncate">
            {item.domain}
          </p>
        </a>
      ))}
    </div>
  );
}

export function VideosGrid({ items }: { items: VideoResultItem[] }) {
  if (items.length === 0) {
    return (
      <p className="py-12 text-[14.5px] text-[#6A6760] dark:text-[#8E8D96]">
        No live video results were returned for this query.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-4">
      {items.map((item) => {
        const dt = formatShortDate(item.publishedAt);
        return (
          <a
            key={item.id}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group block border-b border-[#ECE9E1] dark:border-[#1D1D21] pb-5 min-w-0"
          >
            <div className="relative aspect-video w-full overflow-hidden rounded-sm border border-[#E5E2DC] dark:border-[#242428] bg-[#F3F1EC] dark:bg-[#17171A]">
              <SafeThumbnail
                src={item.thumbnailUrl}
                alt={item.title}
                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
              />
              <span className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-[#141416]/85 text-[#FAF9F6] flex items-center justify-center">
                <Play className="w-3.5 h-3.5 ml-0.5" fill="currentColor" />
              </span>
            </div>
            <p className="mt-3 text-[12px] text-[#6A6760] dark:text-[#8E8D96] truncate">
              {item.domain}
              {dt ? ` · ${dt}` : ''}
            </p>
            <h3 className="mt-1 font-serif text-[18px] leading-snug text-[#141416] dark:text-[#EDEDEF] group-hover:text-[#9A7432] dark:group-hover:text-[#C9A461] transition-colors line-clamp-2">
              {item.title}
            </h3>
            {item.snippet && (
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#5C5A55] dark:text-[#9E9DA3] line-clamp-2">
                {item.snippet}
              </p>
            )}
          </a>
        );
      })}
    </div>
  );
}

export function NewsList({ items }: { items: NewsResultItem[] }) {
  if (items.length === 0) {
    return (
      <p className="py-12 text-[14.5px] text-[#6A6760] dark:text-[#8E8D96]">
        No live news stories were returned for this query.
      </p>
    );
  }

  return (
    <div className="divide-y divide-[#ECE9E1] dark:divide-[#1D1D21]">
      {items.map((item) => {
        const dt = formatShortDate(item.publishedAt);
        return (
          <article key={item.id} className="py-5">
            <div className="flex items-center gap-2 text-[12px] text-[#6A6760] dark:text-[#8E8D96] mb-1.5">
              <span className="font-medium text-[#3D3B37] dark:text-[#C8C7CE]">{item.domain}</span>
              {dt && <span>· {dt}</span>}
            </div>
            <h3 className="font-serif text-[19px] sm:text-[20px] font-normal leading-snug">
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-start gap-1 text-[#141416] dark:text-[#EDEDEF] hover:text-[#9A7432] dark:hover:text-[#C9A461] transition-colors"
              >
                <span>{item.title}</span>
                <ArrowUpRight
                  className="w-3.5 h-3.5 mt-1.5 shrink-0 opacity-0 group-hover:opacity-70 transition-opacity"
                  strokeWidth={1.75}
                />
              </a>
            </h3>
            {item.snippet && (
              <p className="mt-1.5 text-[14.5px] leading-[1.6] text-[#524F49] dark:text-[#A4A3AC] max-w-[68ch]">
                {item.snippet}
              </p>
            )}
          </article>
        );
      })}
    </div>
  );
}
