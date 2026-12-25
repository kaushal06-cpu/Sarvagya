import { ExternalLink, Play } from 'lucide-react';
import { languageDisplayName } from '../lib/language';
import type { MediaItem } from '../lib/types';
import { isSafeHttpUrl } from '../lib/urlSafety';
import { SafeThumbnail } from './BrandMark';

function formatShortDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(ms),
  );
}

export function ImagesGrid({ items }: { items: MediaItem[] }) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => {
        const href = isSafeHttpUrl(item.sourceUrl) ? item.sourceUrl : '#';
        return (
          <a
            key={item.id}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="group overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors hover:border-[#0F5C6E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] dark:border-[#262D38] dark:bg-[#161B22] dark:hover:border-[#4DB6C9]"
          >
            <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
              <SafeThumbnail
                src={item.thumbnailUrl}
                alt={item.altText}
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                fallbackLabel={item.domain}
              />
            </div>
            <div className="p-3.5">
              <h3 className="line-clamp-1 text-sm font-semibold text-slate-900 group-hover:text-[#0F5C6E] dark:text-[#E6EDF3] dark:group-hover:text-[#4DB6C9]">
                {item.title}
              </h3>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate">{item.domain}</span>
                {item.dimensions && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{item.dimensions}</span>
                  </>
                )}
              </p>
            </div>
          </a>
        );
      })}
    </div>
  );
}

export function VideosGrid({ items }: { items: MediaItem[] }) {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      {items.map((item) => {
        const href = isSafeHttpUrl(item.sourceUrl) ? item.sourceUrl : '#';
        return (
          <a
            key={item.id}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors hover:border-[#0F5C6E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] dark:border-[#262D38] dark:bg-[#161B22] dark:hover:border-[#4DB6C9]"
          >
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-900">
              <SafeThumbnail
                src={item.thumbnailUrl}
                alt={item.altText}
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                fallbackLabel={item.domain}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
              <div className="absolute inset-x-3 bottom-3 flex items-center justify-between text-white">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Watch on source
                </span>
                {item.duration && (
                  <span className="font-mono text-xs font-medium tabular-nums">{item.duration}</span>
                )}
              </div>
            </div>
            <div className="p-4">
              <h3 className="text-base font-semibold leading-snug text-slate-900 group-hover:text-[#0F5C6E] dark:text-[#E6EDF3] dark:group-hover:text-[#4DB6C9]">
                {item.title}
              </h3>
              <p className="mt-1.5 line-clamp-2 text-sm text-slate-600 dark:text-slate-300">
                {item.description}
              </p>
              <p className="mt-2.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{item.domain}</span>
                <span aria-hidden="true">·</span>
                <span>{languageDisplayName(item.language)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatShortDate(item.publishedAt)}</span>
              </p>
            </div>
          </a>
        );
      })}
    </div>
  );
}

export function NewsList({ items }: { items: MediaItem[] }) {
  return (
    <div className="divide-y divide-slate-200 dark:divide-[#262D38]">
      {items.map((item) => {
        const href = isSafeHttpUrl(item.sourceUrl) ? item.sourceUrl : '#';
        return (
          <article key={item.id} className="flex flex-col gap-4 py-5 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <p className="mb-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-700 dark:text-slate-300">{item.domain}</span>
                <span aria-hidden="true">·</span>
                <span>{languageDisplayName(item.language)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatShortDate(item.publishedAt)}</span>
              </p>
              <h3 className="text-lg font-semibold leading-snug text-[#0F5C6E] dark:text-[#4DB6C9]">
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-baseline gap-1.5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E]"
                >
                  <span>{item.title}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
                </a>
              </h3>
              <p className="mt-1.5 max-w-[68ch] text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                {item.description}
              </p>
            </div>
            <div className="h-28 w-full shrink-0 overflow-hidden rounded-lg border border-slate-200 sm:h-24 sm:w-36 dark:border-[#262D38]">
              <SafeThumbnail
                src={item.thumbnailUrl}
                alt={item.altText}
                fallbackLabel={item.domain}
              />
            </div>
          </article>
        );
      })}
    </div>
  );
}
