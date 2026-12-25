import { ChevronDown, ChevronUp, ExternalLink, FileText } from 'lucide-react';
import { useState } from 'react';
import { languageDisplayName } from '../lib/language';
import type { SearchResultItem, SnippetSegment } from '../lib/types';
import { isSafeHttpUrl } from '../lib/urlSafety';
import { SafeThumbnail } from './BrandMark';

function HighlightedText({ segments }: { segments: SnippetSegment[] }) {
  return (
    <>
      {segments.map((seg, i) =>
        seg.highlighted ? (
          <mark key={i} className="sarvagya-mark">
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </>
  );
}

function formatDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(ms),
  );
}

export function ResultCard({
  result,
  onRequestExplain,
}: {
  result: SearchResultItem;
  onRequestExplain?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const safeHref = isSafeHttpUrl(result.url) ? result.url : '#';
  const displayPath = result.url.replace(/^https?:\/\//, '').slice(0, 72);

  const toggleExplain = () => {
    if (!expanded && !result.explanation && onRequestExplain) {
      onRequestExplain();
    }
    setExpanded((prev) => !prev);
  };

  return (
    <article className="border-b border-slate-200/80 py-5 last:border-b-0 dark:border-[#262D38]">
      <div className="flex items-start justify-between gap-5">
        <div className="min-w-0 flex-1">
          {/* Quiet source row with favicon and unboxed metadata */}
          <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-semibold text-white"
              style={{ backgroundColor: result.faviconColor || '#0F5C6E' }}
              aria-hidden="true"
            >
              {result.faviconLabel}
            </span>
            <span className="truncate font-medium text-slate-700 dark:text-slate-300">
              {result.domain}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate text-slate-400 dark:text-slate-500">{displayPath}</span>
          </div>

          <h2 className="mb-1.5 text-lg font-semibold leading-snug tracking-tight text-[#0F5C6E] dark:text-[#4DB6C9]">
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-baseline gap-1.5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] dark:focus-visible:ring-[#4DB6C9]"
            >
              <span>
                <HighlightedText segments={result.titleSegments} />
              </span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
            </a>
          </h2>

          <p className="max-w-[70ch] text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
            <HighlightedText segments={result.snippetSegments} />
          </p>

          {/* Zero-pill metadata footer + Explain Score disclosure */}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span>{languageDisplayName(result.language)}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              {result.fileType === 'pdf' && <FileText className="h-3 w-3" aria-hidden="true" />}
              {result.fileType.toUpperCase()}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatDate(result.publishedAt)}</span>
            {result.isNews && (
              <>
                <span aria-hidden="true">·</span>
                <span>News</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={toggleExplain}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 font-medium text-slate-600 underline-offset-2 transition-colors hover:text-[#0F5C6E] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] dark:text-slate-400 dark:hover:text-[#4DB6C9]"
            >
              <span>Explain score</span>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {result.thumbnailUrl && (
          <div className="hidden h-20 w-28 shrink-0 overflow-hidden rounded-lg border border-slate-200 sm:block dark:border-[#262D38]">
            <SafeThumbnail
              src={result.thumbnailUrl}
              alt={result.title}
              fallbackLabel={result.domain}
            />
          </div>
        )}
      </div>

      {/* Expandable transparent ranking breakdown */}
      {expanded && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs dark:border-[#262D38] dark:bg-[#161B22]">
          {result.explanation ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2 dark:border-[#262D38]">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Ranking score breakdown
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-[#0F5C6E] dark:text-[#4DB6C9]">
                  Total: {result.explanation.totalScore.toFixed(4)}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-left">
                  <thead>
                    <tr className="text-slate-500 dark:text-slate-400">
                      <th className="pb-1.5 font-medium">Field</th>
                      <th className="pb-1.5 text-right font-medium">Raw BM25</th>
                      <th className="pb-1.5 text-right font-medium">Boost</th>
                      <th className="pb-1.5 text-right font-medium">Weighted</th>
                      <th className="pb-1.5 pl-4 font-medium">Matched tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 font-mono tabular-nums dark:divide-[#262D38]">
                    {result.explanation.fieldContributions.map((fc) => (
                      <tr key={fc.field}>
                        <td className="py-1.5 font-sans text-slate-700 dark:text-slate-300">{fc.field}</td>
                        <td className="py-1.5 text-right text-slate-600 dark:text-slate-400">{fc.rawBm25.toFixed(3)}</td>
                        <td className="py-1.5 text-right text-slate-600 dark:text-slate-400">×{fc.boost.toFixed(1)}</td>
                        <td className="py-1.5 text-right font-medium text-slate-900 dark:text-slate-100">{fc.weighted.toFixed(3)}</td>
                        <td className="py-1.5 pl-4 font-sans text-slate-500 dark:text-slate-400">
                          {fc.matchedTerms.length > 0 ? fc.matchedTerms.slice(0, 5).join(', ') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 sm:grid-cols-4 dark:border-[#262D38]">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">PageRank signal</div>
                  <div className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    +{result.explanation.pagerankContribution.toFixed(3)}
                    <span className="ml-1 font-normal text-slate-400">({result.explanation.pagerankRaw.toFixed(2)})</span>
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Freshness decay</div>
                  <div className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    +{result.explanation.freshnessContribution.toFixed(3)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Exact phrase boost</div>
                  <div className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    +{result.explanation.phraseMatchBoost.toFixed(3)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Spam penalty</div>
                  <div className="font-mono font-semibold tabular-nums text-red-700 dark:text-red-400">
                    −{result.explanation.spamPenalty.toFixed(3)}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-slate-500 dark:text-slate-400">Loading score explanation…</p>
          )}
        </div>
      )}
    </article>
  );
}
