import { extractDomain, isSafeHttpUrl } from '../src/lib/urlSafety';
import type {
  DateFilter,
  ImageResultItem,
  NewsResultItem,
  SearchTab,
  SourceResult,
  VideoResultItem,
} from '../src/lib/types';

export interface TavilySearchBundle {
  sources: SourceResult[];
  images: ImageResultItem[];
  videos: VideoResultItem[];
  news: NewsResultItem[];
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

export async function runSingleTavilyRequest(params: {
  query: string;
  topic: 'general' | 'news';
  includeImages: boolean;
  maxResults: number;
  timeRange?: string;
  signal?: AbortSignal;
}): Promise<TavilyApiResponse> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('TAVILY_API_KEY is not configured');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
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
      throw new Error('Live search quota reached (429). Please retry in a moment.');
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error('Live search authentication failed. Verify TAVILY_API_KEY.');
    }
    if (!response.ok) {
      throw new Error(`Live search returned HTTP ${response.status}.`);
    }
    return (await response.json()) as TavilyApiResponse;
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', onParentAbort);
  }
}

export function normalizeTavilyPayload(
  payload: TavilyApiResponse,
  tab: SearchTab,
  blockedDomains: Set<string>,
): TavilySearchBundle {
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
      id: `web-${sources.length + 1}`,
      title,
      url,
      domain,
      snippet,
      publishedAt: r.published_date,
      faviconUrl: r.favicon && isSafeHttpUrl(r.favicon) ? r.favicon : undefined,
      sourceOrigin: 'web',
      score: r.score,
    });

    if (tab === 'news') {
      news.push({
        id: `news-${news.length + 1}`,
        title,
        url,
        domain,
        snippet,
        publishedAt: r.published_date,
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

    // Best-effort match to a retrieved source page from the same host for "Open source page"
    const matchingPage = sources.find((s) => s.domain === domain);
    images.push({
      id: `img-${images.length + 1}`,
      title: desc || matchingPage?.title || domain,
      imageUrl: imgUrl,
      sourceUrl: matchingPage?.url || imgUrl,
      domain: matchingPage?.domain || domain,
      description: desc || undefined,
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
): Promise<TavilySearchBundle> {
  if (!isTavilyConfigured()) {
    return {
      sources: [],
      images: [],
      videos: [],
      news: [],
      error:
        'Live web search is not configured yet. Add TAVILY_API_KEY in Settings → Secrets (or .env) to fetch live web, image, and news results.',
    };
  }

  try {
    const payload = await runSingleTavilyRequest({
      query,
      topic: tab === 'news' ? 'news' : 'general',
      includeImages: tab === 'images' || tab === 'all',
      maxResults: tab === 'images' ? 10 : 10,
      timeRange: mapTimeRange(dateFilter),
      signal,
    });
    return normalizeTavilyPayload(payload, tab, blockedDomains);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { sources: [], images: [], videos: [], news: [] };
    }
    return {
      sources: [],
      images: [],
      videos: [],
      news: [],
      error: err instanceof Error ? err.message : 'Live search failed.',
    };
  }
}
