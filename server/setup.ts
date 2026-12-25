import { getGeminiFallbackModel, getPublicGeminiModel, probeGeminiKey, sanitizeGeminiModelName } from './gemini';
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
  if (name === 'SERPER_API_KEY' && trimmed.length < 16) {
    return 'invalid';
  }
  if (name === 'YOUTUBE_API_KEY' && trimmed.length < 25) {
    return 'invalid';
  }
  return 'ok';
}

export function getSetupStatuses(): SetupServiceStatus[] {
  const geminiStatus = checkKeyFormat('GEMINI_API_KEY', process.env.GEMINI_API_KEY);
  const serperStatus = checkKeyFormat('SERPER_API_KEY', process.env.SERPER_API_KEY);
  const tavilyStatus = checkKeyFormat('TAVILY_API_KEY', process.env.TAVILY_API_KEY);
  const youtubeStatus = checkKeyFormat('YOUTUBE_API_KEY', process.env.YOUTUBE_API_KEY);
  const adminRaw = process.env.SARVAGYA_ADMIN_PASSCODE?.trim() || '';
  const adminStatus: 'ok' | 'missing' | 'invalid' = !adminRaw
    ? 'missing'
    : adminRaw.length < 6
      ? 'invalid'
      : 'ok';

  const safePrimary = getPublicGeminiModel();
  const safeFallback = sanitizeGeminiModelName(getGeminiFallbackModel());
  const geminiDetail =
    safePrimary && safeFallback
      ? `Primary: ${safePrimary} · Fallback: ${safeFallback}`
      : safePrimary
        ? `Primary: ${safePrimary}`
        : undefined;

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
          ? 'Configured on server for AI Overviews, query understanding, AI Mode, voice transcription, image search, and translation.'
          : geminiStatus === 'missing'
            ? 'Not configured yet. Add GEMINI_API_KEY to your server environment or Secrets.'
            : 'Key format looks incomplete or invalid. Verify GEMINI_API_KEY on the server.',
      detail: geminiDetail,
    },
    {
      id: 'serper',
      name: 'Serper Web Search',
      envVar: 'SERPER_API_KEY',
      required: false,
      status: serperStatus,
      testable: true,
      message:
        serperStatus === 'ok'
          ? 'Configured on server for parallel Google-backed web, image, video, and news results.'
          : serperStatus === 'missing'
            ? 'Optional. Add SERPER_API_KEY to fuse Google-backed results alongside Tavily, Wikipedia, YouTube, and GDELT.'
            : 'Key format looks incomplete or invalid. Verify SERPER_API_KEY on the server.',
    },
    {
      id: 'tavily',
      name: 'Tavily Live Search',
      envVar: 'TAVILY_API_KEY',
      required: false,
      status: tavilyStatus,
      testable: true,
      message:
        tavilyStatus === 'ok'
          ? 'Configured on server for parallel live web, image, and news results.'
          : tavilyStatus === 'missing'
            ? 'Not configured yet. Other sources (Serper, Wikipedia, GDELT, YouTube) still run in parallel.'
            : 'Key format looks incomplete or invalid. Verify TAVILY_API_KEY on the server.',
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
          ? 'Configured on server for Videos tab and parallel video results.'
          : youtubeStatus === 'missing'
            ? 'Optional. Add YOUTUBE_API_KEY to include live YouTube videos with durations and an in-app player.'
            : 'Key format looks incomplete or invalid. Verify YOUTUBE_API_KEY on the server.',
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
          ? 'Configured. Admin Console is protected by your server passcode.'
          : adminStatus === 'missing'
            ? 'Not configured. Admin Console stays locked until SARVAGYA_ADMIN_PASSCODE is set.'
            : 'Passcode is too short (use at least 6 characters, 12+ recommended).',
    },
    {
      id: 'wikipedia',
      name: 'Wikipedia Search API',
      envVar: 'No key required',
      required: false,
      status: 'keyless',
      testable: true,
      message: 'Ready. Runs in parallel across English, Hindi, and Gujarati Wikipedia with a 3 s timeout.',
    },
    {
      id: 'gdelt',
      name: 'GDELT Global News',
      envVar: 'No key required',
      required: false,
      status: 'keyless',
      testable: true,
      message: 'Ready. Provides global news articles in parallel for News and live queries.',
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
      envVar: 'No key required',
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
      return {
        id: serviceId,
        ok: probe.ok,
        fallbackOk: probe.fallbackOk,
        latencyMs: probe.latencyMs,
        message: probe.ok
          ? probe.fallbackOk
            ? `Fallback model connected (${probe.latencyMs} ms).`
            : `Gemini connected (${probe.latencyMs} ms).`
          : probe.message || 'Unable to connect to Gemini. Verify GEMINI_API_KEY in Settings > Secrets.',
        detail: probe.detail && /^((Fallback )?Model: gemini-)/i.test(probe.detail) ? probe.detail : undefined,
        checkedAt,
      };
    }

    if (serviceId === 'serper') {
      const key = process.env.SERPER_API_KEY?.trim() || '';
      if (!key) {
        return {
          id: serviceId,
          ok: false,
          latencyMs: 0,
          message: 'SERPER_API_KEY is not configured on the server.',
          checkedAt,
        };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const res = await fetch('https://google.serper.dev/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-KEY': key },
          body: JSON.stringify({ q: 'wikipedia', num: 1 }),
          signal: ctrl.signal,
        });
        const latencyMs = Date.now() - start;
        return {
          id: serviceId,
          ok: res.ok,
          latencyMs,
          message: res.ok
            ? `Serper responded (${latencyMs} ms).`
            : res.status === 401 || res.status === 403
              ? 'Serper authentication failed. Check SERPER_API_KEY.'
              : res.status === 429
                ? 'Serper rate limit or quota reached.'
                : 'Serper is temporarily unavailable.',
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (serviceId === 'tavily') {
      const key = process.env.TAVILY_API_KEY?.trim() || '';
      if (!key) {
        return {
          id: serviceId,
          ok: false,
          latencyMs: 0,
          message: 'TAVILY_API_KEY is not configured on the server.',
          checkedAt,
        };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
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
        return {
          id: serviceId,
          ok: res.ok,
          latencyMs,
          message: res.ok
            ? `Tavily responded (${latencyMs} ms).`
            : res.status === 401 || res.status === 403
              ? 'Tavily authentication failed. Check TAVILY_API_KEY.'
              : res.status === 429
                ? 'Tavily rate limit or quota reached.'
                : 'Tavily is temporarily unavailable.',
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
          message: 'YOUTUBE_API_KEY is not configured on the server.',
          checkedAt,
        };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const url = new URL('https://www.googleapis.com/youtube/v3/search');
        url.searchParams.set('part', 'snippet');
        url.searchParams.set('q', 'space');
        url.searchParams.set('type', 'video');
        url.searchParams.set('maxResults', '1');
        url.searchParams.set('key', key);
        const res = await fetch(url.toString(), { signal: ctrl.signal });
        const latencyMs = Date.now() - start;
        return {
          id: serviceId,
          ok: res.ok,
          latencyMs,
          message: res.ok
            ? `YouTube Data API responded (${latencyMs} ms).`
            : res.status === 403 || res.status === 429
              ? 'YouTube quota exceeded or key restricted.'
              : 'YouTube Data API is temporarily unavailable.',
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (serviceId === 'wikipedia') {
      const { getWikimediaUserAgent } = await import('./wikipedia');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const res = await fetch(
          'https://api.wikimedia.org/core/v1/wikipedia/en/search/page?q=Gujarat&limit=1',
          { headers: { 'User-Agent': getWikimediaUserAgent(), Accept: 'application/json' }, signal: ctrl.signal },
        );
        const latencyMs = Date.now() - start;
        return {
          id: serviceId,
          ok: res.ok,
          latencyMs,
          message: res.ok
            ? `Wikipedia API reachable (${latencyMs} ms).`
            : 'Wikipedia API is temporarily unavailable.',
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (serviceId === 'gdelt') {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const res = await fetch(
          'https://api.gdeltproject.org/api/v2/doc/doc?query=science&mode=artlist&format=json&maxrecords=1&timespan=7d',
          { headers: { 'User-Agent': 'SarvagyaSearch/3.0', Accept: 'application/json' }, signal: ctrl.signal },
        );
        const latencyMs = Date.now() - start;
        return {
          id: serviceId,
          ok: res.ok,
          latencyMs,
          message: res.ok
            ? `GDELT news API reachable (${latencyMs} ms).`
            : 'GDELT news API is temporarily unavailable.',
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (serviceId === 'open-meteo') {
      const res = await fetch('https://api.open-meteo.com/v1/forecast?latitude=23.02&longitude=72.57&current=temperature_2m');
      const latencyMs = Date.now() - start;
      return {
        id: serviceId,
        ok: res.ok,
        latencyMs,
        message: res.ok ? `Open-Meteo reachable (${latencyMs} ms).` : 'Open-Meteo is temporarily unavailable.',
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
        message: res.ok ? `Frankfurter reachable (${latencyMs} ms).` : 'Frankfurter is temporarily unavailable.',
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
        message: res.ok ? `OpenStreetMap Nominatim reachable (${latencyMs} ms).` : 'Nominatim is temporarily unavailable.',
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
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      id: serviceId,
      ok: false,
      latencyMs: Date.now() - start,
      message: isAbort ? 'Connectivity check timed out.' : 'Live connectivity test failed.',
      checkedAt,
    };
  }
}

export function logStartupKeySummary(): void {
  const statuses = getSetupStatuses();
  const lines = statuses
    .filter((s) => s.status !== 'keyless')
    .map((s) => `${s.id}:${s.status === 'ok' ? 'ready' : s.status}`);
  console.log(`[Sarvagya startup] ${lines.join(' | ')}`);
}
