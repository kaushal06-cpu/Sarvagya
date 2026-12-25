import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Clock, Mic, MicOff, X } from 'lucide-react';
import { loadLocalHistory } from '../lib/history';
import type { LocalHistoryEntry } from '../lib/types';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (query: string) => void;
  size?: 'hero' | 'compact';
  placeholder?: string;
  historyVersion?: number;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function SearchBar({
  value,
  onChange,
  onSubmit,
  size = 'hero',
  placeholder = 'Ask anything, in any language…',
  historyVersion = 0,
}: SearchBarProps) {
  const [recentItems, setRecentItems] = useState<LocalHistoryEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    setRecentItems(loadLocalHistory());
  }, [historyVersion, open]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Only suggest from THIS user's local browser history — never other users' query logs
  const trimmed = value.trim().toLowerCase();
  const filtered = trimmed
    ? recentItems.filter((item) => item.query.toLowerCase().includes(trimmed)).slice(0, 6)
    : recentItems.slice(0, 6);

  function triggerSearch(q: string) {
    const clean = q.trim();
    if (!clean) return;
    setOpen(false);
    setActiveIndex(-1);
    onChange(clean);
    onSubmit(clean);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && open && filtered.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
      return;
    }
    if (e.key === 'ArrowUp' && open && filtered.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? filtered.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && filtered[activeIndex]) {
        triggerSearch(filtered[activeIndex].query);
      } else {
        triggerSearch(value);
      }
    }
  }

  function toggleVoice() {
    setVoiceError(null);
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechCtor =
      (window as unknown as Record<string, new () => SpeechRecognitionLike>).SpeechRecognition ||
      (window as unknown as Record<string, new () => SpeechRecognitionLike>).webkitSpeechRecognition;

    if (!SpeechCtor) {
      setVoiceError('Voice input is not supported in this browser.');
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = navigator.language || 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          onChange(transcript);
          triggerSearch(transcript);
        }
      };
      rec.onerror = () => {
        setVoiceError('Microphone access was unavailable.');
        setListening(false);
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setVoiceError('Could not start voice input.');
      setListening(false);
    }
  }

  const isHero = size === 'hero';

  return (
    <div ref={containerRef} className="relative w-full">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          triggerSearch(value);
        }}
        role="search"
        className={`flex items-center gap-2 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] focus-within:border-[#9A7432] dark:focus-within:border-[#C9A461] transition-colors ${
          isHero ? 'px-5 py-3.5 rounded-full shadow-[0_2px_20px_rgba(20,20,22,0.04)] dark:shadow-none' : 'px-4 py-2 rounded-full'
        }`}
      >
        <input
          type="text"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setActiveIndex(-1);
          }}
          onClick={() => {
            if (filtered.length > 0) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Search Sarvagya"
          autoComplete="off"
          spellCheck="false"
          className={`flex-1 min-w-0 bg-transparent text-[#141416] dark:text-[#EDEDEF] placeholder:text-[#8E8A82] dark:placeholder:text-[#6E6D75] focus:outline-none ${
            isHero ? 'text-[16px] sm:text-[17px]' : 'text-[15px]'
          }`}
        />

        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setActiveIndex(-1);
            }}
            aria-label="Clear query"
            className="p-1.5 rounded-full text-[#7A766E] dark:text-[#8E8D96] hover:text-[#141416] dark:hover:text-[#EDEDEF] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        )}

        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice search' : 'Voice search'}
          title={listening ? 'Listening… click to stop' : 'Voice search'}
          className={`p-2 rounded-full transition-colors cursor-pointer ${
            listening
              ? 'text-[#9A7432] dark:text-[#C9A461] bg-[#9A7432]/10 dark:bg-[#C9A461]/15'
              : 'text-[#6A6760] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF]'
          }`}
        >
          {listening ? (
            <MicOff className="w-4 h-4" strokeWidth={1.75} />
          ) : (
            <Mic className="w-4 h-4" strokeWidth={1.75} />
          )}
        </button>

        <button
          type="submit"
          aria-label="Submit search"
          className={`inline-flex items-center justify-center rounded-full bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] hover:bg-[#9A7432] dark:hover:bg-[#C9A461] transition-colors cursor-pointer shrink-0 ${
            isHero ? 'w-10 h-10' : 'w-8 h-8'
          }`}
        >
          <ArrowRight className={isHero ? 'w-4 h-4' : 'w-3.5 h-3.5'} strokeWidth={1.9} />
        </button>
      </form>

      {voiceError && (
        <p className="mt-2 text-[12px] text-[#9A7432] dark:text-[#C9A461] px-4">{voiceError}</p>
      )}

      {open && filtered.length > 0 && (
        <ul
          role="listbox"
          aria-label="Recent searches from this browser"
          className="absolute left-0 right-0 mt-2 z-40 bg-white dark:bg-[#111113] border border-[#E5E2DC] dark:border-[#242428] rounded-2xl py-2 shadow-[0_14px_40px_rgba(20,20,22,0.08)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.6)]"
        >
          <li className="px-4 py-1 text-[11px] uppercase tracking-[0.14em] text-[#8E8A82] dark:text-[#6E6D75]">
            Recent on this device
          </li>
          {filtered.map((item, idx) => (
            <li key={item.id} role="option" aria-selected={idx === activeIndex}>
              <button
                type="button"
                onClick={() => triggerSearch(item.query)}
                className={`w-full text-left px-4 py-2.5 flex items-center gap-3 text-[14px] transition-colors cursor-pointer ${
                  idx === activeIndex
                    ? 'bg-[#F3F1EC] dark:bg-[#1A1A1E] text-[#141416] dark:text-[#EDEDEF]'
                    : 'text-[#3D3B37] dark:text-[#D5D4DA] hover:bg-[#F7F5F0] dark:hover:bg-[#17171A]'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0 text-[#8E8A82] dark:text-[#6E6D75]" strokeWidth={1.6} />
                <span className="truncate flex-1">{item.query}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
