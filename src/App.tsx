import { useCallback, useEffect, useState } from 'react';
import {
  Calculator,
  ChevronLeft,
  ChevronRight,
  Clock,
  Moon,
  Ruler,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { AccountModal } from './components/AccountModal';
import { AdminConsole } from './components/AdminConsole';
import { SarvagyaMark } from './components/BrandMark';
import { ImagesGrid, NewsList, VideosGrid } from './components/MediaViews';
import { ResultCard } from './components/ResultCard';
import { SearchBar } from './components/SearchBar';
import { PrivacyPolicyPage, TakedownPage } from './components/StaticPages';
import type {
  DateFilter,
  FileType,
  LanguageCode,
  SearchResponse,
  SearchTab,
  UserProfile,
} from './lib/types';

type AppRoute = 'home' | 'results' | 'privacy' | 'takedown' | 'admin';

const SAMPLE_QUERIES = [
  { label: 'opensearch alias', lang: 'en' as const },
  { label: 'rani ki vav gujarat', lang: 'en' as const },
  { label: 'સૌર ઊર્જા', lang: 'gu' as const },
  { label: 'खोज इंजन', lang: 'hi' as const },
  { label: '10 km to miles', lang: 'en' as const },
  { label: 'filetype:pdf pagerank', lang: 'en' as const },
];

export default function App() {
  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('sarvagya_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // ignore storage restrictions
    }
    return false;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      window.localStorage.setItem('sarvagya_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage restrictions
    }
  }, [dark]);

  // Auth token kept strictly in React memory (never persisted in localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);

  const [route, setRoute] = useState<AppRoute>('home');
  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [tab, setTab] = useState<SearchTab>('all');
  const [lang, setLang] = useState<LanguageCode | 'all'>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('any');
  const [filetype, setFiletype] = useState<FileType | 'all'>('all');
  const [safeSearch, setSafeSearch] = useState(true);
  const [explainAll, setExplainAll] = useState(false);
  const [page, setPage] = useState(1);

  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const executeSearch = useCallback(
    async (opts: {
      q: string;
      tab?: SearchTab;
      lang?: LanguageCode | 'all';
      date?: DateFilter;
      filetype?: FileType | 'all';
      safe?: boolean;
      explain?: boolean;
      page?: number;
    }) => {
      const nextTab = opts.tab ?? tab;
      const nextLang = opts.lang ?? lang;
      const nextDate = opts.date ?? dateFilter;
      const nextFt = opts.filetype ?? filetype;
      const nextSafe = opts.safe ?? safeSearch;
      const nextExplain = opts.explain ?? explainAll;
      const nextPage = opts.page ?? 1;

      setQueryInput(opts.q);
      setActiveQuery(opts.q);
      setTab(nextTab);
      setLang(nextLang);
      setDateFilter(nextDate);
      setFiletype(nextFt);
      setSafeSearch(nextSafe);
      setExplainAll(nextExplain);
      setPage(nextPage);
      setRoute('results');
      setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({
          q: opts.q,
          tab: nextTab,
          lang: nextLang,
          date: nextDate,
          filetype: nextFt,
          safe: nextSafe ? '1' : '0',
          explain: nextExplain ? '1' : '0',
          page: String(nextPage),
        });
        const headers: Record<string, string> = {};
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const res = await fetch(`/api/search?${params.toString()}`, { headers });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || 'Search request failed');
        }
        const data = (await res.json()) as SearchResponse;
        setResponse(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reach Sarvagya search API.');
        setResponse(null);
      } finally {
        setLoading(false);
      }
    },
    [authToken, dateFilter, explainAll, filetype, lang, safeSearch, tab],
  );

  const fetchExplainInPlace = useCallback(async () => {
    setExplainAll(true);
    try {
      const params = new URLSearchParams({
        q: activeQuery,
        tab,
        lang,
        date: dateFilter,
        filetype,
        safe: safeSearch ? '1' : '0',
        explain: '1',
        page: String(page),
      });
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch(`/api/search?${params.toString()}`, { headers });
      if (!res.ok) return;
      const data = (await res.json()) as SearchResponse;
      setResponse(data);
    } catch {
      // keep existing results visible
    }
  }, [activeQuery, authToken, dateFilter, filetype, lang, page, safeSearch, tab]);

  // Allow deep-linking via URL query params (?q=...&tab=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialQ = params.get('q');
    const initialView = params.get('view');
    if (initialView === 'admin' || initialView === 'privacy' || initialView === 'takedown') {
      setRoute(initialView);
    } else if (initialQ) {
      const t = params.get('tab');
      const nextTab: SearchTab = t && ['all', 'images', 'videos', 'news'].includes(t) ? (t as SearchTab) : 'all';
      executeSearch({ q: initialQ, tab: nextTab });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuthChange = (nextToken: string | null, nextUser: UserProfile | null) => {
    setAuthToken(nextToken);
    setUser(nextUser);
  };

  const resetToHome = () => {
    setRoute('home');
    setQueryInput('');
    setActiveQuery('');
    setResponse(null);
    setError(null);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F8FA] text-slate-900 transition-colors dark:bg-[#0D1117] dark:text-[#E6EDF3]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-[#F7F8FA]/95 backdrop-blur-sm dark:border-[#262D38] dark:bg-[#0D1117]/95">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-5 py-3.5 sm:gap-8 sm:px-6">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={resetToHome}
            className="flex shrink-0 items-center gap-2 whitespace-nowrap text-lg font-bold tracking-tight text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] dark:text-[#E6EDF3]"
          >
            <SarvagyaMark className="h-6 w-6 text-[#0F5C6E] dark:text-[#4DB6C9]" />
            <span>Sarvagya</span>
          </button>

          {/* Zone 2: 4 single-line nav links */}
          <nav aria-label="Primary navigation" className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex dark:text-slate-400">
            <button
              type="button"
              onClick={resetToHome}
              className={`whitespace-nowrap shrink-0 underline-offset-4 hover:text-slate-900 hover:underline dark:hover:text-[#E6EDF3] ${
                route === 'home' || route === 'results' ? 'text-[#0F5C6E] dark:text-[#4DB6C9]' : ''
              }`}
            >
              Search
            </button>
            <button
              type="button"
              onClick={() => setRoute('privacy')}
              className={`whitespace-nowrap shrink-0 underline-offset-4 hover:text-slate-900 hover:underline dark:hover:text-[#E6EDF3] ${
                route === 'privacy' ? 'text-[#0F5C6E] dark:text-[#4DB6C9]' : ''
              }`}
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setRoute('takedown')}
              className={`whitespace-nowrap shrink-0 underline-offset-4 hover:text-slate-900 hover:underline dark:hover:text-[#E6EDF3] ${
                route === 'takedown' ? 'text-[#0F5C6E] dark:text-[#4DB6C9]' : ''
              }`}
            >
              Takedown
            </button>
            <button
              type="button"
              onClick={() => setRoute('admin')}
              className={`whitespace-nowrap shrink-0 underline-offset-4 hover:text-slate-900 hover:underline dark:hover:text-[#E6EDF3] ${
                route === 'admin' ? 'text-[#0F5C6E] dark:text-[#4DB6C9]' : ''
              }`}
            >
              Admin
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-[#0F5C6E] hover:text-[#0F5C6E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-200 dark:hover:border-[#4DB6C9] dark:hover:text-[#4DB6C9]"
            >
              {user ? user.name.split(' ')[0] : 'Sign in'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Views */}
      <div className="flex-1">
        {route === 'home' && (
          <main className="mx-auto flex min-h-[calc(100vh-140px)] max-w-3xl flex-col items-center justify-center px-5 py-16">
            <div className="mb-8 flex flex-col items-center text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-white text-[#0F5C6E] shadow-xs dark:border-[#262D38] dark:bg-[#161B22] dark:text-[#4DB6C9]">
                <SarvagyaMark className="h-8 w-8" />
              </div>
              <h1 className="text-balance text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl dark:text-[#E6EDF3]">
                Sarvagya
              </h1>
              <p className="mt-3 max-w-xl text-base text-slate-600 dark:text-slate-400">
                Fast, transparent web search across English, Hindi, and Gujarati — with open
                ranking scores and no tracking.
              </p>
            </div>

            {/* Interactive language scope selector */}
            <div
              role="group"
              aria-label="Preferred search language"
              className="mb-4 inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-[#161B22]"
            >
              {([
                ['all', 'All'],
                ['en', 'English'],
                ['hi', 'हिन्दी'],
                ['gu', 'ગુજરાતી'],
              ] as Array<[LanguageCode | 'all', string]>).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    lang === code
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#262D38] dark:text-[#E6EDF3]'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-[#E6EDF3]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <SearchBar
              value={queryInput}
              onChange={setQueryInput}
              onSubmit={(q) => executeSearch({ q, page: 1 })}
              autoFocus
              languageHint={lang}
            />

            {/* Quick sample queries */}
            <div className="mt-7 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Try:</span>
              {SAMPLE_QUERIES.map((sq) => (
                <button
                  key={sq.label}
                  type="button"
                  onClick={() => executeSearch({ q: sq.label, lang: 'all', tab: 'all', page: 1 })}
                  className="font-medium text-slate-700 underline-offset-4 transition-colors hover:text-[#0F5C6E] hover:underline dark:text-slate-300 dark:hover:text-[#4DB6C9]"
                >
                  {sq.label}
                </button>
              ))}
            </div>

            <p className="mt-10 text-center text-xs text-slate-400 dark:text-slate-500">
              Supports <span className="font-mono">&quot;exact phrase&quot;</span> ·{' '}
              <span className="font-mono">-exclude</span> · <span className="font-mono">OR</span> ·{' '}
              <span className="font-mono">site:</span> · <span className="font-mono">filetype:pdf</span> · Press{' '}
              <span className="font-mono">/</span> to focus
            </p>
          </main>
        )}

        {route === 'results' && (
          <main className="mx-auto max-w-[1120px] px-5 py-6 sm:px-6">
            {/* Compact search bar */}
            <div className="max-w-3xl">
              <SearchBar
                value={queryInput}
                onChange={setQueryInput}
                onSubmit={(q) => executeSearch({ q, page: 1 })}
                size="compact"
                languageHint={lang}
              />
            </div>

            {/* Vertical tabs + controls row */}
            <div className="mt-5 flex flex-col gap-3 border-b border-slate-200 pb-2.5 lg:flex-row lg:items-end lg:justify-between lg:pb-0 dark:border-[#262D38]">
              <div role="tablist" aria-label="Search verticals" className="flex items-center gap-6 border-b border-slate-200 lg:border-b-0 dark:border-[#262D38]">
                {([
                  ['all', 'All'],
                  ['images', 'Images'],
                  ['videos', 'Videos'],
                  ['news', 'News'],
                ] as Array<[SearchTab, string]>).map(([id, label]) => (
                  <button
                    key={id}
                    role="tab"
                    type="button"
                    aria-selected={tab === id}
                    onClick={() => executeSearch({ q: activeQuery, tab: id, page: 1 })}
                    className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 text-sm font-medium transition-colors lg:pb-3 ${
                      tab === id
                        ? 'border-[#0F5C6E] text-[#0F5C6E] dark:border-[#4DB6C9] dark:text-[#4DB6C9]'
                        : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-[#E6EDF3]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs lg:pb-2.5">
                <select
                  aria-label="Filter by language"
                  value={lang}
                  onChange={(e) => executeSearch({ q: activeQuery, lang: e.target.value as LanguageCode | 'all', page: 1 })}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-700 focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-300"
                >
                  <option value="all">All languages</option>
                  <option value="en">English</option>
                  <option value="hi">Hindi (हिन्दी)</option>
                  <option value="gu">Gujarati (ગુજરાતી)</option>
                </select>

                <select
                  aria-label="Filter by date"
                  value={dateFilter}
                  onChange={(e) => executeSearch({ q: activeQuery, date: e.target.value as DateFilter, page: 1 })}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-700 focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-300"
                >
                  <option value="any">Any time</option>
                  <option value="day">Past 24 hours</option>
                  <option value="week">Past week</option>
                  <option value="month">Past month</option>
                  <option value="year">Past year</option>
                </select>

                {tab === 'all' && (
                  <select
                    aria-label="Filter by file type"
                    value={filetype}
                    onChange={(e) => executeSearch({ q: activeQuery, filetype: e.target.value as FileType | 'all', page: 1 })}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-700 focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-300"
                  >
                    <option value="all">All types</option>
                    <option value="html">Web pages (HTML)</option>
                    <option value="pdf">Documents (PDF)</option>
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => executeSearch({ q: activeQuery, safe: !safeSearch, page: 1 })}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
                    safeSearch
                      ? 'border-[#0F5C6E]/40 bg-[#0F5C6E]/5 text-[#0F5C6E] dark:border-[#4DB6C9]/40 dark:bg-[#4DB6C9]/10 dark:text-[#4DB6C9]'
                      : 'border-slate-200 bg-white text-slate-600 dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-400'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>SafeSearch: {safeSearch ? 'On' : 'Off'}</span>
                </button>
              </div>
            </div>

            {/* Results summary line (unboxed metadata) */}
            {response && !loading && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <p className="tabular-nums">
                  {response.totalResults} {response.totalResults === 1 ? 'result' : 'results'} in{' '}
                  <span className="font-mono">{response.latencyMs} ms</span>
                  {response.cached ? ' · Cached' : ''}
                  {response.activeIndex ? ` · Index: ${response.activeIndex}` : ''}
                </p>
                {tab === 'all' && (
                  <button
                    type="button"
                    onClick={() => executeSearch({ q: activeQuery, explain: !explainAll, page })}
                    className="font-medium text-slate-600 hover:text-[#0F5C6E] hover:underline dark:text-slate-400 dark:hover:text-[#4DB6C9]"
                  >
                    {explainAll ? 'Hide score math' : 'Preload explain scores'}
                  </button>
                )}
              </div>
            )}

            {/* Instant Answer Card */}
            {response?.instantAnswer && tab === 'all' && !loading && (
              <section
                aria-label="Instant answer"
                className="mt-4 max-w-3xl rounded-xl border border-slate-200 bg-white p-5 dark:border-[#262D38] dark:bg-[#161B22]"
              >
                <div className="mb-1 flex items-center gap-2 text-xs font-medium text-[#0F5C6E] dark:text-[#4DB6C9]">
                  {response.instantAnswer.type === 'calculator' && <Calculator className="h-4 w-4" aria-hidden="true" />}
                  {response.instantAnswer.type === 'unit' && <Ruler className="h-4 w-4" aria-hidden="true" />}
                  {response.instantAnswer.type === 'time' && <Clock className="h-4 w-4" aria-hidden="true" />}
                  <span>{response.instantAnswer.label}</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {response.instantAnswer.expression}
                </p>
                <p className="mt-1 font-mono text-3xl font-semibold tabular-nums text-slate-900 dark:text-[#E6EDF3]">
                  {response.instantAnswer.result}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {response.instantAnswer.detail}
                </p>
              </section>
            )}

            {/* Spelling suggestion */}
            {response?.didYouMean && !loading && (
              <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">
                Did you mean{' '}
                <button
                  type="button"
                  onClick={() => executeSearch({ q: response.didYouMean!, page: 1 })}
                  className="font-semibold italic text-[#0F5C6E] hover:underline dark:text-[#4DB6C9]"
                >
                  {response.didYouMean}
                </button>
                ?
              </p>
            )}

            {/* Loading skeletons */}
            {loading && (
              <div className="mt-6 max-w-3xl space-y-6" aria-busy="true" aria-label="Loading search results">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="space-y-2 border-b border-slate-200/70 pb-5 dark:border-[#262D38]">
                    <div className="h-3.5 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-5 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
                    <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                ))}
              </div>
            )}

            {/* Error state */}
            {error && !loading && (
              <div
                role="alert"
                className="mt-8 max-w-2xl rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
              >
                <p className="font-semibold">Unable to complete search</p>
                <p className="mt-1">{error}</p>
                <button
                  type="button"
                  onClick={() => executeSearch({ q: activeQuery, page })}
                  className="mt-4 rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800"
                >
                  Retry search
                </button>
              </div>
            )}

            {/* Results content */}
            {response && !loading && !error && (
              <div className="mt-4">
                {tab === 'all' && (
                  <div className="max-w-3xl">
                    {response.results.length === 0 && !response.instantAnswer ? (
                      <div className="my-10 rounded-xl border border-dashed border-slate-300 p-10 text-center dark:border-[#262D38]">
                        <h2 className="text-lg font-semibold text-slate-900 dark:text-[#E6EDF3]">
                          No indexed pages matched &ldquo;{activeQuery}&rdquo;
                        </h2>
                        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                          Try fewer keywords, switch language filter to All, or check your spelling.
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            executeSearch({ q: '', lang: 'all', date: 'any', filetype: 'all', page: 1 })
                          }
                          className="mt-5 rounded-lg bg-[#0F5C6E] px-4 py-2 text-xs font-medium text-white dark:bg-[#4DB6C9] dark:text-[#0D1117]"
                        >
                          Browse all indexed pages
                        </button>
                      </div>
                    ) : (
                      response.results.map((item) => (
                        <ResultCard
                          key={item.id}
                          result={item}
                          onRequestExplain={fetchExplainInPlace}
                        />
                      ))
                    )}

                    {/* Related Searches */}
                    {response.relatedSearches.length > 0 && (
                      <section className="mt-8 border-t border-slate-200 pt-6 dark:border-[#262D38]">
                        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-[#E6EDF3]">
                          Related searches
                        </h2>
                        <div className="flex flex-wrap gap-2">
                          {response.relatedSearches.map((rs) => (
                            <button
                              key={rs}
                              type="button"
                              onClick={() => executeSearch({ q: rs, page: 1 })}
                              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-[#0F5C6E] hover:text-[#0F5C6E] dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-300 dark:hover:border-[#4DB6C9] dark:hover:text-[#4DB6C9]"
                            >
                              {rs}
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                )}

                {tab === 'images' &&
                  (response.mediaResults.length > 0 ? (
                    <div className="mt-2">
                      <ImagesGrid items={response.mediaResults} />
                    </div>
                  ) : (
                    <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                      No indexed images matched this filter.
                    </p>
                  ))}

                {tab === 'videos' &&
                  (response.mediaResults.length > 0 ? (
                    <div className="mt-2">
                      <VideosGrid items={response.mediaResults} />
                    </div>
                  ) : (
                    <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                      No indexed videos matched this filter.
                    </p>
                  ))}

                {tab === 'news' &&
                  (response.mediaResults.length > 0 ? (
                    <div className="mt-2 max-w-3xl">
                      <NewsList items={response.mediaResults} />
                    </div>
                  ) : (
                    <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                      No indexed news stories matched this filter.
                    </p>
                  ))}

                {/* Pagination */}
                {response.totalPages > 1 && (
                  <nav aria-label="Pagination" className="mt-8 flex items-center gap-2 pb-6">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => executeSearch({ q: activeQuery, page: page - 1 })}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40 dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-300"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Previous
                    </button>
                    <span className="px-2 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      Page {page} of {response.totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= response.totalPages}
                      onClick={() => executeSearch({ q: activeQuery, page: page + 1 })}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40 dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-300"
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </nav>
                )}
              </div>
            )}
          </main>
        )}

        {route === 'privacy' && (
          <PrivacyPolicyPage onOpenTakedown={() => setRoute('takedown')} />
        )}

        {route === 'takedown' && <TakedownPage />}

        {route === 'admin' && (
          <AdminConsole
            token={authToken}
            user={user}
            onAdminAuth={handleAuthChange}
          />
        )}
      </div>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200/80 bg-[#F7F8FA] dark:border-[#262D38] dark:bg-[#0D1117]">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-6 py-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-5">
            <span>Sarvagya Search</span>
            <button type="button" onClick={() => setRoute('privacy')} className="hover:text-slate-900 hover:underline dark:hover:text-[#E6EDF3]">
              Privacy
            </button>
            <button type="button" onClick={() => setRoute('takedown')} className="hover:text-slate-900 hover:underline dark:hover:text-[#E6EDF3]">
              Removal request
            </button>
            <button type="button" onClick={() => setRoute('admin')} className="hover:text-slate-900 hover:underline dark:hover:text-[#E6EDF3]">
              Admin Console
            </button>
          </div>
          <button
            type="button"
            onClick={() => setDark((prev) => !prev)}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:border-[#0F5C6E] dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-300 dark:hover:border-[#4DB6C9]"
          >
            {dark ? <Sun className="h-3.5 w-3.5" aria-hidden="true" /> : <Moon className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{dark ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </div>
      </footer>

      <AccountModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        user={user}
        token={authToken}
        onAuthChange={handleAuthChange}
        onSelectQuery={(q) => executeSearch({ q, page: 1 })}
      />
    </div>
  );
}
