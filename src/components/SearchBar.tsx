import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Camera, Clock, Compass, Mic, Square, X } from 'lucide-react';
import { loadLocalHistory } from '../lib/history';
import { POPULAR_PUBLIC_TERMS } from '../lib/popularTerms';
import type { LocalHistoryEntry } from '../lib/types';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (query: string, visualNote?: string) => void;
  size?: 'hero' | 'compact';
  placeholder?: string;
  historyVersion?: number;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded media.'));
    reader.readAsDataURL(blob);
  });
}

export function SearchBar({
  value,
  onChange,
  onSubmit,
  size = 'hero',
  placeholder = 'Ask anything, in any language…',
  historyVersion = 0,
  inputRef,
}: SearchBarProps) {
  const [recentItems, setRecentItems] = useState<LocalHistoryEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  // MediaRecorder + Gemini transcription state
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [micBlockedIframe, setMicBlockedIframe] = useState(false);

  // Search by Image state
  const [identifyingImage, setIdentifyingImage] = useState(false);
  const [imageNote, setImageNote] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Merge user's local browser history + neutral curated public terms (never other users' logs)
  const trimmed = value.trim().toLowerCase();
  const suggestions: Array<{ label: string; kind: 'history' | 'public' }> = [];
  const seen = new Set<string>();

  for (const item of recentItems) {
    if (!trimmed || item.query.toLowerCase().includes(trimmed)) {
      const k = item.query.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        suggestions.push({ label: item.query, kind: 'history' });
      }
    }
    if (suggestions.length >= 4) break;
  }

  for (const term of POPULAR_PUBLIC_TERMS) {
    if (suggestions.length >= 7) break;
    if (trimmed ? term.toLowerCase().includes(trimmed) : suggestions.length < 5) {
      const k = term.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        suggestions.push({ label: term, kind: 'public' });
      }
    }
  }

  function triggerSearch(q: string, visualNote?: string) {
    const clean = q.trim();
    if (!clean) return;
    setOpen(false);
    setActiveIndex(-1);
    onChange(clean);
    onSubmit(clean, visualNote);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && open && suggestions.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
      return;
    }
    if (e.key === 'ArrowUp' && open && suggestions.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && suggestions[activeIndex]) {
        triggerSearch(suggestions[activeIndex].label);
      } else {
        triggerSearch(value);
      }
    }
  }

  async function toggleMicRecording() {
    setMicError(null);
    setMicBlockedIframe(false);
    setImageNote(null);

    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    if (!window.isSecureContext) {
      setMicError('Microphone recording requires HTTPS (a secure page).');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicError('This browser does not support MediaRecorder audio input.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) {
          setMicError('Recording was too short. Please try speaking again.');
          return;
        }
        setTranscribing(true);
        try {
          const base64 = await blobToBase64(blob);
          const res = await fetch('/api/transcribe', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'sarvagya',
            },
            body: JSON.stringify({ audioBase64: base64, mimeType: blob.type || 'audio/webm' }),
          });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok || !data.text) {
            setMicError(data.error || 'Could not understand the recording.');
          } else {
            triggerSearch(data.text);
          }
        } catch {
          setMicError('Network error while transcribing audio.');
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : '';
      const inIframe = window.self !== window.top;

      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setMicError('No microphone detected on this device.');
      } else if (name === 'SecurityError' || (inIframe && (name === 'NotAllowedError' || /permissions policy|feature policy/i.test(msg)))) {
        setMicBlockedIframe(true);
        setMicError('Microphone access is blocked inside this embedded preview.');
      } else if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicError('Microphone permission denied. Allow microphone access in your browser site settings.');
      } else {
        setMicError(msg || 'Could not access microphone.');
      }
      setRecording(false);
    }
  }

  async function handleImagePicked(file: File | undefined) {
    if (!file) return;
    setMicError(null);
    setImageNote(null);
    if (!file.type.startsWith('image/')) {
      setMicError('Please select a valid image file.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setMicError('Please choose an image smaller than 6 MB.');
      return;
    }

    setIdentifyingImage(true);
    try {
      const base64 = await blobToBase64(file);
      const res = await fetch('/api/vision/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'sarvagya',
        },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: file.type,
          hint: value.trim(),
        }),
      });
      const data = (await res.json()) as { query?: string; description?: string; error?: string };
      if (!res.ok || !data.query) {
        setMicError(data.error || 'Could not identify image.');
      } else {
        setImageNote(data.description || null);
        triggerSearch(data.query, data.description);
      }
    } catch {
      setMicError('Network error while analyzing image.');
    } finally {
      setIdentifyingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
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
        className={`flex items-center gap-1.5 sm:gap-2 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] focus-within:border-[#9A7432] dark:focus-within:border-[#C9A461] transition-colors ${
          isHero
            ? 'px-5 py-3.5 rounded-full shadow-[0_2px_20px_rgba(20,20,22,0.04)] dark:shadow-none'
            : 'px-4 py-2 rounded-full'
        }`}
      >
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setActiveIndex(-1);
          }}
          onClick={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            recording
              ? 'Listening… click stop when done'
              : transcribing
                ? 'Transcribing speech…'
                : identifyingImage
                  ? 'Identifying image…'
                  : placeholder
          }
          aria-label="Search Sarvagya"
          autoComplete="off"
          spellCheck="false"
          className={`flex-1 min-w-0 bg-transparent text-[#141416] dark:text-[#EDEDEF] placeholder:text-[#8E8A82] dark:placeholder:text-[#6E6D75] focus:outline-none ${
            isHero ? 'text-[16px] sm:text-[17px]' : 'text-[15px]'
          }`}
        />

        {value && !recording && (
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

        {/* Search by Image (Gemini multimodal) */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleImagePicked(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={identifyingImage || recording}
          aria-label="Search by image"
          title="Search by image"
          className="p-2 rounded-full text-[#6A6760] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF] transition-colors cursor-pointer disabled:opacity-40"
        >
          <Camera className="w-4 h-4" strokeWidth={1.75} />
        </button>

        {/* MediaRecorder + Gemini Microphone Transcription */}
        <button
          type="button"
          onClick={toggleMicRecording}
          disabled={transcribing || identifyingImage}
          aria-label={recording ? 'Stop recording and search' : 'Voice search'}
          title={recording ? 'Listening… click to stop' : 'Voice search (any language or Hinglish)'}
          className={`p-2 rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
            recording
              ? 'text-red-500 bg-red-500/10 animate-pulse'
              : 'text-[#6A6760] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF]'
          }`}
        >
          {recording ? (
            <Square className="w-3.5 h-3.5 fill-current" />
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

      {recording && (
        <p className="mt-2 px-4 text-[12.5px] text-[#9A7432] dark:text-[#C9A461]">
          Listening… speak in any language or Hinglish, then tap stop to search.
        </p>
      )}

      {micError && (
        <p className="mt-2 px-4 text-[12.5px] text-[#9A7432] dark:text-[#C9A461] flex flex-wrap items-center gap-2">
          <span>{micError}</span>
          {micBlockedIframe && (
            <a
              href={window.location.href}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4 font-medium"
            >
              Open in new tab
            </a>
          )}
        </p>
      )}

      {imageNote && !micError && (
        <p className="mt-2 px-4 text-[12.5px] text-[#6A6760] dark:text-[#8E8D96]">
          Identified: {imageNote}
        </p>
      )}

      {open && suggestions.length > 0 && (
        <ul
          role="listbox"
          aria-label="Suggestions"
          className="absolute left-0 right-0 mt-2 z-40 bg-white dark:bg-[#111113] border border-[#E5E2DC] dark:border-[#242428] rounded-2xl py-2 shadow-[0_14px_40px_rgba(20,20,22,0.08)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.6)]"
        >
          {suggestions.map((item, idx) => (
            <li key={`${item.kind}-${item.label}`} role="option" aria-selected={idx === activeIndex}>
              <button
                type="button"
                onClick={() => triggerSearch(item.label)}
                className={`w-full text-left px-4 py-2.5 flex items-center gap-3 text-[14px] transition-colors cursor-pointer ${
                  idx === activeIndex
                    ? 'bg-[#F3F1EC] dark:bg-[#1A1A1E] text-[#141416] dark:text-[#EDEDEF]'
                    : 'text-[#3D3B37] dark:text-[#D5D4DA] hover:bg-[#F7F5F0] dark:hover:bg-[#17171A]'
                }`}
              >
                {item.kind === 'history' ? (
                  <Clock className="w-3.5 h-3.5 shrink-0 text-[#9A7432] dark:text-[#C9A461]" strokeWidth={1.6} />
                ) : (
                  <Compass className="w-3.5 h-3.5 shrink-0 text-[#8E8A82] dark:text-[#6E6D75]" strokeWidth={1.6} />
                )}
                <span className="truncate flex-1">{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
