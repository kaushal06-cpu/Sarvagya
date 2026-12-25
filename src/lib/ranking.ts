import { expandWithSynonyms, tokenize } from './language';
import { parseQuery, suggestSpelling } from './queryParser';
import type {
  DateFilter,
  FileType,
  LanguageCode,
  LinkEdge,
  NDCGQueryResult,
  RankingConfig,
  ScoreExplanation,
  ScoreFieldContribution,
  SearchDocument,
  SearchResultItem,
  SnippetSegment,
} from './types';

type IndexField = 'title' | 'headings' | 'url' | 'anchorText' | 'body';

interface FieldStats {
  avgLen: number;
  docLens: Map<string, number>;
  postings: Map<string, Map<string, number>>; // term -> docId -> tf
}

export class SarvagyaIndex {
  public readonly indexName: string;
  public readonly docs: SearchDocument[];
  private readonly docMap = new Map<string, SearchDocument>();
  private readonly fields: Record<IndexField, FieldStats>;
  public readonly vocabulary: string[];
  public readonly knownTerms: Set<string>;
  private readonly totalDocs: number;

  constructor(indexName: string, docs: SearchDocument[]) {
    this.indexName = indexName;
    this.docs = docs.filter((d) => !d.dead);
    this.totalDocs = this.docs.length || 1;

    this.fields = {
      title: { avgLen: 1, docLens: new Map(), postings: new Map() },
      headings: { avgLen: 1, docLens: new Map(), postings: new Map() },
      url: { avgLen: 1, docLens: new Map(), postings: new Map() },
      anchorText: { avgLen: 1, docLens: new Map(), postings: new Map() },
      body: { avgLen: 1, docLens: new Map(), postings: new Map() },
    };

    const rawVocab = new Map<string, number>();

    for (const doc of this.docs) {
      this.docMap.set(doc.id, doc);
      const fieldValues: Record<IndexField, string> = {
        title: doc.title,
        headings: doc.headings.join(' '),
        url: doc.url.replace(/[/:._\-?=&]+/g, ' '),
        anchorText: doc.anchorText,
        body: `${doc.description} ${doc.body}`,
      };

      // Build unstemmed vocabulary for spelling correction
      for (const word of `${doc.title} ${doc.description}`.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u)) {
        if (word.length >= 4 && !/^\d+$/.test(word)) {
          rawVocab.set(word, (rawVocab.get(word) ?? 0) + 1);
        }
      }

      for (const fieldName of Object.keys(fieldValues) as IndexField[]) {
        const tokens = tokenize(fieldValues[fieldName], doc.language, {
          removeStopWords: fieldName !== 'url',
          stem: true,
        });
        const stats = this.fields[fieldName];
        stats.docLens.set(doc.id, tokens.length || 1);

        const tf = new Map<string, number>();
        for (const t of tokens) {
          tf.set(t, (tf.get(t) ?? 0) + 1);
        }
        for (const [term, count] of tf.entries()) {
          let map = stats.postings.get(term);
          if (!map) {
            map = new Map();
            stats.postings.set(term, map);
          }
          map.set(doc.id, count);
        }
      }
    }

    for (const fieldName of Object.keys(this.fields) as IndexField[]) {
      const stats = this.fields[fieldName];
      let sum = 0;
      for (const len of stats.docLens.values()) sum += len;
      stats.avgLen = Math.max(1, sum / this.totalDocs);
    }

    this.knownTerms = new Set(rawVocab.keys());
    this.vocabulary = Array.from(rawVocab.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 600)
      .map(([w]) => w);
  }

  private bm25ForField(
    fieldName: IndexField,
    term: string,
    docId: string,
    k1: number,
    b: number,
  ): number {
    const stats = this.fields[fieldName];
    const posting = stats.postings.get(term);
    if (!posting) return 0;
    const tf = posting.get(docId);
    if (!tf) return 0;

    const df = posting.size;
    const idf = Math.log(1 + (this.totalDocs - df + 0.5) / (df + 0.5));
    const dl = stats.docLens.get(docId) ?? stats.avgLen;
    const denom = tf + k1 * (1 - b + (b * dl) / stats.avgLen);
    return idf * ((tf * (k1 + 1)) / denom);
  }

  public search(
    rawQuery: string,
    config: RankingConfig,
    options: {
      lang?: LanguageCode | 'all';
      date?: DateFilter;
      filetype?: FileType | 'all';
      safe?: boolean;
      blockedDomains?: Set<string>;
      page?: number;
      pageSize?: number;
      includeExplain?: boolean;
      now?: Date;
    } = {},
  ): {
    total: number;
    results: SearchResultItem[];
    didYouMean: string | null;
    appliedOperators: {
      phrases: string[];
      excludes: string[];
      sites: string[];
      filetypes: FileType[];
      hasOr: boolean;
    };
    relatedSearches: string[];
  } {
    const {
      lang = 'all',
      date = 'any',
      filetype = 'all',
      safe = true,
      blockedDomains = new Set(),
      page = 1,
      pageSize = 10,
      includeExplain = false,
      now = new Date(),
    } = options;

    const parsed = parseQuery(rawQuery);
    const expandedRaw = expandWithSynonyms(parsed.positiveTerms);
    const queryTerms = Array.from(
      new Set([
        ...expandedRaw.flatMap((t) => tokenize(t, undefined, { removeStopWords: false, stem: true })),
        ...parsed.phrases.flatMap((p) => tokenize(p, undefined, { removeStopWords: false, stem: true })),
      ]),
    );
    const highlightTerms = Array.from(
      new Set([
        ...parsed.positiveTerms.filter((t) => t.length >= 3),
        ...parsed.phrases.flatMap((p) => p.toLowerCase().split(/\s+/).filter((w) => w.length >= 3)),
      ]),
    );

    const fieldBoosts: Record<IndexField, number> = {
      title: config.titleBoost,
      headings: config.headingsBoost,
      url: config.urlBoost,
      anchorText: config.anchorBoost,
      body: config.bodyBoost,
    };

    const cutoffMs = getDateCutoffMs(date, now);
    const scored: Array<{ doc: SearchDocument; explanation: ScoreExplanation }> = [];

    for (const doc of this.docs) {
      if (blockedDomains.has(doc.domain)) continue;
      if (safe && !doc.safeFlag) continue;
      if (lang !== 'all' && doc.language !== lang) continue;
      if (filetype !== 'all' && doc.fileType !== filetype) continue;
      if (cutoffMs !== null && Date.parse(doc.publishedAt) < cutoffMs) continue;

      if (parsed.sites.length > 0 && !parsed.sites.some((s) => doc.domain.includes(s))) continue;
      if (parsed.filetypes.length > 0 && !parsed.filetypes.includes(doc.fileType)) continue;

      const haystack = `${doc.title} ${doc.description} ${doc.headings.join(' ')} ${doc.body} ${doc.url}`.toLowerCase();

      if (parsed.excludes.some((ex) => haystack.includes(ex))) continue;
      if (parsed.phrases.some((ph) => !haystack.includes(ph.toLowerCase()))) continue;
      if (
        parsed.orGroups.length > 0 &&
        parsed.orGroups.some((group) => !group.some((opt) => haystack.includes(opt)))
      ) {
        continue;
      }

      const fieldContributions: ScoreFieldContribution[] = [];
      let bm25Total = 0;

      const hasTerms = queryTerms.length > 0;
      if (hasTerms) {
        for (const fieldName of Object.keys(fieldBoosts) as IndexField[]) {
          let rawFieldScore = 0;
          const matchedTerms: string[] = [];
          for (const term of queryTerms) {
            const s = this.bm25ForField(fieldName, term, doc.id, config.bm25K1, config.bm25B);
            if (s > 0) {
              rawFieldScore += s;
              matchedTerms.push(term);
            }
          }
          const boost = fieldBoosts[fieldName];
          const weighted = rawFieldScore * boost;
          bm25Total += weighted;
          fieldContributions.push({
            field: fieldName,
            rawBm25: round4(rawFieldScore),
            boost,
            weighted: round4(weighted),
            matchedTerms,
          });
        }
      }

      const phraseMatchBoost =
        parsed.phrases.length > 0
          ? parsed.phrases.reduce((acc, ph) => acc + (doc.title.toLowerCase().includes(ph.toLowerCase()) ? 2.5 : 1.0), 0)
          : 0;

      // Require actual text match when user typed search terms or phrases
      if (hasTerms && bm25Total === 0 && phraseMatchBoost === 0) {
        continue;
      }

      // If user only typed site:/filetype: with no text terms, return matching docs ordered by PageRank + freshness
      const ageDays = Math.max(0, (now.getTime() - Date.parse(doc.publishedAt)) / 86400000);
      const freshnessRaw = Math.exp((-Math.LN2 * ageDays) / Math.max(1, config.freshnessHalfLifeDays));
      const pagerankContribution = doc.pagerank * config.pagerankWeight;
      const freshnessContribution = freshnessRaw * config.freshnessWeight;
      const spamPenalty = doc.spamScore * config.spamPenaltyWeight;

      const totalScore = Math.max(
        0,
        bm25Total + phraseMatchBoost + pagerankContribution + freshnessContribution - spamPenalty,
      );

      scored.push({
        doc,
        explanation: {
          totalScore: round4(totalScore),
          bm25Total: round4(bm25Total),
          fieldContributions,
          pagerankRaw: round4(doc.pagerank),
          pagerankContribution: round4(pagerankContribution),
          freshnessRaw: round4(freshnessRaw),
          freshnessContribution: round4(freshnessContribution),
          spamRaw: round4(doc.spamScore),
          spamPenalty: round4(spamPenalty),
          phraseMatchBoost: round4(phraseMatchBoost),
        },
      });
    }

    scored.sort((a, b) => b.explanation.totalScore - a.explanation.totalScore);

    // Apply per-domain diversity cap so one host cannot monopolize top results
    const diversified = applyDomainDiversity(scored, Math.max(1, config.maxPerDomain));
    const total = diversified.length;
    const startIdx = Math.max(0, (page - 1) * pageSize);
    const slice = diversified.slice(startIdx, startIdx + pageSize);

    const results: SearchResultItem[] = slice.map(({ doc, explanation }) => ({
      id: doc.id,
      url: doc.url,
      domain: doc.domain,
      title: doc.title,
      titleSegments: buildHighlightedSegments(doc.title, highlightTerms),
      snippetSegments: buildHighlightedSegments(buildSnippet(doc, highlightTerms), highlightTerms),
      language: doc.language,
      fileType: doc.fileType,
      publishedAt: doc.publishedAt,
      faviconLabel: doc.faviconLabel,
      faviconColor: doc.faviconColor,
      thumbnailUrl: doc.thumbnailUrl,
      isNews: doc.isNews,
      safeFlag: doc.safeFlag,
      explanation: includeExplain ? explanation : undefined,
    }));

    const didYouMean =
      total < 3 ? suggestSpelling(rawQuery, this.vocabulary, this.knownTerms) : null;

    const relatedSearches = deriveRelatedSearches(rawQuery, slice.map((s) => s.doc));

    return {
      total,
      results,
      didYouMean,
      appliedOperators: {
        phrases: parsed.phrases,
        excludes: parsed.excludes,
        sites: parsed.sites,
        filetypes: parsed.filetypes,
        hasOr: parsed.orGroups.length > 0,
      },
      relatedSearches,
    };
  }
}

function getDateCutoffMs(filter: DateFilter, now: Date): number | null {
  if (filter === 'any') return null;
  const days = filter === 'day' ? 1 : filter === 'week' ? 7 : filter === 'month' ? 30 : 365;
  return now.getTime() - days * 86400000;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function applyDomainDiversity<T extends { doc: SearchDocument }>(items: T[], maxPerDomain: number): T[] {
  const counts = new Map<string, number>();
  const primary: T[] = [];
  const deferred: T[] = [];

  for (const item of items) {
    const c = counts.get(item.doc.domain) ?? 0;
    if (c < maxPerDomain) {
      counts.set(item.doc.domain, c + 1);
      primary.push(item);
    } else {
      deferred.push(item);
    }
  }
  return [...primary, ...deferred];
}

function buildSnippet(doc: SearchDocument, terms: string[]): string {
  const source = `${doc.description} ${doc.body}`.trim().replace(/\s+/g, ' ');
  if (source.length <= 210) return source;
  if (terms.length === 0) return `${source.slice(0, 200)}…`;

  const lower = source.toLowerCase();
  let firstHit = -1;
  for (const t of terms) {
    const idx = lower.indexOf(t.toLowerCase());
    if (idx !== -1 && (firstHit === -1 || idx < firstHit)) {
      firstHit = idx;
    }
  }

  if (firstHit === -1 || firstHit < 60) {
    return `${source.slice(0, 205)}…`;
  }

  const start = Math.max(0, firstHit - 65);
  const end = Math.min(source.length, start + 210);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < source.length ? '…' : '';
  return `${prefix}${source.slice(start, end).trim()}${suffix}`;
}

export function buildHighlightedSegments(text: string, rawTerms: string[]): SnippetSegment[] {
  const terms = rawTerms
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);

  if (terms.length === 0 || !text) {
    return [{ text, highlighted: false }];
  }

  const escaped = terms.map((t) => {
    const safe = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return /^[a-z0-9]+$/i.test(t) ? `${safe}[a-z0-9]*` : safe;
  });
  const regex = new RegExp(`(${escaped.join('|')})`, 'giu');
  const parts = text.split(regex);

  return parts
    .filter((p) => p.length > 0)
    .map((part) => ({
      text: part,
      highlighted: terms.some((t) => {
        const lowerPart = part.toLowerCase();
        const lowerTerm = t.toLowerCase();
        return lowerPart === lowerTerm || (/^[a-z0-9]+$/i.test(t) && lowerPart.startsWith(lowerTerm));
      }),
    }));
}

function deriveRelatedSearches(rawQuery: string, topDocs: SearchDocument[]): string[] {
  const base = rawQuery.trim().toLowerCase();
  const candidates = new Map<string, number>();

  for (const doc of topDocs) {
    for (const h of doc.headings) {
      const cleaned = h.trim();
      if (cleaned.length >= 4 && cleaned.length <= 42 && cleaned.toLowerCase() !== base) {
        candidates.set(cleaned, (candidates.get(cleaned) ?? 0) + 1);
      }
    }
  }

  return Array.from(candidates.keys()).slice(0, 5);
}

/**
 * Computes iterative PageRank over the directed link graph (normalized 0..1).
 */
export function computePageRank(
  docs: SearchDocument[],
  edges: LinkEdge[],
  damping = 0.85,
  iterations = 18,
): Map<string, number> {
  const n = docs.length;
  const result = new Map<string, number>();
  if (n === 0) return result;

  const hashToId = new Map<string, string>();
  const outLinks = new Map<string, string[]>();
  for (const doc of docs) {
    hashToId.set(doc.urlHash, doc.id);
    outLinks.set(doc.id, []);
    result.set(doc.id, 1 / n);
  }

  for (const edge of edges) {
    const targetId = hashToId.get(edge.targetUrlHash);
    if (targetId && targetId !== edge.sourceDocId && outLinks.has(edge.sourceDocId)) {
      outLinks.get(edge.sourceDocId)!.push(targetId);
    }
  }

  for (let iter = 0; iter < iterations; iter += 1) {
    const next = new Map<string, number>();
    let danglingSum = 0;
    for (const doc of docs) {
      const outs = outLinks.get(doc.id)!;
      if (outs.length === 0) danglingSum += result.get(doc.id)!;
      next.set(doc.id, (1 - damping) / n);
    }

    const danglingShare = (damping * danglingSum) / n;
    for (const doc of docs) {
      const base = next.get(doc.id)! + danglingShare;
      next.set(doc.id, base);
    }

    for (const doc of docs) {
      const outs = outLinks.get(doc.id)!;
      if (outs.length > 0) {
        const share = (damping * result.get(doc.id)!) / outs.length;
        for (const targetId of outs) {
          next.set(targetId, (next.get(targetId) ?? 0) + share);
        }
      }
    }

    for (const [id, score] of next.entries()) {
      result.set(id, score);
    }
  }

  // Normalize max PageRank to 1.0 for clean explain-score scaling
  let maxScore = 0;
  for (const s of result.values()) {
    if (s > maxScore) maxScore = s;
  }
  if (maxScore > 0) {
    for (const [id, s] of result.entries()) {
      result.set(id, round4(s / maxScore));
    }
  }
  return result;
}

/**
 * Computes NDCG@K for a ranked list of URLs given graded relevance judgments.
 */
export function computeNDCG(
  returnedUrls: string[],
  relevanceJudgments: Record<string, number>,
  k = 10,
): number {
  const top = returnedUrls.slice(0, k);
  let dcg = 0;
  for (let i = 0; i < top.length; i += 1) {
    const rel = relevanceJudgments[top[i]] ?? 0;
    dcg += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
  }

  const idealRels = Object.values(relevanceJudgments)
    .sort((a, b) => b - a)
    .slice(0, k);
  let idcg = 0;
  for (let i = 0; i < idealRels.length; i += 1) {
    idcg += (Math.pow(2, idealRels[i]) - 1) / Math.log2(i + 2);
  }

  if (idcg === 0) return 0;
  return round4(dcg / idcg);
}

export function evaluateQuerySet(
  index: SarvagyaIndex,
  config: RankingConfig,
  suite: Array<{ query: string; language: LanguageCode; judgments: Record<string, number> }>,
): { meanNdcg: number; items: NDCGQueryResult[] } {
  const items: NDCGQueryResult[] = suite.map((entry) => {
    const res = index.search(entry.query, config, {
      lang: 'all',
      safe: false,
      page: 1,
      pageSize: 10,
    });
    const urls = res.results.map((r) => r.url);
    return {
      query: entry.query,
      language: entry.language,
      ndcgAt10: computeNDCG(urls, entry.judgments, 10),
      topReturnedUrl: urls[0] ?? 'No result',
      relevantCount: urls.filter((u) => (entry.judgments[u] ?? 0) > 0).length,
    };
  });

  const sum = items.reduce((acc, item) => acc + item.ndcgAt10, 0);
  return {
    meanNdcg: items.length > 0 ? round4(sum / items.length) : 0,
    items,
  };
}
