import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { tokenize } from '../src/lib/language';
import { isResultRelevant } from '../src/lib/relevance';
import { extractDomain, normalizeUrl } from '../src/lib/urlSafety';
import {
  DEFAULT_RANKING_CONFIG,
  type AdminOverview,
  type CrawlError,
  type DomainRule,
  type FrontierItem,
  type RankingConfig,
  type SearchDocument,
  type SourceResult,
  type TakedownRequest,
  type UserProfile,
} from '../src/lib/types';
import { crawlSingleUrl, sha256Hex } from './crawler';

const DATA_DIR = path.resolve(process.env.SARVAGYA_DATA_DIR || './data');
const DB_PATH = path.resolve(DATA_DIR, 'sarvagya.sqlite');
const SESSION_SECRET = process.env.SARVAGYA_SESSION_SECRET || randomBytes(32).toString('hex');

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const usedSalt = salt || randomBytes(16).toString('hex');
  const derived = scryptSync(password, usedSalt, 64).toString('hex');
  return { hash: derived, salt: usedSalt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

function hashSessionToken(rawToken: string): string {
  return createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
}

export class SarvagyaDB {
  private db: DatabaseSync;
  public crawlerRunning = false;
  private domainLastFetch = new Map<string, number>();

  constructor() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    this.db = new DatabaseSync(DB_PATH);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS domains (
        domain TEXT PRIMARY KEY,
        blocked INTEGER NOT NULL DEFAULT 0,
        reason TEXT NOT NULL DEFAULT '',
        crawl_delay_ms INTEGER NOT NULL DEFAULT 1200,
        robots_txt TEXT NOT NULL DEFAULT '',
        robots_fetched_at TEXT NOT NULL DEFAULT '',
        page_count INTEGER NOT NULL DEFAULT 0,
        last_crawled_at TEXT
      );

      CREATE TABLE IF NOT EXISTS frontier (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        url_hash TEXT NOT NULL UNIQUE,
        domain TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 80,
        depth INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'queued',
        retries INTEGER NOT NULL DEFAULT 0,
        http_status INTEGER,
        error_message TEXT,
        next_recrawl_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        url_hash TEXT NOT NULL UNIQUE,
        canonical_url TEXT NOT NULL,
        domain TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        headings_json TEXT NOT NULL,
        body TEXT NOT NULL,
        anchor_text TEXT NOT NULL DEFAULT '',
        file_type TEXT NOT NULL DEFAULT 'html',
        published_at TEXT NOT NULL,
        crawled_at TEXT NOT NULL,
        pagerank REAL NOT NULL DEFAULT 0.35,
        spam_score REAL NOT NULL DEFAULT 0,
        safe_flag INTEGER NOT NULL DEFAULT 1,
        is_news INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT NOT NULL,
        simhash TEXT NOT NULL,
        dead INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS link_edges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_doc_id TEXT NOT NULL,
        target_url_hash TEXT NOT NULL,
        anchor_text TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS crawl_errors (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        domain TEXT NOT NULL,
        reason TEXT NOT NULL,
        http_status INTEGER,
        timestamp TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS search_cache (
        cache_key TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS query_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        result_count INTEGER NOT NULL,
        latency_ms REAL NOT NULL,
        timestamp TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        query_hash TEXT NOT NULL,
        vote TEXT NOT NULL CHECK (vote IN ('up', 'down')),
        note TEXT NOT NULL DEFAULT '',
        timestamp TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS takedown_requests (
        id TEXT PRIMARY KEY,
        target_url TEXT NOT NULL,
        requester_email TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_frontier_status_prio ON frontier(status, priority DESC);
      CREATE INDEX IF NOT EXISTS idx_docs_domain ON documents(domain, dead);
      CREATE INDEX IF NOT EXISTS idx_cache_expires ON search_cache(expires_at);
    `);

    // Ensure ranking config row exists
    const existing = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get('ranking_config') as { value_json: string } | undefined;
    if (!existing) {
      this.db
        .prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)')
        .run('ranking_config', JSON.stringify(DEFAULT_RANKING_CONFIG));
    }
  }

  // --- Search Cache (SQLite with TTL) ---
  public getCached(key: string): string | null {
    const row = this.db
      .prepare('SELECT payload_json, expires_at FROM search_cache WHERE cache_key = ?')
      .get(key) as { payload_json: string; expires_at: number } | undefined;
    if (!row) return null;
    if (row.expires_at <= Date.now()) {
      this.db.prepare('DELETE FROM search_cache WHERE cache_key = ?').run(key);
      return null;
    }
    return row.payload_json;
  }

  public setCached(key: string, payloadJson: string, ttlMs = 10 * 60 * 1000): void {
    this.db
      .prepare('INSERT OR REPLACE INTO search_cache (cache_key, payload_json, expires_at) VALUES (?, ?, ?)')
      .run(key, payloadJson, Date.now() + ttlMs);
    // Opportunistic expired row cleanup
    this.db.prepare('DELETE FROM search_cache WHERE expires_at <= ?').run(Date.now());
  }

  public clearCache(): void {
    this.db.prepare('DELETE FROM search_cache').run();
  }

  // --- Anonymized Aggregate Query Metrics (NO raw query text leaked or stored for suggestions) ---
  public logSearchMetric(resultCount: number, latencyMs: number): void {
    this.db
      .prepare('INSERT INTO query_logs (result_count, latency_ms, timestamp) VALUES (?, ?, ?)')
      .run(resultCount, latencyMs, new Date().toISOString());
  }

  public recordFeedback(query: string, vote: 'up' | 'down', note = ''): void {
    const qHash = sha256Hex(query.trim().toLowerCase());
    this.db
      .prepare('INSERT INTO ai_feedback (query_hash, vote, note, timestamp) VALUES (?, ?, ?, ?)')
      .run(qHash, vote, note.slice(0, 300), new Date().toISOString());
  }

  // --- Env-only Admin Passcode (NO first-visitor claim!) ---
  public isAdminEnvConfigured(): boolean {
    return Boolean(process.env.SARVAGYA_ADMIN_PASSCODE && process.env.SARVAGYA_ADMIN_PASSCODE.trim().length > 0);
  }

  public verifyAdminPasscode(passcode: string): boolean {
    const expected = process.env.SARVAGYA_ADMIN_PASSCODE?.trim();
    if (!expected || !passcode) return false;
    const a = Buffer.from(passcode);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  // --- Users & Persistent Sessions (survives refresh & server restart!) ---
  public registerUser(email: string, name: string, password: string): UserProfile | { error: string } {
    const lower = email.trim().toLowerCase();
    const exists = this.db.prepare('SELECT id FROM users WHERE email = ?').get(lower);
    if (exists) return { error: 'An account with this email already exists.' };

    const { hash, salt } = hashPassword(password);
    const id = `usr-${Date.now()}-${randomBytes(4).toString('hex')}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO users (id, email, name, role, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, lower, name.trim().slice(0, 60), 'user', hash, salt, createdAt);

    return { id, email: lower, name: name.trim().slice(0, 60), role: 'user', createdAt };
  }

  public authenticateUser(email: string, password: string): UserProfile | null {
    const lower = email.trim().toLowerCase();
    const row = this.db
      .prepare('SELECT id, email, name, role, password_hash, password_salt, created_at FROM users WHERE email = ?')
      .get(lower) as
      | { id: string; email: string; name: string; role: 'user' | 'admin'; password_hash: string; password_salt: string; created_at: string }
      | undefined;
    if (!row) return null;
    if (!verifyPassword(password, row.password_hash, row.password_salt)) return null;
    return { id: row.id, email: row.email, name: row.name, role: row.role, createdAt: row.created_at };
  }

  public createSession(userId: string, role: 'user' | 'admin', ttlMs = 7 * 24 * 3600 * 1000): string {
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(rawToken);
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, role, expires_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash, userId, role, Date.now() + ttlMs);
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    return rawToken;
  }

  public getSession(rawToken: string | undefined): { userId: string; role: 'user' | 'admin' } | null {
    if (!rawToken) return null;
    const tokenHash = hashSessionToken(rawToken);
    const row = this.db
      .prepare('SELECT user_id, role, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as { user_id: string; role: 'user' | 'admin'; expires_at: number } | undefined;
    if (!row) return null;
    if (row.expires_at <= Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return { userId: row.user_id, role: row.role };
  }

  public deleteSession(rawToken: string | undefined): void {
    if (!rawToken) return;
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(rawToken));
  }

  public getUserById(userId: string): UserProfile | null {
    if (userId === 'admin-operator') {
      return {
        id: 'admin-operator',
        email: 'operator@sarvagya.local',
        name: 'Operator',
        role: 'admin',
        createdAt: new Date().toISOString(),
      };
    }
    const row = this.db
      .prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?')
      .get(userId) as { id: string; email: string; name: string; role: 'user' | 'admin'; created_at: string } | undefined;
    if (!row) return null;
    return { id: row.id, email: row.email, name: row.name, role: row.role, createdAt: row.created_at };
  }

  // --- Optional Local Crawler Index Search (with strict multi-term relevance guard) ---
  public searchLocalIndex(rawQuery: string, maxResults = 5): SourceResult[] {
    const queryTerms = tokenize(rawQuery, { removeStopWords: true });
    if (queryTerms.length === 0) return [];

    const blocked = this.getBlockedDomainSet();
    const rows = this.db
      .prepare('SELECT id, url, domain, title, description, body, published_at, pagerank, spam_score FROM documents WHERE dead = 0')
      .all() as Array<{
      id: string;
      url: string;
      domain: string;
      title: string;
      description: string;
      body: string;
      published_at: string;
      pagerank: number;
      spam_score: number;
    }>;

    const hits: Array<{ doc: (typeof rows)[number]; score: number }> = [];
    for (const doc of rows) {
      if (blocked.has(doc.domain)) continue;
      const snippet = (doc.description || doc.body.slice(0, 220)).trim();
      if (!isResultRelevant(queryTerms, doc.title, snippet, doc.url)) continue;

      const titleLower = doc.title.toLowerCase();
      const bodyLower = `${doc.description} ${doc.body}`.toLowerCase();
      let score = doc.pagerank;
      for (const term of queryTerms) {
        if (titleLower.includes(term)) score += 3.0;
        if (bodyLower.includes(term)) score += 1.0;
      }
      score -= doc.spam_score * 3.0;
      if (score > 0.5) hits.push({ doc, score });
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, maxResults).map((h, i) => ({
      index: i + 1,
      id: h.doc.id,
      title: h.doc.title,
      url: h.doc.url,
      domain: h.doc.domain,
      snippet: (h.doc.description || h.doc.body.slice(0, 220)).trim(),
      publishedAt: h.doc.published_at,
      sourceOrigin: 'local',
      sourcesUsed: ['local'],
      score: Math.round(h.score * 100) / 100,
    }));
  }

  public getBlockedDomainSet(): Set<string> {
    const rows = this.db.prepare('SELECT domain FROM domains WHERE blocked = 1').all() as Array<{ domain: string }>;
    return new Set(rows.map((r) => r.domain));
  }

  public getDomains(): DomainRule[] {
    const rows = this.db
      .prepare('SELECT domain, blocked, reason, crawl_delay_ms, robots_txt, robots_fetched_at, page_count, last_crawled_at FROM domains ORDER BY page_count DESC, domain ASC')
      .all() as Array<{
      domain: string;
      blocked: number;
      reason: string;
      crawl_delay_ms: number;
      robots_txt: string;
      robots_fetched_at: string;
      page_count: number;
      last_crawled_at: string | null;
    }>;
    return rows.map((r) => ({
      domain: r.domain,
      blocked: Boolean(r.blocked),
      reason: r.reason,
      crawlDelayMs: r.crawl_delay_ms,
      robotsTxt: r.robots_txt,
      robotsFetchedAt: r.robots_fetched_at,
      pageCount: r.page_count,
      lastCrawledAt: r.last_crawled_at,
    }));
  }

  public setDomainBlock(rawDomain: string, blocked: boolean, reason = ''): DomainRule {
    const domain = rawDomain.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    const existing = this.db.prepare('SELECT domain, crawl_delay_ms, robots_txt, robots_fetched_at, page_count, last_crawled_at FROM domains WHERE domain = ?').get(domain) as
      | { domain: string; crawl_delay_ms: number; robots_txt: string; robots_fetched_at: string; page_count: number; last_crawled_at: string | null }
      | undefined;
    if (existing) {
      this.db.prepare('UPDATE domains SET blocked = ?, reason = ? WHERE domain = ?').run(blocked ? 1 : 0, reason, domain);
    } else {
      this.db
        .prepare('INSERT INTO domains (domain, blocked, reason) VALUES (?, ?, ?)')
        .run(domain, blocked ? 1 : 0, reason);
    }
    this.clearCache();
    return {
      domain,
      blocked,
      reason,
      crawlDelayMs: existing?.crawl_delay_ms ?? 1200,
      robotsTxt: existing?.robots_txt ?? '',
      robotsFetchedAt: existing?.robots_fetched_at ?? '',
      pageCount: existing?.page_count ?? 0,
      lastCrawledAt: existing?.last_crawled_at ?? null,
    };
  }

  public enqueueUrl(rawUrl: string, priority = 90, depth = 0): FrontierItem | { error: string } {
    const normalized = normalizeUrl(rawUrl);
    if (!normalized) return { error: 'Invalid URL (only http/https supported)' };
    const domain = extractDomain(normalized);
    if (this.getBlockedDomainSet().has(domain)) {
      return { error: `Domain ${domain} is blocked` };
    }
    const urlHash = sha256Hex(normalized);
    const now = new Date().toISOString();
    const existing = this.db.prepare('SELECT id FROM frontier WHERE url_hash = ?').get(urlHash) as { id: string } | undefined;
    if (existing) {
      this.db.prepare('UPDATE frontier SET priority = MAX(priority, ?), status = ?, updated_at = ? WHERE id = ?').run(priority, 'queued', now, existing.id);
      return this.db.prepare('SELECT id, url, url_hash AS urlHash, domain, priority, depth, status, retries, http_status AS httpStatus, error_message AS errorMessage, next_recrawl_at AS nextRecrawlAt, updated_at AS updatedAt FROM frontier WHERE id = ?').get(existing.id) as unknown as FrontierItem;
    }

    const id = `fr-${Date.now()}-${randomBytes(3).toString('hex')}`;
    this.db.prepare('INSERT OR IGNORE INTO domains (domain) VALUES (?)').run(domain);
    this.db
      .prepare('INSERT INTO frontier (id, url, url_hash, domain, priority, depth, status, retries, next_recrawl_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)')
      .run(id, normalized, urlHash, domain, priority, depth, 'queued', now, now);

    return { id, url: normalized, urlHash, domain, priority, depth, status: 'queued', retries: 0, nextRecrawlAt: now, updatedAt: now };
  }

  public getFrontier(limit = 40): FrontierItem[] {
    return this.db
      .prepare('SELECT id, url, url_hash AS urlHash, domain, priority, depth, status, retries, http_status AS httpStatus, error_message AS errorMessage, next_recrawl_at AS nextRecrawlAt, updated_at AS updatedAt FROM frontier ORDER BY updated_at DESC LIMIT ?')
      .all(limit) as unknown as FrontierItem[];
  }

  public getCrawlErrors(limit = 40): CrawlError[] {
    return this.db
      .prepare('SELECT id, url, domain, reason, http_status AS httpStatus, timestamp FROM crawl_errors ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as unknown as CrawlError[];
  }

  public async processFrontierStep(batchSize = 2): Promise<{ processed: number; indexed: number }> {
    const blocked = this.getBlockedDomainSet();
    const candidates = this.db
      .prepare("SELECT id, url, url_hash, domain, priority, depth, retries FROM frontier WHERE status = 'queued' ORDER BY priority DESC LIMIT ?")
      .all(batchSize * 2) as Array<{ id: string; url: string; url_hash: string; domain: string; priority: number; depth: number; retries: number }>;

    let processed = 0;
    let indexed = 0;

    for (const item of candidates) {
      if (processed >= batchSize) break;
      if (blocked.has(item.domain)) continue;
      const domRow = this.db.prepare('SELECT crawl_delay_ms, robots_txt FROM domains WHERE domain = ?').get(item.domain) as
        | { crawl_delay_ms: number; robots_txt: string }
        | undefined;
      const lastHit = this.domainLastFetch.get(item.domain) ?? 0;
      if (Date.now() - lastHit < (domRow?.crawl_delay_ms ?? 1200)) continue;

      this.domainLastFetch.set(item.domain, Date.now());
      this.db.prepare("UPDATE frontier SET status = 'fetching', updated_at = ? WHERE id = ?").run(new Date().toISOString(), item.id);
      processed += 1;

      const hashes = new Set(
        (this.db.prepare('SELECT content_hash FROM documents').all() as Array<{ content_hash: string }>).map((r) => r.content_hash),
      );
      const simhashes = (this.db.prepare('SELECT simhash FROM documents').all() as Array<{ simhash: string }>).map((r) => r.simhash);

      const outcome = await crawlSingleUrl(item.url, hashes, simhashes, domRow?.robots_txt);
      const now = new Date().toISOString();

      if (outcome.robotsTxt) {
        this.db.prepare('UPDATE domains SET robots_txt = ?, robots_fetched_at = ?, crawl_delay_ms = ?, last_crawled_at = ? WHERE domain = ?').run(
          outcome.robotsTxt,
          now,
          outcome.crawlDelayMs ?? 1200,
          now,
          item.domain,
        );
      }

      if (outcome.status === 'indexed' && outcome.document) {
        const d = outcome.document;
        this.db
          .prepare(`
            INSERT OR REPLACE INTO documents
            (id, url, url_hash, canonical_url, domain, title, description, headings_json, body, anchor_text, file_type, published_at, crawled_at, pagerank, spam_score, safe_flag, is_news, content_hash, simhash, dead)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `)
          .run(d.id, d.url, d.urlHash, d.canonicalUrl, d.domain, d.title, d.description, JSON.stringify(d.headings), d.body, d.anchorText, d.fileType, d.publishedAt, d.crawledAt, d.pagerank, d.spamScore, d.safeFlag ? 1 : 0, d.isNews ? 1 : 0, d.contentHash, d.simhash);
        this.db.prepare('UPDATE domains SET page_count = (SELECT COUNT(*) FROM documents WHERE domain = ? AND dead = 0) WHERE domain = ?').run(d.domain, d.domain);
        this.db.prepare("UPDATE frontier SET status = 'done', http_status = ?, next_recrawl_at = ?, updated_at = ? WHERE id = ?").run(
          outcome.httpStatus ?? 200,
          new Date(Date.now() + 7 * 86400000).toISOString(),
          now,
          item.id,
        );
        indexed += 1;
        for (const edge of outcome.linkEdges) {
          this.db.prepare('INSERT INTO link_edges (source_doc_id, target_url_hash, anchor_text) VALUES (?, ?, ?)').run(edge.sourceDocId, edge.targetUrlHash, edge.anchorText);
        }
        for (const discovered of outcome.discoveredUrls.slice(0, 5)) {
          this.enqueueUrl(discovered, Math.max(10, item.priority - 10), item.depth + 1);
        }
      } else if (outcome.status === 'dead') {
        this.db.prepare("UPDATE frontier SET status = 'dead', http_status = ?, error_message = ?, updated_at = ? WHERE id = ?").run(outcome.httpStatus ?? 404, outcome.errorMessage ?? 'Dead page', now, item.id);
        this.db.prepare('UPDATE documents SET dead = 1 WHERE url_hash = ?').run(item.url_hash);
      } else if (outcome.status === 'duplicate' || outcome.status === 'noindex') {
        this.db.prepare("UPDATE frontier SET status = 'done', http_status = ?, error_message = ?, updated_at = ? WHERE id = ?").run(outcome.httpStatus ?? 200, outcome.errorMessage ?? '', now, item.id);
      } else {
        const nextRetries = item.retries + 1;
        const nextStatus = nextRetries >= 3 ? 'failed' : 'queued';
        this.db.prepare('UPDATE frontier SET status = ?, retries = ?, http_status = ?, error_message = ?, updated_at = ? WHERE id = ?').run(nextStatus, nextRetries, outcome.httpStatus ?? null, outcome.errorMessage ?? 'Error', now, item.id);
        this.db.prepare('INSERT INTO crawl_errors (id, url, domain, reason, http_status, timestamp) VALUES (?, ?, ?, ?, ?, ?)').run(`err-${Date.now()}-${randomBytes(2).toString('hex')}`, item.url, item.domain, outcome.errorMessage ?? 'Error', outcome.httpStatus ?? null, now);
      }
    }

    if (indexed > 0) this.clearCache();
    return { processed, indexed };
  }

  // --- Takedowns ---
  public createTakedown(input: { targetUrl: string; requesterEmail: string; reason: TakedownRequest['reason']; details: string }): TakedownRequest {
    const id = `td-${Date.now()}-${randomBytes(3).toString('hex')}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare('INSERT INTO takedown_requests (id, target_url, requester_email, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.targetUrl, input.requesterEmail, input.reason, input.details, 'pending', createdAt);
    return { id, ...input, status: 'pending', createdAt };
  }

  public getTakedowns(limit = 50): TakedownRequest[] {
    return this.db
      .prepare('SELECT id, target_url AS targetUrl, requester_email AS requesterEmail, reason, details, status, created_at AS createdAt FROM takedown_requests ORDER BY created_at DESC LIMIT ?')
      .all(limit) as unknown as TakedownRequest[];
  }

  public updateTakedownStatus(id: string, status: TakedownRequest['status']): TakedownRequest | null {
    const row = this.db
      .prepare('SELECT id, target_url AS targetUrl, requester_email AS requesterEmail, reason, details, status, created_at AS createdAt FROM takedown_requests WHERE id = ?')
      .get(id) as unknown as TakedownRequest | undefined;
    if (!row) return null;
    this.db.prepare('UPDATE takedown_requests SET status = ? WHERE id = ?').run(status, id);
    if (status === 'approved') {
      this.db.prepare('UPDATE documents SET dead = 1 WHERE url = ? OR url LIKE ?').run(row.targetUrl, `${row.targetUrl}%`);
      this.clearCache();
    }
    return { ...row, status };
  }

  // --- Ranking Config ---
  public getRankingConfig(): RankingConfig {
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get('ranking_config') as { value_json: string } | undefined;
    if (!row) return { ...DEFAULT_RANKING_CONFIG };
    try {
      return { ...DEFAULT_RANKING_CONFIG, ...JSON.parse(row.value_json) };
    } catch {
      return { ...DEFAULT_RANKING_CONFIG };
    }
  }

  public setRankingConfig(config: RankingConfig): RankingConfig {
    this.db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run('ranking_config', JSON.stringify(config));
    this.clearCache();
    return config;
  }

  public getOverview(options: {
    localIndexEnabled: boolean;
    serperConfigured: boolean;
    tavilyConfigured: boolean;
    youtubeConfigured: boolean;
    geminiConfigured: boolean;
    geminiModel?: string;
  }): AdminOverview {
    const docCount = (this.db.prepare('SELECT COUNT(*) AS c FROM documents WHERE dead = 0').get() as { c: number }).c;
    const cacheEntries = (this.db.prepare('SELECT COUNT(*) AS c FROM search_cache WHERE expires_at > ?').get(Date.now()) as { c: number }).c;
    const domainCount = (this.db.prepare('SELECT COUNT(*) AS c FROM domains').get() as { c: number }).c;
    const blockedCount = (this.db.prepare('SELECT COUNT(*) AS c FROM domains WHERE blocked = 1').get() as { c: number }).c;
    const queued = (this.db.prepare("SELECT COUNT(*) AS c FROM frontier WHERE status = 'queued'").get() as { c: number }).c;
    const done = (this.db.prepare("SELECT COUNT(*) AS c FROM frontier WHERE status = 'done'").get() as { c: number }).c;
    const failed = (this.db.prepare("SELECT COUNT(*) AS c FROM frontier WHERE status IN ('failed', 'dead')").get() as { c: number }).c;
    const totalQueries = (this.db.prepare('SELECT COUNT(*) AS c FROM query_logs').get() as { c: number }).c;
    const zeroResults = (this.db.prepare('SELECT COUNT(*) AS c FROM query_logs WHERE result_count = 0').get() as { c: number }).c;
    const pendingTd = (this.db.prepare("SELECT COUNT(*) AS c FROM takedown_requests WHERE status = 'pending'").get() as { c: number }).c;
    const fbUp = (this.db.prepare("SELECT COUNT(*) AS c FROM ai_feedback WHERE vote = 'up'").get() as { c: number }).c;
    const fbDown = (this.db.prepare("SELECT COUNT(*) AS c FROM ai_feedback WHERE vote = 'down'").get() as { c: number }).c;

    const latencies = (this.db.prepare('SELECT latency_ms FROM query_logs ORDER BY timestamp DESC LIMIT 200').all() as Array<{ latency_ms: number }>)
      .map((r) => r.latency_ms)
      .sort((a, b) => a - b);
    const p95 = latencies.length > 0 ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : 0;

    return {
      localIndexEnabled: options.localIndexEnabled,
      localIndexSize: docCount,
      cacheEntries,
      domainCount,
      blockedDomainCount: blockedCount,
      frontierQueued: queued,
      frontierDone: done,
      frontierFailed: failed,
      crawlerRunning: this.crawlerRunning,
      totalQueries,
      zeroResultCount: zeroResults,
      p95LatencyMs: Math.round(p95 * 10) / 10,
      feedbackUp: fbUp,
      feedbackDown: fbDown,
      pendingTakedowns: pendingTd,
      serperConfigured: options.serperConfigured,
      tavilyConfigured: options.tavilyConfigured,
      youtubeConfigured: options.youtubeConfigured,
      geminiConfigured: options.geminiConfigured,
      ...(options.geminiModel ? { geminiModel: options.geminiModel } : {}),
    };
  }
}
