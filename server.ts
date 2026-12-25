import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { computeInstantAnswer } from './src/lib/queryParser';
import { evaluateQuerySet } from './src/lib/ranking';
import type { DateFilter, FileType, LanguageCode, SearchResponse, SearchTab } from './src/lib/types';
import { isSafeHttpUrl } from './src/lib/urlSafety';
import { BENCHMARK_SUITE_50 } from './server/seedData';
import { SarvagyaStore } from './server/store';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const store = new SarvagyaStore();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));

// Minimal security headers (avoid X-Frame-Options to remain compatible with preview iframe)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'local').toString();
}

function rateLimit(limit: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.path}:${getClientIp(req)}`;
    if (!store.checkRateLimit(key, limit, windowMs)) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment and try again.' });
      return;
    }
    next();
  };
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const session = store.getSession(extractBearerToken(req));
  if (!session) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  res.locals.session = session;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const session = store.getSession(extractBearerToken(req));
  if (!session || session.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  res.locals.session = session;
  next();
}

// Background crawl loop (only executes when operator explicitly starts crawling)
const crawlTimer = setInterval(() => {
  if (!store.state.crawlerRunning) return;
  store.processFrontierStep(1).catch((err) => {
    console.error('Background crawl tick error:', err);
  });
}, 4000);
crawlTimer.unref();

// --- Public Health & Metrics ---
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'sarvagya-search-api',
    activeAlias: store.activeAlias,
    activeIndex: store.liveIndex.indexName,
    indexedDocuments: store.liveIndex.docs.length,
    uptimeSeconds: Math.round(process.uptime()),
  });
});

app.get('/api/metrics', (_req, res) => {
  const overview = store.getOverview();
  res.json(overview);
});

// --- Search & Autocomplete ---
app.get('/api/search', rateLimit(120, 60000), (req, res) => {
  const start = performance.now();
  const q = String(req.query.q ?? '').trim().slice(0, 200);
  const rawTab = String(req.query.tab ?? 'all');
  const tab: SearchTab = ['all', 'images', 'videos', 'news'].includes(rawTab)
    ? (rawTab as SearchTab)
    : 'all';
  const rawLang = String(req.query.lang ?? 'all');
  const lang: LanguageCode | 'all' = ['all', 'en', 'hi', 'gu'].includes(rawLang)
    ? (rawLang as LanguageCode | 'all')
    : 'all';
  const rawDate = String(req.query.date ?? 'any');
  const date: DateFilter = ['any', 'day', 'week', 'month', 'year'].includes(rawDate)
    ? (rawDate as DateFilter)
    : 'any';
  const rawFt = String(req.query.filetype ?? 'all');
  const filetype: FileType | 'all' = ['all', 'html', 'pdf'].includes(rawFt)
    ? (rawFt as FileType | 'all')
    : 'all';
  const safe = req.query.safe !== '0' && req.query.safe !== 'false';
  const page = Math.max(1, Math.min(50, Number(req.query.page ?? 1) || 1));
  const pageSize = 8;
  const explain = req.query.explain === '1' || req.query.explain === 'true';

  const cacheKey = JSON.stringify({ q, tab, lang, date, filetype, safe, page, explain, gen: store.state.indexGeneration });
  const instantAnswer = tab === 'all' ? computeInstantAnswer(q) : null;

  const session = store.getSession(extractBearerToken(req));
  if (session && session.userId !== 'admin-operator' && q) {
    store.recordUserHistory(session.userId, q, tab);
  }

  // Only bypass cache for dynamic "time in ..." answers
  if (instantAnswer?.type !== 'time') {
    const cached = store.getCachedSearch(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
  }

  const blocked = store.getBlockedDomainSet();
  const textSearch = store.liveIndex.search(q, store.state.rankingConfig, {
    lang,
    date,
    filetype,
    safe,
    blockedDomains: blocked,
    page,
    pageSize,
    includeExplain: explain,
  });

  // Vertical media search for Images, Videos, and News tabs
  let mediaResults = [] as SearchResponse['mediaResults'];
  if (tab !== 'all') {
    const kind = tab === 'images' ? 'image' : tab === 'videos' ? 'video' : 'news';
    const qLower = q.toLowerCase();
    const qWords = qLower.split(/\s+/).filter((w) => w.length >= 2);
    const cutoff =
      date === 'any'
        ? 0
        : Date.now() -
          (date === 'day' ? 1 : date === 'week' ? 7 : date === 'month' ? 30 : 365) * 86400000;

    mediaResults = store.state.mediaItems.filter((item) => {
      if (item.kind !== kind) return false;
      if (blocked.has(item.domain)) return false;
      if (safe && !item.safeFlag) return false;
      if (lang !== 'all' && item.language !== lang) return false;
      if (cutoff && Date.parse(item.publishedAt) < cutoff) return false;
      if (!qLower) return true;
      const hay = `${item.title} ${item.description} ${item.altText} ${item.domain}`.toLowerCase();
      return qWords.length === 0 || qWords.some((w) => hay.includes(w));
    });
    mediaResults.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  }

  const totalResults = tab === 'all' ? textSearch.total : mediaResults.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize));
  const latencyMs = Math.max(1, Math.round((performance.now() - start) * 10) / 10);

  if (q && page === 1) {
    store.logQuery(q, lang, totalResults, latencyMs);
  }

  const payload: SearchResponse = {
    query: q,
    tab,
    totalResults,
    page,
    pageSize,
    totalPages,
    latencyMs,
    cached: false,
    didYouMean: textSearch.didYouMean,
    activeAlias: store.activeAlias,
    activeIndex: store.liveIndex.indexName,
    appliedOperators: textSearch.appliedOperators,
    instantAnswer,
    relatedSearches: textSearch.relatedSearches,
    results: tab === 'all' ? textSearch.results : [],
    mediaResults: tab === 'all' ? [] : mediaResults.slice((page - 1) * pageSize, page * pageSize),
  };

  if (instantAnswer?.type !== 'time') {
    store.setCachedSearch(cacheKey, payload);
  }
  res.json(payload);
});

app.get('/api/suggest', rateLimit(180, 60000), (req, res) => {
  const q = String(req.query.q ?? '').trim().toLowerCase().slice(0, 80);
  const pool = new Set<string>([
    'opensearch index alias',
    'bm25 pagerank ranking',
    'rani ki vav gujarat',
    'hanle observatory astronomy',
    'gujarat solar park news',
    'python fastapi search api',
    'docker compose setup',
    'ssrf protection crawler',
    'simhash near duplicate',
    'सौर ऊर्जा भारत',
    'खोज इंजन क्रॉलर',
    'रानी की वाव पाटण',
    'રાણીની વાવ પાટણ',
    'શોધ એન્જિન ગુજરાતી',
    'સૌર ઊર્જા ગુજરાત',
    ...store.state.queryLogs.filter((l) => l.resultCount > 0).map((l) => l.query),
    ...store.liveIndex.docs.map((d) => d.title.split('—')[0].trim().slice(0, 48)),
  ]);

  const suggestions = Array.from(pool)
    .filter((entry) => !q || entry.toLowerCase().includes(q))
    .slice(0, 7);

  res.json({ query: q, suggestions });
});

// --- Public Takedown / Removal Request ---
const takedownSchema = z.object({
  targetUrl: z.string().trim().min(5).max(300).refine(isSafeHttpUrl, 'Must be a valid http/https URL'),
  requesterEmail: z.string().trim().email().max(120),
  reason: z.enum(['copyright', 'privacy', 'malware', 'defamation', 'other']),
  details: z.string().trim().min(10).max(1500),
});

app.post('/api/takedown', rateLimit(10, 60000), (req, res) => {
  const parsed = takedownSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid takedown request' });
    return;
  }

  const record = {
    id: `td-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ...parsed.data,
    status: 'pending' as const,
    createdAt: new Date().toISOString(),
  };
  store.state.takedownRequests.unshift(record);
  store.save();
  res.status(201).json({ request: record });
});

// --- Optional User Accounts & Privacy History ---
const registerSchema = z.object({
  email: z.string().trim().email().max(120),
  name: z.string().trim().min(2).max(60),
  password: z.string().min(8).max(100),
});

app.post('/api/auth/register', rateLimit(15, 60000), (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration details' });
    return;
  }
  const result = store.registerUser(parsed.data.email, parsed.data.name, parsed.data.password);
  if ('error' in result) {
    res.status(409).json(result);
    return;
  }
  const token = store.createSession(result.id, result.role);
  res.status(201).json({ token, user: result });
});

const loginSchema = z.object({
  email: z.string().trim().email().max(120),
  password: z.string().min(1).max(100),
});

app.post('/api/auth/login', rateLimit(20, 60000), (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }
  const user = store.authenticateUser(parsed.data.email, parsed.data.password);
  if (!user) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const token = store.createSession(user.id, user.role);
  res.json({ token, user });
});

app.post('/api/auth/logout', (req, res) => {
  store.revokeSession(extractBearerToken(req));
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const session = store.getSession(extractBearerToken(req));
  if (!session) {
    res.json({ user: null, adminConfigured: store.isAdminConfigured() });
    return;
  }
  res.json({
    user: store.getUserById(session.userId),
    adminConfigured: store.isAdminConfigured(),
  });
});

app.get('/api/history', requireAuth, (_req, res) => {
  const session = res.locals.session as { userId: string };
  const user = store.getUserById(session.userId);
  res.json({
    historyEnabled: user?.historyEnabled ?? false,
    entries: store.state.historyByUser[session.userId] ?? [],
  });
});

app.patch('/api/history/settings', requireAuth, (req, res) => {
  const schema = z.object({ historyEnabled: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid history setting' });
    return;
  }
  const session = res.locals.session as { userId: string };
  store.setHistoryEnabled(session.userId, parsed.data.historyEnabled);
  res.json({ historyEnabled: parsed.data.historyEnabled });
});

app.delete('/api/history', requireAuth, (_req, res) => {
  const session = res.locals.session as { userId: string };
  store.clearUserHistory(session.userId);
  res.json({ ok: true });
});

// --- Admin Authentication (supports env passcode OR one-time first-run claim bootstrap) ---
app.get('/api/admin/status', (_req, res) => {
  res.json({
    adminConfigured: store.isAdminConfigured(),
    usingEnvPasscode: Boolean(process.env.SARVAGYA_ADMIN_PASSCODE?.trim()),
  });
});

const adminPassSchema = z.object({
  passcode: z.string().min(8, 'Passcode must be at least 8 characters').max(128),
});

app.post('/api/admin/claim', rateLimit(10, 60000), (req, res) => {
  const parsed = adminPassSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid passcode' });
    return;
  }
  if (!store.claimFirstRunAdminPasscode(parsed.data.passcode)) {
    res.status(409).json({ error: 'Admin passcode is already configured.' });
    return;
  }
  const token = store.createSession('admin-operator', 'admin');
  res.status(201).json({ token, user: store.getUserById('admin-operator') });
});

app.post('/api/admin/login', rateLimit(15, 60000), (req, res) => {
  const passcode = String(req.body?.passcode ?? '');
  if (!passcode || !store.verifyAdminPasscode(passcode)) {
    res.status(401).json({ error: 'Invalid admin passcode.' });
    return;
  }
  const token = store.createSession('admin-operator', 'admin');
  res.json({ token, user: store.getUserById('admin-operator') });
});

// --- Protected Admin Console APIs ---
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const popularMap = new Map<string, { query: string; count: number; avgLatency: number }>();
  const zeroMap = new Map<string, number>();

  for (const log of store.state.queryLogs) {
    const key = log.query.toLowerCase();
    if (log.resultCount === 0) {
      zeroMap.set(key, (zeroMap.get(key) ?? 0) + 1);
    } else {
      const prev = popularMap.get(key) ?? { query: log.query, count: 0, avgLatency: 0 };
      prev.avgLatency = (prev.avgLatency * prev.count + log.latencyMs) / (prev.count + 1);
      prev.count += 1;
      popularMap.set(key, prev);
    }
  }

  res.json({
    overview: store.getOverview(),
    rankingConfig: store.state.rankingConfig,
    domains: store.state.domains,
    frontier: store.state.frontier.slice(0, 40),
    crawlErrors: store.state.crawlErrors.slice(0, 40),
    takedowns: store.state.takedownRequests.slice(0, 40),
    popularQueries: Array.from(popularMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)
      .map((p) => ({ ...p, avgLatency: Math.round(p.avgLatency * 10) / 10 })),
    zeroResultQueries: Array.from(zeroMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([query, count]) => ({ query, count })),
  });
});

app.post('/api/admin/crawl/start', requireAdmin, async (_req, res) => {
  store.state.crawlerRunning = true;
  store.save();
  const step = await store.processFrontierStep(1);
  res.json({ crawlerRunning: true, step, overview: store.getOverview() });
});

app.post('/api/admin/crawl/pause', requireAdmin, (_req, res) => {
  store.state.crawlerRunning = false;
  store.save();
  res.json({ crawlerRunning: false, overview: store.getOverview() });
});

app.post('/api/admin/crawl/step', requireAdmin, async (_req, res) => {
  const step = await store.processFrontierStep(2);
  res.json({ step, overview: store.getOverview(), frontier: store.state.frontier.slice(0, 40) });
});

const submitUrlSchema = z.object({
  url: z.string().trim().min(8).max(300).refine(isSafeHttpUrl, 'Only http/https URLs are allowed'),
  priority: z.number().int().min(1).max(100).optional(),
});

app.post('/api/admin/urls', requireAdmin, (req, res) => {
  const parsed = submitUrlSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid URL' });
    return;
  }
  const result = store.enqueueUrl(parsed.data.url, parsed.data.priority ?? 90, 0);
  if ('error' in result) {
    res.status(400).json(result);
    return;
  }
  res.status(201).json({ item: result });
});

const blockDomainSchema = z.object({
  domain: z.string().trim().min(3).max(120),
  blocked: z.boolean(),
  reason: z.string().trim().max(200).optional(),
});

app.post('/api/admin/domains/block', requireAdmin, (req, res) => {
  const parsed = blockDomainSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid domain rule' });
    return;
  }
  const domain = parsed.data.domain.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  let rule = store.state.domains.find((d) => d.domain === domain);
  if (!rule) {
    rule = {
      domain,
      blocked: parsed.data.blocked,
      reason: parsed.data.reason || (parsed.data.blocked ? 'Blocked by admin' : ''),
      crawlDelayMs: 1200,
      robotsTxt: '',
      robotsFetchedAt: '',
      pageCount: 0,
      lastCrawledAt: null,
    };
    store.state.domains.unshift(rule);
  } else {
    rule.blocked = parsed.data.blocked;
    rule.reason = parsed.data.reason ?? rule.reason;
  }
  store.clearCache();
  store.save();
  res.json({ rule });
});

const rankingSchema = z.object({
  titleBoost: z.number().min(0).max(10),
  headingsBoost: z.number().min(0).max(10),
  urlBoost: z.number().min(0).max(10),
  anchorBoost: z.number().min(0).max(10),
  bodyBoost: z.number().min(0).max(10),
  pagerankWeight: z.number().min(0).max(10),
  freshnessWeight: z.number().min(0).max(10),
  freshnessHalfLifeDays: z.number().min(7).max(1800),
  spamPenaltyWeight: z.number().min(0).max(10),
  maxPerDomain: z.number().int().min(1).max(10),
  bm25K1: z.number().min(0.2).max(3.0),
  bm25B: z.number().min(0).max(1.0),
});

app.put('/api/admin/ranking', requireAdmin, (req, res) => {
  const parsed = rankingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ranking weights' });
    return;
  }
  store.state.rankingConfig = parsed.data;
  store.clearCache();
  store.save();
  res.json({ rankingConfig: store.state.rankingConfig });
});

app.post('/api/admin/reindex', requireAdmin, (_req, res) => {
  const report = store.zeroDowntimeReindex();
  res.json({ alias: store.activeAlias, ...report });
});

app.get('/api/admin/ndcg', requireAdmin, (_req, res) => {
  const evaluation = evaluateQuerySet(store.liveIndex, store.state.rankingConfig, BENCHMARK_SUITE_50);
  res.json({
    queryCount: BENCHMARK_SUITE_50.length,
    ...evaluation,
  });
});

app.patch('/api/admin/takedowns/:id', requireAdmin, (req, res) => {
  const schema = z.object({ status: z.enum(['approved', 'rejected', 'pending']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  const td = store.state.takedownRequests.find((r) => r.id === req.params.id);
  if (!td) {
    res.status(404).json({ error: 'Takedown request not found' });
    return;
  }
  td.status = parsed.data.status;
  if (parsed.data.status === 'approved') {
    const matchedDoc = store.state.documents.find((d) => d.url === td.targetUrl || td.targetUrl.startsWith(d.url));
    if (matchedDoc) {
      matchedDoc.dead = true;
      store.zeroDowntimeReindex();
    }
  }
  store.save();
  res.json({ request: td });
});

// Mount Vite middleware in dev, serve built assets in production
async function start() {
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sarvagya running on http://localhost:${PORT} (alias=${store.activeAlias} -> ${store.liveIndex.indexName}, docs=${store.liveIndex.docs.length})`);
  });
}

start().catch((err) => {
  console.error('Failed to start Sarvagya server:', err);
  process.exit(1);
});
