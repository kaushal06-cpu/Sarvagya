import type { VideoResultItem } from '../src/lib/types';
import type { SarvagyaDB } from './db';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour cache to conserve YouTube quota

export function isYouTubeConfigured(): boolean {
  const k = process.env.YOUTUBE_API_KEY?.trim() || '';
  return k.length >= 20;
}

function formatIsoDuration(iso?: string): string {
  if (!iso) return '';
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return '';
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(min)}:${pad(sec)}` : `${min}:${pad(sec)}`;
}

function formatViewCount(raw?: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B views`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M views`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K views`;
  return `${n} views`;
}

export async function searchYouTubeVideos(
  query: string,
  db: SarvagyaDB,
  signal?: AbortSignal,
): Promise<{ videos: VideoResultItem[]; cached: boolean; error?: string }> {
  if (!isYouTubeConfigured()) {
    return {
      videos: [],
      cached: false,
      error:
        'YouTube video search is not configured yet. Add YOUTUBE_API_KEY in Settings → Secrets (or .env) to load live YouTube videos with durations and an in-app player.',
    };
  }

  const apiKey = process.env.YOUTUBE_API_KEY!.trim();
  const cacheKey = `yt|v1|${query.trim().toLowerCase()}`;
  const cachedRaw = db.getCached(cacheKey);
  if (cachedRaw) {
    try {
      const parsed = JSON.parse(cachedRaw) as VideoResultItem[];
      return { videos: parsed, cached: true };
    } catch {
      // ignore corrupted cache entry
    }
  }

  try {
    const searchUrl = new URL(`${YOUTUBE_API_BASE}/search`);
    searchUrl.searchParams.set('part', 'snippet');
    searchUrl.searchParams.set('type', 'video');
    searchUrl.searchParams.set('maxResults', '12');
    searchUrl.searchParams.set('safeSearch', 'moderate');
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('key', apiKey);

    const searchRes = await fetch(searchUrl.toString(), { signal });
    if (searchRes.status === 403 || searchRes.status === 429) {
      return {
        videos: [],
        cached: false,
        error: 'YouTube API quota exceeded or key restricted. Please check YOUTUBE_API_KEY and try again later.',
      };
    }
    if (!searchRes.ok) {
      return {
        videos: [],
        cached: false,
        error: `YouTube API returned HTTP ${searchRes.status}.`,
      };
    }

    const searchJson = (await searchRes.json()) as {
      items?: Array<{
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          description?: string;
          channelTitle?: string;
          publishedAt?: string;
          thumbnails?: {
            high?: { url?: string };
            medium?: { url?: string };
            default?: { url?: string };
          };
        };
      }>;
    };

    const items = (searchJson.items ?? []).filter((i) => i.id?.videoId);
    if (items.length === 0) {
      return { videos: [], cached: false };
    }

    const ids = items.map((i) => i.id!.videoId!).join(',');
    const detailsMap = new Map<string, { duration?: string; viewCount?: string }>();
    try {
      const detailUrl = new URL(`${YOUTUBE_API_BASE}/videos`);
      detailUrl.searchParams.set('part', 'contentDetails,statistics');
      detailUrl.searchParams.set('id', ids);
      detailUrl.searchParams.set('key', apiKey);
      const detailRes = await fetch(detailUrl.toString(), { signal });
      if (detailRes.ok) {
        const detailJson = (await detailRes.json()) as {
          items?: Array<{
            id?: string;
            contentDetails?: { duration?: string };
            statistics?: { viewCount?: string };
          }>;
        };
        for (const d of detailJson.items ?? []) {
          if (d.id) {
            detailsMap.set(d.id, {
              duration: formatIsoDuration(d.contentDetails?.duration),
              viewCount: formatViewCount(d.statistics?.viewCount),
            });
          }
        }
      }
    } catch {
      // Duration lookup is best-effort
    }

    const videos: VideoResultItem[] = items.map((item) => {
      const vid = item.id!.videoId!;
      const sn = item.snippet ?? {};
      const det = detailsMap.get(vid);
      const thumb =
        sn.thumbnails?.high?.url ||
        sn.thumbnails?.medium?.url ||
        sn.thumbnails?.default?.url ||
        `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

      return {
        id: `yt-${vid}`,
        videoId: vid,
        title: (sn.title || 'Untitled video').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'),
        url: `https://www.youtube.com/watch?v=${vid}`,
        domain: 'youtube.com',
        channelTitle: sn.channelTitle || 'YouTube',
        duration: det?.duration || undefined,
        viewCount: det?.viewCount || undefined,
        thumbnailUrl: thumb,
        snippet: (sn.description || '').trim(),
        publishedAt: sn.publishedAt,
      };
    });

    db.setCached(cacheKey, JSON.stringify(videos), YT_CACHE_TTL_MS);
    return { videos, cached: false };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { videos: [], cached: false };
    }
    return {
      videos: [],
      cached: false,
      error: err instanceof Error ? err.message : 'Unable to reach YouTube Data API.',
    };
  }
}
