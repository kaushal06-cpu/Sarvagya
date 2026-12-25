import assert from 'node:assert/strict';
import test from 'node:test';
import { groupHistoryByDate } from './history';
import { isCommonNoiseWord, tokenize } from './language';
import { computeInstantAnswer, parseQuery } from './queryParser';
import {
  deduplicateAndCapSources,
  extractSignificantTerms,
  isNonsenseQuery,
  isResultRelevant,
  stripInvalidCitations,
  validateCitations,
} from './relevance';
import { computeSimHash, hammingDistanceHex } from './simhash';
import {
  isBlockedHostname,
  isCrawlerTrap,
  isPrivateOrBlockedIp,
  isSafeHttpUrl,
  normalizeUrl,
} from './urlSafety';
import type { LocalHistoryEntry, SourceResult } from './types';

test('URL normalization strips tracking params, fragments, and default ports', () => {
  const out = normalizeUrl('https://Example.COM:443/path/?utm_source=x&b=2&a=1#frag');
  assert.equal(out, 'https://example.com/path?a=1&b=2');
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
  assert.equal(isSafeHttpUrl('https://example.org'), true);
  assert.equal(isSafeHttpUrl('data:text/html,<script>'), false);
});

test('SSRF guards block private/loopback/metadata IPs and internal hostnames', () => {
  assert.equal(isPrivateOrBlockedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrBlockedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrBlockedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrBlockedIp('::ffff:192.168.1.10'), true);
  assert.equal(isPrivateOrBlockedIp('8.8.8.8'), false);
  assert.equal(isBlockedHostname('localhost'), true);
  assert.equal(isBlockedHostname('metadata.google.internal'), true);
  assert.equal(isBlockedHostname('example.org'), false);
});

test('Crawler trap detector catches repeated segments and session IDs', () => {
  assert.equal(isCrawlerTrap('https://site.org/a/a/a/page'), true);
  assert.equal(isCrawlerTrap('https://site.org/page?phpsessid=abc123'), true);
  assert.equal(isCrawlerTrap('https://site.org/articles/astronomy'), false);
});

test('SimHash detects near-duplicate documents', () => {
  const a = computeSimHash('solar energy storage panels in gujarat power grid engineering');
  const b = computeSimHash('solar energy storage panels in gujarat power grid engineers');
  const c = computeSimHash('classical carnatic violin recital concert acoustics analysis');
  assert.ok(hammingDistanceHex(a, b) <= 12);
  assert.ok(hammingDistanceHex(a, c) > 12);
});

test('Universal Unicode tokenizer preserves Indic, Arabic, CJK, and Latin scripts', () => {
  assert.deepEqual(tokenize('Solar energy in Gujarat'), ['solar', 'energy', 'gujarat']);
  assert.ok(tokenize('भारत का अंतरिक्ष कार्यक्रम').includes('अंतरिक्ष'));
  assert.ok(tokenize('ગુજરાતનો ઇતિહાસ અને સ્થાપત્ય').includes('સ્થાપત્ય'));
  assert.ok(tokenize('東京の天気').length >= 1);
  assert.equal(isCommonNoiseWord('the'), true);
  assert.equal(isCommonNoiseWord('kya'), true);
});

test('Query parser and instant answers work safely without eval', () => {
  const parsed = parseQuery('"solar park" site:example.org -spam filetype:pdf');
  assert.deepEqual(parsed.phrases, ['solar park']);
  assert.deepEqual(parsed.sites, ['example.org']);
  assert.deepEqual(parsed.excludes, ['spam']);
  assert.deepEqual(parsed.filetypes, ['pdf']);

  const calc = computeInstantAnswer('(25 * 4) + 12');
  assert.equal(calc?.result, '112');
  const conv = computeInstantAnswer('10 km to miles');
  assert.ok(conv?.result.includes('6.2137'));
  const time = computeInstantAnswer('time in tokyo', new Date('2026-01-15T12:00:00Z'));
  assert.equal(time?.type, 'time');
});

test('Relevance guard rejects results matching only a single common word', () => {
  const terms = extractSignificantTerms('best telescope for stargazing beginners');
  assert.equal(terms.includes('best'), false);
  assert.equal(terms.includes('for'), false);

  // Irrelevant page matching zero/one weak term should be rejected
  assert.equal(
    isResultRelevant(
      terms,
      'Beginners guide to baking sourdough bread',
      'Easy flour and yeast tips for new home bakers',
      'https://baking.example/bread',
      0.1,
    ),
    false,
  );

  // Strong multi-term match passes
  assert.equal(
    isResultRelevant(
      terms,
      'Top beginner telescope models for stargazing',
      'Choosing refractor or Dobsonian optics for night skies',
      'https://astronomy.example/telescopes',
      0.3,
    ),
    true,
  );
});

test('Citation validation and stripping block hallucinated bracket indices', () => {
  const sources: SourceResult[] = [
    {
      index: 1,
      id: 's1',
      title: 'ISRO mission overview',
      url: 'https://isro.example/m1',
      domain: 'isro.example',
      snippet: 'Mission launched successfully.',
      sourceOrigin: 'web',
    },
    {
      index: 2,
      id: 's2',
      title: 'Solar power report',
      url: 'https://energy.example/r1',
      domain: 'energy.example',
      snippet: 'Capacity grew 18 percent.',
      sourceOrigin: 'web',
    },
  ];

  const badText = 'ISRO launched [1] with capacity up [2] and invented [9].';
  const check = validateCitations(badText, sources);
  assert.deepEqual(check.validIndices, [1, 2]);
  assert.deepEqual(check.invalidIndices, [9]);

  const stripped = stripInvalidCitations(badText, sources.length);
  assert.equal(stripped.includes('[9]'), false);
  assert.equal(validateCitations(stripped, sources).invalidIndices.length, 0);

  const deduped = deduplicateAndCapSources([...sources, { ...sources[0], id: 'dup', index: 3 }], 2);
  assert.equal(deduped.length, 2);
  assert.deepEqual(
    deduped.map((d) => d.index),
    [1, 2],
  );
});

test('Local history groups entries cleanly by Today, Yesterday, and older dates', () => {
  const now = new Date('2026-06-10T15:00:00Z');
  const entries: LocalHistoryEntry[] = [
    { id: '1', query: 'today query', tab: 'all', timestamp: '2026-06-10T12:00:00Z' },
    { id: '2', query: 'yesterday query', tab: 'news', timestamp: '2026-06-09T10:00:00Z' },
    { id: '3', query: 'older query', tab: 'images', timestamp: '2026-06-01T10:00:00Z' },
  ];
  const groups = groupHistoryByDate(entries, now);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].label, 'Today');
  assert.equal(groups[1].label, 'Yesterday');
});

test('50-query multilingual, Hinglish, typo, current-event, and nonsense suite', () => {
  const cases: Array<{ query: string; expectNonsense: boolean; category: string }> = [
    // English (8)
    { query: 'quantum computing error correction 2026', expectNonsense: false, category: 'en' },
    { query: 'how does photosynthesis store light energy', expectNonsense: false, category: 'en' },
    { query: 'best mechanical keyboards for programmers', expectNonsense: false, category: 'en' },
    { query: 'open source search engine architecture BM25', expectNonsense: false, category: 'en' },
    { query: 'history of stepwells in Gujarat', expectNonsense: false, category: 'en' },
    { query: 'climate impact on monsoon rainfall patterns', expectNonsense: false, category: 'en' },
    { query: 'rust vs go web server performance', expectNonsense: false, category: 'en' },
    { query: 'james webb telescope exoplanet discoveries', expectNonsense: false, category: 'en' },
    // Hinglish & romanized Indic (10)
    { query: 'aaj ka mausam kaisa hai ahmedabad me', expectNonsense: false, category: 'hinglish' },
    { query: 'sip mutual fund kaise shuru kare', expectNonsense: false, category: 'hinglish' },
    { query: 'python seekhne ke liye best course batao', expectNonsense: false, category: 'hinglish' },
    { query: 'chai me adrak dalne ke fayde kya hai', expectNonsense: false, category: 'hinglish' },
    { query: 'passport renewal ke liye kya documents chahiye', expectNonsense: false, category: 'hinglish' },
    { query: 'laptop slow chal raha hai fast kaise kare', expectNonsense: false, category: 'hinglish' },
    { query: 'gandhinagar se mumbai train time table', expectNonsense: false, category: 'hinglish' },
    { query: 'upi limit kitni hoti hai ek din me', expectNonsense: false, category: 'hinglish' },
    { query: 'gujarati khichdi kadhi recipe ghar par', expectNonsense: false, category: 'hinglish' },
    { query: 'weight loss ke liye morning routine kya kare', expectNonsense: false, category: 'hinglish' },
    // Hindi Devanagari (6)
    { query: 'भारत के प्रमुख राष्ट्रीय उद्यान', expectNonsense: false, category: 'hi' },
    { query: 'सौर ऊर्जा के लाभ और सीमाएँ', expectNonsense: false, category: 'hi' },
    { query: 'आज के ताजा समाचार विज्ञान', expectNonsense: false, category: 'hi' },
    { query: 'इसरो का अगला अंतरिक्ष मिशन', expectNonsense: false, category: 'hi' },
    { query: 'योग और ध्यान के मानसिक लाभ', expectNonsense: false, category: 'hi' },
    { query: 'कृत्रिम बुद्धिमत्ता का भविष्य शिक्षा में', expectNonsense: false, category: 'hi' },
    // Gujarati (6)
    { query: 'ગુજરાતના પ્રખ્યાત પ્રવાસન સ્થળો', expectNonsense: false, category: 'gu' },
    { query: 'અમદાવાદનું હવામાન આજે', expectNonsense: false, category: 'gu' },
    { query: 'રાણી કી વાવ પાટણનો ઇતિહાસ', expectNonsense: false, category: 'gu' },
    { query: 'સૌર ઊર્જા ગુજરાતમાં પ્રોજેક્ટ', expectNonsense: false, category: 'gu' },
    { query: 'ગુજરાતી સાહિત્યના મુખ્ય કવિઓ', expectNonsense: false, category: 'gu' },
    { query: 'નવા વાહન રજીસ્ટ્રેશન નિયમો', expectNonsense: false, category: 'gu' },
    // Other languages (6)
    { query: 'receta de paella valenciana tradicional', expectNonsense: false, category: 'es' },
    { query: 'meilleurs musées à Paris architecture', expectNonsense: false, category: 'fr' },
    { query: '東京のおすすめ美術館', expectNonsense: false, category: 'ja' },
    { query: 'تاريخ علم الفلك العربي', expectNonsense: false, category: 'ar' },
    { query: 'erneuerbare Energien Entwicklung Deutschland', expectNonsense: false, category: 'de' },
    { query: 'melhor forma de aprender TypeScript', expectNonsense: false, category: 'pt' },
    // Typos & noisy spellings (5)
    { query: 'weathr forcast mumabi tody', expectNonsense: false, category: 'typo' },
    { query: 'how to fix react hydartion erorr', expectNonsense: false, category: 'typo' },
    { query: 'artifical inteligence latest news', expectNonsense: false, category: 'typo' },
    { query: 'pythn list comprehention exampel', expectNonsense: false, category: 'typo' },
    { query: 'isro gaganyaaan launc date', expectNonsense: false, category: 'typo' },
    // Current events / time-sensitive (4)
    { query: 'latest inflation rate India 2026', expectNonsense: false, category: 'current' },
    { query: 'current world cricket championship standings', expectNonsense: false, category: 'current' },
    { query: 'recent NASA Artemis mission updates', expectNonsense: false, category: 'current' },
    { query: 'gold price today per 10 gram India', expectNonsense: false, category: 'current' },
    // Nonsense / gibberish (5)
    { query: 'xkcdqzvwpmlktr', expectNonsense: true, category: 'nonsense' },
    { query: 'aaaaaaaargh', expectNonsense: true, category: 'nonsense' },
    { query: '!!!???...', expectNonsense: true, category: 'nonsense' },
    { query: '   ', expectNonsense: true, category: 'nonsense' },
    { query: 'zzzzzzzzzz', expectNonsense: true, category: 'nonsense' },
  ];

  assert.equal(cases.length, 50);

  for (const tc of cases) {
    assert.equal(
      isNonsenseQuery(tc.query),
      tc.expectNonsense,
      `Unexpected nonsense classification for [${tc.category}]: "${tc.query}"`,
    );
    if (!tc.expectNonsense) {
      const terms = extractSignificantTerms(tc.query);
      assert.ok(
        terms.length >= 1,
        `Expected at least 1 significant term for [${tc.category}]: "${tc.query}"`,
      );
    }
  }
});
