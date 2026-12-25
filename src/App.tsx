import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  ExternalLink,
  Keyboard,
  Moon,
  RotateCcw,
  Share2,
  Sun,
  User,
  X,
} from 'lucide-react';
import { AccountModal } from './components/AccountModal';
import { AdminConsole } from './components/AdminConsole';
import { AiModePanel } from './components/AiModePanel';
import { AiOverview } from './components/AiOverview';
import { BookmarksPage } from './components/BookmarksPage';
import { HistoryPage } from './components/HistoryPage';
import { SarvagyaWordmark } from './components/BrandMark';
import { InstantWidgetBar } from './components/InstantWidgets';
import { MapsView } from './components/MapsView';
import { ImagesGrid, NewsList, VideosGrid } from './components/MediaViews';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { ResultCard, ResultsSkeleton } from './components/ResultCard';
import { SearchBar } from './components/SearchBar';
import { SetupStatusPage } from './components/SetupStatusPage';
import { PrivacyPage, TakedownPage } from './components/StaticPages';
import { addLocalHistory, loadLocalHistory } from './lib/history';
import type {
  DateFilter,
  KnowledgePanelData,
  LocalHistoryEntry,
  SearchMetaPayload,
  SearchTab,
  UserProfile,
} from './lib/types';

type AppView =
  | 'home'
  | 'search'
  | 'history'
  | 'bookmarks'
  | 'setup'
  | 'privacy'
  | 'takedown'
  | 'admin';

const TABS: Array<{ id: SearchTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'images', label: 'Images' },
  { id: 'videos', label: 'Videos' },
  { id: 'news', label: 'News' },
  { id: 'maps', label: 'Maps' },
  { id: 'ai', label: 'AI Mode' },
];

function getInitialTheme(): 'dark' | 'light' {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function parseRouteFromUrl(): { view: AppView; q: string; tab: SearchTab; date: DateFilter } {
  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view');
  const q = params.get('q')?.trim() || '';
  const tabParam = params.get('tab');
  const tab: SearchTab =
    tabParam === 'images' ||
    tabParam === 'videos' ||
    tabParam === 'news' ||
    tabParam === 'maps' ||
    tabParam === 'ai'
      ? tabParam
      : 'all';
  const dateParam = params.get('date');
  const date: DateFilter =
    dateParam === 'day' || dateParam === 'week' || dateParam === 'month' || dateParam === 'year'
      ? dateParam
      : 'any';

  if (viewParam === 'history') return { view: 'history', q, tab, date };
  if (viewParam === 'bookmarks') return { view: 'bookmarks', q, tab, date };
  if (viewParam === 'setup') return { view: 'setup', q, tab, date };
  if (viewParam === 'privacy') return { view: 'privacy', q, tab, date };
  if (viewParam === 'takedown') return { view: 'takedown', q, tab, date };
  if (viewParam === 'admin') return { view: 'admin', q, tab, date };
  if (q || tab === 'maps' || tab === 'ai') return { view: 'search', q, tab, date };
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

  const [user, setUser] = useState<UserProfile | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [sharedCopied, setSharedCopied] = useState(false);

  const [historyVersion, setHistoryVersion] = useState(0);
  const [recentHome, setRecentHome] = useState<LocalHistoryEntry[]>(() => loadLocalHistory().slice(0, 5));

  // Search streaming state
  const [meta, setMeta] = useState<SearchMetaPayload | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiStreaming, setAiStreaming] = useState(false);
  const [aiError, setAiError] = useState<string | undefined>(undefined);
  const [aiLatencyMs, setAiLatencyMs] = useState<number | undefined>(undefined);
  const [aiModelUsed, setAiModelUsed] = useState<string | undefined>(undefined);
  const [aiFallbackNotice, setAiFallbackNotice] = useState<string | undefined>(undefined);
  const [streamError, setStreamError] = useState<string | undefined>(undefined);
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [relatedSearches, setRelatedSearches] = useState<string[]>([]);
  const [knowledgePanel, setKnowledgePanel] = useState<KnowledgePanelData | null>(null);
  const [citationsSummary, setCitationsSummary] = useState<{
    validIndices: number[];
    invalidIndices: number[];
    citationCount: number;
  } | null>(null);
  const [highlightedSource, setHighlightedSource] = useState<number | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Follow system theme changes when no manual override is saved
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      try {
        const pinned = window.localStorage.getItem('sarvagya_theme');
        if (pinned === 'light' || pinned === 'dark') return;
      } catch {
        // ignore
      }
      document.documentElement.classList.toggle('dark', e.matches);
      setTheme(e.matches ? 'dark' : 'light');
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
      if (nextView === 'search') {
        if (q) params.set('q', q);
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
      stopStream();
      setView('search');
      setTab(nextTab);
      setDateFilter(nextDate);
      setQueryInput(clean);
      setActiveQuery(clean);
      setStreamError(undefined);
      setHighlightedSource(null);

      // Maps and AI Mode tabs manage their own interactive requests without forcing Tavily
      if (nextTab === 'maps' || nextTab === 'ai') {
        setLoadingMeta(false);
        setAiStreaming(false);
        if (!retry) {
          if (clean) {
            addLocalHistory(clean, nextTab);
            setHistoryVersion((v) => v + 1);
          }
          pushUrl('search', clean, nextTab, nextDate);
        }
        return;
      }

      if (!clean) return;

      setMeta(null);
      setLoadingMeta(true);
      setAiAnswer('');
      setAiStreaming(nextTab === 'all');
      setAiError(undefined);
      setAiLatencyMs(undefined);
      setAiModelUsed(undefined);
      setAiFallbackNotice(undefined);
      setFollowUps([]);
      setRelatedSearches([]);
      setKnowledgePanel(null);
      setCitationsSummary(null);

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
          if (payload.aiFallbackNotice) setAiFallbackNotice(payload.aiFallbackNotice);
          if (payload.aiModelUsed && /^gemini-/i.test(payload.aiModelUsed)) {
            setAiModelUsed(payload.aiModelUsed);
          }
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
          // ignore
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
            relatedSearches?: string[];
            knowledgePanel?: KnowledgePanelData | null;
            rewrittenQueries?: string[];
            citationsValid?: { validIndices: number[]; invalidIndices: number[]; citationCount: number };
            aiLatencyMs?: number;
            aiModelUsed?: string;
            aiFallbackNotice?: string;
            answer?: string;
          };
          if (typeof payload.answer === 'string' && payload.answer.length > 0) {
            setAiAnswer(payload.answer);
          }
          setFollowUps(payload.followUps ?? []);
          setRelatedSearches(payload.relatedSearches ?? []);
          setKnowledgePanel(payload.knowledgePanel ?? null);
          setCitationsSummary(payload.citationsValid ?? null);
          if (typeof payload.aiLatencyMs === 'number') setAiLatencyMs(payload.aiLatencyMs);
          if (payload.aiModelUsed && /^gemini-/i.test(payload.aiModelUsed)) {
            setAiModelUsed(payload.aiModelUsed);
          }
          if (payload.aiFallbackNotice) setAiFallbackNotice(payload.aiFallbackNotice);
          if (payload.rewrittenQueries) {
            setMeta((prev) =>
              prev ? { ...prev, rewrittenQueries: payload.rewrittenQueries! } : prev,
            );
          }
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

  // Global keyboard shortcuts: / to focus search, ? for cheat sheet, 1-6 for tabs
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (e.key === 'Escape') {
        setShortcutsOpen(false);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (view === 'search' && /^[1-6]$/.test(e.key)) {
        const chosen = TABS[Number(e.key) - 1];
        if (chosen) runSearch(activeQuery, chosen.id, dateFilter);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeQuery, dateFilter, runSearch, view]);

  // Trigger initial search if URL had ?q=...
  const initialSearchTriggered = useRef(false);
  useEffect(() => {
    if (initialSearchTriggered.current) return;
    initialSearchTriggered.current = true;
    if (initial.view === 'search' && (initial.q || initial.tab === 'maps' || initial.tab === 'ai')) {
      runSearch(initial.q, initial.tab, initial.date, false);
    }
  }, [initial.date, initial.q, initial.tab, initial.view, runSearch]);

  useEffect(() => {
    function onPopState() {
      const next = parseRouteFromUrl();
      if (next.view === 'search') {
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

  async function handleShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setSharedCopied(true);
      setTimeout(() => setSharedCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  const isSearchView = view === 'search';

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
              <SarvagyaWordmark size="sm" />
            </button>
          )}

          {isSearchView && (
            <div className="hidden md:block flex-1 max-w-xl mx-4">
              <SearchBar
                size="compact"
                inputRef={searchInputRef}
                value={queryInput}
                onChange={setQueryInput}
                onSubmit={(q) => runSearch(q, tab === 'maps' || tab === 'ai' ? 'all' : tab, dateFilter)}
                historyVersion={historyVersion}
              />
            </div>
          )}

          <nav className="flex items-center gap-3.5 sm:gap-5 shrink-0 text-[13px] text-[#5C5A55] dark:text-[#9E9DA3]">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => navigateTo('history')}
              className={`hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer whitespace-nowrap ${
                view === 'history' ? 'text-[#9A7432] dark:text-[#C9A461] font-medium' : ''
              }`}
            >
              History
            </button>
            <button
              type="button"
              onClick={() => navigateTo('bookmarks')}
              className={`hidden sm:inline hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer whitespace-nowrap ${
                view === 'bookmarks' ? 'text-[#9A7432] dark:text-[#C9A461] font-medium' : ''
              }`}
            >
              Bookmarks
            </button>
            <button
              type="button"
              onClick={() => navigateTo('setup')}
              className={`hidden lg:inline hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer whitespace-nowrap ${
                view === 'setup' ? 'text-[#9A7432] dark:text-[#C9A461] font-medium' : ''
              }`}
            >
              Setup
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-1.5 hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" strokeWidth={1.65} /> : <Moon className="w-4 h-4" strokeWidth={1.65} />}
            </button>
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              aria-label={user ? `Account (${user.name})` : 'Sign in'}
              className="inline-flex items-center gap-1.5 p-1.5 hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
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
              onSubmit={(q) => runSearch(q, tab === 'maps' || tab === 'ai' ? 'all' : tab, dateFilter)}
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
              <SarvagyaWordmark size="xl" />
              <p className="mt-4 text-[14.5px] text-[#6A6760] dark:text-[#8E8D96] tracking-[0.01em]">
                Quiet, cited web search for every script and voice.
              </p>
            </div>

            <div className="w-full">
              <SearchBar
                size="hero"
                inputRef={searchInputRef}
                value={queryInput}
                onChange={setQueryInput}
                onSubmit={(q) => runSearch(q, 'all', 'any')}
                historyVersion={historyVersion}
              />
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[13px] text-[#6A6760] dark:text-[#8E8D96]">
              <button
                type="button"
                onClick={() => runSearch('', 'maps', 'any')}
                className="hover:text-[#9A7432] dark:hover:text-[#C9A461] cursor-pointer"
              >
                Maps
              </button>
              <button
                type="button"
                onClick={() => runSearch('', 'ai', 'any')}
                className="hover:text-[#9A7432] dark:hover:text-[#C9A461] cursor-pointer"
              >
                AI Mode
              </button>
              <button
                type="button"
                onClick={() => runSearch('what time is it', 'all', 'any')}
                className="hover:text-[#9A7432] dark:hover:text-[#C9A461] cursor-pointer"
              >
                Clock
              </button>
              <button
                type="button"
                onClick={() => navigateTo('setup')}
                className="hover:text-[#9A7432] dark:hover:text-[#C9A461] cursor-pointer"
              >
                Setup status
              </button>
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
                    className="text-[12px] text-[#6A6760] dark:text-[#8E8D96] hover:text-[#9A7432] dark:hover:text-[#C9A461] cursor-pointer"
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
          </main>
        )}

        {view === 'search' && (
          <main className="mx-auto max-w-5xl px-4 sm:px-6 pt-5 pb-20">
            {/* Tabs + Date filter + Share */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4 border-b border-[#E5E2DC] dark:border-[#202024]">
              <div role="tablist" aria-label="Result categories" className="flex items-center gap-5 sm:gap-6 overflow-x-auto border-b border-[#E5E2DC] dark:border-[#202024] sm:border-b-0 -mb-px">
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

              <div className="py-1.5 sm:py-0 sm:mb-2 flex items-center justify-end gap-4 shrink-0">
                {tab !== 'maps' && tab !== 'ai' && (
                  <select
                    value={dateFilter}
                    aria-label="Date range"
                    onChange={(e) => runSearch(activeQuery, tab, e.target.value as DateFilter)}
                    className="bg-transparent text-[12.5px] text-[#6A6760] dark:text-[#8E8D96] hover:text-[#141416] dark:hover:text-[#EDEDEF] focus:outline-none cursor-pointer"
                  >
                    <option value="any">Any time</option>
                    <option value="day">Past 24 hours</option>
                    <option value="week">Past week</option>
                    <option value="month">Past month</option>
                    <option value="year">Past year</option>
                  </select>
                )}

                {activeQuery && (
                  <button
                    type="button"
                    onClick={handleShareLink}
                    aria-label="Share search link"
                    title="Copy shareable link"
                    className="inline-flex items-center gap-1 text-[12px] text-[#6A6760] dark:text-[#8E8D96] hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
                  >
                    {sharedCopied ? <Check className="w-3.5 h-3.5 text-[#9A7432]" /> : <Share2 className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{sharedCopied ? 'Copied' : 'Share'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Split timing line + compact per-source status strip */}
            {tab !== 'maps' && tab !== 'ai' && meta && !loadingMeta && (
              <div className="py-3 space-y-2">
                <div className="text-[12px] text-[#7A766E] dark:text-[#7E7D86] flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                  <span>
                    {meta.totalResults} {meta.totalResults === 1 ? 'result' : 'results'}
                  </span>
                  {typeof meta.firstResultLatencyMs === 'number' && (
                    <span>· First result {meta.firstResultLatencyMs} ms</span>
                  )}
                  <span>· Total {meta.resultsLatencyMs} ms</span>
                  {typeof aiLatencyMs === 'number' && aiLatencyMs > 0 && (
                    <span>· AI {aiLatencyMs} ms</span>
                  )}
                  {meta.streamingSources && (
                    <span className="text-[#9A7432] dark:text-[#C9A461]">· Loading more sources…</span>
                  )}
                  {meta.cached && <span>· Cached</span>}
                  {meta.isLiveQuery && <span>· Live</span>}
                </div>

                {meta.sourceStatuses && meta.sourceStatuses.length > 0 && (
                  <div
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums"
                    aria-label="Search source statuses"
                  >
                    {meta.sourceStatuses
                      .filter((s) => s.status !== 'skipped')
                      .map((s) => {
                        const tone =
                          s.status === 'ok'
                            ? 'text-[#3D3B37] dark:text-[#C8C7CE]'
                            : s.status === 'timeout'
                              ? 'text-[#B45309] dark:text-[#F59E0B]'
                              : s.status === 'error'
                                ? 'text-[#9A7432] dark:text-[#C9A461]'
                                : s.status === 'pending'
                                  ? 'text-[#9A7432] dark:text-[#C9A461] animate-pulse'
                                  : 'text-[#9B968D] dark:text-[#5E5D66]';
                        const detail =
                          s.status === 'ok'
                            ? `${s.count} · ${s.latencyMs}ms`
                            : s.status === 'timeout'
                              ? 'timed out (3s)'
                              : s.status === 'pending'
                                ? 'searching…'
                                : s.status === 'not_configured'
                                  ? 'not set'
                                  : 'unavailable';
                        return (
                          <span key={s.id} className={tone} title={s.error || undefined}>
                            {s.label}: {detail}
                          </span>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            {/* Instant Widgets (Live clock, weather, currency, dictionary, translate, timer, stopwatch) */}
            {tab === 'all' && activeQuery && <InstantWidgetBar query={activeQuery} />}

            {/* Local calculator / unit conversion instant answer */}
            {tab === 'all' && meta?.instantAnswer && meta.instantAnswer.type !== 'time' && (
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

            {/* Dedicated Maps & AI Mode Tabs */}
            {tab === 'maps' && <MapsView initialQuery={activeQuery} />}
            {tab === 'ai' && <AiModePanel initialQuery={activeQuery} />}

            {/* Web, Images, Videos, News Tabs */}
            {tab !== 'maps' && tab !== 'ai' && (
              <>
                {streamError && (
                  <div className="my-6 py-4 border-y border-[#9A7432]/50 flex flex-wrap items-center justify-between gap-4">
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

                {!loadingMeta && tab !== 'videos' && meta?.searchError && (
                  <div className="mb-6 py-4 border-y border-[#E5E2DC] dark:border-[#242428] flex flex-wrap items-center justify-between gap-4">
                    <div className="max-w-2xl">
                      <p className="text-[11.5px] uppercase tracking-[0.14em] text-[#9A7432] dark:text-[#C9A461] mb-1">
                        {meta.allSourcesTimedOut ? 'Search timed out' : 'Live web search unavailable'}
                      </p>
                      <p className="text-[14px] leading-relaxed text-[#524F49] dark:text-[#A9A8B0]">
                        {meta.searchError}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => runSearch(activeQuery, tab, dateFilter, true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Retry
                    </button>
                  </div>
                )}

                {!loadingMeta && meta?.searchProvider === 'wikipedia-fallback' && meta.fallbackReason && (
                  <div className="mb-6 py-3.5 border-y border-[#9A7432]/40 dark:border-[#C9A461]/35 flex flex-wrap items-center justify-between gap-4">
                    <div className="max-w-2xl">
                      <p className="text-[11px] uppercase tracking-[0.16em] text-[#9A7432] dark:text-[#C9A461] mb-1">
                        Limited results · Wikipedia fallback
                      </p>
                      <p className="text-[13.5px] leading-relaxed text-[#524F49] dark:text-[#A9A8B0]">
                        {meta.fallbackReason}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigateTo('setup')}
                      className="px-3 py-1.5 text-[12.5px] border border-[#DFDBD2] dark:border-[#2A2A30] hover:border-[#9A7432] dark:hover:border-[#C9A461] cursor-pointer"
                    >
                      Setup status
                    </button>
                  </div>
                )}

                {!loadingMeta && tab === 'videos' && meta?.videoError && (
                  <div className="mb-6 py-4 border-y border-[#E5E2DC] dark:border-[#242428] flex flex-wrap items-center justify-between gap-4">
                    <div className="max-w-2xl">
                      <p className="text-[11.5px] uppercase tracking-[0.14em] text-[#9A7432] dark:text-[#C9A461] mb-1">
                        YouTube video search unavailable
                      </p>
                      <p className="text-[14px] leading-relaxed text-[#524F49] dark:text-[#A9A8B0]">
                        {meta.videoError}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigateTo('setup')}
                      className="px-3.5 py-1.5 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] cursor-pointer"
                    >
                      View setup
                    </button>
                  </div>
                )}

                {/* Compact map embed on place queries inside All tab */}
                {tab === 'all' && meta?.isPlaceQuery && meta.placeQuery && (
                  <MapsView
                    compact
                    initialQuery={meta.placeQuery}
                    onExpandMaps={(q) => runSearch(q, 'maps', 'any')}
                  />
                )}

                {loadingMeta ? (
                  <ResultsSkeleton />
                ) : meta ? (
                  <>
                    {tab === 'all' && (
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                        <div className={knowledgePanel ? 'lg:col-span-8 min-w-0' : 'lg:col-span-12 min-w-0'}>
                          {/* Web results first for instant feel, then streamed AI Overview */}
                          {!(meta.searchError && meta.sources.length === 0) && (
                            <div className="mb-6">
                              <AiOverview
                                query={activeQuery}
                                answer={aiAnswer}
                                streaming={aiStreaming}
                                aiError={aiError}
                                aiLatencyMs={aiLatencyMs}
                                followUps={followUps}
                                sources={meta.sources}
                                cached={Boolean(meta.cached)}
                                citationsSummary={citationsSummary}
                                onCitationClick={handleCitationClick}
                                onFollowUpClick={(q) => runSearch(q, 'all', 'any')}
                                onRetry={() => runSearch(activeQuery, tab, dateFilter, true)}
                                hideRetry={Boolean(meta.searchError)}
                                modelUsed={aiModelUsed}
                                fallbackNotice={aiFallbackNotice}
                              />
                            </div>
                          )}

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
                            !meta.searchError && !meta.streamingSources && (
                              <p className="py-8 text-[15px] text-[#6A6760] dark:text-[#8E8D96]">
                                {meta.allSourcesTimedOut
                                  ? 'Search sources timed out before returning results. Please retry.'
                                  : 'No verified web results matched this query.'}
                              </p>
                            )
                          )}

                          {relatedSearches.length > 0 && (
                            <div className="mt-10 pt-6 border-t border-[#E5E2DC] dark:border-[#242428]">
                              <p className="text-[11px] uppercase tracking-[0.16em] text-[#8E8A82] dark:text-[#6E6D75] mb-3">
                                Related searches
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                                {relatedSearches.map((rs) => (
                                  <button
                                    key={rs}
                                    type="button"
                                    onClick={() => runSearch(rs, 'all', 'any')}
                                    className="text-left text-[14px] text-[#3D3B37] dark:text-[#C8C7CE] hover:text-[#9A7432] dark:hover:text-[#C9A461] underline decoration-[#DFDBD2] dark:decoration-[#2A2A30] underline-offset-4 cursor-pointer"
                                  >
                                    {rs}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {knowledgePanel && (
                          <aside className="lg:col-span-4 border border-[#E5E2DC] dark:border-[#242428] bg-white dark:bg-[#111113] p-5 space-y-3">
                            <div>
                              <h3 className="font-serif text-[22px] text-[#141416] dark:text-[#EDEDEF] leading-snug">
                                {knowledgePanel.title}
                              </h3>
                              {knowledgePanel.subtitle && (
                                <p className="text-[12.5px] text-[#9A7432] dark:text-[#C9A461] mt-0.5">
                                  {knowledgePanel.subtitle}
                                </p>
                              )}
                            </div>
                            <p className="text-[13.5px] leading-relaxed text-[#524F49] dark:text-[#A4A3AC]">
                              {knowledgePanel.summary}
                            </p>
                            {knowledgePanel.facts.length > 0 && (
                              <dl className="pt-2 border-t border-[#ECE9E1] dark:border-[#1D1D21] space-y-2 text-[13px]">
                                {knowledgePanel.facts.map((f) => (
                                  <div key={f.label} className="flex justify-between gap-3">
                                    <dt className="text-[#7A766E] dark:text-[#7E7D86]">{f.label}</dt>
                                    <dd className="text-right text-[#141416] dark:text-[#EDEDEF]">{f.value}</dd>
                                  </div>
                                ))}
                              </dl>
                            )}
                            {knowledgePanel.sourceUrl && (
                              <a
                                href={knowledgePanel.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 pt-2 text-[12px] text-[#9A7432] dark:text-[#C9A461] hover:underline"
                              >
                                {knowledgePanel.sourceDomain || 'Source'} <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </aside>
                        )}
                      </div>
                    )}

                    {tab === 'images' && <ImagesGrid items={meta.images} />}
                    {tab === 'videos' && !(meta.videoError && meta.videos.length === 0) && (
                      <VideosGrid items={meta.videos} />
                    )}
                    {tab === 'news' && <NewsList items={meta.news} />}
                  </>
                ) : null}
              </>
            )}
          </main>
        )}

        {view === 'history' && (
          <HistoryPage
            onSelectQuery={(q, t) => runSearch(q, t, 'any')}
            onHistoryChanged={() => setHistoryVersion((v) => v + 1)}
          />
        )}
        {view === 'bookmarks' && <BookmarksPage />}
        {view === 'setup' && <SetupStatusPage onBackHome={() => navigateTo('home')} />}
        {view === 'privacy' && <PrivacyPage />}
        {view === 'takedown' && <TakedownPage />}
        {view === 'admin' && <AdminConsole />}
      </div>

      <footer className="border-t border-[#E5E2DC]/80 dark:border-[#1E1E22] py-6">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-[12.5px] text-[#7A766E] dark:text-[#7E7D86]">
          <div className="flex items-center gap-4">
            <span>Sarvagya</span>
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              className="hidden sm:inline-flex items-center gap-1 hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
            >
              <Keyboard className="w-3.5 h-3.5" /> Shortcuts (?)
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => navigateTo('setup')} className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer">
              Setup
            </button>
            <button type="button" onClick={() => navigateTo('bookmarks')} className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer">
              Bookmarks
            </button>
            <button type="button" onClick={() => navigateTo('history')} className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer">
              History
            </button>
            <button type="button" onClick={() => navigateTo('privacy')} className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer">
              Privacy
            </button>
            <button type="button" onClick={() => navigateTo('takedown')} className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer">
              Removal
            </button>
            <button type="button" onClick={() => navigateTo('admin')} className="hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer">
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

      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[#FAF9F6] dark:bg-[#111113] border border-[#E5E2DC] dark:border-[#242428] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl text-[#141416] dark:text-[#EDEDEF]">
                Keyboard shortcuts
              </h2>
              <button type="button" onClick={() => setShortcutsOpen(false)} className="p-1 text-[#8E8A82]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="space-y-2.5 text-[13.5px]">
              {[
                ['/', 'Focus search bar'],
                ['1 – 6', 'Switch All / Images / Videos / News / Maps / AI Mode'],
                ['Esc', 'Close modals and dropdowns'],
                ['?', 'Toggle this shortcuts guide'],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between gap-4">
                  <dt className="text-[#5C5A55] dark:text-[#9E9DA3]">{desc}</dt>
                  <dd className="font-mono text-[12px] px-2 py-0.5 border border-[#DFDBD2] dark:border-[#2A2A30] text-[#141416] dark:text-[#EDEDEF]">
                    {k}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
