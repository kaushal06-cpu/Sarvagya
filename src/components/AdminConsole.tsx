import { useCallback, useEffect, useState } from 'react';
import { Lock, Pause, Play, RefreshCw, StepForward, Trash2 } from 'lucide-react';
import type {
  AdminOverview,
  CrawlError,
  DomainRule,
  FrontierItem,
  TakedownRequest,
} from '../lib/types';

interface AdminPayload {
  overview: AdminOverview;
  domains: DomainRule[];
  frontier: FrontierItem[];
  crawlErrors: CrawlError[];
  takedowns: TakedownRequest[];
}

export function AdminConsole() {
  const [envConfigured, setEnvConfigured] = useState<boolean | null>(null);
  const [passcode, setPasscode] = useState('');
  const [authed, setAuthed] = useState(false);
  const [data, setData] = useState<AdminPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newUrl, setNewUrl] = useState('');
  const [blockDomain, setBlockDomain] = useState('');
  const [blockReason, setBlockReason] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/overview', { credentials: 'include' });
      if (res.status === 401) {
        setAuthed(false);
        return;
      }
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        setError(body.error || 'Could not load overview.');
        return;
      }
      const payload = (await res.json()) as AdminPayload;
      setData(payload);
      setAuthed(true);
      setError(null);
    } catch {
      setError('Could not connect to server.');
    }
  }, []);

  useEffect(() => {
    fetch('/api/admin/status')
      .then((r) => r.json())
      .then((d: { envConfigured: boolean }) => setEnvConfigured(Boolean(d.envConfigured)))
      .catch(() => setEnvConfigured(false));
    loadOverview();
  }, [loadOverview]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'sarvagya',
        },
        body: JSON.stringify({ passcode }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(body.error || 'Authentication failed.');
      } else {
        setPasscode('');
        await loadOverview();
      }
    } catch {
      setError('Unable to reach server.');
    } finally {
      setBusy(false);
    }
  }

  async function postAdmin(url: string, body?: unknown, method: 'POST' | 'PATCH' = 'POST') {
    setNotice(null);
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'sarvagya',
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const parsed = (await res.json()) as { error?: string; indexed?: number; processed?: number };
      if (!res.ok) {
        setError(parsed.error || 'Action failed.');
      } else {
        await loadOverview();
        return parsed;
      }
    } catch {
      setError('Network error.');
    } finally {
      setBusy(false);
    }
    return null;
  }

  if (!authed) {
    return (
      <main className="mx-auto max-w-md px-4 sm:px-6 py-16 animate-fade-up">
        <div className="flex items-center gap-2 text-[#9A7432] dark:text-[#C9A461] text-[11px] uppercase tracking-[0.18em] mb-3">
          <Lock className="w-3.5 h-3.5" />
          Operator access
        </div>
        <h1 className="font-serif text-3xl font-normal tracking-[-0.02em] text-[#141416] dark:text-[#EDEDEF]">
          Admin console
        </h1>

        {envConfigured === false ? (
          <div className="mt-6 pt-5 border-t border-[#E5E2DC] dark:border-[#242428] space-y-3 text-[14.5px] leading-relaxed text-[#5C5A55] dark:text-[#9E9DA3]">
            <p>
              Admin login is locked because{' '}
              <code className="font-mono text-[13px] text-[#141416] dark:text-[#EDEDEF]">
                SARVAGYA_ADMIN_PASSCODE
              </code>{' '}
              is not configured in the server environment.
            </p>
            <p>
              Add <code className="font-mono text-[13px]">SARVAGYA_ADMIN_PASSCODE</code> to your
              server <code className="font-mono text-[13px]">.env</code> (or Settings → Secrets) and
              restart the server. First-visitor claiming has been removed.
            </p>
          </div>
        ) : (
          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <p className="text-[14px] text-[#5C5A55] dark:text-[#9E9DA3]">
              Enter the passcode configured via <code className="font-mono text-[12.5px]">SARVAGYA_ADMIN_PASSCODE</code>.
            </p>
            <input
              type="password"
              required
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Passcode"
              className="w-full px-3.5 py-2.5 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] focus:border-[#9A7432] dark:focus:border-[#C9A461] text-[14.5px] text-[#141416] dark:text-[#EDEDEF] focus:outline-none"
            />
            {error && <p className="text-[13px] text-[#9A7432] dark:text-[#C9A461]">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] text-[14px] font-medium hover:bg-[#9A7432] dark:hover:bg-[#C9A461] transition-colors cursor-pointer"
            >
              {busy ? 'Verifying…' : 'Sign in'}
            </button>
          </form>
        )}
      </main>
    );
  }

  const ov = data?.overview;

  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 py-10 sm:py-14 space-y-10 animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#E5E2DC] dark:border-[#242428]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#9A7432] dark:text-[#C9A461] font-medium mb-2">
            Operations
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-[-0.02em] text-[#141416] dark:text-[#EDEDEF]">
            Admin console
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={loadOverview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] border border-[#DFDBD2] dark:border-[#26262B] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => postAdmin('/api/admin/cache/clear').then(() => setNotice('SQLite cache cleared.'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] border border-[#DFDBD2] dark:border-[#26262B] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear cache
          </button>
          <button
            type="button"
            onClick={async () => {
              await postAdmin('/api/admin/logout');
              setAuthed(false);
              setData(null);
            }}
            className="px-3 py-1.5 text-[13px] text-[#6A6760] dark:text-[#8E8D96] hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>

      {notice && <p className="text-[13px] text-[#9A7432] dark:text-[#C9A461]">{notice}</p>}
      {error && <p className="text-[13px] text-[#9A7432] dark:text-[#C9A461]">{error}</p>}

      {ov && (
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-y-6 gap-x-8 pb-8 border-b border-[#E5E2DC] dark:border-[#242428]">
          <div>
            <p className="text-[11.5px] uppercase tracking-[0.12em] text-[#7A766E] dark:text-[#7E7D86]">
              Live Search
            </p>
            <p className="mt-1 font-serif text-xl text-[#141416] dark:text-[#EDEDEF]">
              {ov.serperConfigured && ov.tavilyConfigured
                ? 'Serper + Tavily'
                : ov.serperConfigured
                  ? 'Serper ready'
                  : ov.tavilyConfigured
                    ? 'Tavily ready'
                    : 'Wiki + GDELT'}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] uppercase tracking-[0.12em] text-[#7A766E] dark:text-[#7E7D86]">
              AI Overview
            </p>
            <p className="mt-1 font-serif text-xl text-[#141416] dark:text-[#EDEDEF]">
              {ov.geminiConfigured ? (ov.geminiModel || 'Configured') : 'Missing key'}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] uppercase tracking-[0.12em] text-[#7A766E] dark:text-[#7E7D86]">
              Cached / Queries
            </p>
            <p className="mt-1 font-serif text-xl tabular-nums text-[#141416] dark:text-[#EDEDEF]">
              {ov.cacheEntries} / {ov.totalQueries}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] uppercase tracking-[0.12em] text-[#7A766E] dark:text-[#7E7D86]">
              Feedback (Up / Down)
            </p>
            <p className="mt-1 font-serif text-xl tabular-nums text-[#141416] dark:text-[#EDEDEF]">
              {ov.feedbackUp} / {ov.feedbackDown}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] uppercase tracking-[0.12em] text-[#7A766E] dark:text-[#7E7D86]">
              Local Index
            </p>
            <p className="mt-1 font-serif text-xl tabular-nums text-[#141416] dark:text-[#EDEDEF]">
              {ov.localIndexSize} {ov.localIndexEnabled ? '(on)' : '(opt-in off)'}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] uppercase tracking-[0.12em] text-[#7A766E] dark:text-[#7E7D86]">
              P95 Latency
            </p>
            <p className="mt-1 font-serif text-xl tabular-nums text-[#141416] dark:text-[#EDEDEF]">
              {ov.p95LatencyMs} ms
            </p>
          </div>
          <div>
            <p className="text-[11.5px] uppercase tracking-[0.12em] text-[#7A766E] dark:text-[#7E7D86]">
              Blocked Domains
            </p>
            <p className="mt-1 font-serif text-xl tabular-nums text-[#141416] dark:text-[#EDEDEF]">
              {ov.blockedDomainCount}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] uppercase tracking-[0.12em] text-[#7A766E] dark:text-[#7E7D86]">
              Pending Takedowns
            </p>
            <p className="mt-1 font-serif text-xl tabular-nums text-[#141416] dark:text-[#EDEDEF]">
              {ov.pendingTakedowns}
            </p>
          </div>
        </section>
      )}

      {/* Optional local crawler controls */}
      <section className="space-y-4 pb-8 border-b border-[#E5E2DC] dark:border-[#242428]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-serif text-2xl font-normal text-[#141416] dark:text-[#EDEDEF]">
            Optional local crawler
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                postAdmin(ov?.crawlerRunning ? '/api/admin/crawl/pause' : '/api/admin/crawl/start')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] border border-[#DFDBD2] dark:border-[#26262B] cursor-pointer"
            >
              {ov?.crawlerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {ov?.crawlerRunning ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              onClick={() =>
                postAdmin('/api/admin/crawl/step').then((r) => {
                  if (r) setNotice(`Processed ${r.processed ?? 0}, indexed ${r.indexed ?? 0}.`);
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] border border-[#DFDBD2] dark:border-[#26262B] cursor-pointer"
            >
              <StepForward className="w-3.5 h-3.5" /> Step
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newUrl.trim()) return;
            postAdmin('/api/admin/urls', { url: newUrl.trim() }).then((r) => {
              if (r) {
                setNewUrl('');
                setNotice('Queued URL for optional local crawler.');
              }
            });
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="url"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://example.org/article"
            className="flex-1 px-3.5 py-2 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] text-[14px] focus:outline-none focus:border-[#9A7432]"
          />
          <button
            type="submit"
            className="px-4 py-2 bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] text-[13.5px] font-medium cursor-pointer"
          >
            Enqueue URL
          </button>
        </form>
      </section>

      {/* Domain blocklist */}
      <section className="space-y-4 pb-8 border-b border-[#E5E2DC] dark:border-[#242428]">
        <h2 className="font-serif text-2xl font-normal text-[#141416] dark:text-[#EDEDEF]">
          Domain blocklist
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!blockDomain.trim()) return;
            postAdmin('/api/admin/domains/block', {
              domain: blockDomain.trim(),
              blocked: true,
              reason: blockReason.trim() || 'Blocked by operator',
            }).then((r) => {
              if (r) {
                setBlockDomain('');
                setBlockReason('');
                setNotice('Domain blocked from live and local results.');
              }
            });
          }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
        >
          <input
            type="text"
            value={blockDomain}
            onChange={(e) => setBlockDomain(e.target.value)}
            placeholder="spam-domain.example"
            className="px-3.5 py-2 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] text-[14px] focus:outline-none"
          />
          <input
            type="text"
            value={blockReason}
            onChange={(e) => setBlockReason(e.target.value)}
            placeholder="Reason"
            className="px-3.5 py-2 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] text-[14px] focus:outline-none"
          />
          <button
            type="submit"
            className="px-4 py-2 border border-[#141416] dark:border-[#EDEDEF] text-[13.5px] font-medium cursor-pointer"
          >
            Block domain
          </button>
        </form>

        {data && data.domains.length > 0 && (
          <div className="divide-y divide-[#ECE9E1] dark:divide-[#1D1D21] text-[13.5px]">
            {data.domains.slice(0, 12).map((d) => (
              <div key={d.domain} className="py-2.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <span className="font-mono text-[#141416] dark:text-[#EDEDEF]">{d.domain}</span>
                  <span className="ml-2 text-[#7A766E] dark:text-[#7E7D86]">
                    {d.blocked ? `Blocked · ${d.reason || 'policy'}` : `${d.pageCount} local pages`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    postAdmin('/api/admin/domains/block', {
                      domain: d.domain,
                      blocked: !d.blocked,
                      reason: d.blocked ? '' : 'Blocked by operator',
                    })
                  }
                  className="text-[12.5px] underline underline-offset-4 text-[#5C5A55] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
                >
                  {d.blocked ? 'Unblock' : 'Block'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Takedowns */}
      <section className="space-y-4">
        <h2 className="font-serif text-2xl font-normal text-[#141416] dark:text-[#EDEDEF]">
          Takedown requests
        </h2>
        {!data || data.takedowns.length === 0 ? (
          <p className="text-[14px] text-[#6A6760] dark:text-[#8E8D96]">No takedown requests.</p>
        ) : (
          <div className="divide-y divide-[#ECE9E1] dark:divide-[#1D1D21]">
            {data.takedowns.map((t) => (
              <div key={t.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="font-mono text-[13px] truncate text-[#141416] dark:text-[#EDEDEF]">
                    {t.targetUrl}
                  </p>
                  <p className="text-[12.5px] text-[#6A6760] dark:text-[#8E8D96]">
                    {t.reason} · {t.requesterEmail} · {t.status}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => postAdmin(`/api/admin/takedowns/${t.id}`, { status: 'approved' }, 'PATCH')}
                    className="text-[12.5px] underline underline-offset-4 text-[#9A7432] dark:text-[#C9A461] cursor-pointer"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => postAdmin(`/api/admin/takedowns/${t.id}`, { status: 'rejected' }, 'PATCH')}
                    className="text-[12.5px] underline underline-offset-4 text-[#6A6760] dark:text-[#8E8D96] cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
