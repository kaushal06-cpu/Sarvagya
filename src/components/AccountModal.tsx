import { useEffect, useState } from 'react';
import { History, LogOut, Trash2, X } from 'lucide-react';
import type { SearchHistoryEntry, UserProfile } from '../lib/types';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile | null;
  token: string | null;
  onAuthChange: (token: string | null, user: UserProfile | null) => void;
  onSelectQuery: (query: string) => void;
}

export function AccountModal({
  open,
  onClose,
  user,
  token,
  onAuthChange,
  onSelectQuery,
}: AccountModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [historyEntries, setHistoryEntries] = useState<SearchHistoryEntry[]>([]);
  const [historyEnabled, setHistoryEnabled] = useState(user?.historyEnabled ?? true);

  useEffect(() => {
    if (!open || !token || !user || user.role === 'admin') return;
    setHistoryEnabled(user.historyEnabled);
    fetch('/api/history', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { historyEnabled?: boolean; entries?: SearchHistoryEntry[] } | null) => {
        if (!data) return;
        if (typeof data.historyEnabled === 'boolean') setHistoryEnabled(data.historyEnabled);
        if (Array.isArray(data.entries)) setHistoryEntries(data.entries);
      })
      .catch(() => undefined);
  }, [open, token, user]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = mode === 'login' ? { email, password } : { email, name, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { token?: string; user?: UserProfile; error?: string };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Authentication failed.');
        return;
      }
      onAuthChange(data.token, data.user);
      setPassword('');
    } catch {
      setError('Network error while contacting server.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleHistory = async () => {
    if (!token) return;
    const next = !historyEnabled;
    const res = await fetch('/api/history/settings', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ historyEnabled: next }),
    });
    if (res.ok) {
      setHistoryEnabled(next);
      if (user) onAuthChange(token, { ...user, historyEnabled: next });
    }
  };

  const handleClearHistory = async () => {
    if (!token) return;
    const res = await fetch('/api/history', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) setHistoryEntries([]);
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
    onAuthChange(null, null);
    setHistoryEntries([]);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#262D38] dark:bg-[#161B22]">
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 id="account-modal-title" className="text-lg font-semibold text-slate-900 dark:text-[#E6EDF3]">
            {user ? 'Account & Search History' : mode === 'login' ? 'Optional sign in' : 'Create optional account'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!user ? (
          <>
            <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
              Searching works completely without an account. Sign in only if you want controllable
              search history.
            </p>

            {error && (
              <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
                {error}
              </p>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label htmlFor="acc-name" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Name
                  </label>
                  <input
                    id="acc-name"
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
                  />
                </div>
              )}

              <div>
                <label htmlFor="acc-email" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Email
                </label>
                <input
                  id="acc-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
                />
              </div>

              <div>
                <label htmlFor="acc-pass" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Password
                </label>
                <input
                  id="acc-pass"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0F5C6E] focus:outline-none dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-[#0F5C6E] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0B4755] disabled:opacity-60 dark:bg-[#4DB6C9] dark:text-[#0D1117] dark:hover:bg-[#6BC4D4]"
              >
                {loading ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
              </button>
            </form>

            <div className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400">
              {mode === 'login' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className="font-medium text-[#0F5C6E] hover:underline dark:text-[#4DB6C9]"
                >
                  Need an optional account? Register
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="font-medium text-[#0F5C6E] hover:underline dark:text-[#4DB6C9]"
                >
                  Already have an account? Sign in
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-[#262D38]">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-[#E6EDF3]">{user.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {user.email} · {user.role}
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#262D38] dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </button>
            </div>

            {user.role === 'user' && (
              <>
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <History className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <span>Save search history</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={historyEnabled}
                    onClick={handleToggleHistory}
                    className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                      historyEnabled
                        ? 'bg-[#0F5C6E] text-white dark:bg-[#4DB6C9] dark:text-[#0D1117]'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {historyEnabled ? 'Enabled' : 'Paused'}
                  </button>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Recent searches ({historyEntries.length})
                    </h3>
                    {historyEntries.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearHistory}
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Delete all
                      </button>
                    )}
                  </div>

                  {historyEntries.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 px-3 py-5 text-center text-xs text-slate-500 dark:border-[#262D38] dark:text-slate-400">
                      No saved search history yet.
                    </p>
                  ) : (
                    <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-[#262D38] dark:border-[#262D38]">
                      {historyEntries.map((entry) => (
                        <li key={entry.id}>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectQuery(entry.query);
                              onClose();
                            }}
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
                          >
                            <span className="truncate">{entry.query}</span>
                            <span className="ml-3 shrink-0 text-xs text-slate-400">{entry.tab}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
