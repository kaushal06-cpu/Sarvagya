export type FileType = 'html' | 'pdf';
export type SearchTab = 'all' | 'images' | 'videos' | 'news' | 'maps' | 'ai';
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

export type SourceOrigin =
  | 'serper'
  | 'tavily'
  | 'wikipedia'
  | 'youtube'
  | 'gdelt'
  | 'local'
  | 'web';

export interface SourceFetchStatus {
  id: 'serper' | 'tavily' | 'wikipedia' | 'youtube' | 'gdelt' | 'local';
  label: string;
  status: 'pending' | 'ok' | 'timeout' | 'error' | 'skipped' | 'not_configured';
  count: number;
  latencyMs: number;
  error?: string;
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
  sourceOrigin: SourceOrigin;
  sourcesUsed?: SourceOrigin[];
  score?: number;
  rrfScore?: number;
  bm25Score?: number;
}

export interface ImageResultItem {
  id: string;
  title: string;
  imageUrl: string;
  sourceUrl: string;
  domain: string;
  description?: string;
  sourceOrigin?: SourceOrigin;
}

export interface VideoResultItem {
  id: string;
  videoId?: string;
  title: string;
  url: string;
  domain: string;
  channelTitle?: string;
  duration?: string;
  viewCount?: string;
  thumbnailUrl?: string;
  snippet: string;
  publishedAt?: string;
  sourceOrigin?: SourceOrigin;
}

export interface NewsResultItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt?: string;
  thumbnailUrl?: string;
  sourceOrigin?: SourceOrigin;
}

export interface MapPlace {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  type?: string;
  category?: string;
  address?: Record<string, string>;
}

export interface KnowledgePanelData {
  title: string;
  subtitle?: string;
  summary: string;
  facts: Array<{ label: string; value: string }>;
  sourceUrl?: string;
  sourceDomain?: string;
}

export interface SetupServiceStatus {
  id: string;
  name: string;
  envVar: string;
  required: boolean;
  status: 'ok' | 'missing' | 'invalid' | 'keyless';
  message: string;
  detail?: string;
  testable?: boolean;
}

export interface SetupKeyTestResult {
  id: string;
  ok: boolean;
  latencyMs: number;
  message: string;
  detail?: string;
  fallbackOk?: boolean;
  checkedAt: string;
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
  resultsLatencyMs: number;
  firstResultLatencyMs?: number;
  aiLatencyMs?: number;
  cached: boolean;
  isLiveQuery?: boolean;
  isPlaceQuery?: boolean;
  placeQuery?: string;
  searchProvider:
    | 'multi'
    | 'serper'
    | 'tavily'
    | 'youtube'
    | 'gdelt'
    | 'wikipedia-fallback'
    | 'wikipedia'
    | 'local-only'
    | 'none';
  streamingSources?: boolean;
  allSourcesTimedOut?: boolean;
  sourceStatuses?: SourceFetchStatus[];
  fallbackReason?: string;
  searchError?: string;
  videoError?: string;
  aiModelUsed?: string;
  aiFallbackNotice?: string;
  instantAnswer: InstantAnswer | null;
  sources: SourceResult[];
  images: ImageResultItem[];
  videos: VideoResultItem[];
  news: NewsResultItem[];
  knowledgePanel?: KnowledgePanelData | null;
  relatedSearches?: string[];
  peopleAlsoAsk?: string[];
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

export interface BookmarkEntry {
  id: string;
  url: string;
  title: string;
  domain: string;
  snippet?: string;
  savedAt: string;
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
  serperConfigured: boolean;
  tavilyConfigured: boolean;
  youtubeConfigured: boolean;
  geminiConfigured: boolean;
  geminiModel?: string;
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
