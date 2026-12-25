import * as cheerio from 'cheerio';
import { createHash } from 'node:crypto';
import dns from 'node:dns/promises';
import { detectLanguage } from '../src/lib/language';
import { computeSimHash, isNearDuplicate } from '../src/lib/simhash';
import {
  extractDomain,
  isBlockedHostname,
  isCrawlerTrap,
  isPrivateOrBlockedIp,
  isSafeHttpUrl,
  normalizeUrl,
} from '../src/lib/urlSafety';
import type { LinkEdge, MediaItem, SearchDocument } from '../src/lib/types';

export const SARVAGYA_USER_AGENT =
  process.env.SARVAGYA_USER_AGENT || 'SarvagyaBot/1.0 (+https://sarvagya.local/bot)';
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_PDF_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 10000;

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  if (!isSafeHttpUrl(rawUrl)) {
    throw new Error('Only http and https URLs are allowed');
  }
  const parsed = new URL(rawUrl);
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error(`Blocked internal or loopback host: ${parsed.hostname}`);
  }
  // DNS resolution SSRF defense (blocks DNS rebinding to private ranges)
  const records = await dns.lookup(parsed.hostname, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error(`Could not resolve host: ${parsed.hostname}`);
  }
  for (const record of records) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error(`Blocked private IP resolution (${record.address}) for ${parsed.hostname}`);
    }
  }
  return parsed;
}

export interface ParsedRobotsRule {
  allows: string[];
  disallows: string[];
  crawlDelayMs: number;
  sitemaps: string[];
}

export function parseRobotsTxt(robotsTxt: string, userAgentToken = 'sarvagyabot'): ParsedRobotsRule {
  const lines = robotsTxt.split(/\r?\n/);
  const allows: string[] = [];
  const disallows: string[] = [];
  const sitemaps: string[] = [];
  let crawlDelayMs = 1200;

  let activeSection = false;
  let specificMatched = false;

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (directive === 'sitemap' && value) {
      sitemaps.push(value);
      continue;
    }

    if (directive === 'user-agent') {
      const ua = value.toLowerCase();
      if (ua === userAgentToken) {
        activeSection = true;
        specificMatched = true;
      } else if (ua === '*' && !specificMatched) {
        activeSection = true;
      } else {
        activeSection = false;
      }
      continue;
    }

    if (!activeSection) continue;

    if (directive === 'disallow' && value) disallows.push(value);
    else if (directive === 'allow' && value) allows.push(value);
    else if (directive === 'crawl-delay') {
      const sec = Number(value);
      if (Number.isFinite(sec) && sec > 0) {
        crawlDelayMs = Math.min(30000, Math.max(500, Math.round(sec * 1000)));
      }
    }
  }

  return { allows, disallows, crawlDelayMs, sitemaps };
}

export function isPathAllowedByRobots(pathname: string, rule: ParsedRobotsRule): boolean {
  let longestAllow = -1;
  let longestDisallow = -1;

  for (const pattern of rule.allows) {
    if (pathname.startsWith(pattern) && pattern.length > longestAllow) {
      longestAllow = pattern.length;
    }
  }
  for (const pattern of rule.disallows) {
    if (pathname.startsWith(pattern) && pattern.length > longestDisallow) {
      longestDisallow = pattern.length;
    }
  }
  if (longestDisallow === -1) return true;
  return longestAllow >= longestDisallow;
}

async function safeFetchWithRedirects(startUrl: string, maxBytes: number): Promise<{
  finalUrl: string;
  status: number;
  contentType: string;
  bodyBuffer: Buffer;
}> {
  let currentUrl = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertSafePublicUrl(currentUrl);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': SARVAGYA_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/pdf;q=0.8,*/*;q=0.5',
        },
        signal: controller.signal,
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const loc = response.headers.get('location');
        if (!loc) {
          throw new Error(`Redirect (${response.status}) missing Location header`);
        }
        const nextUrl = normalizeUrl(loc, currentUrl);
        if (!nextUrl) throw new Error('Invalid redirect target URL');
        currentUrl = nextUrl;
        continue;
      }

      const contentType = response.headers.get('content-type') || 'text/html';
      const reader = response.body?.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (received > maxBytes) {
            await reader.cancel();
            throw new Error(`Response exceeded max size limit (${maxBytes} bytes)`);
          }
          chunks.push(value);
        }
      }

      return {
        finalUrl: currentUrl,
        status: response.status,
        contentType,
        bodyBuffer: Buffer.concat(chunks),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`Exceeded max redirect hops (${MAX_REDIRECTS})`);
}

function extractReadablePdfText(buf: Buffer): string {
  // Lightweight dependency-free printable text extraction from PDF streams
  const latin = buf.toString('latin1');
  const literals = latin.match(/\(([^()]{3,160})\)/g) ?? [];
  const cleaned = literals
    .map((m) => m.slice(1, -1).replace(/\\[nrt]/g, ' ').replace(/[^\x20-\x7E]+/g, ' '))
    .filter((s) => /[a-zA-Z]{3,}/.test(s))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 6000);
}

export interface CrawlOutcome {
  status: 'indexed' | 'dead' | 'duplicate' | 'noindex' | 'error';
  httpStatus?: number;
  errorMessage?: string;
  document?: SearchDocument;
  discoveredUrls: string[];
  linkEdges: LinkEdge[];
  mediaItems: MediaItem[];
  robotsTxt?: string;
  crawlDelayMs?: number;
}

export async function crawlSingleUrl(
  rawUrl: string,
  existingHashes: Set<string>,
  existingSimHashes: string[],
  cachedRobots?: string,
): Promise<CrawlOutcome> {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) {
    return { status: 'error', errorMessage: 'Invalid URL', discoveredUrls: [], linkEdges: [], mediaItems: [] };
  }
  if (isCrawlerTrap(normalized)) {
    return { status: 'error', errorMessage: 'Skipped crawler trap URL', discoveredUrls: [], linkEdges: [], mediaItems: [] };
  }

  try {
    const parsedUrl = await assertSafePublicUrl(normalized);
    let robotsTxt = cachedRobots ?? '';
    let crawlDelayMs = 1200;

    if (!robotsTxt) {
      try {
        const robotsRes = await safeFetchWithRedirects(`${parsedUrl.origin}/robots.txt`, 128 * 1024);
        if (robotsRes.status === 200) {
          robotsTxt = robotsRes.bodyBuffer.toString('utf8').slice(0, 20000);
        }
      } catch {
        // Treat unreachable robots.txt as allow with default politeness delay
      }
    }

    if (robotsTxt) {
      const rule = parseRobotsTxt(robotsTxt);
      crawlDelayMs = rule.crawlDelayMs;
      if (!isPathAllowedByRobots(parsedUrl.pathname, rule)) {
        return {
          status: 'error',
          errorMessage: 'Disallowed by robots.txt',
          robotsTxt,
          crawlDelayMs,
          discoveredUrls: [],
          linkEdges: [],
          mediaItems: [],
        };
      }
    }

    const res = await safeFetchWithRedirects(normalized, MAX_PDF_BYTES);

    if (res.status === 404 || res.status === 410) {
      return {
        status: 'dead',
        httpStatus: res.status,
        errorMessage: `Dead page (${res.status})`,
        robotsTxt,
        crawlDelayMs,
        discoveredUrls: [],
        linkEdges: [],
        mediaItems: [],
      };
    }
    if (res.status < 200 || res.status >= 300) {
      return {
        status: 'error',
        httpStatus: res.status,
        errorMessage: `HTTP ${res.status}`,
        robotsTxt,
        crawlDelayMs,
        discoveredUrls: [],
        linkEdges: [],
        mediaItems: [],
      };
    }

    const domain = extractDomain(res.finalUrl);
    const urlHash = sha256Hex(res.finalUrl);
    const nowIso = new Date().toISOString();

    if (res.contentType.includes('application/pdf') || res.finalUrl.toLowerCase().endsWith('.pdf')) {
      const pdfText = extractReadablePdfText(res.bodyBuffer);
      const title = res.finalUrl.split('/').pop() || domain;
      const contentHash = sha256Hex(pdfText || res.finalUrl);
      const simhash = computeSimHash(pdfText || title);
      if (existingHashes.has(contentHash) || existingSimHashes.some((s) => isNearDuplicate(s, simhash))) {
        return { status: 'duplicate', httpStatus: res.status, robotsTxt, crawlDelayMs, discoveredUrls: [], linkEdges: [], mediaItems: [] };
      }

      const doc: SearchDocument = {
        id: `doc-crawl-${urlHash.slice(0, 12)}`,
        url: res.finalUrl,
        urlHash,
        canonicalUrl: res.finalUrl,
        domain,
        title: decodeURIComponent(title),
        description: pdfText.slice(0, 220) || `Indexed PDF document from ${domain}`,
        headings: [decodeURIComponent(title)],
        body: pdfText,
        anchorText: '',
        language: detectLanguage(pdfText || title),
        fileType: 'pdf',
        faviconLabel: domain.slice(0, 2).toUpperCase(),
        faviconColor: '#7C2D12',
        publishedAt: nowIso,
        crawledAt: nowIso,
        pagerank: 0.3,
        spamScore: 0,
        safeFlag: true,
        isNews: false,
        contentHash,
        simhash,
        dead: false,
      };
      return {
        status: 'indexed',
        httpStatus: res.status,
        document: doc,
        robotsTxt,
        crawlDelayMs,
        discoveredUrls: [],
        linkEdges: [],
        mediaItems: [],
      };
    }

    if (res.bodyBuffer.byteLength > MAX_HTML_BYTES) {
      return {
        status: 'error',
        httpStatus: res.status,
        errorMessage: 'HTML exceeded 2 MB limit',
        robotsTxt,
        crawlDelayMs,
        discoveredUrls: [],
        linkEdges: [],
        mediaItems: [],
      };
    }

    const html = res.bodyBuffer.toString('utf8');
    const $ = cheerio.load(html);

    const robotsMeta = ($('meta[name="robots"]').attr('content') || '').toLowerCase();
    if (robotsMeta.includes('noindex')) {
      return {
        status: 'noindex',
        httpStatus: res.status,
        errorMessage: 'Skipped due to meta noindex',
        robotsTxt,
        crawlDelayMs,
        discoveredUrls: [],
        linkEdges: [],
        mediaItems: [],
      };
    }
    const nofollow = robotsMeta.includes('nofollow');

    const canonicalRaw = $('link[rel="canonical"]').attr('href');
    const canonicalUrl = (canonicalRaw && normalizeUrl(canonicalRaw, res.finalUrl)) || res.finalUrl;

    $('script, style, noscript, iframe, svg').remove();

    const title = ($('title').first().text() || domain).replace(/\s+/g, ' ').trim().slice(0, 140);
    const description = (
      $('meta[name="description"]').attr('content') ||
      $('meta[property="og:description"]').attr('content') ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260);
    const headings = $('h1, h2, h3')
      .slice(0, 12)
      .map((_i, el) => $(el).text().replace(/\s+/g, ' ').trim())
      .get()
      .filter((h) => h.length >= 3 && h.length <= 120);

    const body = ($('main').text() || $('article').text() || $('body').text())
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 8000);

    const combined = `${title} ${description} ${body}`;
    const contentHash = sha256Hex(combined);
    const simhash = computeSimHash(combined);

    if (existingHashes.has(contentHash) || existingSimHashes.some((s) => isNearDuplicate(s, simhash))) {
      return {
        status: 'duplicate',
        httpStatus: res.status,
        errorMessage: 'Exact or near-duplicate content skipped',
        robotsTxt,
        crawlDelayMs,
        discoveredUrls: [],
        linkEdges: [],
        mediaItems: [],
      };
    }

    const publishedRaw =
      $('meta[property="article:published_time"]').attr('content') ||
      $('time[datetime]').first().attr('datetime') ||
      '';
    const parsedDate = Date.parse(publishedRaw);
    const publishedAt = Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : nowIso;

    const docId = `doc-crawl-${urlHash.slice(0, 12)}`;
    const discoveredUrls: string[] = [];
    const linkEdges: LinkEdge[] = [];

    if (!nofollow) {
      $('a[href]').slice(0, 40).each((_i, el) => {
        const href = $(el).attr('href');
        if (!href) return;
        const rel = ($(el).attr('rel') || '').toLowerCase();
        if (rel.includes('nofollow')) return;
        const target = normalizeUrl(href, res.finalUrl);
        if (!target || isCrawlerTrap(target)) return;
        if (discoveredUrls.length < 20) discoveredUrls.push(target);
        linkEdges.push({
          sourceDocId: docId,
          targetUrlHash: sha256Hex(target),
          anchorText: $(el).text().replace(/\s+/g, ' ').trim().slice(0, 80),
        });
      });
    }

    const mediaItems: MediaItem[] = [];
    const language = detectLanguage(combined);
    $('img[src]').slice(0, 4).each((idx, el) => {
      const src = normalizeUrl($(el).attr('src') || '', res.finalUrl);
      const alt = ($(el).attr('alt') || '').trim();
      if (!src || !alt) return;
      mediaItems.push({
        id: `media-crawl-${docId}-${idx}`,
        documentId: docId,
        kind: 'image',
        title: alt.slice(0, 100),
        description: description || title,
        sourceUrl: res.finalUrl,
        domain,
        thumbnailUrl: src,
        altText: alt,
        language,
        publishedAt,
        safeFlag: true,
      });
    });

    const doc: SearchDocument = {
      id: docId,
      url: res.finalUrl,
      urlHash,
      canonicalUrl,
      domain,
      title,
      description: description || body.slice(0, 210),
      headings,
      body,
      anchorText: '',
      language,
      fileType: 'html',
      faviconLabel: domain.slice(0, 2).toUpperCase(),
      faviconColor: '#0F5C6E',
      publishedAt,
      crawledAt: nowIso,
      pagerank: 0.35,
      spamScore: 0,
      safeFlag: true,
      isNews: /\/news\/|article:published_time/i.test(res.finalUrl + html.slice(0, 2000)),
      contentHash,
      simhash,
      dead: false,
    };

    return {
      status: 'indexed',
      httpStatus: res.status,
      document: doc,
      robotsTxt,
      crawlDelayMs,
      discoveredUrls,
      linkEdges,
      mediaItems,
    };
  } catch (err) {
    return {
      status: 'error',
      errorMessage: err instanceof Error ? err.message : 'Crawl failed',
      discoveredUrls: [],
      linkEdges: [],
      mediaItems: [],
    };
  }
}
