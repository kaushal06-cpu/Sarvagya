import { getGeminiFallbackModel, getGeminiModel, probeGeminiKey } from './gemini';
import type { SetupKeyTestResult, SetupServiceStatus } from '../src/lib/types';

function checkKeyFormat(name: string, value: string | undefined): 'ok' | 'missing' | 'invalid' {
  const trimmed = value?.trim() || '';
  if (!trimmed) return 'missing';
  if (trimmed.length < 10 || /your[-_ ]?api[-_ ]?key|replace[-_ ]?me|placeholder/i.test(trimmed)) {
    return 'invalid';
  }
  if (name === 'TAVILY_API_KEY' && !trimmed.startsWith('tvly-') && trimmed.length < 20) {
    return 'invalid';
  }
  if (name === 'YOUTUBE_API_KEY' && trimmed.length < 25) {
    return 'invalid';
  }
  return 'ok';
}

export function getSetupStatuses(): SetupServiceStatus[] {
  const geminiStatus = checkKeyFormat('GEMINI_API_KEY', process.env.GEMINI_API_KEY);
  const tavilyStatus = checkKeyFormat('TAVILY_API_KEY', process.env.TAVILY_API_KEY);
  const youtubeStatus = checkKeyFormat('YOUTUBE_API_KEY', process.env.YOUTUBE_API_KEY);
  const adminRaw = process.env.SARVAGYA_ADMIN_PASSCODE?.trim() || '';
  const adminStatus: 'ok' | 'missing' | 'invalid' = !adminRaw
    ? 'missing'
    : adminRaw.length < 6
      ? 'invalid'
      : 'ok';

  return [
    {
      id: 'gemini',
      name: 'Google Gemini API',
      envVar: 'GEMINI_API_KEY',
      required: true,
      status: geminiStatus,
      testable: true,
      message:
        geminiStatus === 'ok'
          ? 'Configured on server for AI Overviews, query understanding, AI Mode, mic transcription, image search, and translation. Auto-falls back if primary times out.'
          : geminiStatus === 'missing'
            ? 'Missing. Add GEMINI_API_KEY to your server environment or Secrets.'
            : 'Value looks invalid or placeholder. Replace GEMINI_API_KEY with a valid key.',
      detail: `Primary: ${getGeminiModel()} · Fallback: ${getGeminiFallbackModel()}`,
    },
    {
      id: 'tavily',
      name: 'Tavily Live Search',
      envVar: 'TAVILY_API_KEY',
      required: true,
      status: tavilyStatus,
      testable: true,
      message:
        tavilyStatus === 'ok'
          ? 'Configured on server for live web, image, and news results (1 query by default to save credits). Falls back to Wikipedia if out of quota or unreachable.'
          : tavilyStatus === 'missing'
            ? 'Missing. Searches automatically fall back to limited Wikipedia results until TAVILY_API_KEY is added.'
            : 'Value looks invalid (expected a key starting with tvly-). Searches fall back to Wikipedia until fixed.',
    },
    {
      id: 'youtube',
      name: 'YouTube Data API v3',
      envVar: 'YOUTUBE_API_KEY',
      required: false,
      status: youtubeStatus,
      testable: true,
      message:
        youtubeStatus === 'ok'
          ? 'Configured on server for Videos tab with thumbnails, durations, channels, dates, and cached in-app player.'
          : youtubeStatus === 'missing'
            ? 'Missing. Add YOUTUBE_API_KEY to enable live YouTube video search in the Videos tab.'
            : 'Value looks too short or invalid. Verify YOUTUBE_API_KEY.',
    },
    {
      id: 'admin',
      name: 'Admin Console Passcode',
      envVar: 'SARVAGYA_ADMIN_PASSCODE',
      required: false,
      status: adminStatus,
      testable: false,
      message:
        adminStatus === 'ok'
          ? 'Configured. Admin Console is protected by your environment passcode.'
          : adminStatus === 'missing'
            ? 'Missing. Admin Console stays locked until SARVAGYA_ADMIN_PASSCODE is set.'
            : 'Passcode is too short (use at least 6 characters, 12+ recommended).',
    },
    {
      id: 'wikipedia',
      name: 'Wikipedia Search API (Fallback)',
      envVar: 'No key required',
      required: false,
      status: 'keyless',
      testable: true,
      message: 'Ready. Automatically serves clearly labelled limited results (English, Hindi, Gujarati) when Tavily is missing, invalid, or out of quota.',
    },
    {
      id: 'open-meteo',
      name: 'Open-Meteo Weather',
      envVar: 'No key required',
      required: false,
      status: 'keyless',
      testable: true,
      message: 'Ready. Provides live weather forecasts and geocoding for city time lookups.',
    },
    {
      id: 'frankfurter',
      name: 'Frankfurter Currency',
      envVar: 'No key required',
      required: false,
      status: 'keyless',
      testable: true,
      message: 'Ready. Provides live ECB-referenced currency conversion rates.',
    },
    {
      id: 'nominatim',
      name: 'OpenStreetMap & Nominatim',
      envVar: 'NOMINATIM_CONTACT_EMAIL (optional)',
      required: false,
      status: 'keyless',
      testable: true,
      message: 'Ready. Rate-limited to max 1 request/sec on submit only, with OSM attribution.',
    },
  ];
}

export async function testSetupService(serviceId: string): Promise<SetupKeyTestResult> {
  const checkedAt = new Date().toISOString();
  const start = Date.now();

  try {
    if (serviceId === 'gemini') {
      const probe = await probeGeminiKey();
      return { id: serviceId, ...probe, checkedAt };
    }

    if (serviceId === 'tavily') {
      const key = process.env.TAVILY_API_KEY?.trim() || '';
      if (!key) {
        return {
          id: serviceId,
          ok: false,
          latencyMs: 0,
          message: 'TAVILY_API_KEY is not set on the server. Searches fall back to Wikipedia.',
          checkedAt,
        };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            query: 'wikipedia',
            max_results: 1,
            search_depth: 'basic',
            include_answer: false,
          }),
          signal: ctrl.signal,
        });
        const latencyMs = Date.now() - start;
        if (res.ok) {
          return {
            id: serviceId,
            ok: true,
            latencyMs,
            message: `Tavily responded with HTTP ${res.status} (${latencyMs} ms). Key is valid.`,
            checkedAt,
          };
        }
        let upstreamMsg = '';
        try {
          const errBody = (await res.json()) as { detail?: { error?: string }; error?: string; message?: string };
          upstreamMsg = errBody.detail?.error || errBody.error || errBody.message || '';
        } catch {
          // ignore non-JSON body
        }
        return {
          id: serviceId,
          ok: false,
          latencyMs,
          message:
            res.status === 401 || res.status === 403
              ? `Invalid or unauthorized key (HTTP ${res.status})${upstreamMsg ? `: ${upstreamMsg}` : ''}.`
              : res.status === 429
                ? `Quota or rate limit exceeded (HTTP 429)${upstreamMsg ? `: ${upstreamMsg}` : ''}.`
                : `Tavily returned HTTP ${res.status}${upstreamMsg ? `: ${upstreamMsg}` : ''}.`,
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (serviceId === 'youtube') {
      const key = process.env.YOUTUBE_API_KEY?.trim() || '';
      if (!key) {
        return {
          id: serviceId,
          ok: false,
          latencyMs: 0,
          message: 'YOUTUBE_API_KEY is not set on the server.',
          checkedAt,
        };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const url = new URL('https://www.googleapis.com/youtube/v3/search');
        url.searchParams.set('part', 'snippet');
        url.searchParams.set('q', 'space');
        url.searchParams.set('type', 'video');
        url.searchParams.set('maxResults', '1');
        url.searchParams.set('key', key);
        const res = await fetch(url.toString(), { signal: ctrl.signal });
        const latencyMs = Date.now() - start;
        if (res.ok) {
          return {
            id: serviceId,
            ok: true,
            latencyMs,
            message: `YouTube Data API responded with HTTP ${res.status} (${latencyMs} ms). Key is valid.`,
            checkedAt,
          };
        }
        let reason = '';
        try {
          const data = (await res.json()) as { error?: { message?: string } };
          reason = data.error?.message || '';
        } catch {
          // ignore
        }
        return {
          id: serviceId,
          ok: false,
          latencyMs,
          message: `YouTube API returned HTTP ${res.status}${reason ? `: ${reason.slice(0, 160)}` : ''}.`,
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (serviceId === 'wikipedia') {
      const { getWikimediaUserAgent } = await import('./wikipedia');
      const res = await fetch(
        'https://api.wikimedia.org/core/v1/wikipedia/en/search/page?q=Gujarat&limit=1',
        { headers: { 'User-Agent': getWikimediaUserAgent(), Accept: 'application/json' } },
      );
      const latencyMs = Date.now() - start;
      return {
        id: serviceId,
        ok: res.ok,
        latencyMs,
        message: res.ok
          ? `Wikipedia API reachable (${latencyMs} ms). Fallback ready.`
          : `Wikipedia API returned HTTP ${res.status}.`,
        checkedAt,
      };
    }

    if (serviceId === 'open-meteo') {
      const res = await fetch('https://api.open-meteo.com/v1/forecast?latitude=23.02&longitude=72.57&current=temperature_2m');
      const latencyMs = Date.now() - start;
      return {
        id: serviceId,
        ok: res.ok,
        latencyMs,
        message: res.ok ? `Open-Meteo reachable (${latencyMs} ms).` : `Open-Meteo returned HTTP ${res.status}.`,
        checkedAt,
      };
    }

    if (serviceId === 'frankfurter') {
      const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=INR');
      const latencyMs = Date.now() - start;
      return {
        id: serviceId,
        ok: res.ok,
        latencyMs,
        message: res.ok ? `Frankfurter reachable (${latencyMs} ms).` : `Frankfurter returned HTTP ${res.status}.`,
        checkedAt,
      };
    }

    if (serviceId === 'nominatim') {
      const res = await fetch('https://nominatim.openstreetmap.org/status.php?format=json', {
        headers: { 'User-Agent': 'SarvagyaSearch/3.0 (https://openstreetmap.org)' },
      });
      const latencyMs = Date.now() - start;
      return {
        id: serviceId,
        ok: res.ok,
        latencyMs,
        message: res.ok ? `OpenStreetMap Nominatim reachable (${latencyMs} ms).` : `Nominatim returned HTTP ${res.status}.`,
        checkedAt,
      };
    }

    return {
      id: serviceId,
      ok: false,
      latencyMs: 0,
      message: 'Unknown service id.',
      checkedAt,
    };
  } catch (err) {
    return {
      id: serviceId,
      ok: false,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : 'Live connectivity test failed.',
      checkedAt,
    };
  }
}

export function logStartupKeySummary(): void {
  const statuses = getSetupStatuses();
  const lines = statuses
    .filter((s) => s.status !== 'keyless')
    .map((s) => `${s.envVar}=${s.status.toUpperCase()}`);
  console.log(
    `[Sarvagya startup] ${lines.join(' | ')} | GEMINI_MODEL=${getGeminiModel()} | FALLBACK=${getGeminiFallbackModel()}`,
  );
}
