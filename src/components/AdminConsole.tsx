import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  Database,
  Lock,
  Pause,
  Play,
  RefreshCw,
  Sliders,
  X,
} from 'lucide-react';
import type {
  AdminOverview,
  CrawlError,
  DomainRule,
  FrontierItem,
  NDCGQueryResult,
  RankingConfig,
  TakedownRequest,
  UserProfile,
} from '../lib/types';

type AdminSection = 'overview' | 'crawler' | 'domains' | 'ranking' | 'analytics' | 'takedowns';

interface AdminPayload {
  overview: AdminOverview;
  rankingConfig: RankingConfig;
  domains: DomainRule[];
  frontier: FrontierItem[];
  crawlErrors: CrawlError[];
  takedowns: TakedownRequest[];
  popularQueries: Array<{ query: string; count: number; avgLatency: number }>;
  zeroResultQueries: Array<{ query: string; count: number }>;
}

export function AdminConsole({
  token,
  user,
  onAdminAuth,
}: {
  token: string | null;
  user: UserProfile | null;
  onAdminAuth: (token: string, user: UserProfile) => void;
}) {
  const [adminConfigured, setAdminConfigured] = useState<boolean | null>(null);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [section, setSection] = useState<AdminSection>('overview');
  const [data, setData] = useState<AdminPayload | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [seedUrl, setSeedUrl] = useState('');
  const [blockInput, setBlockInput] = useState('');
  const [blockReason, setBlockReason] = useState('Manual spam/malware block');
  const [weights, setWeights] = useState<RankingConfig | null>(null);
  const [ndcgReport, setNdcgReport] = useState<{ meanNdcg: number; queryCount: number; items: NDCGQueryResult[] } | null>(null);
  const [evalBusy, setEvalBusy] = useState(false);

  const isAdmin = Boolean(token && user?.role === 'admin');

  useEffect(() => {
    fetch('/api/admin/status')
      .then((r) => r.json())
      .then((s: { adminConfigured: boolean }) => setAdminConfigured(s.adminConfigured))
      .catch(() => setAdminConfigured(true));
  }, []);

  const loadOverview = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const payload = (await res.json()) as AdminPayload;
      setData(payload);
      setWeights((prev) => prev ?? payload.rankingConfig);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (isAdmin) {
      loadOverview();
    }
  }, [isAdmin, loadOverview]);

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const route = adminConfigured === false ? '/api/admin/claim' : '/api/admin/login';
      const res = await fetch(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const json = (await res.json()) as { token?: string; user?: UserProfile; error?: string };
      if (!res.ok || !json.token || !json.user) {
        setAuthError(json.error || 'Could not authenticate admin session.');
        return;
      }
      setPasscode('');
      setAdminConfigured(true);
      onAdminAuth(json.token, json.user);
    } finally {
      setAuthBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <main className="mx-auto max-w-md px-6 py-16">
        <div className="rounded-xl border border-slate-200 bg-white p-7 dark:border-[#262D38] dark:bg-[#161B22]">
          <div className="mb-4 flex items-center gap-2.5 text-[#0F5C6E] dark:text-[#4DB6C9]">
            <Lock className="h-5 w-5" aria-hidden="true" />
            <h1 className="text-xl font-bold text-slate-900 dark:text-[#E6EDF3]">
              {adminConfigured === false ? 'Set up Admin Console' : 'Admin Console Sign In'}
            </h1>
          </div>
          <p className="mb-5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {adminConfigured === false
              ? 'No admin passcode is configured yet. Create a passcode (minimum 8 characters) to lock operator controls such as crawl management, blocklists, and ranking weights.'
              : 'Enter your operator passcode to manage crawls, domain blocks, ranking weights, takedown reviews, and zero-downtime reindexing.'}
          </p>

          {authError && (
            <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
              {authError}
            </p>
          )}

          <form onSubmit={handleAdminSubmit} className="space-y-4">
            <div>
              <label htmlFor="admin-passcode" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {adminConfigured === false ? 'New admin passcode' : 'Admin passcode'}
              </label>
              <input
                id="admin-passcode"
                type="password"
                required
                minLength={adminConfigured === false ? 8 : 1}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
              />
            </div>
            <button
              type="submit"
              disabled={authBusy}
              className="w-full rounded-lg bg-[#0F5C6E] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0B4755] disabled:opacity-60 dark:bg-[#4DB6C9] dark:text-[#0D1117] dark:hover:bg-[#6BC4D4]"
            >
              {authBusy ? 'Verifying…' : adminConfigured === false ? 'Claim & open console' : 'Open Admin Console'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  const runAction = async (path: string, init: RequestInit, successMsg: string) => {
    setNotice(null);
    const res = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {}),
      },
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setNotice(json.error || 'Action failed');
      return;
    }
    setNotice(successMsg);
    await loadOverview();
  };

  const runNdcgEval = async () => {
    setEvalBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/ndcg', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const report = (await res.json()) as { meanNdcg: number; queryCount: number; items: NDCGQueryResult[] };
        setNdcgReport(report);
        setNotice(`Evaluated ${report.queryCount} multilingual queries — Mean NDCG@10: ${report.meanNdcg.toFixed(4)}`);
      }
    } finally {
      setEvalBusy(false);
    }
  };

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof Activity }> = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'crawler', label: 'Crawler & Frontier', icon: Database },
    { id: 'domains', label: 'Domains & Blocks', icon: Ban },
    { id: 'ranking', label: 'Ranking & NDCG@10', icon: Sliders },
    { id: 'analytics', label: 'Queries & Errors', icon: AlertTriangle },
    { id: 'takedowns', label: 'Takedown Queue', icon: RefreshCw },
  ];

  const ov = data?.overview;

  return (
    <div className="mx-auto flex max-w-[1280px] flex-col gap-8 px-6 py-8 lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full shrink-0 lg:w-60">
        <p className="mb-3 px-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          Operations
        </p>
        <nav aria-label="Admin sections" className="flex flex-row flex-wrap gap-1 lg:flex-col">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#0F5C6E] text-white dark:bg-[#4DB6C9] dark:text-[#0D1117]'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-[#262D38]">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[#E6EDF3]">
              Sarvagya Admin Console
            </h1>
            {ov && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Alias <span className="font-mono">{ov.indexAlias}</span> →{' '}
                <span className="font-mono">{ov.activeIndex}</span> ·{' '}
                <span className="tabular-nums">{ov.indexSize} indexed docs</span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => runAction('/api/admin/reindex', { method: 'POST' }, 'Zero-downtime alias swap reindex completed.')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:border-[#0F5C6E] hover:text-[#0F5C6E] dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-200 dark:hover:border-[#4DB6C9]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reindex alias swap
            </button>
          </div>
        </div>

        {notice && (
          <div role="status" className="mb-5 rounded-lg border border-slate-200 bg-slate-100 px-4 py-2.5 text-sm text-slate-800 dark:border-[#262D38] dark:bg-[#161B22] dark:text-slate-200">
            {notice}
          </div>
        )}

        {loading && !data ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading operational metrics…</p>
        ) : !ov || !data ? null : (
          <>
            {section === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  {[
                    { label: 'Indexed pages', value: ov.indexSize },
                    { label: 'Media items', value: ov.mediaSize },
                    { label: 'Frontier queued', value: ov.frontierQueued },
                    { label: 'Blocked domains', value: ov.blockedDomainCount },
                    { label: 'Total queries', value: ov.totalQueries },
                    { label: 'Zero-result queries', value: ov.zeroResultCount },
                    { label: 'p95 latency', value: `${ov.p95LatencyMs} ms` },
                    { label: 'Cache hit rate', value: `${ov.cacheHitRate}%` },
                  ].map((m) => (
                    <div
                      key={m.label}
                      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#262D38] dark:bg-[#161B22]"
                    >
                      <div className="text-xs text-slate-500 dark:text-slate-400">{m.label}</div>
                      <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-[#E6EDF3]">
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-[#262D38] dark:bg-[#161B22]">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-[#E6EDF3]">
                      Crawler status: {ov.crawlerRunning ? 'Running' : 'Paused'}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      SSRF protection active · Obeys robots.txt · SHA-256 & 64-bit SimHash dedup
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {ov.crawlerRunning ? (
                      <button
                        type="button"
                        onClick={() => runAction('/api/admin/crawl/pause', { method: 'POST' }, 'Crawler paused.')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-[#262D38] dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        Pause crawl
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => runAction('/api/admin/crawl/start', { method: 'POST' }, 'Crawler started.')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5C6E] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0B4755] dark:bg-[#4DB6C9] dark:text-[#0D1117]"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        Start crawl
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {section === 'crawler' && (
              <div className="space-y-6">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runAction(
                      '/api/admin/urls',
                      { method: 'POST', body: JSON.stringify({ url: seedUrl, priority: 95 }) },
                      `Queued ${seedUrl} in frontier.`,
                    );
                    setSeedUrl('');
                  }}
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row dark:border-[#262D38] dark:bg-[#161B22]"
                >
                  <input
                    type="url"
                    required
                    placeholder="https://example.org/article"
                    value={seedUrl}
                    onChange={(e) => setSeedUrl(e.target.value)}
                    aria-label="Seed URL to crawl"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
                  />
                  <button
                    type="submit"
                    className="whitespace-nowrap rounded-lg bg-[#0F5C6E] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B4755] dark:bg-[#4DB6C9] dark:text-[#0D1117]"
                  >
                    Submit URL
                  </button>
                  <button
                    type="button"
                    onClick={() => runAction('/api/admin/crawl/step', { method: 'POST' }, 'Processed frontier batch.')}
                    className="whitespace-nowrap rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-[#262D38] dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Crawl batch
                  </button>
                </form>

                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-[#262D38] dark:bg-[#161B22]">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500 dark:border-[#262D38] dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3 font-medium">URL</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 text-right font-medium">Priority</th>
                        <th className="px-4 py-3 text-right font-medium">HTTP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#262D38]">
                      {data.frontier.map((item) => (
                        <tr key={item.id}>
                          <td className="max-w-[360px] truncate px-4 py-2.5 text-slate-800 dark:text-slate-200">
                            {item.url}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-600 dark:text-slate-300">
                            {item.status}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {item.priority}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {item.httpStatus ?? '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {section === 'domains' && (
              <div className="space-y-6">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runAction(
                      '/api/admin/domains/block',
                      { method: 'POST', body: JSON.stringify({ domain: blockInput, blocked: true, reason: blockReason }) },
                      `Blocked domain ${blockInput}.`,
                    );
                    setBlockInput('');
                  }}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3 dark:border-[#262D38] dark:bg-[#161B22]"
                >
                  <input
                    type="text"
                    required
                    placeholder="spam-domain.example"
                    value={blockInput}
                    onChange={(e) => setBlockInput(e.target.value)}
                    aria-label="Domain to block"
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
                  />
                  <input
                    type="text"
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    aria-label="Block reason"
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
                  >
                    Block domain
                  </button>
                </form>

                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-[#262D38] dark:bg-[#161B22]">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500 dark:border-[#262D38] dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3 font-medium">Domain</th>
                        <th className="px-4 py-3 text-right font-medium">Pages</th>
                        <th className="px-4 py-3 font-medium">Policy</th>
                        <th className="px-4 py-3 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#262D38]">
                      {data.domains.map((d) => (
                        <tr key={d.domain}>
                          <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200">{d.domain}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{d.pageCount}</td>
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                            {d.blocked ? `Blocked — ${d.reason || 'policy'}` : 'Allowed'}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                runAction(
                                  '/api/admin/domains/block',
                                  { method: 'POST', body: JSON.stringify({ domain: d.domain, blocked: !d.blocked, reason: d.blocked ? '' : 'Blocked by operator' }) },
                                  d.blocked ? `Unblocked ${d.domain}.` : `Blocked ${d.domain}.`,
                                )
                              }
                              className="font-medium text-[#0F5C6E] hover:underline dark:text-[#4DB6C9]"
                            >
                              {d.blocked ? 'Unblock' : 'Block'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {section === 'ranking' && weights && (
              <div className="space-y-6">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runAction(
                      '/api/admin/ranking',
                      { method: 'PUT', body: JSON.stringify(weights) },
                      'Updated ranking weights live and cleared query cache.',
                    );
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#262D38] dark:bg-[#161B22]"
                >
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-[#E6EDF3]">
                      Configurable Ranking Weights
                    </h2>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={runNdcgEval}
                        disabled={evalBusy}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:border-[#0F5C6E] dark:border-[#262D38] dark:text-slate-200"
                      >
                        {evalBusy ? 'Evaluating…' : 'Run 50-query NDCG@10'}
                      </button>
                      <button
                        type="submit"
                        className="rounded-lg bg-[#0F5C6E] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0B4755] dark:bg-[#4DB6C9] dark:text-[#0D1117]"
                      >
                        Save weights
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                    {([
                      ['titleBoost', 'Title boost', 0.1],
                      ['headingsBoost', 'Headings boost', 0.1],
                      ['urlBoost', 'URL boost', 0.1],
                      ['anchorBoost', 'Anchor text boost', 0.1],
                      ['bodyBoost', 'Body boost', 0.1],
                      ['pagerankWeight', 'PageRank weight', 0.1],
                      ['freshnessWeight', 'Freshness weight', 0.05],
                      ['freshnessHalfLifeDays', 'Freshness half-life (days)', 1],
                      ['spamPenaltyWeight', 'Spam penalty', 0.1],
                      ['maxPerDomain', 'Max results / domain', 1],
                      ['bm25K1', 'BM25 k1', 0.05],
                      ['bm25B', 'BM25 b', 0.05],
                    ] as Array<[keyof RankingConfig, string, number]>).map(([key, label, step]) => (
                      <label key={key} className="block text-xs">
                        <span className="mb-1 block text-slate-600 dark:text-slate-400">{label}</span>
                        <input
                          type="number"
                          step={step}
                          value={weights[key]}
                          onChange={(e) =>
                            setWeights({ ...weights, [key]: Number(e.target.value) })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono tabular-nums text-slate-900 focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
                        />
                      </label>
                    ))}
                  </div>
                </form>

                {ndcgReport && (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#262D38] dark:bg-[#161B22]">
                    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-[#E6EDF3]">
                        50-Query Multilingual NDCG@10 Report
                      </h3>
                      <span className="font-mono text-lg font-semibold tabular-nums text-[#0F5C6E] dark:text-[#4DB6C9]">
                        Mean NDCG@10: {ndcgReport.meanNdcg.toFixed(4)}
                      </span>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-slate-500 dark:border-[#262D38] dark:text-slate-400">
                          <tr>
                            <th className="py-2 font-medium">Query</th>
                            <th className="py-2 font-medium">Lang</th>
                            <th className="py-2 text-right font-medium">NDCG@10</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-[#262D38]">
                          {ndcgReport.items.map((row) => (
                            <tr key={row.query}>
                              <td className="py-1.5 text-slate-800 dark:text-slate-200">{row.query}</td>
                              <td className="py-1.5 uppercase text-slate-500 dark:text-slate-400">{row.language}</td>
                              <td className="py-1.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {row.ndcgAt10.toFixed(3)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {section === 'analytics' && (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#262D38] dark:bg-[#161B22]">
                  <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-[#E6EDF3]">
                    Popular queries
                  </h2>
                  {data.popularQueries.length === 0 ? (
                    <p className="text-xs text-slate-500">No queries logged yet.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-xs dark:divide-[#262D38]">
                      {data.popularQueries.map((pq) => (
                        <li key={pq.query} className="flex items-center justify-between py-2">
                          <span className="text-slate-800 dark:text-slate-200">{pq.query}</span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {pq.count}× · {pq.avgLatency} ms
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#262D38] dark:bg-[#161B22]">
                  <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-[#E6EDF3]">
                    Zero-result queries
                  </h2>
                  {data.zeroResultQueries.length === 0 ? (
                    <p className="text-xs text-slate-500">No zero-result gaps recorded.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-xs dark:divide-[#262D38]">
                      {data.zeroResultQueries.map((zq) => (
                        <li key={zq.query} className="flex items-center justify-between py-2">
                          <span className="text-slate-800 dark:text-slate-200">{zq.query}</span>
                          <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">{zq.count}×</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 md:col-span-2 dark:border-[#262D38] dark:bg-[#161B22]">
                  <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-[#E6EDF3]">
                    Recent crawl errors
                  </h2>
                  {data.crawlErrors.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">No crawl errors recorded.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-xs dark:divide-[#262D38]">
                      {data.crawlErrors.map((er) => (
                        <li key={er.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                          <span className="truncate text-slate-800 dark:text-slate-200">{er.url}</span>
                          <span className="text-red-700 dark:text-red-400">{er.reason}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {section === 'takedowns' && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#262D38] dark:bg-[#161B22]">
                <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-[#E6EDF3]">
                  Takedown / Removal Requests
                </h2>
                {data.takedowns.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">No removal requests pending.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#262D38]">
                    {data.takedowns.map((td) => (
                      <div key={td.id} className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-[#E6EDF3]">{td.targetUrl}</p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {td.reason} · {td.requesterEmail} · Status: {td.status}
                          </p>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{td.details}</p>
                        </div>
                        {td.status === 'pending' && (
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                runAction(
                                  `/api/admin/takedowns/${td.id}`,
                                  { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) },
                                  `Approved takedown for ${td.targetUrl} and reindexed.`,
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0F5C6E] px-3 py-1.5 text-xs font-medium text-white dark:bg-[#4DB6C9] dark:text-[#0D1117]"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                runAction(
                                  `/api/admin/takedowns/${td.id}`,
                                  { method: 'PATCH', body: JSON.stringify({ status: 'rejected' }) },
                                  `Rejected takedown request ${td.id}.`,
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-[#262D38] dark:text-slate-300"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
