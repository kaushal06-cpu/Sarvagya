import assert from 'node:assert/strict';
import test from 'node:test';
import { groupHistoryByDate } from './history';
import { isCommonNoiseWord, tokenize } from './language';
import { computeInstantAnswer, parseQuery } from './queryParser';
import {
  deduplicateAndCapSources,
  extractSignificantTerms,
  filterRelevantResults,
  isNonsenseQuery,
  isResultRelevant,
  stripHinglishFiller,
  stripInvalidCitations,
  validateCitations,
} from './relevance';
import { computeSimHash, hammingDistanceHex } from './simhash';
import { sanitizeGeminiModelName } from '../../server/gemini';
import {
  extractPlaceQuery,
  isLiveTimeSensitiveQuery,
  mergeWithRRF,
  shouldQueryNewsForAll,
  shouldRewriteQuery,
} from './rrf';
import { detectInstantWidgetIntent, resolveKnownTimeZone } from './instantAnswers';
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

test('RRF rewrite heuristic triggers on non-ASCII, Hinglish, typos, and long questions only', () => {
  assert.equal(shouldRewriteQuery('quantum computing'), false);
  assert.equal(shouldRewriteQuery('react documentation'), false);
  assert.equal(shouldRewriteQuery('अहमदाबाद मौसम'), true);
  assert.equal(shouldRewriteQuery('python seekhne ke liye best course batao'), true);
  assert.equal(shouldRewriteQuery('how should i learn rust systems programming?'), true);
  assert.equal(shouldRewriteQuery('weathr forcast mumabi sooooo fast'), true);
});

test('Live time-sensitive queries bypass cache and place queries detect map intent', () => {
  assert.equal(isLiveTimeSensitiveQuery('what time is it'), true);
  assert.equal(isLiveTimeSensitiveQuery('abhi kitne baje hai'), true);
  assert.equal(isLiveTimeSensitiveQuery('weather in Ahmedabad'), true);
  assert.equal(isLiveTimeSensitiveQuery('100 usd to inr'), true);
  assert.equal(isLiveTimeSensitiveQuery('history of Rani ki Vav stepwell'), false);

  assert.equal(extractPlaceQuery('map of Sabarmati Ashram'), 'Sabarmati Ashram');
  assert.equal(extractPlaceQuery('cafes in Pune'), 'cafes in Pune');
  assert.equal(extractPlaceQuery('restaurants near me'), 'restaurants near me');
  assert.equal(extractPlaceQuery('define ephemeral'), null);
  assert.equal(extractPlaceQuery('25 * 4'), null);
});

test('mergeWithRRF fuses lists, deduplicates canonical URLs, caps domains, and reindexes', () => {
  const mk = (
    id: string,
    url: string,
    domain: string,
    title: string,
    publishedAt?: string,
    snippet = 'Solar power grid engineering report detailing efficiency gains across modern installations.',
  ): SourceResult => ({
    index: 0,
    id,
    title,
    url,
    domain,
    snippet,
    sourceOrigin: 'web',
    publishedAt,
  });

  const listA = [
    mk('a1', 'https://wikipedia.org/wiki/Solar_power', 'wikipedia.org', 'Solar power overview'),
    mk('a2', 'https://blog.example/s1', 'blog.example', 'Rooftop panel tilt angles', undefined, 'Comparing south-facing tilt optimization across northern latitudes.'),
    mk('a3', 'https://blog.example/s2', 'blog.example', 'Inverter clipping explained', undefined, 'Why oversized DC arrays still yield higher annual kilowatt-hour totals.'),
    mk('a4', 'https://blog.example/s3', 'blog.example', 'Battery thermal management', undefined, 'Liquid cooling loops extend lithium iron phosphate cycle lifespan.'),
  ];
  const listB = [
    mk('b1', 'https://www.wikipedia.org/wiki/Solar_power/', 'wikipedia.org', 'Solar power overview'),
    mk('b2', 'https://nasa.gov/solar-energy', 'nasa.gov', 'NASA Solar Energy', new Date().toISOString()),
  ];

  const merged = mergeWithRRF([listA, listB], 'solar power energy', { maxPerDomain: 2, maxResults: 10 });
  assert.equal(merged[0].domain, 'wikipedia.org');
  assert.equal(merged.filter((r) => r.domain === 'wikipedia.org').length, 1);
  assert.equal(merged.filter((r) => r.domain === 'blog.example').length, 2);
  assert.deepEqual(
    merged.map((r) => r.index),
    merged.map((_, i) => i + 1),
  );
  assert.ok((merged[0].rrfScore ?? 0) > (merged[merged.length - 1].rrfScore ?? 0));
});

test('Instant answer detector handles clock (EN/Hinglish/HI/GU), weather, currency, dictionary, translate, timer, and stopwatch', () => {
  assert.deepEqual(detectInstantWidgetIntent('what time is it'), { kind: 'clock' });
  assert.deepEqual(detectInstantWidgetIntent('abhi time kya hua hai'), { kind: 'clock' });
  assert.deepEqual(detectInstantWidgetIntent('kitne baje hai'), { kind: 'clock' });
  assert.deepEqual(detectInstantWidgetIntent('અત્યારે કેટલા વાગ્યા'), { kind: 'clock' });
  assert.deepEqual(detectInstantWidgetIntent('समय क्या हुआ'), { kind: 'clock' });

  const ahmedabadClock = detectInstantWidgetIntent('ahmedabad me time');
  assert.equal(ahmedabadClock?.kind, 'clock');
  if (ahmedabadClock?.kind === 'clock') {
    assert.equal(ahmedabadClock.timeZone, 'Asia/Kolkata');
  }
  assert.equal(resolveKnownTimeZone('Tokyo'), 'Asia/Tokyo');

  assert.deepEqual(detectInstantWidgetIntent('weather in Mumbai'), { kind: 'weather', city: 'Mumbai' });
  assert.deepEqual(detectInstantWidgetIntent('aaj ka mausam'), { kind: 'weather' });
  assert.deepEqual(detectInstantWidgetIntent('100 usd to inr'), { kind: 'currency', amount: 100, from: 'USD', to: 'INR' });
  assert.deepEqual(detectInstantWidgetIntent('define serendipity'), { kind: 'dictionary', word: 'serendipity' });
  assert.deepEqual(detectInstantWidgetIntent('ubiquitous ka matlab'), { kind: 'dictionary', word: 'ubiquitous' });
  assert.deepEqual(detectInstantWidgetIntent('translate good morning to hindi'), {
    kind: 'translate',
    text: 'good morning',
    targetLang: 'hindi',
  });
  assert.deepEqual(detectInstantWidgetIntent('timer 5 min'), { kind: 'timer', seconds: 300 });
  assert.deepEqual(detectInstantWidgetIntent('30 sec timer'), { kind: 'timer', seconds: 30 });
  assert.deepEqual(detectInstantWidgetIntent('stopwatch'), { kind: 'stopwatch' });
  assert.equal(detectInstantWidgetIntent('how does CRISPR gene editing work'), null);
});

test('Hinglish and non-English results survive relevance filtering via rewritten queries', () => {
  assert.equal(stripHinglishFiller('rani ki vav ka itihas kya hai?'), 'rani vav itihas');
  const candidates: SourceResult[] = [
    {
      index: 1,
      id: 'w1',
      title: 'Rani ki Vav — Stepwell Architecture & History',
      url: 'https://en.wikipedia.org/wiki/Rani_ki_Vav',
      domain: 'en.wikipedia.org',
      snippet: 'UNESCO World Heritage stepwell in Patan, Gujarat built in the 11th century.',
      sourceOrigin: 'web',
    },
    {
      index: 2,
      id: 'w2',
      title: 'Sourdough Bread Baking Guide',
      url: 'https://baking.example/bread',
      domain: 'baking.example',
      snippet: 'Flour, yeast, and water hydration tips.',
      sourceOrigin: 'web',
    },
  ];
  const kept = filterRelevantResults(candidates, [
    'पाटण की बावड़ी का इतिहास',
    'Rani ki Vav stepwell history',
  ]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].id, 'w1');
});

test('sanitizeGeminiModelName returns only gemini- prefixed names', () => {
  assert.equal(sanitizeGeminiModelName('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(sanitizeGeminiModelName('gemini-helium'), 'gemini-helium');
  assert.equal(sanitizeGeminiModelName('secret-internal-model'), undefined);
  assert.equal(sanitizeGeminiModelName('gemini-2.5; rm -rf /'), undefined);
  assert.equal(sanitizeGeminiModelName(''), undefined);
  assert.equal(sanitizeGeminiModelName(undefined), undefined);
});

test('Indic live queries and news detection trigger properly', () => {
  assert.equal(isLiveTimeSensitiveQuery('आज का टेम्परेचर क्या है भाई?'), true);
  assert.equal(isLiveTimeSensitiveQuery('અમદાવાદનું હવામાન'), true);
  assert.equal(shouldQueryNewsForAll('latest ISRO launch 2026'), true);
  assert.equal(shouldQueryNewsForAll('आज के ताजा समाचार'), true);
  assert.equal(shouldQueryNewsForAll('photosynthesis mechanism'), false);
});

test('mergeWithRRF applies BM25 reranking, corroboration, freshness on news, SimHash dedup, and adjacent domain diversity', () => {
  const nowIso = new Date().toISOString();
  const oldIso = new Date(Date.now() - 120 * 86_400_000).toISOString();

  const listSerper: SourceResult[] = [
    {
      index: 0,
      id: 's-1',
      title: 'General energy overview',
      url: 'https://news.example/old-energy',
      domain: 'news.example',
      snippet: 'Long historical review of power grids and turbines.',
      sourceOrigin: 'serper',
      sourcesUsed: ['serper'],
      publishedAt: oldIso,
    },
    {
      index: 0,
      id: 's-2',
      title: 'Perovskite solar tandem record efficiency breakthrough',
      url: 'https://science.example/perovskite-record',
      domain: 'science.example',
      snippet: 'Researchers report a new perovskite tandem solar cell efficiency record in laboratory testing.',
      sourceOrigin: 'serper',
      sourcesUsed: ['serper'],
      publishedAt: nowIso,
    },
    {
      index: 0,
      id: 's-3',
      title: 'Perovskite solar tandem record efficiency breakthrough',
      url: 'https://mirror.example/perovskite-copy',
      domain: 'mirror.example',
      snippet: 'Researchers report a new perovskite tandem solar cell efficiency record in laboratory testing.',
      sourceOrigin: 'serper',
      sourcesUsed: ['serper'],
      publishedAt: nowIso,
    },
    {
      index: 0,
      id: 's-4',
      title: 'Solar panel maintenance guide',
      url: 'https://news.example/maintenance-1',
      domain: 'news.example',
      snippet: 'Tips for cleaning rooftop photovoltaic panels during dry seasons.',
      sourceOrigin: 'serper',
      sourcesUsed: ['serper'],
    },
  ];

  const listTavily: SourceResult[] = [
    {
      index: 0,
      id: 't-1',
      title: 'Perovskite solar tandem record efficiency breakthrough',
      url: 'https://www.science.example/perovskite-record/',
      domain: 'science.example',
      snippet: 'Researchers report a new perovskite tandem solar cell efficiency record in laboratory testing.',
      sourceOrigin: 'tavily',
      sourcesUsed: ['tavily'],
      publishedAt: nowIso,
    },
    {
      index: 0,
      id: 't-2',
      title: 'Breaking grid battery storage update',
      url: 'https://grid.example/fresh-update',
      domain: 'grid.example',
      snippet: 'Grid-scale storage capacity expanded sharply this week.',
      sourceOrigin: 'tavily',
      sourcesUsed: ['tavily'],
      publishedAt: nowIso,
    },
  ];

  const ranked = mergeWithRRF([listSerper, listTavily], 'perovskite tandem efficiency', {
    k: 60,
    tab: 'news',
    maxPerDomain: 2,
    maxResults: 10,
  });

  // Corroborated + BM25 + fresh item wins #1
  assert.equal(ranked[0].domain, 'science.example');
  assert.deepEqual(ranked[0].sourcesUsed?.sort(), ['serper', 'tavily']);
  assert.ok((ranked[0].bm25Score ?? 0) > 0.5);

  // Near-duplicate mirror should be removed by SimHash
  assert.equal(
    ranked.some((r) => r.domain === 'mirror.example'),
    false,
  );

  // Adjacent domain diversity check
  for (let i = 1; i < ranked.length; i += 1) {
    const otherExists = ranked.slice(i).some((r) => r.domain !== ranked[i - 1].domain);
    if (otherExists) {
      assert.notEqual(ranked[i].domain, ranked[i - 1].domain);
    }
  }
});


