export type FileType = 'html' | 'pdf';
export type SearchTab = 'all' | 'images' | 'videos' | 'news';
export type DateFilter = 'any' | 'day' | 'week' | 'month' | 'year';

export interface RankingConfig {
  titleBoost: number;
  headingsBoost: number;
  urlBoost: number;
  anchorBoost: number;
  bodyBoost: number;
  pagerankWeight: number;
  freshnessWeight: number;
  freshnessHalfLifeDays: number;
  spamPenaltyWeight: number;
  maxPerDomain: number;
  bm25K1: number;
  bm25B: number;
}

export interface SearchDocument {
  id: string;
  url: string;
  urlHash: string;
  canonicalUrl: string;
  domain: string;
  title: string;
  description: string;
  headings: string[];
  body: string;
  anchorText: string;
  fileType: FileType;
  publishedAt: string;
  crawledAt: string;
  pagerank: number;
  spamScore: number;
  safeFlag: boolean;
  isNews: boolean;
  contentHash: string;
  simhash: string;
  dead: boolean;
}

export interface SourceResult {
  index: number; // 1-based citation number
  id: string;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt?: string;
  faviconUrl?: string;
  imageUrl?: string;
  sourceOrigin: 'web' | 'local';
  score?: number;
}

export interface ImageResultItem {
  id: string;
  title: string;
  imageUrl: string;
  sourceUrl: string;
  domain: string;
  description?: string;
}

export interface VideoResultItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  thumbnailUrl?: string;
  snippet: string;
  publishedAt?: string;
}

export interface NewsResultItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt?: string;
  thumbnailUrl?: string;
}

export interface LinkEdge {
  sourceDocId: string;
  targetUrlHash: string;
  anchorText: string;
}

export interface DomainRule {
  domain: string;
  blocked: boolean;
  reason: string;
  crawlDelayMs: number;
  robotsTxt: string;
  robotsFetchedAt: string;
  pageCount: number;
  lastCrawledAt: string | null;
}

export type FrontierStatus = 'queued' | 'fetching' | 'done' | 'failed' | 'dead' | 'blocked';

export interface FrontierItem {
  id: string;
  url: string;
  urlHash: string;
  domain: string;
  priority: number;
  depth: number;
  status: FrontierStatus;
  retries: number;
  httpStatus?: number;
  errorMessage?: string;
  nextRecrawlAt: string;
  updatedAt: string;
}

export interface CrawlError {
  id: string;
  url: string;
  domain: string;
  reason: string;
  httpStatus?: number;
  timestamp: string;
}

export interface TakedownRequest {
  id: string;
  targetUrl: string;
  requesterEmail: string;
  reason: 'copyright' | 'privacy' | 'malware' | 'defamation' | 'other';
  details: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

export interface InstantAnswer {
  type: 'calculator' | 'unit' | 'time';
  label: string;
  expression: string;
  result: string;
  detail: string;
}

export interface SearchMetaPayload {
  query: string;
  tab: SearchTab;
  rewrittenQueries: string[];
  detectedStyle: string;
  totalResults: number;
  latencyMs: number;
  cached: boolean;
  searchProvider: 'tavily' | 'local-only' | 'none';
  searchError?: string;
  instantAnswer: InstantAnswer | null;
  sources: SourceResult[];
  images: ImageResultItem[];
  videos: VideoResultItem[];
  news: NewsResultItem[];
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  createdAt: string;
}

export interface LocalHistoryEntry {
  id: string;
  query: string;
  tab: SearchTab;
  timestamp: string;
}

export interface AdminOverview {
  localIndexEnabled: boolean;
  localIndexSize: number;
  cacheEntries: number;
  domainCount: number;
  blockedDomainCount: number;
  frontierQueued: number;
  frontierDone: number;
  frontierFailed: number;
  crawlerRunning: boolean;
  totalQueries: number;
  zeroResultCount: number;
  p95LatencyMs: number;
  feedbackUp: number;
  feedbackDown: number;
  pendingTakedowns: number;
  tavilyConfigured: boolean;
  geminiConfigured: boolean;
  geminiModel: string;
}

export const DEFAULT_RANKING_CONFIG: RankingConfig = {
  titleBoost: 3.4,
  headingsBoost: 2.0,
  urlBoost: 1.8,
  anchorBoost: 1.5,
  bodyBoost: 1.0,
  pagerankWeight: 2.2,
  freshnessWeight: 0.75,
  freshnessHalfLifeDays: 180,
  spamPenaltyWeight: 3.0,
  maxPerDomain: 2,
  bm25K1: 1.2,
  bm25B: 0.75,
};
