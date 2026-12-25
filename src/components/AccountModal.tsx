import { useState } from 'react';
import { X } from 'lucide-react';
import type { UserProfile } from '../lib/types';

interface AccountModalProps {
  open: boolean;
  user: UserProfile | null;
  onClose: () => void;
  onAuthChange: (user: UserProfile | null) => void;
}

export function AccountModal({ open, user, onClose, onAuthChange }: AccountModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = mode === 'login' ? { email, password } : { name, email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'sarvagya',
        },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { user?: UserProfile; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error || 'Authentication failed.');
      } else {
        onAuthChange(data.user);
        setPassword('');
        onClose();
      }
    } catch {
      setError('Unable to reach server.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'sarvagya' },
      });
      onAuthChange(null);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Account"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#FAF9F6] dark:bg-[#111113] border border-[#E5E2DC] dark:border-[#242428] p-7 animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#ECE9E1] dark:border-[#1D1D21]">
          <div>
            <h2 className="font-serif text-2xl font-normal text-[#141416] dark:text-[#EDEDEF]">
              {user ? 'Account' : mode === 'login' ? 'Sign in' : 'Create account'}
            </h2>
            <p className="mt-1 text-[13px] text-[#6A6760] dark:text-[#8E8D96]">
              Optional. Search and browser history always work signed out.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-[#8E8A82] hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user ? (
          <div className="pt-6 space-y-5">
            <div className="space-y-1">
              <p className="text-[16px] font-medium text-[#141416] dark:text-[#EDEDEF]">
                {user.name}
              </p>
              <p className="text-[13.5px] text-[#6A6760] dark:text-[#8E8D96]">{user.email}</p>
            </div>
            <p className="text-[13px] text-[#6A6760] dark:text-[#8E8D96] leading-relaxed">
              Your session is stored with an HttpOnly cookie backed by SQLite so it persists across
              page refreshes and server restarts.
            </p>
            <button
              type="button"
              onClick={handleLogout}
              disabled={busy}
              className="w-full py-2.5 border border-[#DFDBD2] dark:border-[#2A2A30] text-[14px] text-[#141416] dark:text-[#EDEDEF] hover:border-[#9A7432] dark:hover:border-[#C9A461] transition-colors cursor-pointer"
            >
              Sign out
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="pt-6 space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-[11.5px] uppercase tracking-[0.12em] text-[#6A6760] dark:text-[#8E8D96] mb-1">
                  Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white dark:bg-[#0A0A0B] border border-[#DFDBD2] dark:border-[#26262B] focus:border-[#9A7432] dark:focus:border-[#C9A461] text-[14.5px] text-[#141416] dark:text-[#EDEDEF] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-[11.5px] uppercase tracking-[0.12em] text-[#6A6760] dark:text-[#8E8D96] mb-1">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#0A0A0B] border border-[#DFDBD2] dark:border-[#26262B] focus:border-[#9A7432] dark:focus:border-[#C9A461] text-[14.5px] text-[#141416] dark:text-[#EDEDEF] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11.5px] uppercase tracking-[0.12em] text-[#6A6760] dark:text-[#8E8D96] mb-1">
                Password
              </label>
              <input
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#0A0A0B] border border-[#DFDBD2] dark:border-[#26262B] focus:border-[#9A7432] dark:focus:border-[#C9A461] text-[14.5px] text-[#141416] dark:text-[#EDEDEF] focus:outline-none"
              />
            </div>

            {error && <p className="text-[13px] text-[#9A7432] dark:text-[#C9A461]">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] text-[14px] font-medium hover:bg-[#9A7432] dark:hover:bg-[#C9A461] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>

            <div className="pt-2 text-center text-[13px] text-[#6A6760] dark:text-[#8E8D96]">
              {mode === 'login' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className="underline underline-offset-4 hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
                >
                  Need an account? Register
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="underline underline-offset-4 hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
                >
                  Already have an account? Sign in
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
