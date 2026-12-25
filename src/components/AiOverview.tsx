import { useState } from 'react';
import { Check, Copy, RotateCcw, Square, ThumbsDown, ThumbsUp, Volume2 } from 'lucide-react';
import type { SourceResult } from '../lib/types';

interface AiOverviewProps {
  query: string;
  answer: string;
  streaming: boolean;
  aiError?: string;
  aiLatencyMs?: number;
  followUps: string[];
  sources: SourceResult[];
  cached: boolean;
  citationsSummary?: { validIndices: number[]; invalidIndices: number[]; citationCount: number } | null;
  onCitationClick: (index: number) => void;
  onFollowUpClick: (question: string) => void;
  onRetry: () => void;
  hideRetry?: boolean;
  modelUsed?: string;
  fallbackNotice?: string;
}

function renderWithCitations(
  text: string,
  sources: SourceResult[],
  onCitationClick: (idx: number) => void,
) {
  const sourceByIndex = new Map<number, SourceResult>(sources.map((s) => [s.index, s]));
  const lines = text.split(/\n/);

  return lines.map((line, lineIdx) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={`sp-${lineIdx}`} className="h-2.5" />;

    const isBullet = /^[-*•]\s+/.test(trimmed);
    const content = isBullet ? trimmed.replace(/^[-*•]\s+/, '') : trimmed;
    const parts = content.split(/(\[\d+\])/g);

    const renderedParts = parts.map((part, pIdx) => {
      const m = part.match(/^\[(\d+)\]$/);
      if (!m) {
        const boldParts = part.split(/(\*\*[^*]+\*\*)/g);
        return (
          <span key={`t-${pIdx}`}>
            {boldParts.map((bp, bIdx) => {
              if (bp.startsWith('**') && bp.endsWith('**') && bp.length > 4) {
                return (
                  <strong key={`b-${bIdx}`} className="font-semibold text-[#141416] dark:text-[#EDEDEF]">
                    {bp.slice(2, -2)}
                  </strong>
                );
              }
              return bp;
            })}
          </span>
        );
      }

      const num = Number(m[1]);
      const src = sourceByIndex.get(num);
      if (!src) return null;

      return (
        <button
          key={`c-${pIdx}`}
          type="button"
          onClick={() => onCitationClick(num)}
          title={`${src.domain} — ${src.title}`}
          className="inline-flex items-center justify-center align-super ml-0.5 mr-0.5 px-1.5 min-w-[18px] h-[16px] text-[10px] font-mono font-medium rounded-sm border border-[#D8CEBB] dark:border-[#3A3327] text-[#9A7432] dark:text-[#C9A461] hover:bg-[#9A7432] hover:text-white dark:hover:bg-[#C9A461] dark:hover:text-[#0A0A0B] transition-colors cursor-pointer"
        >
          {num}
        </button>
      );
    });

    if (isBullet) {
      return (
        <div key={`ln-${lineIdx}`} className="flex items-start gap-2.5 pl-1">
          <span className="mt-2.5 w-1 h-1 rounded-full bg-[#9A7432] dark:bg-[#C9A461] shrink-0" />
          <p className="flex-1">{renderedParts}</p>
        </div>
      );
    }

    return <p key={`ln-${lineIdx}`}>{renderedParts}</p>;
  });
}

export function AiOverview({
  query,
  answer,
  streaming,
  aiError,
  aiLatencyMs,
  followUps,
  sources,
  cached,
  citationsSummary,
  onCitationClick,
  onFollowUpClick,
  onRetry,
  hideRetry = false,
  modelUsed,
  fallbackNotice,
}: AiOverviewProps) {
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [vote, setVote] = useState<'up' | 'down' | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  async function handleCopy() {
    if (!answer) return;
    try {
      await navigator.clipboard.writeText(answer);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  function handleReadAloud() {
    if (!('speechSynthesis' in window) || !answer) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const clean = answer.replace(/\[\d+\]/g, '').replace(/\*\*/g, '');
    const utter = new SpeechSynthesisUtterance(clean);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  }

  async function sendFeedback(nextVote: 'up' | 'down') {
    setVote(nextVote);
    setFeedbackError(null);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'sarvagya',
        },
        body: JSON.stringify({ query, vote: nextVote }),
      });
      if (!res.ok) setFeedbackError('Could not save feedback.');
    } catch {
      setFeedbackError('Could not save feedback.');
    }
  }

  if (!streaming && !answer && !aiError) return null;

  return (
    <section
      aria-label="AI Overview"
      className="pt-5 pb-7 border-t border-[#9A7432]/60 dark:border-[#C9A461]/50 border-b border-b-[#E5E2DC] dark:border-b-[#242428] animate-fade-up"
    >
      <div className="flex items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-2.5">
          <h2 className="font-serif text-[19px] font-medium tracking-[-0.01em] text-[#141416] dark:text-[#EDEDEF]">
            Overview
          </h2>
          {streaming && (
            <span className="text-[12px] text-[#9A7432] dark:text-[#C9A461]">Writing…</span>
          )}
          {!streaming && typeof aiLatencyMs === 'number' && aiLatencyMs > 0 && (
            <span className="text-[11.5px] text-[#8E8A82] dark:text-[#6E6D75] tabular-nums">
              · {aiLatencyMs} ms
            </span>
          )}
          {!streaming && cached && (
            <span className="text-[11.5px] text-[#8E8A82] dark:text-[#6E6D75]">· Cached</span>
          )}
          {!streaming && modelUsed && (
            <span className="hidden sm:inline font-mono text-[11px] text-[#8E8A82] dark:text-[#6E6D75]">
              · {modelUsed}
            </span>
          )}
        </div>

        {!streaming && answer && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleReadAloud}
              aria-label={speaking ? 'Stop reading' : 'Read aloud'}
              title={speaking ? 'Stop reading' : 'Read aloud'}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[12px] transition-colors cursor-pointer ${
                speaking
                  ? 'text-[#9A7432] dark:text-[#C9A461]'
                  : 'text-[#5C5A55] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF]'
              }`}
            >
              {speaking ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" strokeWidth={1.6} />}
              <span className="hidden sm:inline">{speaking ? 'Stop' : 'Listen'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy overview"
              title="Copy overview"
              className="inline-flex items-center gap-1 px-2 py-1 text-[12px] text-[#5C5A55] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF] transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#9A7432] dark:text-[#C9A461]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.6} />
                  <span className="hidden sm:inline">Copy</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => sendFeedback('up')}
              aria-label="Helpful"
              className={`p-1.5 transition-colors cursor-pointer ${
                vote === 'up'
                  ? 'text-[#9A7432] dark:text-[#C9A461]'
                  : 'text-[#8E8A82] dark:text-[#6E6D75] hover:text-[#141416] dark:hover:text-[#EDEDEF]'
              }`}
            >
              <ThumbsUp className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={() => sendFeedback('down')}
              aria-label="Not helpful"
              className={`p-1.5 transition-colors cursor-pointer ${
                vote === 'down'
                  ? 'text-[#9A7432] dark:text-[#C9A461]'
                  : 'text-[#8E8A82] dark:text-[#6E6D75] hover:text-[#141416] dark:hover:text-[#EDEDEF]'
              }`}
            >
              <ThumbsDown className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </div>
        )}
      </div>

      {fallbackNotice && (
        <p className="mb-3 text-[12.5px] leading-relaxed text-[#7A766E] dark:text-[#8E8D96]">
          {fallbackNotice}
        </p>
      )}

      {aiError && !answer && (
        <div className="flex flex-wrap items-center justify-between gap-4 py-3 text-[14px] text-[#5C5A55] dark:text-[#A9A8B0]">
          <p className="max-w-xl leading-relaxed">{aiError}</p>
          {!hideRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] font-medium border border-[#DFDBD2] dark:border-[#2C2C32] text-[#141416] dark:text-[#EDEDEF] hover:border-[#9A7432] dark:hover:border-[#C9A461] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.6} />
              Retry
            </button>
          )}
        </div>
      )}

      {(answer || streaming) && (
        <div className="space-y-2.5 text-[15.5px] leading-[1.72] text-[#242320] dark:text-[#E2E1E6] max-w-[70ch]">
          {answer ? renderWithCitations(answer, sources, onCitationClick) : null}
          {streaming && !answer && (
            <div className="space-y-2.5 py-1" aria-hidden="true">
              <div className="h-3.5 w-11/12 bg-[#ECE9E1] dark:bg-[#19191D] animate-pulse rounded-sm" />
              <div className="h-3.5 w-4/5 bg-[#ECE9E1] dark:bg-[#19191D] animate-pulse rounded-sm" />
              <div className="h-3.5 w-2/3 bg-[#ECE9E1] dark:bg-[#19191D] animate-pulse rounded-sm" />
            </div>
          )}
          {streaming && answer && <span className="streaming-caret" aria-hidden="true" />}
        </div>
      )}

      {!streaming && feedbackError && (
        <p className="mt-2 text-[12px] text-[#9A7432] dark:text-[#C9A461]">{feedbackError}</p>
      )}

      {!streaming && sources.length > 0 && citationsSummary && citationsSummary.validIndices.length > 0 && (
        <p className="mt-4 text-[12px] text-[#7A766E] dark:text-[#7E7D86]">
          Grounded in {citationsSummary.validIndices.length} of {sources.length} retrieved sources.
          Verify dates and critical facts against original links.
        </p>
      )}

      {!streaming && followUps.length > 0 && (
        <div className="mt-6 pt-4 border-t border-[#ECE9E1] dark:border-[#1D1D21]">
          <p className="text-[11px] uppercase tracking-[0.14em] text-[#8E8A82] dark:text-[#6E6D75] mb-2.5">
            People also ask
          </p>
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-x-6 gap-y-2">
            {followUps.map((fq, idx) => (
              <button
                key={`${idx}-${fq}`}
                type="button"
                onClick={() => onFollowUpClick(fq)}
                className="text-left text-[14px] text-[#141416] dark:text-[#EDEDEF] hover:text-[#9A7432] dark:hover:text-[#C9A461] underline decoration-[#DFDBD2] dark:decoration-[#2E2E34] hover:decoration-[#9A7432] dark:hover:decoration-[#C9A461] underline-offset-4 transition-colors cursor-pointer"
              >
                {fq}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
