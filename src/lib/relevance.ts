import type { SourceResult } from './types';

// Common stopwords across Latin and common transliterated tokens so single
// generic matches ("how", "the", "kya", "hai", "what", "is") never pass as relevant.
const COMMON_NOISE_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as', 'into',
  'about', 'like', 'through', 'after', 'over', 'between', 'out', 'against',
  'and', 'or', 'but', 'if', 'then', 'than', 'that', 'this', 'these', 'those',
  'it', 'its', 'my', 'your', 'our', 'their', 'me', 'you', 'he', 'she', 'we',
  'what', 'which', 'who', 'whom', 'whose', 'where', 'when', 'why', 'how',
  'can', 'could', 'will', 'would', 'shall', 'should', 'do', 'does', 'did',
  'have', 'has', 'had', 'best', 'good', 'new', 'latest', 'today', 'tell',
  'give', 'show', 'find', 'search', 'explain', 'please', 'help', 'vs', 'versus',
  // Common romanized Hinglish/Indic glue words
  'kya', 'hai', 'hain', 'kaise', 'kab', 'kaha', 'kahan', 'kyu', 'kyun', 'ka',
  'ki', 'ke', 'ko', 'se', 'me', 'mein', 'par', 'aur', 'ya', 'ye', 'yeh', 'wo',
  'woh', 'ek', 'tha', 'the', 'thi', 'batao', 'bataiye', 'karo', 'kare', 'chahiye',
  'su', 'che', 'chhe', 'kem', 'nu', 'ni', 'na', 'ma', 'thi', 'ane',
]);

export function extractSignificantTerms(text: string): string[] {
  const normalized = text.normalize('NFC').toLowerCase().replace(/[\u200c\u200d]/g, '');
  const raw = normalized.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];

  for (const token of raw) {
    if (token.length < 2) continue;
    if (COMMON_NOISE_WORDS.has(token)) continue;
    if (!seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  }
  return out;
}

/**
 * Checks whether a query looks like keyboard-mash or pure nonsense so we avoid
 * wasting upstream search calls or returning fabricated noise.
 */
export function isNonsenseQuery(rawQuery: string): boolean {
  const q = rawQuery.trim();
  if (!q) return true;
  if (!/[\p{L}\p{N}]/u.test(q)) return true;

  // Extremely long unbroken Latin gibberish with no vowels
  const words = q.split(/\s+/);
  if (words.length === 1 && /^[a-z]+$/i.test(words[0])) {
    const w = words[0].toLowerCase();
    if (w.length >= 9 && !/[aeiouy]/.test(w)) return true;
    if (/(.)\1{4,}/.test(w)) return true;
  }
  return false;
}

/**
 * Filters candidate results so a document matching only ONE common word on a
 * multi-word query is rejected as irrelevant.
 */
export function isResultRelevant(
  queryTerms: string[],
  title: string,
  snippet: string,
  url: string,
  upstreamScore?: number,
): boolean {
  if (queryTerms.length === 0) return true;
  if (typeof upstreamScore === 'number' && upstreamScore >= 0.45) return true;

  const haystack = `${title} ${snippet} ${url}`.normalize('NFC').toLowerCase();
  let matched = 0;
  for (const term of queryTerms) {
    if (haystack.includes(term)) {
      matched += 1;
    }
  }

  if (queryTerms.length === 1) return matched >= 1;
  if (queryTerms.length === 2) return matched >= 2 || (matched >= 1 && (upstreamScore ?? 0) >= 0.25);
  return matched >= 2 || (matched / queryTerms.length >= 0.5);
}

/**
 * Strips common romanized Hinglish/Indic/English question filler words so a raw query
 * produces clean keywords for Wikipedia/fallback search even when Gemini rewrite is unavailable.
 */
export function stripHinglishFiller(rawQuery: string): string {
  const cleaned = rawQuery
    .normalize('NFC')
    .replace(/[?!.,;:"'()]+/g, ' ')
    .split(/\s+/)
    .filter((w) => {
      if (!w) return false;
      return !COMMON_NOISE_WORDS.has(w.toLowerCase());
    })
    .join(' ')
    .trim();
  return cleaned || rawQuery.trim();
}

/**
 * Filters candidate results against ALL query forms (original + rewritten queries).
 * A result is kept if it is relevant to the original query OR any rewritten query —
 * fixing Hinglish, Hindi, and Gujarati queries where English/cross-lingual results
 * match the rewritten intent rather than the original romanized tokens.
 */
export function filterRelevantResults(
  sources: SourceResult[],
  queryCandidates: string[],
): SourceResult[] {
  const termSets = queryCandidates
    .map((q) => extractSignificantTerms(q))
    .filter((t) => t.length > 0);
  if (termSets.length === 0) return sources;

  return sources.filter((s) =>
    termSets.some((terms) => isResultRelevant(terms, s.title, s.snippet, s.url, s.score)),
  );
}

/**
 * Extracts all numeric bracket citations like [1], [2] from an AI Overview
 * and verifies that every cited index corresponds to a real retrieved source.
 */
export function validateCitations(
  answerText: string,
  sources: SourceResult[],
): { validIndices: number[]; invalidIndices: number[]; citationCount: number } {
  const validSet = new Set(sources.map((s) => s.index));
  const validIndices = new Set<number>();
  const invalidIndices = new Set<number>();

  const regex = /\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  let total = 0;
  while ((match = regex.exec(answerText)) !== null) {
    total += 1;
    const num = Number(match[1]);
    if (validSet.has(num)) {
      validIndices.add(num);
    } else {
      invalidIndices.add(num);
    }
  }

  return {
    validIndices: Array.from(validIndices).sort((a, b) => a - b),
    invalidIndices: Array.from(invalidIndices).sort((a, b) => a - b),
    citationCount: total,
  };
}

/**
 * Strips any hallucinated bracket citation index that does not exist in `sources`.
 */
export function stripInvalidCitations(text: string, maxIndex: number): string {
  return text.replace(/\[(\d+)\]/g, (full, numStr: string) => {
    const n = Number(numStr);
    if (n >= 1 && n <= maxIndex) return full;
    return '';
  });
}

/**
 * Deduplicates sources by canonicalized host+path and caps repeated results from one domain.
 */
export function deduplicateAndCapSources(sources: SourceResult[], maxPerDomain = 3): SourceResult[] {
  const seenUrls = new Set<string>();
  const domainCounts = new Map<string, number>();
  const primary: SourceResult[] = [];

  for (const s of sources) {
    const key = s.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '').toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);

    const count = domainCounts.get(s.domain) ?? 0;
    if (count >= maxPerDomain) continue;
    domainCounts.set(s.domain, count + 1);
    primary.push(s);
  }

  return primary.map((item, idx) => ({ ...item, index: idx + 1 }));
}
