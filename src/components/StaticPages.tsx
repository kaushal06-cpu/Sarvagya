import { useState } from 'react';
import { Check } from 'lucide-react';

export function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 sm:px-6 py-12 sm:py-16 animate-fade-up">
      <p className="text-[11px] uppercase tracking-[0.18em] text-[#9A7432] dark:text-[#C9A461] font-medium mb-3">
        Privacy Notice
      </p>
      <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-[-0.02em] text-[#141416] dark:text-[#EDEDEF] mb-6">
        How Sarvagya handles your searches
      </h1>

      <div className="space-y-8 text-[15px] leading-[1.72] text-[#3D3B37] dark:text-[#C8C7CE]">
        <section className="pb-6 border-b border-[#ECE9E1] dark:border-[#1D1D21]">
          <h2 className="font-serif text-[21px] text-[#141416] dark:text-[#EDEDEF] mb-2">
            Third-party search and AI processing
          </h2>
          <p>
            To retrieve live web results, images, videos, and news, Sarvagya sends your search
            query to <strong>Tavily</strong>. To interpret queries in any language or script,
            rewrite them, and generate grounded AI Overviews with citations, Sarvagya sends your
            query and retrieved source excerpts to <strong>Google (Gemini API)</strong> from our
            server.
          </p>
          <p className="mt-3">
            <strong>Important disclosure:</strong> If the server is configured with a free-tier
            Gemini API key, Google may retain and use submitted prompts and outputs to improve its
            products and models in accordance with Google’s Gemini API terms. Avoid submitting
            passwords, financial numbers, or confidential personal records in search queries.
          </p>
        </section>

        <section className="pb-6 border-b border-[#ECE9E1] dark:border-[#1D1D21]">
          <h2 className="font-serif text-[21px] text-[#141416] dark:text-[#EDEDEF] mb-2">
            Search history stays in your browser
          </h2>
          <p>
            Sarvagya works without signing in. Your recent searches and History page are saved
            locally inside your browser’s <code className="font-mono text-[13px]">localStorage</code>.
            You can pause recording, filter, delete individual entries, or wipe the entire history
            at any time.
          </p>
        </section>

        <section className="pb-6 border-b border-[#ECE9E1] dark:border-[#1D1D21]">
          <h2 className="font-serif text-[21px] text-[#141416] dark:text-[#EDEDEF] mb-2">
            No cross-user query suggestions
          </h2>
          <p>
            Sarvagya never exposes other visitors’ queries as autocomplete suggestions. Server-side
            operational metrics store only aggregate latency and result counts — never raw query
            strings. Repeated responses are temporarily cached in SQLite with a short TTL to
            improve speed and avoid redundant upstream calls.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-[21px] text-[#141416] dark:text-[#EDEDEF] mb-2">
            Optional accounts and cookies
          </h2>
          <p>
            If you choose to create an optional account, your password is salted and hashed with{' '}
            <code className="font-mono text-[13px]">scrypt</code>. Session cookies are{' '}
            <code className="font-mono text-[13px]">HttpOnly</code>, backed by SQLite so sign-ins
            persist across refreshes and restarts, and never used for advertising or cross-site
            tracking.
          </p>
        </section>
      </div>
    </main>
  );
}

export function TakedownPage() {
  const [targetUrl, setTargetUrl] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [reason, setReason] = useState<'copyright' | 'privacy' | 'malware' | 'defamation' | 'other'>(
    'copyright',
  );
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/takedown', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'sarvagya',
        },
        body: JSON.stringify({ targetUrl, requesterEmail, reason, details }),
      });
      const data = (await res.json()) as { request?: { id: string }; error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not submit takedown request.');
      } else {
        setSubmittedId(data.request?.id || 'recorded');
        setTargetUrl('');
        setRequesterEmail('');
        setDetails('');
      }
    } catch {
      setError('Network error while submitting request.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 sm:px-6 py-12 sm:py-16 animate-fade-up">
      <p className="text-[11px] uppercase tracking-[0.18em] text-[#9A7432] dark:text-[#C9A461] font-medium mb-3">
        Safety & Legal
      </p>
      <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-[-0.02em] text-[#141416] dark:text-[#EDEDEF]">
        Removal request
      </h1>
      <p className="mt-3 text-[15px] leading-relaxed text-[#5C5A55] dark:text-[#9E9DA3]">
        Request exclusion of a URL or domain from Sarvagya results. For content hosted on the
        external web, please also contact the original publisher directly.
      </p>

      {submittedId ? (
        <div className="mt-8 pt-6 border-t border-[#9A7432]/60 dark:border-[#C9A461]/50 space-y-3">
          <p className="inline-flex items-center gap-2 font-serif text-[20px] text-[#141416] dark:text-[#EDEDEF]">
            <Check className="w-5 h-5 text-[#9A7432] dark:text-[#C9A461]" />
            Request received
          </p>
          <p className="text-[14.5px] text-[#5C5A55] dark:text-[#9E9DA3]">
            Reference ID: <span className="font-mono">{submittedId}</span>. An operator will review
            this URL in the moderation queue.
          </p>
          <button
            type="button"
            onClick={() => setSubmittedId(null)}
            className="text-[13px] underline underline-offset-4 text-[#141416] dark:text-[#EDEDEF] cursor-pointer"
          >
            Submit another request
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label className="block text-[12px] uppercase tracking-[0.1em] text-[#6A6760] dark:text-[#8E8D96] mb-1.5">
              URL to remove
            </label>
            <input
              type="url"
              required
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://example.org/page"
              className="w-full px-3.5 py-2.5 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] focus:border-[#9A7432] dark:focus:border-[#C9A461] text-[14.5px] text-[#141416] dark:text-[#EDEDEF] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[12px] uppercase tracking-[0.1em] text-[#6A6760] dark:text-[#8E8D96] mb-1.5">
              Contact email
            </label>
            <input
              type="email"
              required
              value={requesterEmail}
              onChange={(e) => setRequesterEmail(e.target.value)}
              placeholder="you@example.org"
              className="w-full px-3.5 py-2.5 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] focus:border-[#9A7432] dark:focus:border-[#C9A461] text-[14.5px] text-[#141416] dark:text-[#EDEDEF] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[12px] uppercase tracking-[0.1em] text-[#6A6760] dark:text-[#8E8D96] mb-1.5">
              Reason
            </label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as typeof reason)}
              className="w-full px-3.5 py-2.5 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] focus:border-[#9A7432] dark:focus:border-[#C9A461] text-[14.5px] text-[#141416] dark:text-[#EDEDEF] focus:outline-none"
            >
              <option value="copyright">Copyright or ownership</option>
              <option value="privacy">Personal data / privacy</option>
              <option value="malware">Malware or phishing</option>
              <option value="defamation">Legal / defamation</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div>
            <label className="block text-[12px] uppercase tracking-[0.1em] text-[#6A6760] dark:text-[#8E8D96] mb-1.5">
              Details
            </label>
            <textarea
              required
              rows={4}
              minLength={10}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Explain why this URL should be excluded…"
              className="w-full px-3.5 py-2.5 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] focus:border-[#9A7432] dark:focus:border-[#C9A461] text-[14.5px] text-[#141416] dark:text-[#EDEDEF] focus:outline-none"
            />
          </div>

          {error && <p className="text-[13px] text-[#9A7432] dark:text-[#C9A461]">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-2.5 bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] text-[14px] font-medium hover:bg-[#9A7432] dark:hover:bg-[#C9A461] transition-colors disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Submitting…' : 'Submit request'}
          </button>
        </form>
      )}
    </main>
  );
}
