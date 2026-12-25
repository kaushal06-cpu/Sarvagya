import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { computePageRank, SarvagyaIndex } from '../src/lib/ranking';
import { extractDomain, normalizeUrl } from '../src/lib/urlSafety';
import {
  DEFAULT_RANKING_CONFIG,
  type AdminOverview,
  type CrawlError,
  type DomainRule,
  type FrontierItem,
  type LinkEdge,
  type MediaItem,
  type QueryLog,
  type RankingConfig,
  type SearchDocument,
  type SearchHistoryEntry,
  type SearchResponse,
  type SearchTab,
  type TakedownRequest,
  type UserProfile,
} from '../src/lib/types';
import { crawlSingleUrl, sha256Hex } from './crawler';
import { buildSeedData } from './seedData';

interface StoredUser {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  passwordHash: string;
  passwordSalt: string;
  historyEnabled: boolean;
  createdAt: string;
}

interface SessionRecord {
  tokenHash: string;
  userId: string;
  role: 'user' | 'admin';
  expiresAt: number;
}

interface PersistedState {
  version: number;
  indexGeneration: number;
  lastReindexAt: string;
  lastPageRankAt: string;
  crawlerRunning: boolean;
  adminCredentialHash?: string;
  adminCredentialSalt?: string;
  documents: SearchDocument[];
  linkEdges: LinkEdge[];
  mediaItems: MediaItem[];
  domains: DomainRule[];
  frontier: FrontierItem[];
  crawlErrors: CrawlError[];
  queryLogs: QueryLog[];
  takedownRequests: TakedownRequest[];
  rankingConfig: RankingConfig;
  users: StoredUser[];
  historyByUser: Record<string, SearchHistoryEntry[]>;
}

const DATA_DIR = path.resolve(process.env.SARVAGYA_DATA_DIR || './data');
const STORE_PATH = path.resolve(DATA_DIR, 'sarvagya-store.json');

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

export class SarvagyaStore {
  public state: PersistedState;
  public activeAlias = 'sarvagya_docs_live';
  public liveIndex: SarvagyaIndex;
  private sessions = new Map<string, SessionRecord>();
  private queryCache = new Map<string, { expiresAt: number; payload: SearchResponse }>();
  private cacheHits = 0;
  private cacheTotal = 0;
  private rateBuckets = new Map<string, { count: number; resetAt: number }>();
  private domainLastFetch = new Map<string, number>();

  constructor() {
    this.state = this.loadOrSeed();
    this.recomputePageRankInternal();
    this.liveIndex = this.buildPhysicalIndex(this.state.indexGeneration);
  }

  private loadOrSeed(): PersistedState {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw) as PersistedState;
        if (Array.isArray(parsed.documents) && parsed.documents.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Rebuild cleanly from seed corpus on unreadable file
    }

    const seeded = buildSeedData();
    const nowIso = new Date().toISOString();
    const fresh: PersistedState = {
      version: 1,
      indexGeneration: 1,
      lastReindexAt: nowIso,
      lastPageRankAt: nowIso,
      crawlerRunning: false,
      documents: seeded.documents,
      linkEdges: seeded.linkEdges,
      mediaItems: seeded.mediaItems,
      domains: seeded.domains,
      frontier: seeded.frontier,
      crawlErrors: [],
      queryLogs: seeded.queryLogs,
      takedownRequests: [],
      rankingConfig: { ...DEFAULT_RANKING_CONFIG },
      users: [],
      historyByUser: {},
    };
    this.persistSync(fresh);
    return fresh;
  }

  private persistSync(snapshot: PersistedState = this.state): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${STORE_PATH}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
      fs.renameSync(tmp, STORE_PATH);
    } catch (err) {
      console.error('Failed to persist Sarvagya store:', err);
    }
  }

  public save(): void {
    this.persistSync(this.state);
  }

  private buildPhysicalIndex(generation: number): SarvagyaIndex {
    return new SarvagyaIndex(`sarvagya_docs_v${generation}`, this.state.documents);
  }

  /**
   * Zero-downtime alias swap: builds new physical index generation in memory,
   * recomputes PageRank, flips pointer atomically, and flushes cache.
   */
  public zeroDowntimeReindex(): { activeIndex: string; docCount: number; durationMs: number } {
    const start = performance.now();
    this.recomputePageRankInternal();
    const nextGen = this.state.indexGeneration + 1;
    const nextIndex = this.buildPhysicalIndex(nextGen);

    // Atomic alias flip
    this.liveIndex = nextIndex;
    this.state.indexGeneration = nextGen;
    this.state.lastReindexAt = new Date().toISOString();
    this.queryCache.clear();
    this.save();

    return {
      activeIndex: nextIndex.indexName,
      docCount: nextIndex.docs.length,
      durationMs: Math.round((performance.now() - start) * 100) / 100,
    };
  }

  private recomputePageRankInternal(): void {
    const scores = computePageRank(this.state.documents, this.state.linkEdges, 0.85, 18);
    for (const doc of this.state.documents) {
      doc.pagerank = scores.get(doc.id) ?? 0.25;
    }
    this.state.lastPageRankAt = new Date().toISOString();
  }

  public getBlockedDomainSet(): Set<string> {
    const set = new Set<string>();
    for (const d of this.state.domains) {
      if (d.blocked) set.add(d.domain);
    }
    return set;
  }

  public getCachedSearch(key: string): SearchResponse | null {
    this.cacheTotal += 1;
    const entry = this.queryCache.get(key);
    if (entry && entry.expiresAt > Date.now()) {
      this.cacheHits += 1;
      return { ...entry.payload, cached: true };
    }
    if (entry) this.queryCache.delete(key);
    return null;
  }

  public setCachedSearch(key: string, payload: SearchResponse, ttlMs = 30000): void {
    if (this.queryCache.size > 200) {
      const oldestKey = this.queryCache.keys().next().value;
      if (oldestKey) this.queryCache.delete(oldestKey);
    }
    this.queryCache.set(key, { expiresAt: Date.now() + ttlMs, payload });
  }

  public clearCache(): void {
    this.queryCache.clear();
  }

  public checkRateLimit(bucketKey: string, limit = 60, windowMs = 60000): boolean {
    const now = Date.now();
    const existing = this.rateBuckets.get(bucketKey);
    if (!existing || existing.resetAt <= now) {
      this.rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (existing.count >= limit) return false;
    existing.count += 1;
    return true;
  }

  public logQuery(query: string, language: string, resultCount: number, latencyMs: number): void {
    const clean = query.trim().slice(0, 120);
    if (!clean) return;
    this.state.queryLogs.unshift({
      id: `ql-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      query: clean,
      language,
      resultCount,
      latencyMs,
      timestamp: new Date().toISOString(),
    });
    if (this.state.queryLogs.length > 500) {
      this.state.queryLogs.length = 500;
    }
    this.save();
  }

  // --- Auth & Admin Credential Management (scrypt + server-verified Bearer token) ---

  public isAdminConfigured(): boolean {
    return Boolean(
      (process.env.SARVAGYA_ADMIN_PASSCODE && process.env.SARVAGYA_ADMIN_PASSCODE.trim().length > 0) ||
      this.state.adminCredentialHash,
    );
  }

  public claimFirstRunAdminPasscode(passcode: string): boolean {
    if (this.isAdminConfigured()) return false;
    const { hash, salt } = hashPassword(passcode);
    this.state.adminCredentialHash = hash;
    this.state.adminCredentialSalt = salt;
    this.save();
    return true;
  }

  public verifyAdminPasscode(passcode: string): boolean {
    const envPass = process.env.SARVAGYA_ADMIN_PASSCODE?.trim();
    if (envPass) {
      const a = Buffer.from(passcode);
      const b = Buffer.from(envPass);
      return a.length === b.length && timingSafeEqual(a, b);
    }
    if (this.state.adminCredentialHash && this.state.adminCredentialSalt) {
      return verifyPassword(passcode, this.state.adminCredentialHash, this.state.adminCredentialSalt);
    }
    return false;
  }

  public createSession(userId: string, role: 'user' | 'admin'): string {
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(rawToken);
    this.sessions.set(tokenHash, {
      tokenHash,
      userId,
      role,
      expiresAt: Date.now() + 24 * 3600 * 1000,
    });
    return rawToken;
  }

  public getSession(rawToken: string | undefined): SessionRecord | null {
    if (!rawToken) return null;
    const tokenHash = sha256Hex(rawToken);
    const rec = this.sessions.get(tokenHash);
    if (!rec || rec.expiresAt <= Date.now()) {
      if (rec) this.sessions.delete(tokenHash);
      return null;
    }
    return rec;
  }

  public revokeSession(rawToken: string | undefined): void {
    if (!rawToken) return;
    this.sessions.delete(sha256Hex(rawToken));
  }

  public registerUser(email: string, name: string, password: string): UserProfile | { error: string } {
    const lower = email.trim().toLowerCase();
    if (this.state.users.some((u) => u.email === lower)) {
      return { error: 'An account with this email already exists.' };
    }
    const { hash, salt } = hashPassword(password);
    const user: StoredUser = {
      id: `usr-${Date.now()}-${randomBytes(3).toString('hex')}`,
      email: lower,
      name: name.trim().slice(0, 60),
      role: 'user',
      passwordHash: hash,
      passwordSalt: salt,
      historyEnabled: true,
      createdAt: new Date().toISOString(),
    };
    this.state.users.push(user);
    this.state.historyByUser[user.id] = [];
    this.save();
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      historyEnabled: user.historyEnabled,
      createdAt: user.createdAt,
    };
  }

  public authenticateUser(email: string, password: string): UserProfile | null {
    const lower = email.trim().toLowerCase();
    const user = this.state.users.find((u) => u.email === lower);
    if (!user) return null;
    if (!verifyPassword(password, user.passwordHash, user.passwordSalt)) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      historyEnabled: user.historyEnabled,
      createdAt: user.createdAt,
    };
  }

  public getUserById(userId: string): UserProfile | null {
    if (userId === 'admin-operator') {
      return {
        id: 'admin-operator',
        email: 'admin@sarvagya.local',
        name: 'Sarvagya Operator',
        role: 'admin',
        historyEnabled: false,
        createdAt: this.state.lastReindexAt,
      };
    }
    const user = this.state.users.find((u) => u.id === userId);
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      historyEnabled: user.historyEnabled,
      createdAt: user.createdAt,
    };
  }

  public recordUserHistory(userId: string, query: string, tab: SearchTab): void {
    const user = this.state.users.find((u) => u.id === userId);
    if (!user || !user.historyEnabled) return;
    const clean = query.trim();
    if (!clean) return;
    const list = this.state.historyByUser[userId] ?? [];
    list.unshift({
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      query: clean,
      tab,
      timestamp: new Date().toISOString(),
    });
    this.state.historyByUser[userId] = list.slice(0, 100);
    this.save();
  }

  public setHistoryEnabled(userId: string, enabled: boolean): boolean {
    const user = this.state.users.find((u) => u.id === userId);
    if (!user) return false;
    user.historyEnabled = enabled;
    this.save();
    return true;
  }

  public clearUserHistory(userId: string): void {
    this.state.historyByUser[userId] = [];
    this.save();
  }

  // --- Crawler Frontier & Live Batch Worker ---

  public enqueueUrl(rawUrl: string, priority = 80, depth = 0): FrontierItem | { error: string } {
    const normalized = normalizeUrl(rawUrl);
    if (!normalized) return { error: 'Invalid URL (only http/https supported)' };
    const domain = extractDomain(normalized);
    if (this.getBlockedDomainSet().has(domain)) {
      return { error: `Domain ${domain} is currently blocked` };
    }
    const urlHash = sha256Hex(normalized);
    const existing = this.state.frontier.find((f) => f.urlHash === urlHash);
    if (existing) {
      existing.priority = Math.max(existing.priority, priority);
      existing.status = 'queued';
      existing.updatedAt = new Date().toISOString();
      this.save();
      return existing;
    }

    const item: FrontierItem = {
      id: `fr-${Date.now()}-${randomBytes(3).toString('hex')}`,
      url: normalized,
      urlHash,
      domain,
      priority,
      depth,
      status: 'queued',
      retries: 0,
      nextRecrawlAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.state.frontier.unshift(item);
    if (!this.state.domains.some((d) => d.domain === domain)) {
      this.state.domains.push({
        domain,
        blocked: false,
        reason: '',
        crawlDelayMs: 1200,
        robotsTxt: '',
        robotsFetchedAt: '',
        pageCount: 0,
        lastCrawledAt: null,
      });
    }
    this.save();
    return item;
  }

  public async processFrontierStep(batchSize = 2): Promise<{ processed: number; indexed: number }> {
    const blocked = this.getBlockedDomainSet();
    const candidates = this.state.frontier
      .filter((f) => f.status === 'queued' && !blocked.has(f.domain))
      .sort((a, b) => b.priority - a.priority)
      .slice(0, batchSize);

    let processed = 0;
    let indexed = 0;

    for (const item of candidates) {
      const domainRule = this.state.domains.find((d) => d.domain === item.domain);
      const lastHit = this.domainLastFetch.get(item.domain) ?? 0;
      const minGap = domainRule?.crawlDelayMs ?? 1200;
      if (Date.now() - lastHit < minGap) continue;

      item.status = 'fetching';
      item.updatedAt = new Date().toISOString();
      this.domainLastFetch.set(item.domain, Date.now());
      processed += 1;

      const existingHashes = new Set(this.state.documents.map((d) => d.contentHash));
      const existingSimHashes = this.state.documents.map((d) => d.simhash);
      const outcome = await crawlSingleUrl(item.url, existingHashes, existingSimHashes, domainRule?.robotsTxt);

      item.httpStatus = outcome.httpStatus;
      item.updatedAt = new Date().toISOString();

      if (domainRule) {
        if (outcome.robotsTxt) {
          domainRule.robotsTxt = outcome.robotsTxt;
          domainRule.robotsFetchedAt = new Date().toISOString();
        }
        if (outcome.crawlDelayMs) domainRule.crawlDelayMs = outcome.crawlDelayMs;
        domainRule.lastCrawledAt = new Date().toISOString();
      }

      if (outcome.status === 'indexed' && outcome.document) {
        const idx = this.state.documents.findIndex((d) => d.urlHash === outcome.document!.urlHash);
        if (idx >= 0) this.state.documents[idx] = outcome.document;
        else this.state.documents.unshift(outcome.document);

        this.state.linkEdges.push(...outcome.linkEdges);
        this.state.mediaItems.push(...outcome.mediaItems);
        if (domainRule) domainRule.pageCount += 1;
        item.status = 'done';
        item.nextRecrawlAt = new Date(Date.now() + 7 * 86400000).toISOString();
        indexed += 1;

        for (const discovered of outcome.discoveredUrls.slice(0, 6)) {
          if (this.state.frontier.length < 300) {
            this.enqueueUrl(discovered, Math.max(10, item.priority - 10), item.depth + 1);
          }
        }
      } else if (outcome.status === 'dead') {
        item.status = 'dead';
        item.errorMessage = outcome.errorMessage;
        const deadDoc = this.state.documents.find((d) => d.urlHash === item.urlHash);
        if (deadDoc) deadDoc.dead = true;
      } else if (outcome.status === 'duplicate' || outcome.status === 'noindex') {
        item.status = 'done';
        item.errorMessage = outcome.errorMessage;
      } else {
        item.retries += 1;
        item.status = item.retries >= 3 ? 'failed' : 'queued';
        item.errorMessage = outcome.errorMessage;
        this.state.crawlErrors.unshift({
          id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          url: item.url,
          domain: item.domain,
          reason: outcome.errorMessage || 'Crawl error',
          httpStatus: outcome.httpStatus,
          timestamp: new Date().toISOString(),
        });
        if (this.state.crawlErrors.length > 100) this.state.crawlErrors.length = 100;
      }
    }

    if (indexed > 0) {
      this.zeroDowntimeReindex();
    } else if (processed > 0) {
      this.save();
    }

    return { processed, indexed };
  }

  public getOverview(): AdminOverview {
    const latencies = this.state.queryLogs.map((l) => l.latencyMs).sort((a, b) => a - b);
    const p95Idx = latencies.length > 0 ? Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95)) : 0;
    return {
      indexAlias: this.activeAlias,
      activeIndex: this.liveIndex.indexName,
      indexSize: this.liveIndex.docs.length,
      mediaSize: this.state.mediaItems.length,
      domainCount: this.state.domains.length,
      blockedDomainCount: this.state.domains.filter((d) => d.blocked).length,
      frontierQueued: this.state.frontier.filter((f) => f.status === 'queued').length,
      frontierDone: this.state.frontier.filter((f) => f.status === 'done').length,
      frontierFailed: this.state.frontier.filter((f) => f.status === 'failed' || f.status === 'dead').length,
      crawlerRunning: this.state.crawlerRunning,
      totalQueries: this.state.queryLogs.length,
      zeroResultCount: this.state.queryLogs.filter((q) => q.resultCount === 0).length,
      p95LatencyMs: latencies[p95Idx] ?? 0,
      cacheHitRate: this.cacheTotal > 0 ? Math.round((this.cacheHits / this.cacheTotal) * 1000) / 10 : 0,
      pendingTakedowns: this.state.takedownRequests.filter((t) => t.status === 'pending').length,
      lastReindexAt: this.state.lastReindexAt,
      lastPageRankAt: this.state.lastPageRankAt,
    };
  }
}
