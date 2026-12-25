import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Search, X } from 'lucide-react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (query: string) => void;
  placeholder?: string;
  size?: 'hero' | 'compact';
  autoFocus?: boolean;
  languageHint?: 'all' | 'en' | 'hi' | 'gu';
}

export function SearchBar({
  value,
  onChange,
  onSubmit,
  placeholder = 'Search English, Hindi, or Gujarati web pages…',
  size = 'hero',
  autoFocus = false,
  languageHint = 'all',
}: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  // Global "/" shortcut to focus search bar
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (e.key === '/' && !inInput) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Outside click closes dropdown
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Debounced autocomplete fetch
  useEffect(() => {
    if (!open) return;
    const trimmed = value.trim();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(trimmed)}`);
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: string[] };
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        setActiveIndex(-1);
      } catch {
        setSuggestions([]);
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [value, open]);

  const handleVoiceToggle = () => {
    setVoiceNote(null);
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceNote('Voice search is not supported in this browser.');
      return;
    }

    const rec = new SpeechCtor();
    rec.lang = languageHint === 'hi' ? 'hi-IN' : languageHint === 'gu' ? 'gu-IN' : 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        onChange(transcript);
        setOpen(false);
        onSubmit(transcript);
      }
    };
    rec.onerror = () => {
      setVoiceNote('Could not capture audio. Check microphone permissions.');
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
    };
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActiveIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = activeIndex >= 0 ? suggestions[activeIndex] : value;
      onChange(picked);
      setOpen(false);
      onSubmit(picked);
    }
  };

  const isHero = size === 'hero';

  return (
    <div ref={containerRef} className="relative w-full">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setOpen(false);
          onSubmit(value);
        }}
        className={`flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-white transition-colors focus-within:border-[#0F5C6E] focus-within:ring-2 focus-within:ring-[#0F5C6E]/15 dark:border-[#262D38] dark:bg-[#161B22] dark:focus-within:border-[#4DB6C9] dark:focus-within:ring-[#4DB6C9]/20 ${
          isHero ? 'px-4 py-3 shadow-sm' : 'px-3 py-2'
        }`}
      >
        <Search
          className={`shrink-0 text-slate-400 dark:text-slate-500 ${isHero ? 'h-5 w-5' : 'h-4 w-4'}`}
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="text"
          value={value}
          autoFocus={autoFocus}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setVoiceNote(null);
          }}
          onKeyDown={handleKeyDown}
          aria-label="Search query"
          aria-expanded={open && suggestions.length > 0}
          aria-autocomplete="list"
          placeholder={placeholder}
          className={`min-w-0 flex-1 bg-transparent text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-[#E6EDF3] dark:placeholder:text-slate-500 ${
            isHero ? 'text-base' : 'text-sm'
          }`}
        />

        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={handleVoiceToggle}
          aria-label={listening ? 'Stop voice search' : 'Start voice search'}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] ${
            listening
              ? 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400'
              : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
        </button>

        <button
          type="submit"
          className={`shrink-0 whitespace-nowrap rounded-lg bg-[#0F5C6E] font-medium text-white transition-colors hover:bg-[#0B4755] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] focus-visible:ring-offset-2 dark:bg-[#4DB6C9] dark:text-[#0D1117] dark:hover:bg-[#6BC4D4] dark:focus-visible:ring-offset-[#161B22] ${
            isHero ? 'px-5 py-2 text-sm' : 'px-4 py-1.5 text-xs'
          }`}
        >
          Search
        </button>
      </form>

      {voiceNote && (
        <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-400">
          {voiceNote}
        </p>
      )}

      {open && suggestions.length > 0 && (
        <ul
          role="listbox"
          aria-label="Search suggestions"
          className="absolute left-0 right-0 z-30 mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg dark:border-[#262D38] dark:bg-[#161B22]"
        >
          {suggestions.map((item, idx) => (
            <li key={item} role="option" aria-selected={idx === activeIndex}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(item);
                  setOpen(false);
                  onSubmit(item);
                }}
                className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors ${
                  idx === activeIndex
                    ? 'bg-slate-100 text-[#0F5C6E] dark:bg-slate-800 dark:text-[#4DB6C9]'
                    : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/70'
                }`}
              >
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span className="truncate">{item}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
