export type LanguageCode = 'en' | 'hi' | 'gu';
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
  language: LanguageCode;
  fileType: FileType;
  faviconLabel: string;
  faviconColor: string;
  publishedAt: string;
  crawledAt: string;
  pagerank: number;
  spamScore: number;
  safeFlag: boolean;
  isNews: boolean;
  contentHash: string;
  simhash: string;
  dead: boolean;
  thumbnailUrl?: string;
}

export interface MediaItem {
  id: string;
  documentId: string;
  kind: 'image' | 'video' | 'news';
  title: string;
  description: string;
  sourceUrl: string;
  domain: string;
  thumbnailUrl: string;
  altText: string;
  language: LanguageCode;
  publishedAt: string;
  duration?: string;
  dimensions?: string;
  safeFlag: boolean;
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

export interface QueryLog {
  id: string;
  query: string;
  language: string;
  resultCount: number;
  latencyMs: number;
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

export interface ScoreFieldContribution {
  field: 'title' | 'headings' | 'url' | 'anchorText' | 'body';
  rawBm25: number;
  boost: number;
  weighted: number;
  matchedTerms: string[];
}

export interface ScoreExplanation {
  totalScore: number;
  bm25Total: number;
  fieldContributions: ScoreFieldContribution[];
  pagerankRaw: number;
  pagerankContribution: number;
  freshnessRaw: number;
  freshnessContribution: number;
  spamRaw: number;
  spamPenalty: number;
  phraseMatchBoost: number;
}

export interface SnippetSegment {
  text: string;
  highlighted: boolean;
}

export interface SearchResultItem {
  id: string;
  url: string;
  domain: string;
  title: string;
  titleSegments: SnippetSegment[];
  snippetSegments: SnippetSegment[];
  language: LanguageCode;
  fileType: FileType;
  publishedAt: string;
  faviconLabel: string;
  faviconColor: string;
  thumbnailUrl?: string;
  isNews: boolean;
  safeFlag: boolean;
  explanation?: ScoreExplanation;
}

export interface InstantAnswer {
  type: 'calculator' | 'unit' | 'time';
  label: string;
  expression: string;
  result: string;
  detail: string;
}

export interface SearchResponse {
  query: string;
  tab: SearchTab;
  totalResults: number;
  page: number;
  pageSize: number;
  totalPages: number;
  latencyMs: number;
  cached: boolean;
  didYouMean: string | null;
  activeAlias: string;
  activeIndex: string;
  appliedOperators: {
    phrases: string[];
    excludes: string[];
    sites: string[];
    filetypes: FileType[];
    hasOr: boolean;
  };
  instantAnswer: InstantAnswer | null;
  relatedSearches: string[];
  results: SearchResultItem[];
  mediaResults: MediaItem[];
}

export interface ParsedQuery {
  raw: string;
  phrases: string[];
  excludes: string[];
  sites: string[];
  filetypes: FileType[];
  orGroups: string[][];
  positiveTerms: string[];
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  historyEnabled: boolean;
  createdAt: string;
}

export interface SearchHistoryEntry {
  id: string;
  query: string;
  tab: SearchTab;
  timestamp: string;
}

export interface NDCGQueryResult {
  query: string;
  language: LanguageCode;
  ndcgAt10: number;
  topReturnedUrl: string;
  relevantCount: number;
}

export interface AdminOverview {
  indexAlias: string;
  activeIndex: string;
  indexSize: number;
  mediaSize: number;
  domainCount: number;
  blockedDomainCount: number;
  frontierQueued: number;
  frontierDone: number;
  frontierFailed: number;
  crawlerRunning: boolean;
  totalQueries: number;
  zeroResultCount: number;
  p95LatencyMs: number;
  cacheHitRate: number;
  pendingTakedowns: number;
  lastReindexAt: string;
  lastPageRankAt: string;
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
