import { useState } from 'react';
import { CheckCircle2, Shield, Trash2 } from 'lucide-react';

export function PrivacyPolicyPage({ onOpenTakedown }: { onOpenTakedown: () => void }) {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <div className="mb-8 flex items-center gap-3 text-[#0F5C6E] dark:text-[#4DB6C9]">
        <Shield className="h-6 w-6" aria-hidden="true" />
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-[#E6EDF3]">
          Privacy Policy
        </h1>
      </div>

      <p className="mb-8 max-w-[68ch] text-base leading-relaxed text-slate-600 dark:text-slate-300">
        Sarvagya is designed so searching the web never requires an account, cross-site tracking
        cookies, or behavioral advertising profiles.
      </p>

      <div className="space-y-8 divide-y divide-slate-200 dark:divide-[#262D38]">
        <section className="pt-0">
          <h2 className="mb-2 text-lg font-semibold text-slate-900 dark:text-[#E6EDF3]">
            1. Search without login
          </h2>
          <p className="max-w-[68ch] text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
            All search tabs (All, Images, Videos, News), autocomplete suggestions, instant answers,
            and explain-score views work completely signed out. We never set third-party advertising
            cookies or sell query logs.
          </p>
        </section>

        <section className="pt-6">
          <h2 className="mb-2 text-lg font-semibold text-slate-900 dark:text-[#E6EDF3]">
            2. Minimal operational data
          </h2>
          <p className="max-w-[68ch] text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
            To measure response latency and identify zero-result search gaps, the server stores
            short anonymized aggregate query counts without associating them with your IP address or
            browser fingerprint.
          </p>
        </section>

        <section className="pt-6">
          <h2 className="mb-2 text-lg font-semibold text-slate-900 dark:text-[#E6EDF3]">
            3. Optional accounts and history control
          </h2>
          <p className="max-w-[68ch] text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
            If you choose to create an optional account, your password is salted and hashed with
            scrypt on the server. Session tokens remain strictly in browser memory during your visit.
            You may pause search history recording or permanently delete all saved entries at any
            time from the Account menu.
          </p>
        </section>

        <section className="pt-6">
          <h2 className="mb-2 text-lg font-semibold text-slate-900 dark:text-[#E6EDF3]">
            4. Original sources and removal rights
          </h2>
          <p className="max-w-[68ch] text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
            Sarvagya displays only short text snippets and thumbnails and links directly to original
            publishers. Website owners respect robots.txt exclusions and can request urgent content
            removal through our takedown form.
          </p>
          <button
            type="button"
            onClick={onOpenTakedown}
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:border-[#0F5C6E] hover:text-[#0F5C6E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] dark:border-[#262D38] dark:text-slate-200 dark:hover:border-[#4DB6C9] dark:hover:text-[#4DB6C9]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Submit a removal request
          </button>
        </section>
      </div>
    </main>
  );
}

export function TakedownPage() {
  const [targetUrl, setTargetUrl] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [reason, setReason] = useState<'copyright' | 'privacy' | 'malware' | 'defamation' | 'other'>('privacy');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setReceiptId(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/takedown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrl, requesterEmail, reason, details }),
      });
      const data = (await res.json()) as { error?: string; request?: { id: string } };
      if (!res.ok) {
        setError(data.error || 'Could not submit request. Please check your entries.');
        return;
      }
      setReceiptId(data.request?.id ?? 'submitted');
      setTargetUrl('');
      setRequesterEmail('');
      setDetails('');
    } catch {
      setError('Network error while submitting takedown request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-[#E6EDF3]">
        Removal & Takedown Request
      </h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
        Request removal of a URL or domain from the Sarvagya search index due to copyright, personal
        privacy, malware, or legal grounds. Requests are reviewed inside the Admin Console.
      </p>

      {receiptId && (
        <div
          role="status"
          className="mt-6 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Request recorded</p>
            <p className="mt-0.5">
              Reference ID: <span className="font-mono tabular-nums">{receiptId}</span>. Status is
              pending operator review.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
        >
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="mt-8 space-y-5 rounded-xl border border-slate-200 bg-white p-6 dark:border-[#262D38] dark:bg-[#161B22]"
      >
        <div>
          <label htmlFor="td-url" className="mb-1.5 block text-sm font-medium text-slate-800 dark:text-slate-200">
            Target URL
          </label>
          <input
            id="td-url"
            type="url"
            required
            placeholder="https://example.org/page-to-remove"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0F5C6E] focus:outline-none focus:ring-2 focus:ring-[#0F5C6E]/15 dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
          />
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="td-email" className="mb-1.5 block text-sm font-medium text-slate-800 dark:text-slate-200">
              Contact email
            </label>
            <input
              id="td-email"
              type="email"
              required
              placeholder="you@domain.org"
              value={requesterEmail}
              onChange={(e) => setRequesterEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0F5C6E] focus:outline-none focus:ring-2 focus:ring-[#0F5C6E]/15 dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
            />
          </div>

          <div>
            <label htmlFor="td-reason" className="mb-1.5 block text-sm font-medium text-slate-800 dark:text-slate-200">
              Reason
            </label>
            <select
              id="td-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value as typeof reason)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0F5C6E] focus:outline-none focus:ring-2 focus:ring-[#0F5C6E]/15 dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
            >
              <option value="privacy">Personal privacy</option>
              <option value="copyright">Copyright infringement</option>
              <option value="malware">Malware or phishing</option>
              <option value="defamation">Legal / defamation</option>
              <option value="other">Other</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="td-details" className="mb-1.5 block text-sm font-medium text-slate-800 dark:text-slate-200">
            Supporting details
          </label>
          <textarea
            id="td-details"
            rows={4}
            required
            minLength={10}
            placeholder="Describe ownership or why this URL should be removed from the index…"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0F5C6E] focus:outline-none focus:ring-2 focus:ring-[#0F5C6E]/15 dark:border-[#262D38] dark:bg-[#0D1117] dark:text-[#E6EDF3]"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-[#0F5C6E] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0B4755] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C6E] dark:bg-[#4DB6C9] dark:text-[#0D1117] dark:hover:bg-[#6BC4D4]"
        >
          {submitting ? 'Submitting…' : 'Submit removal request'}
        </button>
      </form>
    </main>
  );
}
