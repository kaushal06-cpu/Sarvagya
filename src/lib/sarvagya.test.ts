import assert from 'node:assert/strict';
import test from 'node:test';
import { detectLanguage, stemToken, tokenize } from './language';
import { computeInstantAnswer, parseQuery, suggestSpelling } from './queryParser';
import { computeNDCG, computePageRank, evaluateQuerySet, SarvagyaIndex } from './ranking';
import { computeSimHash, hammingDistanceHex, isNearDuplicate } from './simhash';
import { DEFAULT_RANKING_CONFIG, type SearchDocument } from './types';
import { isBlockedHostname, isCrawlerTrap, isPrivateOrBlockedIp, normalizeUrl } from './urlSafety';

test('URL normalization strips fragments, tracking params, and default ports', () => {
  const out = normalizeUrl('HTTPS://Example.ORG:443/path/?utm_source=x&b=2&a=1#section');
  assert.equal(out, 'https://example.org/path?a=1&b=2');
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
});

test('SSRF protection blocks loopback, RFC1918, metadata, and IPv6 private ranges', () => {
  assert.equal(isPrivateOrBlockedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrBlockedIp('10.0.5.12'), true);
  assert.equal(isPrivateOrBlockedIp('172.16.0.9'), true);
  assert.equal(isPrivateOrBlockedIp('192.168.1.50'), true);
  assert.equal(isPrivateOrBlockedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrBlockedIp('::1'), true);
  assert.equal(isPrivateOrBlockedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrBlockedIp('93.184.216.34'), false);
  assert.equal(isBlockedHostname('localhost'), true);
  assert.equal(isBlockedHostname('metadata.google.internal'), true);
  assert.equal(isBlockedHostname('opensearch.org'), false);
});

test('Crawler trap detector catches repeated segments and session IDs', () => {
  assert.equal(isCrawlerTrap('https://example.org/a/a/a/page'), true);
  assert.equal(isCrawlerTrap('https://example.org/item?sessionid=12345'), true);
  assert.equal(isCrawlerTrap('https://example.org/docs/search'), false);
});

test('SimHash detects near-duplicate text and separates unrelated text', () => {
  const a = computeSimHash('OpenSearch index aliases allow zero downtime reindexing with BM25 ranking');
  const b = computeSimHash('OpenSearch index aliases allow zero downtime reindexing with BM25 ranking today');
  const c = computeSimHash('Ancient sandstone stepwell architecture carved in Patan Gujarat India');
  assert.equal(isNearDuplicate(a, b, 10), true);
  assert.ok(hammingDistanceHex(a, c) > hammingDistanceHex(a, b));
});

test('Language detection and tokenization preserve English, Hindi, and Gujarati', () => {
  assert.equal(detectLanguage('Zero downtime OpenSearch indexing'), 'en');
  assert.equal(detectLanguage('भारत में सौर ऊर्जा का तेजी से विकास हो रहा है'), 'hi');
  assert.equal(detectLanguage('ગુજરાતમાં સૌર ઊર્જા પાર્કની ક્ષમતામાં વધારો'), 'gu');
  assert.equal(stemToken('indexing', 'en'), 'index');
  const guTokens = tokenize('રાણીની વાવ પાટણ ગુજરાત', 'gu');
  assert.ok(guTokens.length >= 3);
});

test('Query parser handles exact phrases, excludes, OR, site:, and filetype:', () => {
  const parsed = parseQuery('"inverted index" bm25 OR pagerank -spam site:wikipedia.org filetype:pdf');
  assert.deepEqual(parsed.phrases, ['inverted index']);
  assert.deepEqual(parsed.excludes, ['spam']);
  assert.deepEqual(parsed.sites, ['wikipedia.org']);
  assert.deepEqual(parsed.filetypes, ['pdf']);
  assert.deepEqual(parsed.orGroups, [['bm25', 'pagerank']]);
});

test('Spelling correction and safe instant answers work accurately', () => {
  const suggestion = suggestSpelling('pyhton', ['python', 'docker', 'opensearch'], new Set(['python', 'docker']));
  assert.equal(suggestion, 'python');

  const calc = computeInstantAnswer('25 * 4 + 12');
  assert.equal(calc?.type, 'calculator');
  assert.equal(calc?.result, '112');

  const unit = computeInstantAnswer('10 km to miles');
  assert.equal(unit?.type, 'unit');
  assert.ok(unit?.result.startsWith('6.2137'));

  const time = computeInstantAnswer('time in ahmedabad', new Date('2026-01-01T12:00:00Z'));
  assert.equal(time?.type, 'time');
  assert.equal(time?.result, '05:30 PM');
});

test('BM25 + PageRank + spam penalty + NDCG@10 evaluation work end-to-end', () => {
  const now = new Date().toISOString();
  const docs: SearchDocument[] = [
    {
      id: 'd1',
      url: 'https://good.org/bm25',
      urlHash: 'h1',
      canonicalUrl: 'https://good.org/bm25',
      domain: 'good.org',
      title: 'Okapi BM25 Ranking Guide',
      description: 'Learn how BM25 ranks search results.',
      headings: ['BM25 Formula'],
      body: 'Okapi BM25 uses inverse document frequency and length normalization.',
      anchorText: 'bm25 ranking guide',
      language: 'en',
      fileType: 'html',
      faviconLabel: 'G',
      faviconColor: '#0F5C6E',
      publishedAt: now,
      crawledAt: now,
      pagerank: 0.9,
      spamScore: 0,
      safeFlag: true,
      isNews: false,
      contentHash: 'c1',
      simhash: '0000000000000001',
      dead: false,
    },
    {
      id: 'd2',
      url: 'https://spam.org/bm25',
      urlHash: 'h2',
      canonicalUrl: 'https://spam.org/bm25',
      domain: 'spam.org',
      title: 'BM25 BM25 BM25 Spam',
      description: 'bm25 spam links',
      headings: ['BM25'],
      body: 'bm25 spam backlink farm',
      anchorText: 'bm25',
      language: 'en',
      fileType: 'html',
      faviconLabel: 'S',
      faviconColor: '#DC2626',
      publishedAt: now,
      crawledAt: now,
      pagerank: 0.1,
      spamScore: 0.95,
      safeFlag: true,
      isNews: false,
      contentHash: 'c2',
      simhash: '0000000000000002',
      dead: false,
    },
  ];

  const pr = computePageRank(docs, [{ sourceDocId: 'd2', targetUrlHash: 'h1', anchorText: 'bm25' }]);
  assert.ok((pr.get('d1') ?? 0) > (pr.get('d2') ?? 0));
  docs[0].pagerank = pr.get('d1') ?? 0.9;
  docs[1].pagerank = pr.get('d2') ?? 0.1;

  const idx = new SarvagyaIndex('sarvagya_test_v1', docs);
  const res = idx.search('bm25', DEFAULT_RANKING_CONFIG, { includeExplain: true });
  assert.equal(res.results[0].url, 'https://good.org/bm25');
  assert.ok(res.results[0].explanation!.totalScore > res.results[1].explanation!.totalScore);

  const ndcg = computeNDCG(['https://good.org/bm25', 'https://spam.org/bm25'], { 'https://good.org/bm25': 3 }, 10);
  assert.equal(ndcg, 1);

  const suite = evaluateQuerySet(idx, DEFAULT_RANKING_CONFIG, [
    { query: 'bm25', language: 'en', judgments: { 'https://good.org/bm25': 3 } },
  ]);
  assert.equal(suite.meanNdcg, 1);
});
