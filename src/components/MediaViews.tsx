import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Copy, ExternalLink, Play, X } from 'lucide-react';
import type { ImageResultItem, NewsResultItem, SourceOrigin, VideoResultItem } from '../lib/types';
import { SafeThumbnail } from './BrandMark';

const SOURCE_ORIGIN_LABELS: Record<SourceOrigin, string> = {
  serper: 'Serper',
  tavily: 'Tavily',
  wikipedia: 'Wikipedia',
  youtube: 'YouTube',
  gdelt: 'GDELT',
  local: 'Local',
  web: 'Web',
};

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
  const [selected, setSelected] = useState<ImageResultItem | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  if (items.length === 0) {
    return (
      <p className="py-12 text-[14.5px] text-[#6A6760] dark:text-[#8E8D96]">
        No live image results were returned for this query.
      </p>
    );
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5 py-4">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setSelected(item);
              setCopied(false);
            }}
            className="group block text-left min-w-0 cursor-pointer focus:outline-none"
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
              {item.sourceOrigin ? ` · ${SOURCE_ORIGIN_LABELS[item.sourceOrigin] || item.sourceOrigin}` : ''}
            </p>
          </button>
        ))}
      </div>

      {/* Image Preview Panel */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          onClick={() => setSelected(null)}
        >
          <div
            className="w-full max-w-3xl bg-[#FAF9F6] dark:bg-[#111113] border border-[#E5E2DC] dark:border-[#26262B] overflow-hidden animate-fade-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative bg-[#0A0A0B] max-h-[65vh] flex items-center justify-center overflow-hidden">
              <SafeThumbnail
                src={selected.imageUrl}
                alt={selected.description || selected.title}
                className="max-h-[65vh] w-auto object-contain"
              />
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close preview"
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-[#141416]/80 text-[#EDEDEF] flex items-center justify-center hover:bg-[#9A7432] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-serif text-[19px] text-[#141416] dark:text-[#EDEDEF] leading-snug">
                  {selected.title}
                </h3>
                {selected.description && selected.description !== selected.title && (
                  <p className="mt-1 text-[13.5px] text-[#5C5A55] dark:text-[#9E9DA3]">
                    {selected.description}
                  </p>
                )}
                <p className="mt-1 text-[12px] text-[#7A766E] dark:text-[#7E7D86]">
                  Source: {selected.domain}
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => copyUrl(selected.imageUrl)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] text-[#141416] dark:text-[#EDEDEF] hover:border-[#9A7432] dark:hover:border-[#C9A461] cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#9A7432]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy image URL'}
                </button>
                <a
                  href={selected.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] hover:bg-[#9A7432] dark:hover:bg-[#C9A461] transition-colors"
                >
                  Visit page <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function VideosGrid({ items }: { items: VideoResultItem[] }) {
  const [playing, setPlaying] = useState<VideoResultItem | null>(null);

  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlaying(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing]);

  if (items.length === 0) {
    return (
      <p className="py-12 text-[14.5px] text-[#6A6760] dark:text-[#8E8D96]">
        No live video results were returned for this query.
      </p>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 py-4">
        {items.map((item) => {
          const dt = formatShortDate(item.publishedAt);
          return (
            <article key={item.id} className="group border-b border-[#ECE9E1] dark:border-[#1D1D21] pb-5 min-w-0">
              <button
                type="button"
                onClick={() => setPlaying(item)}
                className="w-full text-left cursor-pointer focus:outline-none"
              >
                <div className="relative aspect-video w-full overflow-hidden rounded-sm border border-[#E5E2DC] dark:border-[#242428] bg-[#F3F1EC] dark:bg-[#17171A]">
                  <SafeThumbnail
                    src={item.thumbnailUrl}
                    alt={item.title}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/10 group-hover:bg-black/25 transition-colors">
                    <span className="w-10 h-10 rounded-full bg-[#141416]/85 text-[#FAF9F6] flex items-center justify-center">
                      <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                    </span>
                  </span>
                  {item.duration && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 text-[11px] font-mono bg-[#0A0A0B]/90 text-[#EDEDEF] rounded-xs tabular-nums">
                      {item.duration}
                    </span>
                  )}
                </div>

                <h3 className="mt-3 font-serif text-[17px] leading-snug text-[#141416] dark:text-[#EDEDEF] group-hover:text-[#9A7432] dark:group-hover:text-[#C9A461] transition-colors line-clamp-2">
                  {item.title}
                </h3>
              </button>

              <p className="mt-1.5 text-[12px] text-[#6A6760] dark:text-[#8E8D96] truncate">
                {item.channelTitle || item.domain}
                {item.viewCount ? ` · ${item.viewCount}` : ''}
                {dt ? ` · ${dt}` : ''}
                {item.sourceOrigin ? ` · ${SOURCE_ORIGIN_LABELS[item.sourceOrigin] || item.sourceOrigin}` : ''}
              </p>
            </article>
          );
        })}
      </div>

      {/* In-App YouTube Player Modal */}
      {playing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={playing.title}
          onClick={() => setPlaying(null)}
        >
          <div
            className="w-full max-w-4xl bg-[#0A0A0B] border border-[#26262B] overflow-hidden animate-fade-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative aspect-video w-full bg-black">
              {playing.videoId ? (
                <iframe
                  title={playing.title}
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(playing.videoId)}?autoplay=1&rel=0`}
                  className="w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                  allowFullScreen
                />
              ) : (
                <div className="flex items-center justify-center h-full text-[#EDEDEF] p-8 text-center">
                  <a href={playing.url} target="_blank" rel="noopener noreferrer" className="underline">
                    Open video on {playing.domain}
                  </a>
                </div>
              )}
            </div>
            <div className="p-4 sm:p-5 flex items-center justify-between gap-4 bg-[#111113]">
              <div className="min-w-0">
                <p className="font-serif text-[17px] text-[#EDEDEF] truncate">{playing.title}</p>
                <p className="text-[12px] text-[#8E8D96] mt-0.5">
                  {playing.channelTitle || playing.domain}
                  {playing.duration ? ` · ${playing.duration}` : ''}
                  {playing.viewCount ? ` · ${playing.viewCount}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <a
                  href={playing.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[12.5px] text-[#C9A461] hover:underline"
                >
                  Open on YouTube <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setPlaying(null)}
                  aria-label="Close video player"
                  className="p-1.5 text-[#9E9DA3] hover:text-[#EDEDEF] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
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
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#6A6760] dark:text-[#8E8D96] mb-1.5">
              <span className="font-medium text-[#3D3B37] dark:text-[#C8C7CE]">{item.domain}</span>
              {dt && <span>· {dt}</span>}
              {item.sourceOrigin && (
                <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#9A7432] dark:text-[#C9A461]">
                  · {SOURCE_ORIGIN_LABELS[item.sourceOrigin] || item.sourceOrigin}
                </span>
              )}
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
