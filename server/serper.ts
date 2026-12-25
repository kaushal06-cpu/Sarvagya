import { extractDomain, isSafeHttpUrl } from '../src/lib/urlSafety';
import type {
  DateFilter,
  ImageResultItem,
  NewsResultItem,
  SearchTab,
  SourceResult,
  VideoResultItem,
} from '../src/lib/types';

export const SERPER_TIMEOUT_MS = 3000;

export interface SerperSearchBundle {
  sources: SourceResult[];
  images: ImageResultItem[];
  videos: VideoResultItem[];
  news: NewsResultItem[];
  latencyMs: number;
  timedOut?: boolean;
  error?: string;
}

export function isSerperConfigured(): boolean {
  const k = process.env.SERPER_API_KEY?.trim() || '';
  return k.length >= 16;
}

function mapSerperTbs(date: DateFilter): string | undefined {
  if (date === 'day') return 'qdr:d';
  if (date === 'week') return 'qdr:w';
  if (date === 'month') return 'qdr:m';
  if (date === 'year') return 'qdr:y';
  return undefined;
}

function extractYouTubeId(url: string): string | undefined {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtube.com')) {
      return u.searchParams.get('v') || undefined;
    }
    if (u.hostname === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return id || undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function friendlySerperHttpError(status: number): string {
  if (status === 401 || status === 403) {
    return 'Serper search could not authenticate. Please verify the server configuration.';
  }
  if (status === 429) {
    return 'Serper search limit reached. Showing results from other sources.';
  }
  if (status >= 500) {
    return 'Serper search is temporarily unavailable.';
  }
  return 'Serper search could not complete this request.';
}

export async function searchSerper(
  query: string,
  tab: SearchTab,
  dateFilter: DateFilter = 'any',
  blockedDomains: Set<string> = new Set(),
  parentSignal?: AbortSignal,
  options: { page?: number; num?: number; timeoutMs?: number } = {},
): Promise<SerperSearchBundle> {
  const start = Date.now();
  if (!isSerperConfigured()) {
    return {
      sources: [],
      images: [],
      videos: [],
      news: [],
      latencyMs: 0,
      error: 'Serper search is not configured.',
    };
  }

  const endpointPath =
    tab === 'images'
      ? 'images'
      : tab === 'news'
        ? 'news'
        : tab === 'videos'
          ? 'videos'
          : 'search';

  const timeoutMs = options.timeoutMs ?? SERPER_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const body: Record<string, unknown> = {
      q: query,
      num: Math.min(20, Math.max(5, options.num ?? 15)),
    };
    if (options.page && options.page > 1) body.page = options.page;
    const tbs = mapSerperTbs(dateFilter);
    if (tbs) body.tbs = tbs;

    const apiKey = process.env.SERPER_API_KEY!.trim();
    const res = await fetch(`https://google.serper.dev/${endpointPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-KEY': apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return {
        sources: [],
        images: [],
        videos: [],
        news: [],
        latencyMs,
        error: friendlySerperHttpError(res.status),
      };
    }

    const data = (await res.json()) as {
      organic?: Array<{
        title?: string;
        link?: string;
        snippet?: string;
        date?: string;
        position?: number;
      }>;
      images?: Array<{
        title?: string;
        imageUrl?: string;
        link?: string;
        source?: string;
      }>;
      news?: Array<{
        title?: string;
        link?: string;
        snippet?: string;
        date?: string;
        source?: string;
        imageUrl?: string;
      }>;
      videos?: Array<{
        title?: string;
        link?: string;
        snippet?: string;
        date?: string;
        duration?: string;
        channel?: string;
        imageUrl?: string;
      }>;
    };

    const sources: SourceResult[] = [];
    const images: ImageResultItem[] = [];
    const videos: VideoResultItem[] = [];
    const news: NewsResultItem[] = [];
    const seenUrls = new Set<string>();

    if (tab === 'images') {
      for (let i = 0; i < (data.images ?? []).length; i += 1) {
        const im = data.images![i];
        const imgUrl = (im.imageUrl || '').trim();
        const pageUrl = (im.link || imgUrl).trim();
        if (!imgUrl || !isSafeHttpUrl(imgUrl) || !isSafeHttpUrl(pageUrl)) continue;
        const domain = extractDomain(pageUrl) || (im.source || '').toLowerCase();
        if (blockedDomains.has(domain) || seenUrls.has(imgUrl)) continue;
        seenUrls.add(imgUrl);
        images.push({
          id: `serper-img-${i + 1}-${images.length + 1}`,
          title: (im.title || domain || 'Image').trim(),
          imageUrl: imgUrl,
          sourceUrl: pageUrl,
          domain,
          description: im.source || undefined,
          sourceOrigin: 'serper',
        });
      }
      return { sources, images, videos, news, latencyMs };
    }

    if (tab === 'news') {
      for (let i = 0; i < (data.news ?? []).length; i += 1) {
        const item = data.news![i];
        const url = (item.link || '').trim();
        if (!url || !isSafeHttpUrl(url) || seenUrls.has(url)) continue;
        const domain = extractDomain(url);
        if (blockedDomains.has(domain)) continue;
        seenUrls.add(url);
        const title = (item.title || domain).trim();
        const snippet = (item.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 340);
        const thumb = item.imageUrl && isSafeHttpUrl(item.imageUrl) ? item.imageUrl : undefined;
        news.push({
          id: `serper-news-${news.length + 1}`,
          title,
          url,
          domain,
          snippet,
          publishedAt: item.date,
          thumbnailUrl: thumb,
          sourceOrigin: 'serper',
        });
        sources.push({
          index: sources.length + 1,
          id: `serper-ns-${sources.length + 1}`,
          title,
          url,
          domain,
          snippet,
          publishedAt: item.date,
          imageUrl: thumb,
          sourceOrigin: 'serper',
          sourcesUsed: ['serper'],
          score: Math.max(0.2, 0.9 - i * 0.04),
        });
      }
      return { sources, images, videos, news, latencyMs };
    }

    if (tab === 'videos') {
      for (let i = 0; i < (data.videos ?? []).length; i += 1) {
        const v = data.videos![i];
        const url = (v.link || '').trim();
        if (!url || !isSafeHttpUrl(url) || seenUrls.has(url)) continue;
        const domain = extractDomain(url);
        if (blockedDomains.has(domain)) continue;
        seenUrls.add(url);
        const thumb = v.imageUrl && isSafeHttpUrl(v.imageUrl) ? v.imageUrl : undefined;
        videos.push({
          id: `serper-vid-${videos.length + 1}`,
          videoId: extractYouTubeId(url),
          title: (v.title || 'Video').trim(),
          url,
          domain,
          channelTitle: v.channel || domain,
          duration: v.duration || undefined,
          thumbnailUrl: thumb,
          snippet: (v.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 240),
          publishedAt: v.date,
          sourceOrigin: 'serper',
        });
      }
      return { sources, images, videos, news, latencyMs };
    }

    // Standard web search ("all")
    for (let i = 0; i < (data.organic ?? []).length; i += 1) {
      const r = data.organic![i];
      const url = (r.link || '').trim();
      if (!url || !isSafeHttpUrl(url) || seenUrls.has(url)) continue;
      const domain = extractDomain(url);
      if (blockedDomains.has(domain)) continue;
      seenUrls.add(url);
      sources.push({
        index: sources.length + 1,
        id: `serper-${sources.length + 1}`,
        title: (r.title || domain).trim(),
        url,
        domain,
        snippet: (r.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 340),
        publishedAt: r.date,
        sourceOrigin: 'serper',
        sourcesUsed: ['serper'],
        score: Math.max(0.25, 0.95 - (r.position ?? i + 1) * 0.035),
      });
    }

    return { sources, images, videos, news, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - start;
    if (timedOut) {
      return {
        sources: [],
        images: [],
        videos: [],
        news: [],
        latencyMs,
        timedOut: true,
        error: `Serper timed out after ${Math.round(timeoutMs / 1000)}s.`,
      };
    }
    if (err instanceof Error && err.name === 'AbortError') {
      return { sources: [], images: [], videos: [], news: [], latencyMs };
    }
    return {
      sources: [],
      images: [],
      videos: [],
      news: [],
      latencyMs,
      error: 'Serper search is temporarily unavailable.',
    };
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}
