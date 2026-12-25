const TRACKING_PARAM_PREFIXES = ['utm_', 'ga_', 'mc_', 'pk_'];
const TRACKING_PARAM_EXACT = new Set([
  'fbclid',
  'gclid',
  'msclkid',
  'ref',
  'ref_src',
  'igshid',
  'yclid',
  '_hsenc',
  '_hsmi',
]);

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeUrl(rawUrl: string, baseUrl?: string): string | null {
  try {
    const parsed = baseUrl ? new URL(rawUrl.trim(), baseUrl) : new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();

    if (
      (parsed.protocol === 'http:' && parsed.port === '80') ||
      (parsed.protocol === 'https:' && parsed.port === '443')
    ) {
      parsed.port = '';
    }

    const keys = Array.from(parsed.searchParams.keys());
    for (const key of keys) {
      const lower = key.toLowerCase();
      if (
        TRACKING_PARAM_EXACT.has(lower) ||
        TRACKING_PARAM_PREFIXES.some((prefix) => lower.startsWith(prefix))
      ) {
        parsed.searchParams.delete(key);
      }
    }

    const sortedParams = Array.from(parsed.searchParams.entries()).sort(([a, av], [b, bv]) => {
      if (a === b) return av.localeCompare(bv);
      return a.localeCompare(b);
    });
    parsed.search = '';
    for (const [k, v] of sortedParams) {
      parsed.searchParams.append(k, v);
    }

    if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractDomain(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isCrawlerTrap(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (rawUrl.length > 350) return true;

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length > 10) return true;

    const counts = new Map<string, number>();
    for (const seg of segments) {
      const lower = seg.toLowerCase();
      const next = (counts.get(lower) ?? 0) + 1;
      counts.set(lower, next);
      if (next >= 3) return true;
    }

    if (Array.from(parsed.searchParams.keys()).length > 6) return true;
    if (/(sessionid|phpsessid|jsessionid|sid)=/i.test(parsed.search)) return true;

    // Infinite calendar loops
    if (/\/(19|20)\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])\/.+\/(19|20)\d{2}\//.test(parsed.pathname)) {
      return true;
    }

    return false;
  } catch {
    return true;
  }
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    num = (num << 8) | octet;
  }
  return num >>> 0;
}

function inCidr(ipInt: number, base: string, maskBits: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isPrivateOrBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (!ip) return true;

  // Strip IPv6 brackets if present
  const clean = ip.replace(/^\[|\]$/g, '');

  // Check IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
  const mappedMatch = clean.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const v4Candidate = mappedMatch ? mappedMatch[1] : clean;

  const v4 = ipv4ToInt(v4Candidate);
  if (v4 !== null) {
    const blockedRanges: Array<[string, number]> = [
      ['0.0.0.0', 8],
      ['10.0.0.0', 8],
      ['100.64.0.0', 10], // CGNAT
      ['127.0.0.0', 8], // loopback
      ['169.254.0.0', 16], // link-local / cloud metadata
      ['172.16.0.0', 12],
      ['192.0.0.0', 24],
      ['192.0.2.0', 24],
      ['192.168.0.0', 16],
      ['198.18.0.0', 15],
      ['224.0.0.0', 4], // multicast
      ['240.0.0.0', 4],
    ];
    return blockedRanges.some(([base, bits]) => inCidr(v4, base, bits));
  }

  // IPv6 checks
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
  if (clean.startsWith('ff')) return true;

  return false;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
    return isPrivateOrBlockedIp(host);
  }
  return false;
}
