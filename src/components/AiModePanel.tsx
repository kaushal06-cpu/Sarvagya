import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ExternalLink, RotateCcw, Volume2 } from 'lucide-react';
import type { SourceResult } from '../lib/types';

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  sources?: SourceResult[];
}

export function AiModePanel({ initialQuery = '' }: { initialQuery?: string }) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [previousInteractionId, setPreviousInteractionId] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seededRef = useRef(false);

  async function sendMessage(raw: string) {
    const clean = raw.trim();
    if (!clean || busy) return;
    setError(null);
    setInput('');
    setTurns((prev) => [...prev, { role: 'user', text: clean }]);
    setBusy(true);
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'sarvagya',
        },
        body: JSON.stringify({
          message: clean,
          previousInteractionId,
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        interactionId?: string;
        sources?: SourceResult[];
        error?: string;
      };
      if (!res.ok || data.error) {
        setError(data.error || 'AI Mode could not reply.');
      } else {
        setPreviousInteractionId(data.interactionId);
        setTurns((prev) => [
          ...prev,
          { role: 'assistant', text: data.reply || 'No response text received.', sources: data.sources },
        ]);
      }
    } catch {
      setError('Could not reach server.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (seededRef.current) return;
    if (initialQuery.trim()) {
      seededRef.current = true;
      sendMessage(initialQuery);
    }
  }, [initialQuery]);

  function speakText(text: string) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.replace(/\[\d+\]/g, ''));
    window.speechSynthesis.speak(utter);
  }

  return (
    <section className="py-5 space-y-6 animate-fade-up">
      <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#E5E2DC] dark:border-[#242428]">
        <div>
          <h2 className="font-serif text-[21px] text-[#141416] dark:text-[#EDEDEF]">AI Mode</h2>
          <p className="text-[13px] text-[#7A766E] dark:text-[#7E7D86]">
            Multi-turn conversation with context memory in any language or Hinglish.
          </p>
        </div>
        {turns.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setTurns([]);
              setPreviousInteractionId(undefined);
              setError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] border border-[#DFDBD2] dark:border-[#2A2A30] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> New chat
          </button>
        )}
      </div>

      <div className="space-y-6 min-h-[200px]">
        {turns.length === 0 && !busy && (
          <p className="py-10 text-[15px] text-[#7A766E] dark:text-[#7E7D86]">
            Ask a follow-up question to explore a topic step by step.
          </p>
        )}

        {turns.map((turn, i) => (
          <div
            key={i}
            className={
              turn.role === 'user'
                ? 'pl-4 border-l-2 border-[#9A7432] dark:border-[#C9A461] font-serif text-[19px] text-[#141416] dark:text-[#EDEDEF]'
                : 'pb-5 border-b border-[#ECE9E1] dark:border-[#1D1D21] space-y-3 text-[15px] leading-[1.7] text-[#242320] dark:text-[#E2E1E6]'
            }
          >
            <p className="whitespace-pre-wrap max-w-[70ch]">{turn.text}</p>
            {turn.role === 'assistant' && (
              <div className="flex flex-wrap items-center gap-4 text-[12px] text-[#7A766E] dark:text-[#7E7D86]">
                <button
                  type="button"
                  onClick={() => speakText(turn.text)}
                  className="inline-flex items-center gap-1 hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" /> Read aloud
                </button>
                {turn.sources && turn.sources.length > 0 && (
                  <div className="flex flex-wrap gap-3">
                    {turn.sources.slice(0, 4).map((s) => (
                      <a
                        key={s.id}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#9A7432] dark:text-[#C9A461] hover:underline"
                      >
                        [{s.index}] {s.domain} <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {busy && <p className="text-[14px] text-[#9A7432] dark:text-[#C9A461]">Thinking…</p>}
        {error && <p className="text-[13.5px] text-[#9A7432] dark:text-[#C9A461]">{error}</p>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] rounded-full focus-within:border-[#9A7432] dark:focus-within:border-[#C9A461]"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a follow-up…"
          aria-label="Ask AI Mode follow-up"
          className="flex-1 bg-transparent text-[15px] text-[#141416] dark:text-[#EDEDEF] placeholder:text-[#8E8A82] focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          aria-label="Send message"
          className="w-9 h-9 rounded-full bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] flex items-center justify-center hover:bg-[#9A7432] dark:hover:bg-[#C9A461] disabled:opacity-40 cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
}
