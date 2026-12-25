import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Moon, RotateCcw, Sun, User } from 'lucide-react';
import { AccountModal } from './components/AccountModal';
import { AdminConsole } from './components/AdminConsole';
import { AiOverview } from './components/AiOverview';
import {
  LogoConceptsPage,
  SarvagyaWordmark,
  type LogoConceptId,
} from './components/LogoConcepts';
import { ImagesGrid, NewsList, VideosGrid } from './components/MediaViews';
import { ResultCard, ResultsSkeleton } from './components/ResultCard';
import { SearchBar } from './components/SearchBar';
import { PrivacyPage, TakedownPage } from './components/StaticPages';
import { HistoryPage } from './components/HistoryPage';
import { addLocalHistory, loadLocalHistory } from './lib/history';
import type {
  DateFilter,
  LocalHistoryEntry,
  SearchMetaPayload,
  SearchTab,
  UserProfile,
} from './lib/types';

type AppView = 'home' | 'search' | 'history' | 'logos' | 'privacy' | 'takedown' | 'admin';

const TABS: Array<{ id: SearchTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'images', label: 'Images' },
  { id: 'videos', label: 'Videos' },
  { id: 'news', label: 'News' },
];

const LOGO_STORAGE_KEY = 'sarvagya_logo_preview';

function getInitialTheme(): 'dark' | 'light' {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function getInitialLogoConcept(): LogoConceptId {
  try {
    const saved = window.localStorage.getItem(LOGO_STORAGE_KEY);
    if (saved === 'folio' || saved === 'shirorekha' || saved === 'axis') return saved;
  } catch {
    // ignore storage errors
  }
  return 'folio';
}

function parseRouteFromUrl(): { view: AppView; q: string; tab: SearchTab; date: DateFilter } {
  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view');
  const q = params.get('q')?.trim() || '';
  const tabParam = params.get('tab');
  const tab: SearchTab =
    tabParam === 'images' || tabParam === 'videos' || tabParam === 'news' ? tabParam : 'all';
  const dateParam = params.get('date');
  const date: DateFilter =
    dateParam === 'day' || dateParam === 'week' || dateParam === 'month' || dateParam === 'year'
      ? dateParam
      : 'any';

  if (viewParam === 'history') return { view: 'history', q, tab, date };
  if (viewParam === 'logos') return { view: 'logos', q, tab, date };
  if (viewParam === 'privacy') return { view: 'privacy', q, tab, date };
  if (viewParam === 'takedown') return { view: 'takedown', q, tab, date };
  if (viewParam === 'admin') return { view: 'admin', q, tab, date };
  if (q) return { view: 'search', q, tab, date };
  return { view: 'home', q: '', tab: 'all', date: 'any' };
}

export default function App() {
  const initial = parseRouteFromUrl();
  const [view, setView] = useState<AppView>(initial.view);
  const [queryInput, setQueryInput] = useState(initial.q);
  const [activeQuery, setActiveQuery] = useState(initial.q);
  const [tab, setTab] = useState<SearchTab>(initial.tab);
  const [dateFilter, setDateFilter] = useState<DateFilter>(initial.date);

  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [logoConcept, setLogoConcept] = useState<LogoConceptId>(getInitialLogoConcept);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);

  const [historyVersion, setHistoryVersion] = useState(0);
  const [recentHome, setRecentHome] = useState<LocalHistoryEntry[]>(() => loadLocalHistory().slice(0, 5));

  // Search streaming state
  const [meta, setMeta] = useState<SearchMetaPayload | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiStreaming, setAiStreaming] = useState(false);
  const [aiError, setAiError] = useState<string | undefined>(undefined);
  const [streamError, setStreamError] = useState<string | undefined>(undefined);
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [citationsSummary, setCitationsSummary] = useState<{
    validIndices: number[];
    invalidIndices: number[];
    citationCount: number;
  } | null>(null);
  const [highlightedSource, setHighlightedSource] = useState<number | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);

  // Follow system theme changes when user has not explicitly pinned a manual override
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      try {
        const pinned = window.localStorage.getItem('sarvagya_theme');
        if (pinned === 'light' || pinned === 'dark') return;
      } catch {
        // ignore
      }
      const next = e.matches ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', e.matches);
      setTheme(next);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Restore cookie-backed user session on load
  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((d: { user?: UserProfile | null }) => setUser(d.user ?? null))
      .catch(() => setUser(null));
  }, []);

  useEffect(() => {
    setRecentHome(loadLocalHistory().slice(0, 5));
  }, [historyVersion]);

  const stopStream = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, []);

  useEffect(() => () => stopStream(), [stopStream]);

  const pushUrl = useCallback(
    (nextView: AppView, q = '', nextTab: SearchTab = 'all', nextDate: DateFilter = 'any') => {
      const params = new URLSearchParams();
      if (nextView === 'search' && q) {
        params.set('q', q);
        if (nextTab !== 'all') params.set('tab', nextTab);
        if (nextDate !== 'any') params.set('date', nextDate);
      } else if (nextView !== 'home') {
        params.set('view', nextView);
      }
      const qs = params.toString();
      const target = qs ? `?${qs}` : window.location.pathname;
      window.history.pushState({}, '', target);
    },
    [],
  );

  const runSearch = useCallback(
    (rawQ: string, nextTab: SearchTab = tab, nextDate: DateFilter = dateFilter, retry = false) => {
      const clean = rawQ.trim();
      if (!clean) return;

      stopStream();
      setView('search');
      setQueryInput(clean);
      setActiveQuery(clean);
      setTab(nextTab);
      setDateFilter(nextDate);
      setMeta(null);
      setLoadingMeta(true);
      setAiAnswer('');
      setAiStreaming(nextTab === 'all');
      setAiError(undefined);
      setStreamError(undefined);
      setFollowUps([]);
      setCitationsSummary(null);
      setHighlightedSource(null);

      if (!retry) {
        addLocalHistory(clean, nextTab);
        setHistoryVersion((v) => v + 1);
        pushUrl('search', clean, nextTab, nextDate);
      }

      const url = `/api/search/stream?q=${encodeURIComponent(clean)}&tab=${encodeURIComponent(
        nextTab,
      )}&date=${encodeURIComponent(nextDate)}${retry ? '&retry=1' : ''}`;

      const es = new EventSource(url);
      eventSourceRef.current = es;

      es.addEventListener('meta', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as SearchMetaPayload;
          setMeta(payload);
          setLoadingMeta(false);
        } catch {
          setLoadingMeta(false);
        }
      });

      es.addEventListener('delta', (evt) => {
        try {
          const chunk = JSON.parse((evt as MessageEvent).data) as string;
          setAiAnswer((prev) => prev + chunk);
        } catch {
          // ignore malformed delta
        }
      });

      es.addEventListener('ai_error', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as { message?: string };
          setAiError(payload.message || 'AI Overview could not complete.');
          setAiStreaming(false);
        } catch {
          setAiStreaming(false);
        }
      });

      es.addEventListener('error', (evt) => {
        // Distinguish explicit SSE error event with JSON payload vs connection closed
        const msgEvent = evt as MessageEvent;
        if (msgEvent && typeof msgEvent.data === 'string' && msgEvent.data) {
          try {
            const payload = JSON.parse(msgEvent.data) as { message?: string };
            setStreamError(payload.message || 'Search failed.');
          } catch {
            setStreamError('Connection interrupted while searching.');
          }
        }
        setLoadingMeta(false);
        setAiStreaming(false);
        es.close();
        if (eventSourceRef.current === es) eventSourceRef.current = null;
      });

      es.addEventListener('done', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as {
            followUps?: string[];
            citationsValid?: { validIndices: number[]; invalidIndices: number[]; citationCount: number };
            answer?: string;
          };
          if (typeof payload.answer === 'string' && payload.answer.length > 0) {
            setAiAnswer(payload.answer);
          }
          setFollowUps(payload.followUps ?? []);
          setCitationsSummary(payload.citationsValid ?? null);
        } catch {
          // ignore
        }
        setLoadingMeta(false);
        setAiStreaming(false);
        es.close();
        if (eventSourceRef.current === es) eventSourceRef.current = null;
      });
    },
    [dateFilter, pushUrl, stopStream, tab],
  );

  // Trigger initial search if URL had ?q=...
  const initialSearchTriggered = useRef(false);
  useEffect(() => {
    if (initialSearchTriggered.current) return;
    initialSearchTriggered.current = true;
    if (initial.view === 'search' && initial.q) {
      runSearch(initial.q, initial.tab, initial.date, false);
    }
  }, [initial.date, initial.q, initial.tab, initial.view, runSearch]);

  // Browser back/forward
  useEffect(() => {
    function onPopState() {
      const next = parseRouteFromUrl();
      if (next.view === 'search' && next.q) {
        runSearch(next.q, next.tab, next.date, false);
      } else {
        stopStream();
        setView(next.view);
        setQueryInput(next.q);
      }
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [runSearch, stopStream]);

  function navigateTo(nextView: AppView) {
    stopStream();
    setView(nextView);
    if (nextView === 'home') {
      setQueryInput('');
      setActiveQuery('');
    }
    pushUrl(nextView);
    window.scrollTo({ top: 0 });
  }

  function toggleTheme() {
    const next: 'dark' | 'light' = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      window.localStorage.setItem('sarvagya_theme', next);
    } catch {
      // ignore
    }
    setTheme(next);
  }

  function handlePreviewLogo(id: LogoConceptId) {
    setLogoConcept(id);
    try {
      window.localStorage.setItem(LOGO_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }

  function handleCitationClick(index: number) {
    const el = document.getElementById(`source-${index}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedSource(index);
      window.setTimeout(() => {
        setHighlightedSource((prev) => (prev === index ? null : prev));
      }, 2200);
    }
  }

  const isSearchView = view === 'search';
  const showRewrites =
    meta &&
    meta.rewrittenQueries.length > 1 &&
    meta.rewrittenQueries.some((rq) => rq.toLowerCase() !== meta.query.toLowerCase());

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-[#141416] dark:bg-[#0A0A0B] dark:text-[#EDEDEF] transition-colors">
      {/* Crisp 3-zone top bar */}
      <header className="sticky top-0 z-30 border-b border-[#E5E2DC]/80 dark:border-[#1E1E22] bg-[#FAF9F6]/95 dark:bg-[#0A0A0B]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {view === 'home' ? (
            <div className="shrink-0" aria-hidden="true" />
          ) : (
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="shrink-0 cursor-pointer focus:outline-none"
              aria-label="Sarvagya home"
            >
              <SarvagyaWordmark concept={logoConcept} size="sm" />
            </button>
          )}

          {isSearchView && (
            <div className="hidden md:block flex-1 max-w-xl mx-4">
              <SearchBar
                size="compact"
                value={queryInput}
                onChange={setQueryInput}
                onSubmit={(q) => runSearch(q, tab, dateFilter)}
                historyVersion={historyVersion}
              />
            </div>
          )}

          <nav className="flex items-center gap-4 sm:gap-5 shrink-0 text-[13px] text-[#5C5A55] dark:text-[#9E9DA3]">
            <button
              type="button"
              onClick={() => navigateTo('history')}
              className={`hover:text-[#141416] dark:hover:text-[#EDEDEF] transition-colors cursor-pointer whitespace-nowrap ${
                view === 'history' ? 'text-[#9A7432] dark:text-[#C9A461] font-medium' : ''
              }`}
            >
              History
            </button>
            <button
              type="button"
              onClick={() => navigateTo('logos')}
              className={`hidden sm:inline hover:text-[#141416] dark:hover:text-[#EDEDEF] transition-colors cursor-pointer whitespace-nowrap ${
                view === 'logos' ? 'text-[#9A7432] dark:text-[#C9A461] font-medium' : ''
              }`}
            >
              Logos
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-1.5 text-[#5C5A55] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" strokeWidth={1.65} />
              ) : (
                <Moon className="w-4 h-4" strokeWidth={1.65} />
              )}
            </button>
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              aria-label={user ? `Account (${user.name})` : 'Sign in'}
              title={user ? user.name : 'Optional sign in'}
              className="inline-flex items-center gap-1.5 p-1.5 text-[#5C5A55] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF] transition-colors cursor-pointer"
            >
              <User className="w-4 h-4" strokeWidth={1.65} />
              {user && <span className="hidden lg:inline text-[12.5px]">{user.name.split(' ')[0]}</span>}
            </button>
          </nav>
        </div>

        {isSearchView && (
          <div className="md:hidden px-4 pb-3">
            <SearchBar
              size="compact"
              value={queryInput}
              onChange={setQueryInput}
              onSubmit={(q) => runSearch(q, tab, dateFilter)}
              historyVersion={historyVersion}
            />
          </div>
        )}
      </header>

      {/* Main Content */}
      <div className="flex-1">
        {view === 'home' && (
          <main className="mx-auto max-w-2xl px-4 sm:px-6 pt-20 sm:pt-28 pb-20 flex flex-col items-center animate-fade-up">
            <div className="mb-10 text-center">
              <SarvagyaWordmark concept={logoConcept} size="xl" />
              <p className="mt-4 text-[14.5px] text-[#6A6760] dark:text-[#8E8D96] tracking-[0.01em]">
                Quiet, cited web search for every script and voice.
              </p>
            </div>

            <div className="w-full">
              <SearchBar
                size="hero"
                value={queryInput}
                onChange={setQueryInput}
                onSubmit={(q) => runSearch(q, 'all', 'any')}
                historyVersion={historyVersion}
              />
            </div>

            {recentHome.length > 0 && (
              <div className="w-full mt-10 pt-6 border-t border-[#E5E2DC] dark:border-[#1E1E22]">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[11px] uppercase tracking-[0.16em] text-[#8E8A82] dark:text-[#6E6D75]">
                    Recent searches
                  </span>
                  <button
                    type="button"
                    onClick={() => navigateTo('history')}
                    className="text-[12px] text-[#6A6760] dark:text-[#8E8D96] hover:text-[#9A7432] dark:hover:text-[#C9A461] transition-colors cursor-pointer"
                  >
                    View all
                  </button>
                </div>
                <ul className="divide-y divide-[#ECE9E1] dark:divide-[#1A1A1E]">
                  {recentHome.map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        onClick={() => runSearch(entry.query, entry.tab, 'any')}
                        className="w-full py-2.5 flex items-center gap-3 text-left text-[14.5px] text-[#3D3B37] dark:text-[#C8C7CE] hover:text-[#9A7432] dark:hover:text-[#C9A461] transition-colors cursor-pointer group"
                      >
                        <Clock className="w-3.5 h-3.5 shrink-0 text-[#9B968D] dark:text-[#5E5D66] group-hover:text-[#9A7432] dark:group-hover:text-[#C9A461]" />
                        <span className="truncate flex-1">{entry.query}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              onClick={() => navigateTo('logos')}
              className="mt-12 text-[12.5px] text-[#7A766E] dark:text-[#7E7D86] hover:text-[#9A7432] dark:hover:text-[#C9A461] underline decoration-[#DFDBD2] dark:decoration-[#2A2A30] underline-offset-4 transition-colors cursor-pointer"
            >
              Review 3 logo concepts &amp; pick your favorite
            </button>
          </main>
        )}

        {view === 'search' && (
          <main className="mx-auto max-w-4xl px-4 sm:px-6 pt-5 pb-20">
            {/* Tabs + optional recency filter */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E2DC] dark:border-[#202024]">
              <div role="tablist" aria-label="Result categories" className="flex items-center gap-6">
                {TABS.map((t) => {
                  const active = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      role="tab"
                      aria-selected={active}
                      type="button"
                      onClick={() => runSearch(activeQuery, t.id, dateFilter)}
                      className={`pb-3 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'border-[#9A7432] dark:border-[#C9A461] text-[#141416] dark:text-[#EDEDEF] font-medium'
                          : 'border-transparent text-[#6A6760] dark:text-[#8E8D96] hover:text-[#141416] dark:hover:text-[#EDEDEF]'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <select
                value={dateFilter}
                aria-label="Date range"
                onChange={(e) => runSearch(activeQuery, tab, e.target.value as DateFilter)}
                className="mb-2 bg-transparent text-[12.5px] text-[#6A6760] dark:text-[#8E8D96] hover:text-[#141416] dark:hover:text-[#EDEDEF] focus:outline-none cursor-pointer"
              >
                <option value="any">Any time</option>
                <option value="day">Past 24 hours</option>
                <option value="week">Past week</option>
                <option value="month">Past month</option>
                <option value="year">Past year</option>
              </select>
            </div>

            {/* Quiet meta line */}
            {meta && !loadingMeta && (
              <div className="py-3 text-[12px] text-[#7A766E] dark:text-[#7E7D86] flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="tabular-nums">
                  {meta.totalResults} {meta.totalResults === 1 ? 'result' : 'results'}
                </span>
                <span>· {meta.latencyMs} ms</span>
                {meta.cached && <span>· Cached</span>}
                {showRewrites && (
                  <span className="truncate">
                    · Also searched: {meta.rewrittenQueries.slice(1).join(', ')}
                  </span>
                )}
              </div>
            )}

            {/* Instant Answer (calculator / unit conversion / world time) */}
            {tab === 'all' && meta?.instantAnswer && (
              <div className="mb-6 py-4 border-y border-[#E5E2DC] dark:border-[#242428] flex flex-wrap items-baseline justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.14em] text-[#9A7432] dark:text-[#C9A461]">
                    {meta.instantAnswer.label}
                  </p>
                  <p className="mt-1 font-serif text-3xl text-[#141416] dark:text-[#EDEDEF] tabular-nums">
                    {meta.instantAnswer.result}
                  </p>
                </div>
                <p className="text-[13px] text-[#6A6760] dark:text-[#8E8D96]">
                  {meta.instantAnswer.expression} · {meta.instantAnswer.detail}
                </p>
              </div>
            )}

            {/* Fatal stream error */}
            {streamError && (
              <div className="my-6 py-4 border-t border-b border-[#9A7432]/50 dark:border-[#C9A461]/40 flex flex-wrap items-center justify-between gap-4">
                <p className="text-[14px] text-[#5C5A55] dark:text-[#A9A8B0]">{streamError}</p>
                <button
                  type="button"
                  onClick={() => runSearch(activeQuery, tab, dateFilter, true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Retry
                </button>
              </div>
            )}

            {/* Live search configuration or quota error */}
            {!loadingMeta && meta?.searchError && (
              <div className="mb-6 py-4 border-y border-[#E5E2DC] dark:border-[#242428] flex flex-wrap items-center justify-between gap-4">
                <div className="max-w-2xl">
                  <p className="text-[11.5px] uppercase tracking-[0.14em] text-[#9A7432] dark:text-[#C9A461] mb-1">
                    Live web search unavailable
                  </p>
                  <p className="text-[14px] leading-relaxed text-[#524F49] dark:text-[#A9A8B0]">
                    {meta.searchError}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => runSearch(activeQuery, tab, dateFilter, true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] text-[#141416] dark:text-[#EDEDEF] hover:border-[#9A7432] dark:hover:border-[#C9A461] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Retry
                </button>
              </div>
            )}

            {/* Streamed AI Overview (All tab) */}
            {tab === 'all' && (
              <div className="mb-6">
                <AiOverview
                  query={activeQuery}
                  answer={aiAnswer}
                  streaming={aiStreaming}
                  aiError={aiError}
                  followUps={followUps}
                  sources={meta?.sources ?? []}
                  cached={Boolean(meta?.cached)}
                  citationsSummary={citationsSummary}
                  onCitationClick={handleCitationClick}
                  onFollowUpClick={(q) => runSearch(q, 'all', 'any')}
                  onRetry={() => runSearch(activeQuery, tab, dateFilter, true)}
                  hideRetry={Boolean(meta?.searchError)}
                />
              </div>
            )}

            {/* Results Area */}
            {loadingMeta ? (
              <ResultsSkeleton />
            ) : meta ? (
              <>
                {tab === 'all' && (
                  <div>
                    {meta.sources.length > 0 ? (
                      <>
                        <p className="text-[11.5px] uppercase tracking-[0.16em] text-[#8E8A82] dark:text-[#6E6D75] mb-1">
                          Sources
                        </p>
                        {meta.sources.map((src) => (
                          <ResultCard
                            key={src.id}
                            source={src}
                            highlighted={highlightedSource === src.index}
                          />
                        ))}
                      </>
                    ) : (
                      !meta.searchError && (
                        <p className="py-10 text-[15px] text-[#6A6760] dark:text-[#8E8D96]">
                          No verified web results matched this query. Try simpler wording or a
                          different phrasing.
                        </p>
                      )
                    )}
                  </div>
                )}

                {tab === 'images' && <ImagesGrid items={meta.images} />}
                {tab === 'videos' && <VideosGrid items={meta.videos} />}
                {tab === 'news' && <NewsList items={meta.news} />}
              </>
            ) : null}
          </main>
        )}

        {view === 'history' && (
          <HistoryPage
            onSelectQuery={(q, t) => runSearch(q, t, 'any')}
            onHistoryChanged={() => setHistoryVersion((v) => v + 1)}
          />
        )}

        {view === 'logos' && (
          <LogoConceptsPage
            activeConcept={logoConcept}
            onPreviewConcept={handlePreviewLogo}
            onBackHome={() => navigateTo('home')}
          />
        )}

        {view === 'privacy' && <PrivacyPage />}
        {view === 'takedown' && <TakedownPage />}
        {view === 'admin' && <AdminConsole />}
      </div>

      {/* Minimal restrained footer */}
      <footer className="border-t border-[#E5E2DC]/80 dark:border-[#1E1E22] py-6">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-[12.5px] text-[#7A766E] dark:text-[#7E7D86]">
          <span>Sarvagya</span>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => navigateTo('logos')}
              className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
            >
              Logo concepts
            </button>
            <button
              type="button"
              onClick={() => navigateTo('history')}
              className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
            >
              History
            </button>
            <button
              type="button"
              onClick={() => navigateTo('privacy')}
              className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => navigateTo('takedown')}
              className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
            >
              Removal
            </button>
            <button
              type="button"
              onClick={() => navigateTo('admin')}
              className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
            >
              Admin
            </button>
          </div>
        </div>
      </footer>

      <AccountModal
        open={accountOpen}
        user={user}
        onClose={() => setAccountOpen(false)}
        onAuthChange={setUser}
      />
    </div>
  );
}
