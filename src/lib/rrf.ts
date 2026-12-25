import { tokenize } from './language';
import { computeSimHash, isNearDuplicate } from './simhash';
import type { SearchTab, SourceOrigin, SourceResult } from './types';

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
  'thehindu.com', 'indianexpress.com', 'github.com', 'stackoverflow.com',
  'openstreetmap.org', 'openai.com', 'deepmind.google',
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
  if (words.length <= 2) return false;
  if (words.some((w) => HINGLISH_HINTS.has(w))) return true;
  if (q.includes('?') || /^(how|why|what|when|which|where|can|should|explain|tell me)\b/i.test(q)) {
    return words.length >= 6;
  }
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
  ) || /(आज|अभी|मौसम|तापमान|टेम्परेचर|સમાચાર|હવામાન|તાપમાન|ताजा)/.test(rawQuery);
}

/**
 * Detects whether a query warrants fetching GDELT news alongside web results on the All tab.
 */
export function shouldQueryNewsForAll(rawQuery: string): boolean {
  const q = rawQuery.toLowerCase();
  return /\b(news|latest|breaking|today|update|updates|headline|headlines|election|match|score|war|budget|launch|announced|2025|2026)\b/.test(q) ||
    /(समाचार|ताजा|खबर|સમાચાર|તાજા)/.test(rawQuery);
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

function freshnessBoost(publishedAt: string | undefined, isNews: boolean): number {
  if (!publishedAt) return 0;
  const t = new Date(publishedAt).getTime();
  if (Number.isNaN(t)) return 0;
  const ageDays = Math.max(0, (Date.now() - t) / 86_400_000);
  const mult = isNews ? 4.0 : 1.0;
  if (ageDays <= 1) return 0.005 * mult;
  if (ageDays <= 3) return 0.0038 * mult;
  if (ageDays <= 7) return 0.0025 * mult;
  if (ageDays <= 30) return 0.0012 * mult;
  if (ageDays <= 365) return 0.0004 * mult;
  return 0;
}

function sourceQualityBoost(source: SourceResult): number {
  let boost = 0;
  if (source.url.startsWith('https://')) boost += 0.003;
  const lowerDomain = source.domain.toLowerCase();
  if (AUTHORITATIVE_DOMAINS.some((suffix) => lowerDomain.endsWith(suffix) || lowerDomain.includes(suffix))) {
    boost += 0.01;
  }
  if (source.snippet.length >= 120) boost += 0.003;
  if (source.snippet.length >= 220) boost += 0.002;
  // Mild corroboration reward when the same page was returned by multiple engines
  const originCount = source.sourcesUsed?.length ?? 1;
  if (originCount > 1) {
    boost += Math.min(0.012, (originCount - 1) * 0.006);
  }
  return boost;
}

/**
 * Lightweight character trigram Dice similarity (pure CPU, < 1 ms) for fast lexical/morphological
 * alignment across typos and inflections without making any network call.
 */
function fastTrigramSimilarity(query: string, docText: string): number {
  const qNorm = query.normalize('NFC').toLowerCase().trim();
  const dNorm = docText.normalize('NFC').toLowerCase().trim().slice(0, 320);
  if (qNorm.length < 3 || dNorm.length < 3) return 0;

  const qSet = new Set<string>();
  for (let i = 0; i <= qNorm.length - 3; i += 1) {
    qSet.add(qNorm.slice(i, i + 3));
  }
  if (qSet.size === 0) return 0;

  let hits = 0;
  for (const tri of qSet) {
    if (dNorm.includes(tri)) hits += 1;
  }
  return hits / qSet.size;
}

function computeBm25Scores(
  docs: SourceResult[],
  queryTerms: string[],
  k1 = 1.2,
  b = 0.75,
): number[] {
  if (docs.length === 0 || queryTerms.length === 0) {
    return docs.map(() => 0);
  }

  const N = docs.length;
  const docTokens = docs.map((d) => {
    const titleTokens = tokenize(d.title, { removeStopWords: true });
    const bodyTokens = tokenize(`${d.snippet} ${d.domain}`, { removeStopWords: true });
    // Title field weighting (2.5x via repetition equivalent)
    const tf = new Map<string, number>();
    for (const t of titleTokens) tf.set(t, (tf.get(t) ?? 0) + 2.5);
    for (const t of bodyTokens) tf.set(t, (tf.get(t) ?? 0) + 1.0);
    const len = titleTokens.length * 2.5 + bodyTokens.length;
    return { tf, len };
  });

  const avgLen = Math.max(1, docTokens.reduce((sum, d) => sum + d.len, 0) / N);
  const df = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const dt of docTokens) {
      if (dt.tf.has(term)) count += 1;
    }
    df.set(term, count);
  }

  const rawScores = docTokens.map((dt) => {
    let score = 0;
    for (const term of queryTerms) {
      const f = dt.tf.get(term) ?? 0;
      if (f === 0) continue;
      const n = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      const denom = f + k1 * (1 - b + (b * dt.len) / avgLen);
      score += idf * ((f * (k1 + 1)) / denom);
    }
    return score;
  });

  const maxScore = Math.max(...rawScores, 0);
  if (maxScore <= 0) return rawScores.map(() => 0);
  // Normalize to [0, 1] so BM25 blends cleanly with RRF scores
  return rawScores.map((s) => s / maxScore);
}

/**
 * Merges and ranks multiple result lists using:
 *   1. Reciprocal Rank Fusion (k = 60)
 *   2. BM25 reranking over the candidate pool
 *   3. Freshness boost (amplified for news/live queries)
 *   4. Source quality & multi-engine corroboration boost
 *   5. Fast CPU trigram similarity tie-breaker
 *   6. Exact canonical URL + SimHash near-duplicate removal
 *   7. Domain diversity (per-domain cap + avoiding adjacent duplicates)
 */
export function mergeWithRRF(
  lists: SourceResult[][],
  query: string,
  options: {
    k?: number;
    maxPerDomain?: number;
    maxResults?: number;
    tab?: SearchTab;
    isLiveQuery?: boolean;
    bm25K1?: number;
    bm25B?: number;
  } = {},
): SourceResult[] {
  const {
    k = 60,
    maxPerDomain = 3,
    maxResults = 30,
    tab = 'all',
    isLiveQuery = false,
    bm25K1 = 1.2,
    bm25B = 0.75,
  } = options;

  const isNewsRanking = tab === 'news' || isLiveQuery;
  const queryTerms = tokenize(query, { removeStopWords: true });
  const merged = new Map<string, { item: SourceResult; rrf: number; origins: Set<SourceOrigin> }>();

  for (const list of lists) {
    list.forEach((item, idx) => {
      const key = canonicalKey(item.url);
      const contrib = 1 / (k + idx + 1);
      const existing = merged.get(key);
      const itemOrigins = item.sourcesUsed?.length ? item.sourcesUsed : [item.sourceOrigin];
      if (existing) {
        existing.rrf += contrib;
        for (const o of itemOrigins) existing.origins.add(o);
        if (!existing.item.publishedAt && item.publishedAt) existing.item.publishedAt = item.publishedAt;
        if (item.snippet.length > existing.item.snippet.length) existing.item.snippet = item.snippet;
        if (!existing.item.faviconUrl && item.faviconUrl) existing.item.faviconUrl = item.faviconUrl;
        if (!existing.item.imageUrl && item.imageUrl) existing.item.imageUrl = item.imageUrl;
        if ((item.score ?? 0) > (existing.item.score ?? 0)) existing.item.score = item.score;
      } else {
        merged.set(key, {
          item: { ...item },
          rrf: contrib,
          origins: new Set(itemOrigins),
        });
      }
    });
  }

  const entries = Array.from(merged.values()).map((entry) => ({
    ...entry,
    item: {
      ...entry.item,
      sourcesUsed: Array.from(entry.origins),
    },
  }));

  const bm25Normalized = computeBm25Scores(
    entries.map((e) => e.item),
    queryTerms,
    bm25K1,
    bm25B,
  );

  const scored = entries
    .map((entry, idx) => {
      const bm25 = bm25Normalized[idx] ?? 0;
      const upstream = typeof entry.item.score === 'number' ? Math.min(0.012, entry.item.score * 0.012) : 0;
      const fresh = freshnessBoost(entry.item.publishedAt, isNewsRanking);
      const quality = sourceQualityBoost(entry.item);
      const trigram = fastTrigramSimilarity(query, `${entry.item.title} ${entry.item.snippet}`) * 0.005;
      // Blend: RRF(k=60) consensus + BM25 rerank + freshness (4x on news/live) + quality/corroboration + fast trigram similarity
      const bm25Weight = isNewsRanking ? 0.012 : 0.008;
      const total = entry.rrf + bm25 * bm25Weight + fresh + quality + upstream + trigram;
      return {
        ...entry.item,
        bm25Score: Math.round(bm25 * 1000) / 1000,
        rrfScore: Math.round(total * 10000) / 10000,
        _simhash: computeSimHash(`${entry.item.title} ${entry.item.snippet}`),
      };
    })
    .sort((a, b) => (b.rrfScore ?? 0) - (a.rrfScore ?? 0));

  // Near-duplicate removal (SimHash hamming distance <= 3) + domain diversity cap
  const keptHashes: string[] = [];
  const domainCounts = new Map<string, number>();
  const diversePool: SourceResult[] = [];

  for (const r of scored) {
    const { _simhash, ...cleanItem } = r;
    if (keptHashes.some((h) => isNearDuplicate(h, _simhash, 3))) continue;
    const dCount = domainCounts.get(cleanItem.domain) ?? 0;
    if (dCount >= maxPerDomain) continue;
    keptHashes.push(_simhash);
    domainCounts.set(cleanItem.domain, dCount + 1);
    diversePool.push(cleanItem);
  }

  // Soft pass to avoid back-to-back identical domains when alternatives exist
  const finalOut: SourceResult[] = [];
  const remaining = [...diversePool];
  while (remaining.length > 0 && finalOut.length < maxResults) {
    const lastDomain = finalOut.length > 0 ? finalOut[finalOut.length - 1].domain : null;
    const pickIdx = lastDomain
      ? remaining.findIndex((item) => item.domain !== lastDomain)
      : 0;
    const chosen = remaining.splice(pickIdx >= 0 ? pickIdx : 0, 1)[0];
    finalOut.push(chosen);
  }

  return finalOut.map((item, idx) => ({ ...item, index: idx + 1 }));
}
