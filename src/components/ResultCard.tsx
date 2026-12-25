import { useState } from 'react';
import { ArrowUpRight, Bookmark } from 'lucide-react';
import { isBookmarked, toggleBookmark } from '../lib/bookmarks';
import type { SourceOrigin, SourceResult } from '../lib/types';

const SOURCE_LABELS: Record<SourceOrigin, string> = {
  serper: 'Serper',
  tavily: 'Tavily',
  wikipedia: 'Wikipedia',
  youtube: 'YouTube',
  gdelt: 'GDELT',
  local: 'Local',
  web: 'Web',
};

function formatSourceOrigins(source: SourceResult): string {
  const list = source.sourcesUsed?.length ? source.sourcesUsed : [source.sourceOrigin];
  const unique = Array.from(new Set(list)).map((id) => SOURCE_LABELS[id] || id);
  return unique.join(' + ');
}

function DomainFavicon({ faviconUrl, domain }: { faviconUrl?: string; domain: string }) {
  const [failed, setFailed] = useState(false);
  const letter = (domain.replace(/^www\./, '').charAt(0) || '?').toUpperCase();

  if (faviconUrl && !failed) {
    return (
      <img
        src={faviconUrl}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-4 h-4 rounded-sm object-cover shrink-0 bg-[#F3F1EC] dark:bg-[#1A1A1E]"
      />
    );
  }

  return (
    <span
      className="w-4 h-4 rounded-sm border border-[#DFDBD2] dark:border-[#2C2C32] bg-[#F3F1EC] dark:bg-[#17171A] text-[10px] font-mono font-medium text-[#5C5A55] dark:text-[#9E9DA3] inline-flex items-center justify-center shrink-0"
      aria-hidden="true"
    >
      {letter}
    </span>
  );
}

function formatDate(raw?: string): string | null {
  if (!raw) return null;
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(dt);
}

export function ResultCard({
  source,
  highlighted = false,
}: {
  source: SourceResult;
  highlighted?: boolean;
}) {
  const [saved, setSaved] = useState(() => isBookmarked(source.url));
  const formattedDate = formatDate(source.publishedAt);
  const originLabel = formatSourceOrigins(source);

  return (
    <article
      id={`source-${source.index}`}
      className={`py-5 border-b border-[#ECE9E1] dark:border-[#1D1D21] transition-colors scroll-mt-24 ${
        highlighted ? 'bg-[#9A7432]/[0.06] dark:bg-[#C9A461]/[0.07] -mx-3 px-3 rounded-md' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#6A6760] dark:text-[#8E8D96] min-w-0">
          <span className="font-mono text-[11px] text-[#9A7432] dark:text-[#C9A461] shrink-0">
            [{source.index}]
          </span>
          <DomainFavicon faviconUrl={source.faviconUrl} domain={source.domain} />
          <span className="truncate font-medium text-[#3D3B37] dark:text-[#C8C7CE]">
            {source.domain}
          </span>
          {formattedDate && <span className="shrink-0">· {formattedDate}</span>}
          <span className="shrink-0 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#9A7432] dark:text-[#C9A461]">
            · {originLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            const res = toggleBookmark({
              url: source.url,
              title: source.title,
              domain: source.domain,
              snippet: source.snippet,
            });
            setSaved(res.saved);
          }}
          aria-label={saved ? 'Remove bookmark' : 'Bookmark result'}
          title={saved ? 'Bookmarked' : 'Save bookmark'}
          className={`p-1 transition-colors cursor-pointer shrink-0 ${
            saved
              ? 'text-[#9A7432] dark:text-[#C9A461]'
              : 'text-[#8E8A82] dark:text-[#5E5D66] hover:text-[#141416] dark:hover:text-[#EDEDEF]'
          }`}
        >
          <Bookmark className="w-3.5 h-3.5" fill={saved ? 'currentColor' : 'none'} strokeWidth={1.7} />
        </button>
      </div>

      <h3 className="font-serif text-[19px] sm:text-[20px] font-normal leading-[1.32] tracking-[-0.01em]">
        <a
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex items-start gap-1 text-[#141416] dark:text-[#EDEDEF] hover:text-[#9A7432] dark:hover:text-[#C9A461] transition-colors"
        >
          <span>{source.title}</span>
          <ArrowUpRight
            className="w-3.5 h-3.5 mt-1.5 shrink-0 opacity-0 group-hover:opacity-70 transition-opacity"
            strokeWidth={1.75}
          />
        </a>
      </h3>

      {source.snippet && (
        <p className="mt-1.5 text-[14.5px] leading-[1.6] text-[#524F49] dark:text-[#A4A3AC] max-w-[68ch]">
          {source.snippet}
        </p>
      )}
    </article>
  );
}

export function ResultsSkeleton() {
  return (
    <div className="space-y-6 py-4" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="space-y-2.5 pb-5 border-b border-[#ECE9E1] dark:border-[#1D1D21]">
          <div className="h-3 w-40 bg-[#ECE9E1] dark:bg-[#19191D] animate-pulse rounded-sm" />
          <div className="h-5 w-3/4 bg-[#ECE9E1] dark:bg-[#19191D] animate-pulse rounded-sm" />
          <div className="h-3.5 w-full max-w-xl bg-[#ECE9E1] dark:bg-[#19191D] animate-pulse rounded-sm" />
          <div className="h-3.5 w-2/3 bg-[#ECE9E1] dark:bg-[#19191D] animate-pulse rounded-sm" />
        </div>
      ))}
    </div>
  );
}
