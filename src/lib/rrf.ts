import { extractSignificantTerms } from './relevance';
import type { SourceResult } from './types';

const HINGLISH_HINTS = new Set([
  'kya', 'hai', 'hain', 'kaise', 'kab', 'kaha', 'kahan', 'kyu', 'kyun',
  'batao', 'bataiye', 'karo', 'kare', 'chahiye', 'kitna', 'kitni', 'kitne',
  'kaisa', 'kaisi', 'aaj', 'kal', 'abhi', 'mein', 'me', 'ka', 'ki', 'ke',
  'se', 'par', 'aur', 'nahi', 'nahin', 'fayde', 'mausam', 'baje', 'hua',
  'matlab', 'samjhao', 'chhe', 'che', 'kem', 'aaje', 'khabar', 'kaho',
]);

const AUTHORITATIVE_DOMAINS = [
  '.gov', '.edu', '.ac.in', '.nic.in', 'wikipedia.org', 'britannica.com',
  'nature.com', 'science.org', 'arxiv.org', 'mdn.dev', 'developer.mozilla.org',
  'who.int', 'nasa.gov', 'isro.gov.in', 'reuters.com', 'apnews.com', 'bbc.com',
  'github.com', 'stackoverflow.com', 'openstreetmap.org',
];

/**
 * Decides whether spending a parallel Gemini query-rewrite call is genuinely helpful.
 * Clean, specific English queries skip rewriting to save latency and credits.
 */
export function shouldRewriteQuery(rawQuery: string): boolean {
  const q = rawQuery.trim();
  if (!q) return false;

  // Non-ASCII scripts (Hindi, Gujarati, CJK, Arabic, Cyrillic, etc.)
  if (/[^\x00-\x7F]/.test(q)) return true;

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  // Very short/vague queries or long conversational questions
  if (words.length <= 2) return false;
  if (words.some((w) => HINGLISH_HINTS.has(w))) return true;
  if (q.includes('?') || /^(how|why|what|when|which|where|can|should|explain|tell me)\b/i.test(q)) {
    return words.length >= 6;
  }
  // Likely typos: repeated triple letters or odd vowel-less clusters
  if (/(.)\1{2,}/i.test(q)) return true;
  if (words.some((w) => w.length >= 7 && !/[aeiouy]/i.test(w))) return true;

  return false;
}

/**
 * Queries whose answers change minute-to-minute must NEVER be served from stale cache.
 */
export function isLiveTimeSensitiveQuery(rawQuery: string): boolean {
  const q = rawQuery.toLowerCase().trim();
  return /\b(time|clock|date today|today|weather|mausam|havaman|temperature|forecast|price|stock|sensex|nifty|gold rate|crypto|bitcoin|usd to|eur to|inr|exchange rate|live score|score|breaking|latest|right now|abhi|kitne baje|baje|stopwatch|timer|alarm|news)\b/i.test(
    q,
  );
}

/**
 * Detects whether a query looks like a geographic/place search where an embedded map adds value.
 */
export function extractPlaceQuery(rawQuery: string): string | null {
  const q = rawQuery.trim();
  if (q.length < 2 || q.length > 90) return null;
  if (/^(what|how|why|when|define|meaning|translate|timer|stopwatch|\d+\s*[-+*/^])/i.test(q)) {
    return null;
  }

  if (/\b(near me|nearby|directions?|route to|map of|location of|address of|restaurants? in|cafes? in|hotels? in|hospitals? in|parks? in|airport|station|museum|temple|stepwell|mall|beach|lake)\b/i.test(q)) {
    return q.replace(/\b(map of|location of|address of)\b/gi, '').trim() || q;
  }
  return null;
}

function canonicalKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '').toLowerCase()}${u.search}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

function freshnessBoost(publishedAt?: string): number {
  if (!publishedAt) return 0;
  const t = new Date(publishedAt).getTime();
  if (Number.isNaN(t)) return 0;
  const ageDays = Math.max(0, (Date.now() - t) / 86_400_000);
  if (ageDays <= 1) return 0.012;
  if (ageDays <= 7) return 0.008;
  if (ageDays <= 30) return 0.004;
  if (ageDays <= 365) return 0.001;
  return 0;
}

function sourceQualityBoost(source: SourceResult): number {
  let boost = 0;
  if (source.url.startsWith('https://')) boost += 0.003;
  const lowerDomain = source.domain.toLowerCase();
  if (AUTHORITATIVE_DOMAINS.some((suffix) => lowerDomain.endsWith(suffix) || lowerDomain.includes(suffix))) {
    boost += 0.01;
  }
  if (source.snippet.length >= 100) boost += 0.003;
  return boost;
}

/**
 * Merges multiple ranked result lists using Reciprocal Rank Fusion (RRF),
 * then applies relevance, freshness, and source quality boosts, deduplicates
 * canonical URLs, and caps repeated results from a single domain.
 */
export function mergeWithRRF(
  lists: SourceResult[][],
  query: string,
  options: { k?: number; maxPerDomain?: number; maxResults?: number } = {},
): SourceResult[] {
  const { k = 60, maxPerDomain = 3, maxResults = 12 } = options;
  const queryTerms = extractSignificantTerms(query);

  const merged = new Map<string, { item: SourceResult; rrf: number; bonus: number }>();

  for (const list of lists) {
    list.forEach((item, idx) => {
      const key = canonicalKey(item.url);
      const contrib = 1 / (k + idx + 1);
      const existing = merged.get(key);
      if (existing) {
        existing.rrf += contrib;
        // Prefer richer snippet/date if present
        if (!existing.item.publishedAt && item.publishedAt) existing.item.publishedAt = item.publishedAt;
        if (item.snippet.length > existing.item.snippet.length) existing.item.snippet = item.snippet;
        if (!existing.item.faviconUrl && item.faviconUrl) existing.item.faviconUrl = item.faviconUrl;
      } else {
        const hayTitle = item.title.toLowerCase();
        const hayBody = `${item.title} ${item.snippet} ${item.url}`.toLowerCase();
        let relevance = 0;
        if (queryTerms.length > 0) {
          let titleHits = 0;
          let bodyHits = 0;
          for (const t of queryTerms) {
            if (hayTitle.includes(t)) titleHits += 1;
            if (hayBody.includes(t)) bodyHits += 1;
          }
          relevance = (titleHits / queryTerms.length) * 0.016 + (bodyHits / queryTerms.length) * 0.01;
        }
        const upstream = typeof item.score === 'number' ? Math.min(0.015, item.score * 0.015) : 0;
        const bonus = relevance + upstream + freshnessBoost(item.publishedAt) + sourceQualityBoost(item);
        merged.set(key, { item: { ...item }, rrf: contrib, bonus });
      }
    });
  }

  const ranked = Array.from(merged.values())
    .map((entry) => ({
      ...entry.item,
      rrfScore: Math.round((entry.rrf + entry.bonus) * 10000) / 10000,
    }))
    .sort((a, b) => (b.rrfScore ?? 0) - (a.rrfScore ?? 0));

  const domainCounts = new Map<string, number>();
  const finalOut: SourceResult[] = [];
  for (const r of ranked) {
    const dCount = domainCounts.get(r.domain) ?? 0;
    if (dCount >= maxPerDomain) continue;
    domainCounts.set(r.domain, dCount + 1);
    finalOut.push(r);
    if (finalOut.length >= maxResults) break;
  }

  return finalOut.map((item, idx) => ({ ...item, index: idx + 1 }));
}
