import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, MinusCircle, RefreshCw } from 'lucide-react';
import type { SetupServiceStatus } from '../lib/types';

export function SetupStatusPage({ onBackHome }: { onBackHome: () => void }) {
  const [services, setServices] = useState<SetupServiceStatus[]>([]);
  const [geminiModel, setGeminiModel] = useState('gemini-helium');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/setup/status');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { services: SetupServiceStatus[]; geminiModel: string };
      setServices(data.services ?? []);
      setGeminiModel(data.geminiModel || 'gemini-helium');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check setup status.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const missingRequired = services.filter((s) => s.required && s.status !== 'ok');

  return (
    <main className="mx-auto max-w-3xl px-4 sm:px-6 py-12 sm:py-16 animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-8 border-b border-[#E5E2DC] dark:border-[#242428]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#9A7432] dark:text-[#C9A461] font-medium mb-2">
            Diagnostics
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-[-0.02em] text-[#141416] dark:text-[#EDEDEF]">
            Setup status
          </h1>
          <p className="mt-2 text-[14.5px] text-[#5C5A55] dark:text-[#9E9DA3]">
            Startup verification of configured server environment variables and keyless services. No
            key values are ever displayed. Active Gemini model:{' '}
            <code className="font-mono text-[13px] text-[#141416] dark:text-[#EDEDEF]">
              {geminiModel}
            </code>
          </p>
        </div>

        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] text-[#141416] dark:text-[#EDEDEF] hover:border-[#9A7432] dark:hover:border-[#C9A461] transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Recheck
        </button>
      </div>

      {error && <p className="mt-6 text-[14px] text-[#9A7432] dark:text-[#C9A461]">{error}</p>}

      {!loading && missingRequired.length > 0 && (
        <div className="mt-6 py-4 border-y border-[#9A7432]/50 dark:border-[#C9A461]/40 text-[14px] text-[#3D3B37] dark:text-[#D5D4DA]">
          <strong>{missingRequired.length} required key</strong>{' '}
          {missingRequired.length === 1 ? 'needs attention' : 'need attention'}:{' '}
          {missingRequired.map((s) => s.envVar).join(', ')}. Configure them in your server{' '}
          <code className="font-mono text-[12.5px]">.env</code> or platform Secrets panel and restart.
        </div>
      )}

      <div className="mt-4 divide-y divide-[#ECE9E1] dark:divide-[#1D1D21]">
        {services.map((svc) => {
          const isOk = svc.status === 'ok' || svc.status === 'keyless';
          const isInvalid = svc.status === 'invalid';
          return (
            <div key={svc.id} className="py-5 flex items-start gap-3.5">
              <div className="mt-0.5 shrink-0">
                {isOk ? (
                  <CheckCircle2 className="w-4 h-4 text-[#9A7432] dark:text-[#C9A461]" strokeWidth={1.8} />
                ) : isInvalid ? (
                  <AlertCircle className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B]" strokeWidth={1.8} />
                ) : (
                  <MinusCircle className="w-4 h-4 text-[#8E8A82] dark:text-[#6E6D75]" strokeWidth={1.8} />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-serif text-[18px] text-[#141416] dark:text-[#EDEDEF]">
                    {svc.name}
                  </h2>
                  <span className="font-mono text-[11.5px] uppercase tracking-[0.08em] text-[#7A766E] dark:text-[#8E8D96]">
                    {svc.status === 'ok'
                      ? 'Configured'
                      : svc.status === 'keyless'
                        ? 'Keyless · Ready'
                        : svc.status === 'invalid'
                          ? 'Invalid'
                          : svc.required
                            ? 'Missing · Required'
                            : 'Missing · Optional'}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-[12px] text-[#8E8A82] dark:text-[#6E6D75]">
                  {svc.envVar}
                  {svc.detail ? ` · ${svc.detail}` : ''}
                </p>
                <p className="mt-1.5 text-[14px] leading-relaxed text-[#524F49] dark:text-[#A4A3AC]">
                  {svc.message}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="pt-8 border-t border-[#E5E2DC] dark:border-[#242428] flex justify-end">
        <button
          type="button"
          onClick={onBackHome}
          className="text-[13px] font-medium text-[#141416] dark:text-[#EDEDEF] underline underline-offset-4 decoration-[#9A7432] dark:decoration-[#C9A461] cursor-pointer"
        >
          Return to search
        </button>
      </div>
    </main>
  );
}
