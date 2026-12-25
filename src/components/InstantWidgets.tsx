import { useEffect, useRef, useState } from 'react';
import { Cloud, Clock, Flag, Pause, Play, RotateCcw } from 'lucide-react';
import { detectInstantWidgetIntent, type InstantWidgetIntent } from '../lib/instantAnswers';

function playTimerChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 660;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.9);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.9);
  } catch {
    // ignore audio block
  }
}

function LiveClockWidget({ city, initialTimeZone }: { city?: string; initialTimeZone?: string }) {
  const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [timeZone, setTimeZone] = useState(initialTimeZone || deviceTz);
  const [placeLabel, setPlaceLabel] = useState(city ? city : 'Your local time');
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (!city) {
      setTimeZone(deviceTz);
      setPlaceLabel('Your local time');
      return;
    }
    if (initialTimeZone) {
      setTimeZone(initialTimeZone);
      setPlaceLabel(city.replace(/\b\w/g, (c) => c.toUpperCase()));
      return;
    }
    // Resolve arbitrary city via Open-Meteo geocoding
    fetch(`/api/instant/timezone?city=${encodeURIComponent(city)}`)
      .then(async (r) => {
        const d = (await r.json()) as { name?: string; country?: string; timezone?: string; error?: string };
        if (!r.ok || !d.timezone) throw new Error(d.error || 'City not found');
        setTimeZone(d.timezone);
        setPlaceLabel(d.country ? `${d.name}, ${d.country}` : d.name || city);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Timezone unavailable'));
  }, [city, deviceTz, initialTimeZone]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const timeStr = new Intl.DateTimeFormat(undefined, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(now);

  const dateStr = new Intl.DateTimeFormat(undefined, {
    timeZone,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(now);

  return (
    <section className="mb-6 py-5 border-y border-[#9A7432]/50 dark:border-[#C9A461]/40 flex flex-wrap items-baseline justify-between gap-4">
      <div>
        <p className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-[#9A7432] dark:text-[#C9A461]">
          <Clock className="w-3.5 h-3.5" /> {placeLabel}
        </p>
        <p className="mt-1 font-serif text-4xl sm:text-5xl text-[#141416] dark:text-[#EDEDEF] tabular-nums tracking-[-0.02em]">
          {timeStr}
        </p>
        <p className="mt-1 text-[13.5px] text-[#6A6760] dark:text-[#8E8D96]">{dateStr}</p>
      </div>
      <div className="text-right text-[12.5px] text-[#7A766E] dark:text-[#7E7D86]">
        <p className="font-mono">{timeZone}</p>
        {error && <p className="text-[#9A7432] dark:text-[#C9A461] mt-1">{error}</p>}
      </div>
    </section>
  );
}

function WeatherWidget({ city }: { city?: string }) {
  const [data, setData] = useState<{
    location: string;
    temperatureC: number | null;
    feelsLikeC: number | null;
    humidity: number | null;
    windKmh: number | null;
    condition: string;
    daily: Array<{ date: string; maxC: number | null; minC: number | null; condition: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    const load = (qs: string) => {
      fetch(`/api/instant/weather?${qs}`)
        .then(async (r) => {
          const json = await r.json();
          if (!r.ok) throw new Error(json.error || 'Weather unavailable');
          setData(json);
        })
        .catch((e) => setError(e instanceof Error ? e.message : 'Weather unavailable'));
    };

    if (city) {
      load(`city=${encodeURIComponent(city)}`);
    } else if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => load(`lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`),
        () => load('city=Ahmedabad'),
        { timeout: 4000 },
      );
    } else {
      load('city=Ahmedabad');
    }
  }, [city]);

  if (error) {
    return (
      <section className="mb-6 py-4 border-y border-[#E5E2DC] dark:border-[#242428] text-[14px] text-[#6A6760] dark:text-[#8E8D96]">
        Weather: {error}
      </section>
    );
  }
  if (!data) {
    return (
      <section className="mb-6 py-5 border-y border-[#E5E2DC] dark:border-[#242428] text-[13px] text-[#7A766E]">
        Loading live weather…
      </section>
    );
  }

  return (
    <section className="mb-6 py-5 border-y border-[#9A7432]/50 dark:border-[#C9A461]/40">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-[#9A7432] dark:text-[#C9A461]">
            <Cloud className="w-3.5 h-3.5" /> {data.location} · Open-Meteo
          </p>
          <p className="mt-1 font-serif text-4xl text-[#141416] dark:text-[#EDEDEF] tabular-nums">
            {data.temperatureC !== null ? `${Math.round(data.temperatureC)}°C` : '—'}{' '}
            <span className="text-[20px] font-normal text-[#5C5A55] dark:text-[#9E9DA3]">
              {data.condition}
            </span>
          </p>
        </div>
        <div className="flex gap-5 text-[13px] text-[#6A6760] dark:text-[#8E8D96] tabular-nums">
          {data.feelsLikeC !== null && <span>Feels {Math.round(data.feelsLikeC)}°C</span>}
          {data.humidity !== null && <span>Humidity {data.humidity}%</span>}
          {data.windKmh !== null && <span>Wind {Math.round(data.windKmh)} km/h</span>}
        </div>
      </div>
      {data.daily.length > 0 && (
        <div className="mt-4 pt-3 border-t border-[#ECE9E1] dark:border-[#1D1D21] grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12.5px]">
          {data.daily.map((d) => (
            <div key={d.date}>
              <p className="text-[#8E8A82] dark:text-[#6E6D75]">
                {new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(
                  new Date(`${d.date}T12:00:00`),
                )}
              </p>
              <p className="text-[#141416] dark:text-[#EDEDEF] tabular-nums mt-0.5">
                {d.maxC !== null ? `${Math.round(d.maxC)}°` : '—'} /{' '}
                <span className="text-[#7A766E]">{d.minC !== null ? `${Math.round(d.minC)}°` : '—'}</span>
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function CurrencyWidget({ amount, from, to }: { amount: number; from: string; to: string }) {
  const [res, setRes] = useState<{ converted: number; rate: number; date?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRes(null);
    setError(null);
    fetch(`/api/instant/currency?amount=${amount}&from=${from}&to=${to}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Unavailable');
        setRes(d);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Unavailable'));
  }, [amount, from, to]);

  return (
    <section className="mb-6 py-5 border-y border-[#9A7432]/50 dark:border-[#C9A461]/40">
      <p className="text-[11px] uppercase tracking-[0.16em] text-[#9A7432] dark:text-[#C9A461]">
        Currency · Frankfurter (ECB)
      </p>
      {error ? (
        <p className="mt-2 text-[14px] text-[#6A6760] dark:text-[#8E8D96]">{error}</p>
      ) : res ? (
        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-3">
          <p className="font-serif text-3xl sm:text-4xl text-[#141416] dark:text-[#EDEDEF] tabular-nums">
            {amount.toLocaleString()} {from} = {res.converted.toLocaleString(undefined, { maximumFractionDigits: 4 })} {to}
          </p>
          <p className="text-[12.5px] text-[#7A766E] dark:text-[#7E7D86] tabular-nums">
            1 {from} = {res.rate.toFixed(4)} {to} {res.date ? `· ${res.date}` : ''}
          </p>
        </div>
      ) : (
        <p className="mt-2 text-[13.5px] text-[#7A766E]">Fetching live rate…</p>
      )}
    </section>
  );
}

function DictionaryWidget({ word }: { word: string }) {
  const [entry, setEntry] = useState<{
    word: string;
    phonetic: string;
    meanings: Array<{ partOfSpeech: string; definitions: Array<{ definition: string; example: string }> }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEntry(null);
    setError(null);
    fetch(`/api/instant/dictionary?word=${encodeURIComponent(word)}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Not found');
        setEntry(d);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Not found'));
  }, [word]);

  if (error) return null;
  if (!entry) return null;

  return (
    <section className="mb-6 py-5 border-y border-[#9A7432]/50 dark:border-[#C9A461]/40 space-y-3">
      <div className="flex items-baseline gap-3">
        <p className="font-serif text-3xl text-[#141416] dark:text-[#EDEDEF]">{entry.word}</p>
        {entry.phonetic && (
          <span className="font-mono text-[13px] text-[#9A7432] dark:text-[#C9A461]">{entry.phonetic}</span>
        )}
      </div>
      <div className="space-y-2.5 text-[14.5px]">
        {entry.meanings.map((m, i) => (
          <div key={i}>
            <span className="italic text-[#7A766E] dark:text-[#8E8D96] mr-2">{m.partOfSpeech}</span>
            <span className="text-[#242320] dark:text-[#E2E1E6]">{m.definitions[0]?.definition}</span>
            {m.definitions[0]?.example && (
              <p className="text-[13px] text-[#7A766E] dark:text-[#7E7D86] mt-0.5 pl-3 border-l border-[#DFDBD2] dark:border-[#2A2A30]">
                “{m.definitions[0].example}”
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function TranslateWidget({ text, targetLang }: { text: string; targetLang: string }) {
  const [out, setOut] = useState<{ translated: string; sourceLanguage?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOut(null);
    setError(null);
    fetch('/api/instant/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sarvagya' },
      body: JSON.stringify({ text, targetLang }),
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Translation unavailable');
        setOut(d);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Translation unavailable'));
  }, [text, targetLang]);

  return (
    <section className="mb-6 py-5 border-y border-[#9A7432]/50 dark:border-[#C9A461]/40">
      <p className="text-[11px] uppercase tracking-[0.16em] text-[#9A7432] dark:text-[#C9A461]">
        Translation · {out?.sourceLanguage || 'Auto'} → {targetLang}
      </p>
      {error ? (
        <p className="mt-2 text-[14px] text-[#6A6760] dark:text-[#8E8D96]">{error}</p>
      ) : out ? (
        <p className="mt-2 font-serif text-2xl sm:text-3xl text-[#141416] dark:text-[#EDEDEF]">
          {out.translated}
        </p>
      ) : (
        <p className="mt-2 text-[13.5px] text-[#7A766E]">Translating…</p>
      )}
    </section>
  );
}

function TimerWidget({ initialSeconds }: { initialSeconds: number }) {
  const [remaining, setRemaining] = useState(initialSeconds);
  const [running, setRunning] = useState(true);

  useEffect(() => {
    setRemaining(initialSeconds);
    setRunning(true);
  }, [initialSeconds]);

  useEffect(() => {
    if (!running || remaining <= 0) return;
    const id = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setRunning(false);
          playTimerChime();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, remaining]);

  const h = Math.floor(remaining / 3600);
  const m = Math.floor((remaining % 3600) / 60);
  const s = remaining % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <section className="mb-6 py-5 border-y border-[#9A7432]/50 dark:border-[#C9A461]/40 flex flex-wrap items-center justify-between gap-4">
      <div>
        <p className="text-[11px] uppercase tracking-[0.16em] text-[#9A7432] dark:text-[#C9A461]">
          Timer {remaining === 0 ? '· Complete' : ''}
        </p>
        <p className="mt-1 font-serif text-4xl sm:text-5xl text-[#141416] dark:text-[#EDEDEF] tabular-nums">
          {h > 0 ? `${pad(h)}:` : ''}
          {pad(m)}:{pad(s)}
        </p>
      </div>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => setRunning((r) => !r)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] cursor-pointer"
        >
          {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {running ? 'Pause' : 'Start'}
        </button>
        <button
          type="button"
          onClick={() => {
            setRemaining(initialSeconds);
            setRunning(false);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </button>
      </div>
    </section>
  );
}

function StopwatchWidget() {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [running, setRunning] = useState(false);
  const [laps, setLaps] = useState<number[]>([]);
  const startRef = useRef<number>(0);

  useEffect(() => {
    if (!running) return;
    startRef.current = Date.now() - elapsedMs;
    const id = window.setInterval(() => setElapsedMs(Date.now() - startRef.current), 40);
    return () => window.clearInterval(id);
  }, [running]);

  const fmt = (ms: number) => {
    const mins = Math.floor(ms / 60000);
    const secs = Math.floor((ms % 60000) / 1000);
    const cs = Math.floor((ms % 1000) / 10);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  };

  return (
    <section className="mb-6 py-5 border-y border-[#9A7432]/50 dark:border-[#C9A461]/40">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#9A7432] dark:text-[#C9A461]">
            Stopwatch
          </p>
          <p className="mt-1 font-serif text-4xl sm:text-5xl text-[#141416] dark:text-[#EDEDEF] tabular-nums">
            {fmt(elapsedMs)}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] cursor-pointer"
          >
            {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {running ? 'Pause' : 'Start'}
          </button>
          {running && (
            <button
              type="button"
              onClick={() => setLaps((prev) => [elapsedMs, ...prev].slice(0, 6))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" /> Lap
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              setElapsedMs(0);
              setLaps([]);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        </div>
      </div>
      {laps.length > 0 && (
        <div className="mt-3 pt-3 border-t border-[#ECE9E1] dark:border-[#1D1D21] flex flex-wrap gap-4 text-[12.5px] font-mono text-[#6A6760] dark:text-[#8E8D96] tabular-nums">
          {laps.map((l, i) => (
            <span key={`${l}-${i}`}>
              Lap {laps.length - i}: {fmt(l)}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

export function InstantWidgetBar({ query }: { query: string }) {
  const intent: InstantWidgetIntent = detectInstantWidgetIntent(query);
  if (!intent) return null;

  if (intent.kind === 'clock') return <LiveClockWidget city={intent.city} initialTimeZone={intent.timeZone} />;
  if (intent.kind === 'weather') return <WeatherWidget city={intent.city} />;
  if (intent.kind === 'currency') return <CurrencyWidget amount={intent.amount} from={intent.from} to={intent.to} />;
  if (intent.kind === 'dictionary') return <DictionaryWidget word={intent.word} />;
  if (intent.kind === 'translate') return <TranslateWidget text={intent.text} targetLang={intent.targetLang} />;
  if (intent.kind === 'timer') return <TimerWidget initialSeconds={intent.seconds} />;
  if (intent.kind === 'stopwatch') return <StopwatchWidget />;
  return null;
}
