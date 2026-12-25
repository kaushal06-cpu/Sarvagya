import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { SarvagyaDB } from './server/db';
import {
  chatAiModeWithGemini,
  getPublicGeminiModel,
  identifyImageWithGemini,
  isGeminiConfigured,
  rewriteQueryWithGemini,
  sanitizeGeminiModelName,
  streamAiOverview,
  synthesizeSpeechWithGemini,
  transcribeAudioWithGemini,
  translateTextWithGemini,
} from './server/gemini';
import { searchGdeltNews } from './server/gdelt';
import { fetchCurrency, fetchDictionary, fetchWeather, resolveCityGeo } from './server/instant';
import {
  fetchOsrmRoute,
  reverseGeocodeNominatim,
  searchNominatimPlaces,
} from './server/nominatim';
import { isSerperConfigured, searchSerper } from './server/serper';
import { getSetupStatuses, logStartupKeySummary, testSetupService } from './server/setup';
import { isTavilyConfigured, searchTavilyOne } from './server/tavily';
import { searchWikipediaFallback } from './server/wikipedia';
import { isYouTubeConfigured, searchYouTubeVideos } from './server/youtube';
import { computeInstantAnswer } from './src/lib/queryParser';
import {
  filterRelevantResults,
  isNonsenseQuery,
  stripInvalidCitations,
  validateCitations,
} from './src/lib/relevance';
import {
  extractPlaceQuery,
  isLiveTimeSensitiveQuery,
  mergeWithRRF,
  shouldQueryNewsForAll,
  shouldRewriteQuery,
} from './src/lib/rrf';
import { isSafeHttpUrl } from './src/lib/urlSafety';
import type {
  DateFilter,
  ImageResultItem,
  KnowledgePanelData,
  NewsResultItem,
  RankingConfig,
  SearchMetaPayload,
  SearchTab,
  SourceFetchStatus,
  SourceResult,
  VideoResultItem,
} from './src/lib/types';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const ENABLE_LOCAL_INDEX = process.env.SARVAGYA_ENABLE_LOCAL_INDEX === 'true';
const SESSION_COOKIE_NAME = 'sarvagya_session';
const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
const CACHE_TTL_MS = 10 * 60 * 1000;

const db = new SarvagyaDB();

interface CachedSearchRecord {
  meta: SearchMetaPayload;
  answer: string;
  followUps: string[];
  relatedSearches: string[];
  knowledgePanel: KnowledgePanelData | null;
  citationsValid: { validIndices: number[]; invalidIndices: number[]; citationCount: number };
  aiError?: string;
}

// Background crawler interval (optional extra source, runs only when admin starts it)
let crawlerTimer: ReturnType<typeof setInterval> | null = null;
function ensureCrawlerLoop(): void {
  if (crawlerTimer) return;
  crawlerTimer = setInterval(async () => {
    if (!db.crawlerRunning) return;
    try {
      await db.processFrontierStep(1);
    } catch (err) {
      console.error('Crawler tick error:', err instanceof Error ? err.message : err);
    }
  }, 2500);
}
ensureCrawlerLoop();

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const map: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }
  return map;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`,
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`,
    );
  }
}

function clearSessionCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
    );
  }
}

function getRequestSession(req: Request): { token: string; userId: string; role: 'user' | 'admin' } | null {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  const session = db.getSession(token);
  if (!session) return null;
  return { token, ...session };
}

function verifyCsrf(req: Request, res: Response, next: NextFunction): void {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  if (safeMethods.has(req.method)) return next();

  if (req.headers['x-requested-with'] === 'sarvagya') {
    return next();
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host.split(',')[0].trim()) {
        return next();
      }
    } catch {
      // reject below
    }
  }

  res.status(403).json({ error: 'Cross-site request blocked.' });
}

const rateBuckets = new Map<string, number[]>();
function createRateLimiter(bucketName: string, maxHits: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.ip) || 'local';
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const hits = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
    if (hits.length >= maxHits) {
      res.status(429).json({
        error: 'Too many requests. Please pause briefly and try again.',
      });
      return;
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    if (rateBuckets.size > 2000) {
      for (const [k, list] of rateBuckets.entries()) {
        const fresh = list.filter((t) => now - t < windowMs);
        if (fresh.length === 0) rateBuckets.delete(k);
        else rateBuckets.set(k, fresh);
      }
    }
    next();
  };
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = getRequestSession(req);
  if (!session || session.role !== 'admin') {
    res.status(401).json({ error: 'Administrator authentication required.' });
    return;
  }
  next();
}

function normalizeTab(raw: unknown): SearchTab {
  if (raw === 'images' || raw === 'videos' || raw === 'news' || raw === 'maps' || raw === 'ai') {
    return raw;
  }
  return 'all';
}

function normalizeDateFilter(raw: unknown): DateFilter {
  if (raw === 'day' || raw === 'week' || raw === 'month' || raw === 'year') return raw;
  return 'any';
}

function sseWrite(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function buildCacheKey(query: string, tab: SearchTab, dateFilter: DateFilter): string {
  return `v4|${tab}|${dateFilter}|${ENABLE_LOCAL_INDEX ? 'local' : 'web'}|${query.trim().toLowerCase()}`;
}

function dedupeImages(lists: ImageResultItem[][]): ImageResultItem[] {
  const seen = new Set<string>();
  const out: ImageResultItem[] = [];
  for (const list of lists) {
    for (const item of list) {
      const key = item.imageUrl.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function dedupeVideos(lists: VideoResultItem[][]): VideoResultItem[] {
  const seen = new Set<string>();
  const out: VideoResultItem[] = [];
  for (const list of lists) {
    for (const item of list) {
      const key = (item.videoId ? `yt:${item.videoId}` : item.url).trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function dedupeAndSortNews(lists: NewsResultItem[][]): NewsResultItem[] {
  const seen = new Set<string>();
  const out: NewsResultItem[] = [];
  for (const list of lists) {
    for (const item of list) {
      let key = item.url.trim().toLowerCase();
      try {
        const u = new URL(item.url);
        key = `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '').toLowerCase()}`;
      } catch {
        // use raw lowercase URL
      }
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  out.sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : NaN;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : NaN;
    const va = Number.isFinite(ta) ? ta : 0;
    const vb = Number.isFinite(tb) ? tb : 0;
    return vb - va;
  });
  return out;
}

function friendlyClientError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : '';
  if (/free tier is not available|Settings > Secrets/i.test(msg)) return msg;
  if (/timed out/i.test(msg)) return 'This request took too long to respond. Please try again.';
  if (/429|rate limit|quota/i.test(msg)) return 'The service is busy right now. Please try again shortly.';
  if (/not configured|missing/i.test(msg)) return 'This feature is not configured on the server yet.';
  return fallback;
}

async function createApp() {
  logStartupKeySummary();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  // Allow microphone and geolocation for same-origin and framed preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self)');
    next();
  });

  app.use('/api', verifyCsrf);

  const searchLimiter = createRateLimiter('search', 35, 60_000);
  const aiLimiter = createRateLimiter('ai', 20, 60_000);
  const authLimiter = createRateLimiter('auth', 15, 60_000);
  const writeLimiter = createRateLimiter('write', 25, 60_000);
  const mapLimiter = createRateLimiter('maps', 25, 60_000);
  const adminLimiter = createRateLimiter('admin', 40, 60_000);

  // --- Health & Setup Status (never exposes secret values or arbitrary model strings) ---
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      serperConfigured: isSerperConfigured(),
      tavilyConfigured: isTavilyConfigured(),
      youtubeConfigured: isYouTubeConfigured(),
      geminiConfigured: isGeminiConfigured(),
      localIndexEnabled: ENABLE_LOCAL_INDEX,
      adminEnvConfigured: db.isAdminEnvConfigured(),
      database: 'sqlite',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/setup/status', (_req, res) => {
    res.json({
      services: getSetupStatuses(),
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/setup/test', writeLimiter, async (req, res) => {
    const serviceId = typeof req.body?.serviceId === 'string' ? req.body.serviceId.trim() : '';
    const allowed = new Set([
      'gemini',
      'serper',
      'tavily',
      'youtube',
      'wikipedia',
      'gdelt',
      'open-meteo',
      'frankfurter',
      'nominatim',
    ]);
    if (!allowed.has(serviceId)) {
      res.status(400).json({ error: 'Unknown service id.' });
      return;
    }
    const result = await testSetupService(serviceId);
    res.json(result);
  });

  // Never expose other visitors' query logs as suggestions
  app.get('/api/suggest', (_req, res) => {
    res.json({ suggestions: [] });
  });

  // --- Fast Parallel Streaming Search + RRF(k=60) + BM25 Ranking (SSE) ---
  app.get('/api/search/stream', searchLimiter, async (req, res) => {
    const startTime = Date.now();
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 300) : '';
    const tab = normalizeTab(req.query.tab);
    const dateFilter = normalizeDateFilter(req.query.date);
    const retry = req.query.retry === '1';

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const abortController = new AbortController();
    req.on('close', () => {
      abortController.abort();
    });

    if (!rawQuery) {
      sseWrite(res, 'error', { message: 'Enter a search query to begin.' });
      res.end();
      return;
    }

    if (isNonsenseQuery(rawQuery)) {
      const meta: SearchMetaPayload = {
        query: rawQuery,
        tab,
        rewrittenQueries: [rawQuery],
        detectedStyle: 'unrecognized',
        totalResults: 0,
        latencyMs: Date.now() - startTime,
        resultsLatencyMs: Date.now() - startTime,
        cached: false,
        searchProvider: 'none',
        streamingSources: false,
        sourceStatuses: [],
        instantAnswer: null,
        sources: [],
        images: [],
        videos: [],
        news: [],
      };
      sseWrite(res, 'meta', meta);
      sseWrite(
        res,
        'delta',
        'That query does not look like recognizable text or a topic. Try phrasing a question or search term in any language.',
      );
      sseWrite(res, 'done', {
        followUps: [],
        relatedSearches: [],
        knowledgePanel: null,
        citationsValid: { validIndices: [], invalidIndices: [], citationCount: 0 },
        cached: false,
        aiLatencyMs: 0,
      });
      res.end();
      return;
    }

    const isLiveQuery = isLiveTimeSensitiveQuery(rawQuery);
    const cacheKey = buildCacheKey(rawQuery, tab, dateFilter);

    // Check cache (NEVER cache live/time/weather/currency/price/news queries)
    if (!retry && !isLiveQuery && tab !== 'videos' && tab !== 'news') {
      const cachedRaw = db.getCached(cacheKey);
      if (cachedRaw) {
        try {
          const cached = JSON.parse(cachedRaw) as CachedSearchRecord;
          const latency = Date.now() - startTime;
          const safeModel = sanitizeGeminiModelName(cached.meta.aiModelUsed);
          sseWrite(res, 'meta', {
            ...cached.meta,
            aiModelUsed: safeModel,
            cached: true,
            streamingSources: false,
            latencyMs: latency,
            resultsLatencyMs: latency,
            firstResultLatencyMs: latency,
          });
          if (cached.answer) sseWrite(res, 'delta', cached.answer);
          if (cached.aiError) sseWrite(res, 'ai_error', { message: cached.aiError });
          sseWrite(res, 'done', {
            followUps: cached.followUps,
            relatedSearches: cached.relatedSearches ?? [],
            knowledgePanel: cached.knowledgePanel ?? null,
            citationsValid: cached.citationsValid,
            cached: true,
            aiLatencyMs: 0,
            aiModelUsed: safeModel,
            answer: cached.answer,
          });
          db.logSearchMetric(cached.meta.totalResults, latency);
          res.end();
          return;
        } catch {
          // continue to fresh search
        }
      }
    }

    try {
      const instantAnswer = tab === 'all' ? computeInstantAnswer(rawQuery) : null;
      const placeQuery = tab === 'all' ? extractPlaceQuery(rawQuery) : null;
      const blockedDomains = db.getBlockedDomainSet();
      const queryGdeltForAll = shouldQueryNewsForAll(rawQuery) || isLiveQuery;

      const serperReady = isSerperConfigured();
      const tavilyReady = isTavilyConfigured();
      const youtubeReady = isYouTubeConfigured();

      const statusMap = new Map<SourceFetchStatus['id'], SourceFetchStatus>();
      const registerStatus = (
        id: SourceFetchStatus['id'],
        label: string,
        status: SourceFetchStatus['status'],
      ) => {
        statusMap.set(id, { id, label, status, count: 0, latencyMs: 0 });
      };

      if (tab === 'all') {
        registerStatus('serper', 'Serper', serperReady ? 'pending' : 'not_configured');
        registerStatus('tavily', 'Tavily', tavilyReady ? 'pending' : 'not_configured');
        registerStatus('wikipedia', 'Wikipedia', 'pending');
        registerStatus('youtube', 'YouTube', youtubeReady ? 'pending' : 'not_configured');
        registerStatus('gdelt', 'GDELT', queryGdeltForAll ? 'pending' : 'skipped');
        registerStatus('local', 'Local', ENABLE_LOCAL_INDEX ? 'pending' : 'skipped');
      } else if (tab === 'images') {
        registerStatus('serper', 'Serper', serperReady ? 'pending' : 'not_configured');
        registerStatus('tavily', 'Tavily', tavilyReady ? 'pending' : 'not_configured');
        registerStatus('wikipedia', 'Wikipedia', 'pending');
      } else if (tab === 'videos') {
        registerStatus('youtube', 'YouTube', youtubeReady ? 'pending' : 'not_configured');
        registerStatus('serper', 'Serper', serperReady ? 'pending' : 'not_configured');
      } else if (tab === 'news') {
        registerStatus('gdelt', 'GDELT', 'pending');
        registerStatus('serper', 'Serper', serperReady ? 'pending' : 'not_configured');
        registerStatus('tavily', 'Tavily', tavilyReady ? 'pending' : 'not_configured');
      }

      // Launch query rewrite in parallel ONLY when helpful — NEVER block search results on Gemini.
      let rewriteResult: {
        rewrittenQueries: string[];
        detectedStyle: string;
        fallbackNotice?: string;
      } = { rewrittenQueries: [rawQuery], detectedStyle: 'same as user' };
      const wantRewrite = shouldRewriteQuery(rawQuery) && isGeminiConfigured();
      const rewritePromise = wantRewrite
        ? rewriteQueryWithGemini(rawQuery)
            .then((r) => {
              rewriteResult = r;
              return r;
            })
            .catch(() => rewriteResult)
        : Promise.resolve(rewriteResult);

      const sourcesByOrigin = new Map<SourceFetchStatus['id'], SourceResult[]>();
      const imagesByOrigin = new Map<SourceFetchStatus['id'], ImageResultItem[]>();
      const videosByOrigin = new Map<SourceFetchStatus['id'], VideoResultItem[]>();
      const newsByOrigin = new Map<SourceFetchStatus['id'], NewsResultItem[]>();
      const contributedProviders = new Set<SourceFetchStatus['id']>();

      let firstResultLatencyMs: number | undefined;
      let pendingCount = Array.from(statusMap.values()).filter((s) => s.status === 'pending').length;

      const buildMetaPayload = (streamingSources: boolean): SearchMetaPayload => {
        const candidates = Array.from(new Set([rawQuery, ...rewriteResult.rewrittenQueries]));
        const rawSourceLists = Array.from(sourcesByOrigin.values()).filter((l) => l.length > 0);
        const listsForRrf: SourceResult[][] =
          tab === 'all'
            ? rawSourceLists.map((list) => {
                const filtered = filterRelevantResults(list, candidates);
                return filtered.length > 0 ? filtered : list;
              })
            : rawSourceLists;

        const mergedSources =
          tab === 'all' || tab === 'news'
            ? mergeWithRRF(listsForRrf, rawQuery, {
                k: 60,
                tab,
                isLiveQuery,
                maxPerDomain: 3,
                maxResults: 30,
              })
            : [];
        const mergedImages = tab === 'images' || tab === 'all' ? dedupeImages(Array.from(imagesByOrigin.values())) : [];
        const mergedVideos = tab === 'videos' ? dedupeVideos(Array.from(videosByOrigin.values())) : [];
        const mergedNews = tab === 'news' ? dedupeAndSortNews(Array.from(newsByOrigin.values())) : [];

        const totalResults =
          tab === 'images'
            ? mergedImages.length
            : tab === 'videos'
              ? mergedVideos.length
              : tab === 'news'
                ? mergedNews.length
                : mergedSources.length;

        const elapsed = Date.now() - startTime;
        if (firstResultLatencyMs === undefined && totalResults > 0) {
          firstResultLatencyMs = elapsed;
        }

        const statuses = Array.from(statusMap.values());
        const anyTimedOut = statuses.some((s) => s.status === 'timeout');
        const anyOk = statuses.some((s) => s.status === 'ok');
        const allSourcesTimedOut = !streamingSources && totalResults === 0 && anyTimedOut && !anyOk;

        let searchProvider: SearchMetaPayload['searchProvider'] = 'none';
        if (contributedProviders.size > 1) {
          searchProvider = 'multi';
        } else if (contributedProviders.size === 1) {
          const only = Array.from(contributedProviders)[0];
          searchProvider = only === 'local' ? 'local-only' : only;
        }

        let searchError: string | undefined;
        let videoError: string | undefined;
        if (!streamingSources && totalResults === 0) {
          const allUnconfigured = statuses.every(
            (s) => s.status === 'not_configured' || s.status === 'skipped',
          );
          if (allSourcesTimedOut) {
            const msg = 'Search sources timed out after 3s. Please retry.';
            if (tab === 'videos') videoError = msg;
            else searchError = msg;
          } else if (allUnconfigured) {
            const msg = 'No search providers are configured for this tab yet. Visit Setup status to add keys.';
            if (tab === 'videos') videoError = msg;
            else searchError = msg;
          } else if (!anyOk && statuses.some((s) => s.status === 'error')) {
            const msg = 'Search sources are temporarily unavailable. Please try again in a moment.';
            if (tab === 'videos') videoError = msg;
            else searchError = msg;
          }
        }

        return {
          query: rawQuery,
          tab,
          rewrittenQueries: rewriteResult.rewrittenQueries,
          detectedStyle: rewriteResult.detectedStyle,
          totalResults,
          latencyMs: elapsed,
          resultsLatencyMs: elapsed,
          firstResultLatencyMs,
          cached: false,
          isLiveQuery,
          isPlaceQuery: Boolean(placeQuery),
          placeQuery: placeQuery || undefined,
          searchProvider,
          streamingSources,
          allSourcesTimedOut,
          sourceStatuses: statuses,
          searchError,
          videoError,
          aiFallbackNotice: rewriteResult.fallbackNotice,
          instantAnswer,
          sources: mergedSources,
          images: mergedImages,
          videos: mergedVideos,
          news: mergedNews,
        };
      };

      const recordAndEmit = (
        id: SourceFetchStatus['id'],
        outcome: {
          count: number;
          latencyMs: number;
          timedOut?: boolean;
          error?: string;
          sources?: SourceResult[];
          images?: ImageResultItem[];
          videos?: VideoResultItem[];
          news?: NewsResultItem[];
        },
      ) => {
        pendingCount = Math.max(0, pendingCount - 1);
        const cur = statusMap.get(id);
        if (cur) {
          cur.count = outcome.count;
          cur.latencyMs = outcome.latencyMs;
          if (outcome.timedOut) {
            cur.status = 'timeout';
            cur.error = 'Timed out (3s)';
          } else if (outcome.error && outcome.count === 0) {
            cur.status = 'error';
            cur.error = outcome.error;
          } else {
            cur.status = 'ok';
          }
        }
        if (outcome.sources && outcome.sources.length > 0) sourcesByOrigin.set(id, outcome.sources);
        if (outcome.images && outcome.images.length > 0) imagesByOrigin.set(id, outcome.images);
        if (outcome.videos && outcome.videos.length > 0) videosByOrigin.set(id, outcome.videos);
        if (outcome.news && outcome.news.length > 0) newsByOrigin.set(id, outcome.news);
        if (outcome.count > 0) contributedProviders.add(id);

        if (!abortController.signal.aborted && pendingCount > 0) {
          sseWrite(res, 'meta', buildMetaPayload(true));
        }
      };

      const tasks: Array<Promise<void>> = [];

      if (tab === 'all' || tab === 'images' || tab === 'videos' || tab === 'news') {
        if (serperReady) {
          tasks.push(
            searchSerper(rawQuery, tab, dateFilter, blockedDomains, abortController.signal)
              .then((bundle) => {
                const count =
                  tab === 'images'
                    ? bundle.images.length
                    : tab === 'videos'
                      ? bundle.videos.length
                      : tab === 'news'
                        ? bundle.news.length
                        : bundle.sources.length;
                recordAndEmit('serper', {
                  count,
                  latencyMs: bundle.latencyMs,
                  timedOut: bundle.timedOut,
                  error: bundle.error,
                  sources: bundle.sources,
                  images: bundle.images,
                  videos: bundle.videos,
                  news: bundle.news,
                });
              })
              .catch(() => {
                recordAndEmit('serper', {
                  count: 0,
                  latencyMs: Date.now() - startTime,
                  error: 'Serper search is temporarily unavailable.',
                });
              }),
          );
        }
      }

      if (tab === 'all' || tab === 'images' || tab === 'news') {
        if (tavilyReady) {
          tasks.push(
            searchTavilyOne(rawQuery, tab, dateFilter, blockedDomains, abortController.signal)
              .then((bundle) => {
                const count =
                  tab === 'images'
                    ? bundle.images.length
                    : tab === 'news'
                      ? bundle.news.length
                      : bundle.sources.length;
                recordAndEmit('tavily', {
                  count,
                  latencyMs: bundle.latencyMs,
                  timedOut: bundle.timedOut,
                  error: bundle.error,
                  sources: bundle.sources,
                  images: bundle.images,
                  news: bundle.news,
                });
              })
              .catch(() => {
                recordAndEmit('tavily', {
                  count: 0,
                  latencyMs: Date.now() - startTime,
                  error: 'Tavily search is temporarily unavailable.',
                });
              }),
          );
        }
      }

      if (tab === 'all' || tab === 'images') {
        tasks.push(
          searchWikipediaFallback([rawQuery], tab, blockedDomains, abortController.signal)
            .then((bundle) => {
              const count = tab === 'images' ? bundle.images.length : bundle.sources.length;
              recordAndEmit('wikipedia', {
                count,
                latencyMs: bundle.latencyMs,
                timedOut: bundle.timedOut,
                error: bundle.error,
                sources: bundle.sources,
                images: bundle.images,
              });
            })
            .catch(() => {
              recordAndEmit('wikipedia', {
                count: 0,
                latencyMs: Date.now() - startTime,
                error: 'Wikipedia is temporarily unavailable.',
              });
            }),
        );
      }

      if ((tab === 'all' || tab === 'videos') && youtubeReady) {
        tasks.push(
          searchYouTubeVideos(rawQuery, db, abortController.signal, {
            maxResults: tab === 'videos' ? 16 : 6,
          })
            .then((yt) => {
              const count = tab === 'videos' ? yt.videos.length : yt.sources.length;
              recordAndEmit('youtube', {
                count,
                latencyMs: yt.latencyMs,
                timedOut: yt.timedOut,
                error: yt.error,
                sources: tab === 'all' ? yt.sources : undefined,
                videos: tab === 'videos' ? yt.videos : undefined,
              });
            })
            .catch(() => {
              recordAndEmit('youtube', {
                count: 0,
                latencyMs: Date.now() - startTime,
                error: 'YouTube search is temporarily unavailable.',
              });
            }),
        );
      }

      if (tab === 'news' || (tab === 'all' && queryGdeltForAll)) {
        tasks.push(
          searchGdeltNews(rawQuery, dateFilter, blockedDomains, abortController.signal)
            .then((bundle) => {
              const count = tab === 'news' ? bundle.news.length : bundle.sources.length;
              recordAndEmit('gdelt', {
                count,
                latencyMs: bundle.latencyMs,
                timedOut: bundle.timedOut,
                error: bundle.error,
                sources: bundle.sources,
                news: tab === 'news' ? bundle.news : undefined,
              });
            })
            .catch(() => {
              recordAndEmit('gdelt', {
                count: 0,
                latencyMs: Date.now() - startTime,
                error: 'GDELT news is temporarily unavailable.',
              });
            }),
        );
      }

      if (tab === 'all' && ENABLE_LOCAL_INDEX) {
        tasks.push(
          Promise.resolve().then(() => {
            const t0 = Date.now();
            const local = db.searchLocalIndex(rawQuery, 6);
            recordAndEmit('local', {
              count: local.length,
              latencyMs: Date.now() - t0,
              sources: local,
            });
          }),
        );
      }

      await Promise.allSettled(tasks);

      // Build final settled meta without blocking on Gemini
      const finalInitialMeta = buildMetaPayload(false);
      if (!abortController.signal.aborted) {
        sseWrite(res, 'meta', finalInitialMeta);
      }
      db.logSearchMetric(finalInitialMeta.totalResults, finalInitialMeta.resultsLatencyMs);

      if (abortController.signal.aborted) {
        res.end();
        return;
      }

      // Let in-flight rewrite settle only after results are already on screen (bounded wait <= 1s)
      if (wantRewrite) {
        await Promise.race([
          rewritePromise,
          new Promise<void>((resolve) => setTimeout(resolve, 1000)),
        ]);
      }

      // Stream AI Overview strictly on All tab, grounded in final [1..N] source list
      let finalAnswer = '';
      let followUps: string[] = [];
      let relatedSearches: string[] = [];
      let knowledgePanel: KnowledgePanelData | null = null;
      let aiError: string | undefined;
      let aiLatencyMs = 0;
      let aiModelUsed: string | undefined;
      let aiFallbackNotice: string | undefined = rewriteResult.fallbackNotice;

      if (tab === 'all') {
        if (!isGeminiConfigured()) {
          aiError = 'AI Overview is unavailable until GEMINI_API_KEY is configured on the server.';
          sseWrite(res, 'ai_error', { message: aiError });
        } else if (finalInitialMeta.sources.length === 0) {
          aiError = finalInitialMeta.allSourcesTimedOut
            ? 'AI Overview paused because search sources timed out. Retry to generate a cited overview.'
            : 'AI Overview needs retrieved sources to stay grounded. Try rephrasing or check Setup status.';
          sseWrite(res, 'ai_error', { message: aiError });
        } else {
          const aiStart = Date.now();
          try {
            const result = await streamAiOverview({
              query: rawQuery,
              detectedStyle: rewriteResult.detectedStyle,
              sources: finalInitialMeta.sources,
              signal: abortController.signal,
              onDelta: (chunk) => {
                if (!abortController.signal.aborted) {
                  sseWrite(res, 'delta', chunk);
                }
              },
            });
            aiLatencyMs = Date.now() - aiStart;
            finalAnswer = stripInvalidCitations(result.fullText, finalInitialMeta.sources.length);
            followUps = result.followUps;
            relatedSearches = result.relatedSearches;
            knowledgePanel = result.knowledgePanel;
            aiModelUsed = sanitizeGeminiModelName(result.modelUsed);
            if (result.fallbackNotice) aiFallbackNotice = result.fallbackNotice;
          } catch (err) {
            aiLatencyMs = Date.now() - aiStart;
            const msg = err instanceof Error ? err.message : '';
            if (/free tier is not available|Settings > Secrets/i.test(msg)) {
              aiError = msg;
            } else if (/429|quota|rate/i.test(msg)) {
              aiError = 'AI Overview hit a rate limit. Your retrieved results are shown below — try again shortly.';
            } else {
              aiError = 'AI Overview could not complete right now. Your retrieved results are shown below.';
            }
            sseWrite(res, 'ai_error', { message: aiError });
          }
        }
      }

      const citationsValid = validateCitations(finalAnswer, finalInitialMeta.sources);
      const finalMeta: SearchMetaPayload = {
        ...finalInitialMeta,
        rewrittenQueries: rewriteResult.rewrittenQueries,
        detectedStyle: rewriteResult.detectedStyle,
        aiLatencyMs,
        ...(aiModelUsed ? { aiModelUsed } : {}),
        aiFallbackNotice,
        knowledgePanel,
        relatedSearches,
        peopleAlsoAsk: followUps,
      };

      // Cache only non-live successful results (never cache timeouts, news, videos, or errors)
      if (
        !isLiveQuery &&
        tab !== 'news' &&
        tab !== 'videos' &&
        finalInitialMeta.searchProvider !== 'none' &&
        !finalInitialMeta.allSourcesTimedOut &&
        finalInitialMeta.totalResults > 0 &&
        !aiError &&
        (tab !== 'all' || finalAnswer.length > 0)
      ) {
        const record: CachedSearchRecord = {
          meta: finalMeta,
          answer: finalAnswer,
          followUps,
          relatedSearches,
          knowledgePanel,
          citationsValid,
        };
        db.setCached(cacheKey, JSON.stringify(record), CACHE_TTL_MS);
      }

      if (!abortController.signal.aborted) {
        sseWrite(res, 'done', {
          followUps,
          relatedSearches,
          knowledgePanel,
          rewrittenQueries: rewriteResult.rewrittenQueries,
          detectedStyle: rewriteResult.detectedStyle,
          citationsValid,
          cached: false,
          aiLatencyMs,
          ...(aiModelUsed ? { aiModelUsed } : {}),
          aiFallbackNotice,
          answer: finalAnswer,
        });
      }
      res.end();
    } catch {
      if (!abortController.signal.aborted) {
        sseWrite(res, 'error', {
          message: 'Search encountered a temporary issue. Please try again.',
        });
      }
      res.end();
    }
  });

  // --- MediaRecorder Audio Transcription (Gemini v1beta gemini-3.5-transcribe) ---
  app.post('/api/transcribe', aiLimiter, async (req, res) => {
    try {
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
      if (!audioBase64 || audioBase64.length > 9_000_000) {
        res.status(400).json({ error: 'Invalid or oversized audio recording (max ~6 MB).' });
        return;
      }
      const text = await transcribeAudioWithGemini(audioBase64, mimeType);
      res.json({ text });
    } catch (err) {
      res.status(500).json({
        error: friendlyClientError(err, 'Could not transcribe audio right now.'),
      });
    }
  });

  // --- Optional Read Aloud TTS (Gemini v1beta gemini-3.8-flash-lite-tts) ---
  app.post('/api/tts', aiLimiter, async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text) {
        res.status(400).json({ error: 'Text is required.' });
        return;
      }
      const audioBase64 = await synthesizeSpeechWithGemini(text);
      if (!audioBase64) {
        res.status(503).json({ error: 'Voice synthesis unavailable.' });
        return;
      }
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (err) {
      res.status(500).json({ error: friendlyClientError(err, 'Voice synthesis is temporarily unavailable.') });
    }
  });

  // --- Search by Image (Gemini multimodal) ---
  app.post('/api/vision/search', aiLimiter, async (req, res) => {
    try {
      const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'image/jpeg';
      const hint = typeof req.body?.hint === 'string' ? req.body.hint.trim() : '';
      if (!imageBase64 || imageBase64.length > 9_000_000) {
        res.status(400).json({ error: 'Please upload an image under 6 MB.' });
        return;
      }
      const result = await identifyImageWithGemini(imageBase64, mimeType, hint);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: friendlyClientError(err, 'Could not analyze image right now.'),
      });
    }
  });

  // --- AI Mode Conversational Follow-up Chat ---
  app.post('/api/ai/chat', aiLimiter, async (req, res) => {
    try {
      const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 1200) : '';
      const previousInteractionId =
        typeof req.body?.previousInteractionId === 'string' ? req.body.previousInteractionId.trim() : undefined;
      if (!message) {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      // Ground fresh first turn or follow-up with live parallel search when available
      let sources: SourceResult[] = [];
      if (isSerperConfigured() || isTavilyConfigured()) {
        const [sRes, tRes] = await Promise.all([
          isSerperConfigured()
            ? searchSerper(message, 'all', 'any', db.getBlockedDomainSet())
            : Promise.resolve({ sources: [] }),
          isTavilyConfigured()
            ? searchTavilyOne(message, 'all', 'any', db.getBlockedDomainSet())
            : Promise.resolve({ sources: [] }),
        ]);
        sources = mergeWithRRF([sRes.sources, tRes.sources], message, {
          k: 60,
          maxPerDomain: 2,
          maxResults: 6,
        });
      }

      const out = await chatAiModeWithGemini({
        message,
        previousInteractionId,
        sources,
      });

      res.json({
        reply: out.reply,
        interactionId: out.interactionId,
        sources,
      });
    } catch (err) {
      res.status(500).json({
        error: friendlyClientError(err, 'AI Mode is temporarily unavailable.'),
      });
    }
  });

  // --- OpenStreetMap Nominatim & OSRM Maps Proxy (submit-only, max 1 req/sec) ---
  app.get('/api/maps/search', mapLimiter, async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const near = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : undefined;
    const out = await searchNominatimPlaces(q, db, near);
    res.json(out);
  });

  app.get('/api/maps/reverse', mapLimiter, async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: 'Valid lat and lon coordinates required.' });
      return;
    }
    const out = await reverseGeocodeNominatim(lat, lon, db);
    res.json(out);
  });

  app.get('/api/maps/directions', mapLimiter, async (req, res) => {
    const fromLat = Number(req.query.fromLat);
    const fromLon = Number(req.query.fromLon);
    const toLat = Number(req.query.toLat);
    const toLon = Number(req.query.toLon);
    if (![fromLat, fromLon, toLat, toLon].every(Number.isFinite)) {
      res.status(400).json({ error: 'Valid origin and destination coordinates required.' });
      return;
    }
    const out = await fetchOsrmRoute({ lat: fromLat, lon: fromLon }, { lat: toLat, lon: toLon });
    res.json(out);
  });

  // --- Live Instant Answers (never cached as stale search results) ---
  app.get('/api/instant/timezone', searchLimiter, async (req, res) => {
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    if (!city) {
      res.status(400).json({ error: 'City is required.' });
      return;
    }
    try {
      const geo = await resolveCityGeo(city);
      if (!geo) {
        res.status(404).json({ error: `Could not resolve timezone for "${city}".` });
        return;
      }
      res.json(geo);
    } catch {
      res.status(502).json({ error: 'Timezone lookup failed.' });
    }
  });

  app.get('/api/instant/weather', searchLimiter, async (req, res) => {
    try {
      const city = typeof req.query.city === 'string' ? req.query.city.trim() : undefined;
      const lat = Number(req.query.lat);
      const lon = Number(req.query.lon);
      const coords = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : undefined;
      const data = await fetchWeather(city, coords);
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: friendlyClientError(err, 'Weather lookup failed for that location.') });
    }
  });

  app.get('/api/instant/currency', searchLimiter, async (req, res) => {
    try {
      const amount = Number(req.query.amount) || 1;
      const from = typeof req.query.from === 'string' ? req.query.from : 'USD';
      const to = typeof req.query.to === 'string' ? req.query.to : 'INR';
      const data = await fetchCurrency(amount, from, to);
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: friendlyClientError(err, 'Currency conversion is temporarily unavailable.') });
    }
  });

  app.get('/api/instant/dictionary', searchLimiter, async (req, res) => {
    try {
      const word = typeof req.query.word === 'string' ? req.query.word : '';
      const data = await fetchDictionary(word);
      res.json(data);
    } catch (err) {
      res.status(404).json({ error: friendlyClientError(err, 'Could not find a definition for that word.') });
    }
  });

  app.post('/api/instant/translate', aiLimiter, async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const targetLang = typeof req.body?.targetLang === 'string' ? req.body.targetLang.trim() : 'English';
      if (!text) {
        res.status(400).json({ error: 'Text to translate is required.' });
        return;
      }
      const data = await translateTextWithGemini(text, targetLang);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: friendlyClientError(err, 'Translation is temporarily unavailable.') });
    }
  });

  // --- AI Overview Feedback ---
  app.post('/api/feedback', writeLimiter, (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 300) : '';
    const vote = req.body?.vote;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';
    if (!query || (vote !== 'up' && vote !== 'down')) {
      res.status(400).json({ error: 'Invalid feedback payload.' });
      return;
    }
    db.recordFeedback(query, vote, note);
    res.json({ ok: true });
  });

  // --- Takedown Request ---
  app.post('/api/takedown', writeLimiter, (req, res) => {
    const targetUrl = typeof req.body?.targetUrl === 'string' ? req.body.targetUrl.trim() : '';
    const requesterEmail = typeof req.body?.requesterEmail === 'string' ? req.body.requesterEmail.trim() : '';
    const reason = req.body?.reason;
    const details = typeof req.body?.details === 'string' ? req.body.details.trim() : '';
    const validReasons = new Set(['copyright', 'privacy', 'malware', 'defamation', 'other']);
    if (!isSafeHttpUrl(targetUrl)) {
      res.status(400).json({ error: 'Please provide a valid http or https URL.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail)) {
      res.status(400).json({ error: 'Please provide a valid contact email.' });
      return;
    }
    if (!validReasons.has(reason)) {
      res.status(400).json({ error: 'Invalid takedown reason.' });
      return;
    }
    if (details.length < 10 || details.length > 2000) {
      res.status(400).json({ error: 'Please provide between 10 and 2000 characters of detail.' });
      return;
    }
    res.status(201).json({ request: db.createTakedown({ targetUrl, requesterEmail, reason, details }) });
  });

  // --- Optional User Accounts (persistent SQLite sessions + HttpOnly cookie) ---
  app.post('/api/auth/register', authLimiter, (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (name.length < 2 || name.length > 60) {
      res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    const outcome = db.registerUser(email, name, password);
    if ('error' in outcome) {
      res.status(409).json({ error: outcome.error });
      return;
    }
    setSessionCookie(req, res, db.createSession(outcome.id, outcome.role, SESSION_TTL_MS));
    res.status(201).json({ user: outcome });
  });

  app.post('/api/auth/login', authLimiter, (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const user = db.authenticateUser(email, password);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    setSessionCookie(req, res, db.createSession(user.id, user.role, SESSION_TTL_MS));
    res.json({ user });
  });

  app.post('/api/auth/logout', (req, res) => {
    db.deleteSession(parseCookies(req)[SESSION_COOKIE_NAME]);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const session = getRequestSession(req);
    res.json({ user: session ? db.getUserById(session.userId) : null });
  });

  // --- Admin Auth (ENV passcode ONLY) ---
  app.get('/api/admin/status', (_req, res) => {
    res.json({ envConfigured: db.isAdminEnvConfigured() });
  });

  app.post('/api/admin/login', authLimiter, (req, res) => {
    if (!db.isAdminEnvConfigured()) {
      res.status(503).json({
        error: 'Admin access is disabled until SARVAGYA_ADMIN_PASSCODE is set in your server environment (.env).',
      });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!db.verifyAdminPasscode(passcode)) {
      res.status(401).json({ error: 'Invalid administrator passcode.' });
      return;
    }
    setSessionCookie(req, res, db.createSession('admin-operator', 'admin', 12 * 3600 * 1000));
    res.json({ ok: true });
  });

  app.post('/api/admin/logout', (req, res) => {
    db.deleteSession(parseCookies(req)[SESSION_COOKIE_NAME]);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', adminLimiter, requireAdmin, (_req, res) => {
    res.json({
      overview: db.getOverview({
        localIndexEnabled: ENABLE_LOCAL_INDEX,
        serperConfigured: isSerperConfigured(),
        tavilyConfigured: isTavilyConfigured(),
        youtubeConfigured: isYouTubeConfigured(),
        geminiConfigured: isGeminiConfigured(),
        geminiModel: getPublicGeminiModel(),
      }),
      domains: db.getDomains(),
      frontier: db.getFrontier(40),
      crawlErrors: db.getCrawlErrors(40),
      takedowns: db.getTakedowns(50),
      rankingConfig: db.getRankingConfig(),
    });
  });

  app.post('/api/admin/cache/clear', adminLimiter, requireAdmin, (_req, res) => {
    db.clearCache();
    res.json({ ok: true });
  });

  app.post('/api/admin/crawl/start', adminLimiter, requireAdmin, (_req, res) => {
    db.crawlerRunning = true;
    res.json({ running: true });
  });

  app.post('/api/admin/crawl/pause', adminLimiter, requireAdmin, (_req, res) => {
    db.crawlerRunning = false;
    res.json({ running: false });
  });

  app.post('/api/admin/crawl/step', adminLimiter, requireAdmin, async (_req, res) => {
    res.json(await db.processFrontierStep(2));
  });

  app.post('/api/admin/urls', adminLimiter, requireAdmin, (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const priority = Math.min(100, Math.max(1, Number(req.body?.priority) || 85));
    const result = db.enqueueUrl(url, priority, 0);
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ item: result });
  });

  app.post('/api/admin/domains/block', adminLimiter, requireAdmin, (req, res) => {
    const domain = typeof req.body?.domain === 'string' ? req.body.domain.trim() : '';
    const blocked = Boolean(req.body?.blocked);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
    if (!domain) {
      res.status(400).json({ error: 'Domain is required.' });
      return;
    }
    res.json({ rule: db.setDomainBlock(domain, blocked, reason) });
  });

  app.put('/api/admin/ranking', adminLimiter, requireAdmin, (req, res) => {
    const input = req.body as Partial<RankingConfig>;
    const current = db.getRankingConfig();
    const clamp = (v: unknown, min: number, max: number, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

    const updated: RankingConfig = {
      titleBoost: clamp(input.titleBoost, 0, 10, current.titleBoost),
      headingsBoost: clamp(input.headingsBoost, 0, 10, current.headingsBoost),
      urlBoost: clamp(input.urlBoost, 0, 10, current.urlBoost),
      anchorBoost: clamp(input.anchorBoost, 0, 10, current.anchorBoost),
      bodyBoost: clamp(input.bodyBoost, 0, 10, current.bodyBoost),
      pagerankWeight: clamp(input.pagerankWeight, 0, 10, current.pagerankWeight),
      freshnessWeight: clamp(input.freshnessWeight, 0, 10, current.freshnessWeight),
      freshnessHalfLifeDays: clamp(input.freshnessHalfLifeDays, 7, 1000, current.freshnessHalfLifeDays),
      spamPenaltyWeight: clamp(input.spamPenaltyWeight, 0, 10, current.spamPenaltyWeight),
      maxPerDomain: Math.round(clamp(input.maxPerDomain, 1, 10, current.maxPerDomain)),
      bm25K1: clamp(input.bm25K1, 0.2, 3, current.bm25K1),
      bm25B: clamp(input.bm25B, 0, 1, current.bm25B),
    };
    res.json({ rankingConfig: db.setRankingConfig(updated) });
  });

  app.patch('/api/admin/takedowns/:id', adminLimiter, requireAdmin, (req, res) => {
    const status = req.body?.status;
    if (status !== 'pending' && status !== 'approved' && status !== 'rejected') {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    const updated = db.updateTakedownStatus(req.params.id, status);
    if (!updated) {
      res.status(404).json({ error: 'Takedown request not found.' });
      return;
    }
    res.json({ request: updated });
  });

  // --- Static / Vite dev middleware ---
  if (!isProduction) {
    const enableHmr = process.env.ENABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr,
        ws: enableHmr ? undefined : false,
      },
      appType: 'spa',
    });

    if (!enableHmr) {
      // Vite 8.3.0 still injects /@vite/client with a ws://localhost:24678 connection
      // in middlewareMode even when hmr/ws are false. Serving this shim preserves CSS
      // injection and module exports while completely avoiding dead WebSocket errors.
      const noHmrClient = `
const sheetsMap = new Map();
let lastInsertedStyle;
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export function createHotContext() {
  const noop = () => {};
  return { data: {}, accept: noop, acceptExports: noop, dispose: noop, prune: noop, invalidate: noop, decline: noop, on: noop, off: noop, send: noop };
}
export class ErrorOverlay extends HTMLElement {}
`.trimStart();
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(noHmrClient);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) res.sendFile(indexFile);
      else res.status(503).send('Build output not found. Run npm run build.');
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sarvagya server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start Sarvagya server:', err);
  process.exit(1);
});
