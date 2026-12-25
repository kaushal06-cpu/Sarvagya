import { stripHinglishFiller } from '../src/lib/relevance';
import { isSafeHttpUrl } from '../src/lib/urlSafety';
import type { ImageResultItem, SearchTab, SourceResult } from '../src/lib/types';

export interface WikipediaFallbackBundle {
  sources: SourceResult[];
  images: ImageResultItem[];
  error?: string;
}

interface WikimediaCorePage {
  id?: number;
  key?: string;
  title?: string;
  excerpt?: string;
  description?: string;
  thumbnail?: { url?: string; width?: number; height?: number } | null;
}

interface WikiActionPage {
  pageid?: number;
  title?: string;
  snippet?: string;
  timestamp?: string;
}

/**
 * Wikimedia strictly rate-limits/429s requests with generic User-Agents.
 * Always include the real app repository URL (and optional contact email env var).
 */
export function getWikimediaUserAgent(): string {
  const contact = process.env.NOMINATIM_CONTACT_EMAIL?.trim();
  const base = process.env.SARVAGYA_USER_AGENT?.trim() || 'SarvagyaSearch/3.0';
  if (base.includes('http') && !base.includes('example.org') && !base.includes('wikipedia.org')) {
    return base;
  }
  return contact
    ? `SarvagyaSearch/3.0 (https://github.com/kaushal06-cpu/Sarvagya; ${contact})`
    : 'SarvagyaSearch/3.0 (https://github.com/kaushal06-cpu/Sarvagya)';
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectWikiLangs(query: string): string[] {
  const langs: string[] = [];
  if (/[\u0900-\u097F]/.test(query)) langs.push('hi');
  if (/[\u0A80-\u0AFF]/.test(query)) langs.push('gu');
  if (!langs.includes('en')) langs.push('en');
  return langs;
}

function normalizeThumbUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const full = raw.startsWith('//') ? `https:${raw}` : raw;
  return isSafeHttpUrl(full) ? full : undefined;
}

async function querySingleWikipedia(
  lang: string,
  searchTerm: string,
  limit: number,
  signal?: AbortSignal,
): Promise<{ sources: SourceResult[]; images: ImageResultItem[] }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  const onParentAbort = () => controller.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  const headers = {
    'User-Agent': getWikimediaUserAgent(),
    Accept: 'application/json',
  };

  try {
    // Prefer Wikimedia Core REST v1 search (returns title, excerpt, description, and thumbnail in 1 call)
    const coreUrl = new URL(`https://api.wikimedia.org/core/v1/wikipedia/${lang}/search/page`);
    coreUrl.searchParams.set('q', searchTerm);
    coreUrl.searchParams.set('limit', String(limit));

    const coreRes = await fetch(coreUrl.toString(), { headers, signal: controller.signal });
    if (coreRes.ok) {
      const data = (await coreRes.json()) as { pages?: WikimediaCorePage[] };
      const pages = data.pages ?? [];
      const sources: SourceResult[] = [];
      const images: ImageResultItem[] = [];

      for (let i = 0; i < pages.length; i += 1) {
        const p = pages[i];
        if (!p.title || !p.key) continue;
        const pageUrl = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.key).replace(/%2F/gi, '/')}`;
        const excerpt = stripHtmlTags(p.excerpt || p.description || '').slice(0, 340);
        const thumb = normalizeThumbUrl(p.thumbnail?.url);

        sources.push({
          index: sources.length + 1,
          id: `wiki-${lang}-${p.id ?? i}`,
          title: `${p.title} — Wikipedia`,
          url: pageUrl,
          domain: `${lang}.wikipedia.org`,
          snippet: excerpt || `Wikipedia encyclopedia article about ${p.title}.`,
          faviconUrl: 'https://en.wikipedia.org/static/favicon/wikipedia.ico',
          imageUrl: thumb,
          sourceOrigin: 'wikipedia',
          score: Math.max(0.15, 0.55 - i * 0.04),
        });

        if (thumb) {
          images.push({
            id: `wiki-img-${lang}-${p.id ?? i}`,
            title: p.title,
            imageUrl: thumb,
            sourceUrl: pageUrl,
            domain: `${lang}.wikipedia.org`,
            description: p.description || `Image from Wikipedia article "${p.title}"`,
          });
        }
      }
      if (sources.length > 0) return { sources, images };
    }

    // Secondary fallback: MediaWiki Action API
    const endpoint = new URL(`https://${lang}.wikipedia.org/w/api.php`);
    endpoint.searchParams.set('action', 'query');
    endpoint.searchParams.set('format', 'json');
    endpoint.searchParams.set('list', 'search');
    endpoint.searchParams.set('srsearch', searchTerm);
    endpoint.searchParams.set('srlimit', String(limit));
    endpoint.searchParams.set('srprop', 'snippet|timestamp');

    const res = await fetch(endpoint.toString(), { headers, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Wikipedia (${lang}) returned HTTP ${res.status}.`);
    }
    const data = (await res.json()) as {
      query?: { search?: WikiActionPage[] };
    };
    const pages = data.query?.search ?? [];
    const sources: SourceResult[] = pages
      .filter((p) => Boolean(p.title))
      .map((p, i) => ({
        index: i + 1,
        id: `wiki-${lang}-${p.pageid ?? i}`,
        title: `${p.title} — Wikipedia`,
        url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title!.replace(/ /g, '_'))}`,
        domain: `${lang}.wikipedia.org`,
        snippet: stripHtmlTags(p.snippet || '').slice(0, 340) || `Wikipedia article about ${p.title}.`,
        publishedAt: p.timestamp,
        faviconUrl: 'https://en.wikipedia.org/static/favicon/wikipedia.ico',
        sourceOrigin: 'wikipedia' as const,
        score: Math.max(0.15, 0.55 - i * 0.04),
      }));

    return { sources, images: [] };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Free Wikimedia / Wikipedia fallback so Sarvagya never shows an empty screen when Tavily is
 * missing, invalid, rate-limited, or out of quota. Queries native-script Wikipedia
 * (Hindi / Gujarati) plus English Wikipedia across original and rewritten queries.
 */
export async function searchWikipediaFallback(
  queryCandidates: string[],
  tab: SearchTab,
  blockedDomains: Set<string> = new Set(),
  signal?: AbortSignal,
): Promise<WikipediaFallbackBundle> {
  const cleanedCandidates: string[] = [];
  for (const raw of queryCandidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (!cleanedCandidates.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      cleanedCandidates.push(trimmed);
    }
    const stripped = stripHinglishFiller(trimmed);
    if (stripped && !cleanedCandidates.some((c) => c.toLowerCase() === stripped.toLowerCase())) {
      cleanedCandidates.push(stripped);
    }
  }

  const tasks: Array<{ lang: string; term: string }> = [];
  const seenTask = new Set<string>();
  const primary = cleanedCandidates[0] || '';
  const nativeLangs = detectWikiLangs(primary);

  for (const candidate of cleanedCandidates.slice(0, 3)) {
    const langs = detectWikiLangs(candidate);
    for (const lang of langs) {
      if (
        lang === 'en' &&
        /[^\x00-\x7F]/.test(candidate) &&
        cleanedCandidates.some((c) => /^[\x00-\x7F]+$/.test(c))
      ) {
        continue;
      }
      const key = `${lang}:${candidate.toLowerCase()}`;
      if (seenTask.has(key)) continue;
      seenTask.add(key);
      tasks.push({ lang, term: candidate });
      if (tasks.length >= 3) break;
    }
    if (tasks.length >= 3) break;
  }

  if (nativeLangs[0] !== 'en' && tasks.length === 0) {
    tasks.push({ lang: nativeLangs[0], term: primary });
  }

  if (tasks.length === 0) return { sources: [], images: [] };

  try {
    const settled = await Promise.allSettled(
      tasks.map((t) => querySingleWikipedia(t.lang, t.term, tab === 'images' ? 8 : 6, signal)),
    );

    const sources: SourceResult[] = [];
    const images: ImageResultItem[] = [];
    const seenUrls = new Set<string>();
    const seenImgs = new Set<string>();
    let lastError: string | undefined;

    for (const item of settled) {
      if (item.status === 'fulfilled') {
        for (const s of item.value.sources) {
          if (blockedDomains.has(s.domain) || seenUrls.has(s.url)) continue;
          seenUrls.add(s.url);
          sources.push({ ...s, index: sources.length + 1 });
        }
        for (const im of item.value.images) {
          if (blockedDomains.has(im.domain) || seenImgs.has(im.imageUrl)) continue;
          seenImgs.add(im.imageUrl);
          images.push(im);
        }
      } else {
        lastError = item.reason instanceof Error ? item.reason.message : 'Wikipedia lookup failed.';
      }
    }

    return {
      sources: sources.slice(0, 10).map((s, idx) => ({ ...s, index: idx + 1 })),
      images: images.slice(0, 10),
      error: sources.length === 0 ? lastError : undefined,
    };
  } catch (err) {
    return {
      sources: [],
      images: [],
      error: err instanceof Error ? err.message : 'Wikipedia fallback failed.',
    };
  }
}
