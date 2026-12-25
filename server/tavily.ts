import { extractDomain, isSafeHttpUrl } from '../src/lib/urlSafety';
import type {
  DateFilter,
  ImageResultItem,
  NewsResultItem,
  SearchTab,
  SourceResult,
  VideoResultItem,
} from '../src/lib/types';

export const TAVILY_TIMEOUT_MS = 3000;

export interface TavilySearchBundle {
  sources: SourceResult[];
  images: ImageResultItem[];
  videos: VideoResultItem[];
  news: NewsResultItem[];
  latencyMs: number;
  timedOut?: boolean;
  error?: string;
}

interface TavilyApiResponse {
  results?: Array<{
    title?: string;
    url?: string;
    content?: string;
    score?: number;
    published_date?: string;
    favicon?: string;
  }>;
  images?: Array<string | { url?: string; description?: string }>;
}

const TAVILY_ENDPOINT = 'https://api.tavily.com/search';

export function isTavilyConfigured(): boolean {
  const k = process.env.TAVILY_API_KEY?.trim() || '';
  return k.length >= 10;
}

function mapTimeRange(date: DateFilter): string | undefined {
  if (date === 'day') return 'day';
  if (date === 'week') return 'week';
  if (date === 'month') return 'month';
  if (date === 'year') return 'year';
  return undefined;
}

class TavilyTimeoutError extends Error {
  constructor(ms: number) {
    super(`Tavily timed out after ${Math.round(ms / 1000)}s.`);
    this.name = 'TimeoutError';
  }
}

export async function runSingleTavilyRequest(params: {
  query: string;
  topic: 'general' | 'news';
  includeImages: boolean;
  maxResults: number;
  timeRange?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<TavilyApiResponse> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Tavily search is not configured.');
  }

  const timeoutMs = params.timeoutMs ?? TAVILY_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onParentAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const body: Record<string, unknown> = {
      query: params.query,
      topic: params.topic,
      search_depth: 'basic',
      max_results: params.maxResults,
      include_answer: false,
      include_images: params.includeImages,
      include_image_descriptions: params.includeImages,
      include_raw_content: false,
    };
    if (params.timeRange) body.time_range = params.timeRange;

    const response = await fetch(TAVILY_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new Error('Tavily search limit reached. Showing results from other sources.');
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error('Tavily search could not authenticate. Please verify the server configuration.');
    }
    if (!response.ok) {
      throw new Error('Tavily search is temporarily unavailable.');
    }
    return (await response.json()) as TavilyApiResponse;
  } catch (err) {
    if (timedOut) {
      throw new TavilyTimeoutError(timeoutMs);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', onParentAbort);
  }
}

export function normalizeTavilyPayload(
  payload: TavilyApiResponse,
  tab: SearchTab,
  blockedDomains: Set<string>,
): Omit<TavilySearchBundle, 'latencyMs'> {
  const sources: SourceResult[] = [];
  const images: ImageResultItem[] = [];
  const videos: VideoResultItem[] = [];
  const news: NewsResultItem[] = [];
  const seenImages = new Set<string>();
  const seenUrls = new Set<string>();

  for (const r of payload.results ?? []) {
    const url = r.url?.trim() || '';
    if (!url || !isSafeHttpUrl(url)) continue;
    const domain = extractDomain(url);
    if (blockedDomains.has(domain)) continue;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    const title = (r.title || domain).trim();
    const snippet = (r.content || '').replace(/\s+/g, ' ').trim().slice(0, 340);

    sources.push({
      index: sources.length + 1,
      id: `tavily-${sources.length + 1}`,
      title,
      url,
      domain,
      snippet,
      publishedAt: r.published_date,
      faviconUrl: r.favicon && isSafeHttpUrl(r.favicon) ? r.favicon : undefined,
      sourceOrigin: 'tavily',
      sourcesUsed: ['tavily'],
      score: r.score,
    });

    if (tab === 'news') {
      news.push({
        id: `tavily-news-${news.length + 1}`,
        title,
        url,
        domain,
        snippet,
        publishedAt: r.published_date,
        sourceOrigin: 'tavily',
      });
    }
  }

  for (let i = 0; i < (payload.images ?? []).length; i += 1) {
    const rawImg = payload.images![i];
    const imgUrl = typeof rawImg === 'string' ? rawImg.trim() : (rawImg.url || '').trim();
    const desc = typeof rawImg === 'string' ? '' : (rawImg.description || '').trim();
    if (!imgUrl || !isSafeHttpUrl(imgUrl) || seenImages.has(imgUrl)) continue;
    seenImages.add(imgUrl);
    const domain = extractDomain(imgUrl);
    if (blockedDomains.has(domain)) continue;

    const matchingPage = sources.find((s) => s.domain === domain);
    images.push({
      id: `tavily-img-${images.length + 1}`,
      title: desc || matchingPage?.title || domain,
      imageUrl: imgUrl,
      sourceUrl: matchingPage?.url || imgUrl,
      domain: matchingPage?.domain || domain,
      description: desc || undefined,
      sourceOrigin: 'tavily',
    });
  }

  return { sources, images, videos, news };
}

export async function searchTavilyOne(
  query: string,
  tab: SearchTab,
  dateFilter: DateFilter = 'any',
  blockedDomains: Set<string> = new Set(),
  signal?: AbortSignal,
  timeoutMs = TAVILY_TIMEOUT_MS,
): Promise<TavilySearchBundle> {
  const start = Date.now();
  if (!isTavilyConfigured()) {
    return {
      sources: [],
      images: [],
      videos: [],
      news: [],
      latencyMs: 0,
      error: 'Tavily search is not configured.',
    };
  }

  try {
    const payload = await runSingleTavilyRequest({
      query,
      topic: tab === 'news' ? 'news' : 'general',
      includeImages: tab === 'images' || tab === 'all',
      maxResults: tab === 'images' ? 12 : 12,
      timeRange: mapTimeRange(dateFilter),
      signal,
      timeoutMs,
    });
    const normalized = normalizeTavilyPayload(payload, tab, blockedDomains);
    return { ...normalized, latencyMs: Date.now() - start };
  } catch (err) {
    const latencyMs = Date.now() - start;
    if (err instanceof TavilyTimeoutError) {
      return {
        sources: [],
        images: [],
        videos: [],
        news: [],
        latencyMs,
        timedOut: true,
        error: err.message,
      };
    }
    if (err instanceof Error && err.name === 'AbortError') {
      return { sources: [], images: [], videos: [], news: [], latencyMs };
    }
    const friendly =
      err instanceof Error && /Tavily search/.test(err.message)
        ? err.message
        : 'Tavily search is temporarily unavailable.';
    return {
      sources: [],
      images: [],
      videos: [],
      news: [],
      latencyMs,
      error: friendly,
    };
  }
}
