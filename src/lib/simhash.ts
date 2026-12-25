const FNV_OFFSET = 14695981039346656037n;
const FNV_PRIME = 1099511628211n;
const MASK_64 = 0xffffffffffffffffn;

function fnv1a64(input: string): bigint {
  let hash = FNV_OFFSET;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * FNV_PRIME) & MASK_64;
  }
  return hash;
}

/**
 * Computes a deterministic 64-bit SimHash hex digest from text content
 * for near-duplicate document detection (Hamming distance <= 3).
 */
export function computeSimHash(text: string): string {
  const tokens = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter((t) => t.length > 1);

  if (tokens.length === 0) {
    return '0000000000000000';
  }

  const weights = new Int32Array(64);
  const tf = new Map<string, number>();
  for (const token of tokens) {
    tf.set(token, (tf.get(token) ?? 0) + 1);
  }

  for (const [token, count] of tf.entries()) {
    const h = fnv1a64(token);
    const w = Math.min(count, 5);
    for (let bit = 0; bit < 64; bit += 1) {
      if ((h >> BigInt(bit)) & 1n) {
        weights[bit] += w;
      } else {
        weights[bit] -= w;
      }
    }
  }

  let fingerprint = 0n;
  for (let bit = 0; bit < 64; bit += 1) {
    if (weights[bit] > 0) {
      fingerprint |= 1n << BigInt(bit);
    }
  }

  return fingerprint.toString(16).padStart(16, '0');
}

export function hammingDistanceHex(hexA: string, hexB: string): number {
  let x = BigInt(`0x${hexA || '0'}`) ^ BigInt(`0x${hexB || '0'}`);
  let distance = 0;
  while (x > 0n) {
    x &= x - 1n;
    distance += 1;
  }
  return distance;
}

export function isNearDuplicate(hexA: string, hexB: string, threshold = 3): boolean {
  return hammingDistanceHex(hexA, hexB) <= threshold;
}

export function simpleContentDigest(input: string): string {
  // Fast browser-safe 64-bit hex fingerprint (server uses node:crypto SHA-256)
  return fnv1a64(input.trim().toLowerCase().replace(/\s+/g, ' ')).toString(16).padStart(16, '0');
}
