import { extractDomain, isSafeHttpUrl } from '../src/lib/urlSafety';
import type { DateFilter, NewsResultItem, SourceResult } from '../src/lib/types';

export const GDELT_TIMEOUT_MS = 3000;

export interface GdeltSearchBundle {
  sources: SourceResult[];
  news: NewsResultItem[];
  latencyMs: number;
  timedOut?: boolean;
  error?: string;
}

interface GdeltArticle {
  url?: string;
  title?: string;
  seendate?: string;
  socialimage?: string;
  domain?: string;
  language?: string;
  sourcecountry?: string;
}

function mapGdeltTimespan(dateFilter: DateFilter): string {
  if (dateFilter === 'day') return '24h';
  if (dateFilter === 'week') return '7d';
  if (dateFilter === 'month') return '30d';
  if (dateFilter === 'year') return '365d';
  return '14d';
}

function parseGdeltDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  // Format: YYYYMMDDTHHMMSSZ
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) return undefined;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? iso : undefined;
}

/**
 * Keyless GDELT DOC 2.0 news search adapter with strict 3s timeout and friendly errors.
 */
export async function searchGdeltNews(
  query: string,
  dateFilter: DateFilter = 'any',
  blockedDomains: Set<string> = new Set(),
  parentSignal?: AbortSignal,
  options: { maxRecords?: number; timeoutMs?: number } = {},
): Promise<GdeltSearchBundle> {
  const start = Date.now();
  const clean = query.trim().slice(0, 180);
  if (!clean) {
    return { sources: [], news: [], latencyMs: 0 };
  }

  const timeoutMs = options.timeoutMs ?? GDELT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const url = new URL('https://api.gdeltproject.org/api/v2/doc/doc');
    url.searchParams.set('query', clean);
    url.searchParams.set('mode', 'artlist');
    url.searchParams.set('format', 'json');
    url.searchParams.set('sort', 'datedesc');
    url.searchParams.set('maxrecords', String(Math.min(50, Math.max(5, options.maxRecords ?? 20))));
    url.searchParams.set('timespan', mapGdeltTimespan(dateFilter));

    const res = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'SarvagyaSearch/3.0 (https://github.com/kaushal06-cpu/Sarvagya)',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return {
        sources: [],
        news: [],
        latencyMs,
        error:
          res.status === 429
            ? 'GDELT news rate limit reached. Showing results from other sources.'
            : 'GDELT news is temporarily unavailable.',
      };
    }

    const text = await res.text();
    let parsed: { articles?: GdeltArticle[] };
    try {
      parsed = JSON.parse(text) as { articles?: GdeltArticle[] };
    } catch {
      return {
        sources: [],
        news: [],
        latencyMs,
        error: 'GDELT news returned an unexpected response.',
      };
    }

    const seen = new Set<string>();
    const news: NewsResultItem[] = [];
    const sources: SourceResult[] = [];

    for (let i = 0; i < (parsed.articles ?? []).length; i += 1) {
      const a = parsed.articles![i];
      const articleUrl = (a.url || '').trim();
      if (!articleUrl || !isSafeHttpUrl(articleUrl) || seen.has(articleUrl)) continue;
      const domain = (a.domain || extractDomain(articleUrl)).toLowerCase().replace(/^www\./, '');
      if (!domain || blockedDomains.has(domain)) continue;
      seen.add(articleUrl);

      const title = (a.title || domain).replace(/\s+/g, ' ').trim();
      const publishedAt = parseGdeltDate(a.seendate);
      const thumb = a.socialimage && isSafeHttpUrl(a.socialimage) ? a.socialimage : undefined;
      const metaSnippet = [a.sourcecountry, a.language].filter(Boolean).join(' · ');
      const snippet = metaSnippet ? `Global news report (${metaSnippet}).` : 'Global news article indexed by GDELT.';

      news.push({
        id: `gdelt-news-${news.length + 1}`,
        title,
        url: articleUrl,
        domain,
        snippet,
        publishedAt,
        thumbnailUrl: thumb,
        sourceOrigin: 'gdelt',
      });

      sources.push({
        index: sources.length + 1,
        id: `gdelt-${sources.length + 1}`,
        title,
        url: articleUrl,
        domain,
        snippet,
        publishedAt,
        imageUrl: thumb,
        sourceOrigin: 'gdelt',
        sourcesUsed: ['gdelt'],
        score: Math.max(0.2, 0.72 - i * 0.02),
      });
    }

    return { sources, news, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - start;
    if (timedOut) {
      return {
        sources: [],
        news: [],
        latencyMs,
        timedOut: true,
        error: `GDELT news timed out after ${Math.round(timeoutMs / 1000)}s.`,
      };
    }
    if (err instanceof Error && err.name === 'AbortError') {
      return { sources: [], news: [], latencyMs };
    }
    return {
      sources: [],
      news: [],
      latencyMs,
      error: 'GDELT news is temporarily unavailable.',
    };
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}
