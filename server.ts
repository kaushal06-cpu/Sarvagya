import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { SarvagyaDB } from './server/db';
import {
  getGeminiModel,
  isGeminiConfigured,
  rewriteQueryWithGemini,
  streamAiOverview,
} from './server/gemini';
import { isTavilyConfigured, searchTavilyMulti } from './server/tavily';
import { computeInstantAnswer } from './src/lib/queryParser';
import {
  deduplicateAndCapSources,
  extractSignificantTerms,
  isNonsenseQuery,
  isResultRelevant,
  stripInvalidCitations,
  validateCitations,
} from './src/lib/relevance';
import { isSafeHttpUrl } from './src/lib/urlSafety';
import type { DateFilter, RankingConfig, SearchMetaPayload, SearchTab, SourceResult } from './src/lib/types';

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
  citationsValid: { validIndices: number[]; invalidIndices: number[]; citationCount: number };
  aiError?: string;
}

// --- Background crawler interval (optional extra source, runs only when admin starts it) ---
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

// --- Cookie helpers ---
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

// --- CSRF protection for state-changing requests ---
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
      // fall through to reject
    }
  }

  res.status(403).json({ error: 'Cross-site request blocked.' });
}

// --- Sliding-window rate limiter ---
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
    // Occasional cleanup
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
  if (raw === 'images' || raw === 'videos' || raw === 'news') return raw;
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
  return `v2|${tab}|${dateFilter}|${ENABLE_LOCAL_INDEX ? 'local' : 'web'}|${query.trim().toLowerCase()}`;
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Baseline security headers (avoid X-Frame-Options so AI Studio preview iframe works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
    next();
  });

  // Apply CSRF check to state-changing /api routes
  app.use('/api', verifyCsrf);

  const searchLimiter = createRateLimiter('search', 30, 60_000);
  const authLimiter = createRateLimiter('auth', 15, 60_000);
  const writeLimiter = createRateLimiter('write', 20, 60_000);
  const adminLimiter = createRateLimiter('admin', 40, 60_000);

  // --- Health ---
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      tavilyConfigured: isTavilyConfigured(),
      geminiConfigured: isGeminiConfigured(),
      geminiModel: getGeminiModel(),
      localIndexEnabled: ENABLE_LOCAL_INDEX,
      adminEnvConfigured: db.isAdminEnvConfigured(),
      database: 'sqlite',
      timestamp: new Date().toISOString(),
    });
  });

  // Never expose other users' query logs as suggestions
  app.get('/api/suggest', (_req, res) => {
    res.json({ suggestions: [] });
  });

  // --- Streaming Live Search + AI Overview (SSE) ---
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

    // Nonsense / keyboard-mash guard: skip upstream API calls and answer plainly
    if (isNonsenseQuery(rawQuery)) {
      const meta: SearchMetaPayload = {
        query: rawQuery,
        tab,
        rewrittenQueries: [rawQuery],
        detectedStyle: 'unrecognized',
        totalResults: 0,
        latencyMs: Date.now() - startTime,
        cached: false,
        searchProvider: 'none',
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
        'That query does not look like recognizable text or a specific topic. Try rephrasing with a question, name, or phrase in any language.',
      );
      sseWrite(res, 'done', {
        followUps: [],
        citationsValid: { validIndices: [], invalidIndices: [], citationCount: 0 },
        cached: false,
        answer:
          'That query does not look like recognizable text or a specific topic. Try rephrasing with a question, name, or phrase in any language.',
      });
      res.end();
      return;
    }

    const cacheKey = buildCacheKey(rawQuery, tab, dateFilter);
    if (!retry) {
      const cachedRaw = db.getCached(cacheKey);
      if (cachedRaw) {
        try {
          const cached = JSON.parse(cachedRaw) as CachedSearchRecord;
          const cachedMeta: SearchMetaPayload = {
            ...cached.meta,
            cached: true,
            latencyMs: Date.now() - startTime,
          };
          sseWrite(res, 'meta', cachedMeta);
          if (cached.answer) {
            sseWrite(res, 'delta', cached.answer);
          }
          if (cached.aiError) {
            sseWrite(res, 'ai_error', { message: cached.aiError });
          }
          sseWrite(res, 'done', {
            followUps: cached.followUps,
            citationsValid: cached.citationsValid,
            cached: true,
            answer: cached.answer,
          });
          db.logSearchMetric(cachedMeta.totalResults, cachedMeta.latencyMs);
          res.end();
          return;
        } catch {
          // ignore malformed cache entry
        }
      }
    }

    try {
      const instantAnswer = tab === 'all' ? computeInstantAnswer(rawQuery) : null;

      // 1. Understand ANY language / Hinglish / typos with Gemini while keeping original query
      const rewriteResult = await rewriteQueryWithGemini(rawQuery);
      const rewrittenQueries = rewriteResult.rewrittenQueries;
      const detectedStyle = rewriteResult.detectedStyle;

      if (abortController.signal.aborted) {
        res.end();
        return;
      }

      // 2. Fetch live web results from Tavily (for web, images, videos, news)
      const blockedDomains = db.getBlockedDomainSet();
      const tavilyBundle = await searchTavilyMulti(rewrittenQueries, tab, dateFilter, blockedDomains);

      // 3. Optionally blend local crawler index (strictly opt-in via SARVAGYA_ENABLE_LOCAL_INDEX="true")
      const localSources: SourceResult[] =
        ENABLE_LOCAL_INDEX && tab === 'all' ? db.searchLocalIndex(rawQuery, 4) : [];

      // 4. Relevance filtering (rejects single common-word matches on multi-word queries)
      const significanceTerms = extractSignificantTerms(rewrittenQueries.join(' '));
      const relevantWeb = tavilyBundle.sources.filter((s) =>
        isResultRelevant(significanceTerms, s.title, s.snippet, s.url, s.score),
      );
      const mergedSources = deduplicateAndCapSources([...relevantWeb, ...localSources], 3);

      const relevantNews = tavilyBundle.news.filter((n) =>
        isResultRelevant(significanceTerms, n.title, n.snippet, n.url),
      );
      const relevantVideos = tavilyBundle.videos.filter((v) =>
        isResultRelevant(significanceTerms, v.title, v.snippet, v.url),
      );

      let searchProvider: SearchMetaPayload['searchProvider'] = 'none';
      if (tavilyBundle.sources.length > 0 || tavilyBundle.images.length > 0 || !tavilyBundle.error) {
        searchProvider = 'tavily';
      } else if (localSources.length > 0) {
        searchProvider = 'local-only';
      }

      const totalResults =
        tab === 'images'
          ? tavilyBundle.images.length
          : tab === 'videos'
            ? relevantVideos.length
            : tab === 'news'
              ? relevantNews.length
              : mergedSources.length;

      const meta: SearchMetaPayload = {
        query: rawQuery,
        tab,
        rewrittenQueries,
        detectedStyle,
        totalResults,
        latencyMs: Date.now() - startTime,
        cached: false,
        searchProvider,
        searchError: tavilyBundle.error,
        instantAnswer,
        sources: mergedSources,
        images: tavilyBundle.images,
        videos: relevantVideos,
        news: relevantNews,
      };

      sseWrite(res, 'meta', meta);
      db.logSearchMetric(totalResults, meta.latencyMs);

      if (abortController.signal.aborted) {
        res.end();
        return;
      }

      // 5. Stream AI Overview on All tab (and whenever live sources exist)
      const shouldSynthesize = tab === 'all';
      let finalAnswer = '';
      let followUps: string[] = [];
      let aiError: string | undefined;

      if (shouldSynthesize) {
        if (!isGeminiConfigured()) {
          aiError =
            'AI Overview is unavailable because GEMINI_API_KEY is not configured on the server.';
          sseWrite(res, 'ai_error', { message: aiError });
        } else if (mergedSources.length === 0 && tavilyBundle.error) {
          // Do not synthesize facts from zero web sources when live search isn't configured
          aiError =
            'AI Overview needs live web sources to stay grounded. Configure TAVILY_API_KEY on the server and retry.';
          sseWrite(res, 'ai_error', { message: aiError });
        } else {
          try {
            const result = await streamAiOverview({
              query: rawQuery,
              detectedStyle,
              sources: mergedSources,
              signal: abortController.signal,
              onDelta: (chunk) => {
                if (!abortController.signal.aborted) {
                  const safeChunk = chunk;
                  sseWrite(res, 'delta', safeChunk);
                }
              },
            });
            finalAnswer = stripInvalidCitations(result.fullText, mergedSources.length);
            followUps = result.followUps;
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'AI Overview failed.';
            aiError = /429|quota|rate/i.test(msg)
              ? 'AI Overview hit a rate limit. Your retrieved results are shown below — try again shortly.'
              : `AI Overview could not complete: ${msg}`;
            sseWrite(res, 'ai_error', { message: aiError });
          }
        }
      }

      const citationsValid = validateCitations(finalAnswer, mergedSources);

      // Cache successful complete responses (skip caching transient errors or unconfigured states)
      if (!tavilyBundle.error && !aiError && (tab !== 'all' || finalAnswer.length > 0)) {
        const record: CachedSearchRecord = {
          meta,
          answer: finalAnswer,
          followUps,
          citationsValid,
        };
        db.setCached(cacheKey, JSON.stringify(record), CACHE_TTL_MS);
      }

      if (!abortController.signal.aborted) {
        sseWrite(res, 'done', {
          followUps,
          citationsValid,
          cached: false,
          answer: finalAnswer,
        });
      }
      res.end();
    } catch (err) {
      if (!abortController.signal.aborted) {
        sseWrite(res, 'error', {
          message: err instanceof Error ? err.message : 'Unexpected search error.',
        });
      }
      res.end();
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
    const requesterEmail =
      typeof req.body?.requesterEmail === 'string' ? req.body.requesterEmail.trim() : '';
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

    const created = db.createTakedown({
      targetUrl,
      requesterEmail,
      reason,
      details,
    });
    res.status(201).json({ request: created });
  });

  // --- Optional User Accounts (persistent SQLite sessions + httpOnly cookie) ---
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

    const token = db.createSession(outcome.id, outcome.role, SESSION_TTL_MS);
    setSessionCookie(req, res, token);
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
    const token = db.createSession(user.id, user.role, SESSION_TTL_MS);
    setSessionCookie(req, res, token);
    res.json({ user });
  });

  app.post('/api/auth/logout', (req, res) => {
    const cookies = parseCookies(req);
    db.deleteSession(cookies[SESSION_COOKIE_NAME]);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const session = getRequestSession(req);
    if (!session) {
      res.json({ user: null });
      return;
    }
    const user = db.getUserById(session.userId);
    res.json({ user });
  });

  // --- Admin Auth (ENV passcode ONLY; NO first-visitor claim route) ---
  app.get('/api/admin/status', (_req, res) => {
    res.json({ envConfigured: db.isAdminEnvConfigured() });
  });

  app.post('/api/admin/login', authLimiter, (req, res) => {
    if (!db.isAdminEnvConfigured()) {
      res.status(503).json({
        error:
          'Admin access is disabled until SARVAGYA_ADMIN_PASSCODE is set in your server environment (.env).',
      });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!db.verifyAdminPasscode(passcode)) {
      res.status(401).json({ error: 'Invalid administrator passcode.' });
      return;
    }
    const token = db.createSession('admin-operator', 'admin', 12 * 3600 * 1000);
    setSessionCookie(req, res, token);
    res.json({ ok: true });
  });

  app.post('/api/admin/logout', (req, res) => {
    const cookies = parseCookies(req);
    db.deleteSession(cookies[SESSION_COOKIE_NAME]);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // --- Protected Admin Endpoints ---
  app.get('/api/admin/overview', adminLimiter, requireAdmin, (_req, res) => {
    res.json({
      overview: db.getOverview({
        localIndexEnabled: ENABLE_LOCAL_INDEX,
        tavilyConfigured: isTavilyConfigured(),
        geminiConfigured: isGeminiConfigured(),
        geminiModel: getGeminiModel(),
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
    const result = await db.processFrontierStep(2);
    res.json(result);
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
    const rule = db.setDomainBlock(domain, blocked, reason);
    res.json({ rule });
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

  // --- Static assets / Vite dev middleware ---
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(503).send('Build output not found. Run npm run build.');
      }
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
