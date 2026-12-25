import type { FileType, InstantAnswer } from './types';

export interface ParsedQuery {
  raw: string;
  phrases: string[];
  excludes: string[];
  sites: string[];
  filetypes: FileType[];
  orGroups: string[][];
  positiveTerms: string[];
}

export function parseQuery(rawQuery: string): ParsedQuery {
  const raw = rawQuery.trim();
  const phrases: string[] = [];
  const excludes: string[] = [];
  const sites: string[] = [];
  const filetypes: FileType[] = [];

  // Extract quoted exact phrases first
  let remainder = raw.replace(/"([^"]+)"/g, (_match, phrase: string) => {
    const cleaned = phrase.trim();
    if (cleaned) phrases.push(cleaned);
    return ' ';
  });

  // Extract site: and filetype: operators and -excludes
  const tokens = remainder.split(/\s+/).filter(Boolean);
  const keptTokens: string[] = [];

  for (const token of tokens) {
    const siteMatch = token.match(/^site:([^\s]+)$/i);
    if (siteMatch) {
      sites.push(siteMatch[1].toLowerCase().replace(/^www\./, ''));
      continue;
    }

    const ftMatch = token.match(/^filetype:(pdf|html)$/i);
    if (ftMatch) {
      filetypes.push(ftMatch[1].toLowerCase() as FileType);
      continue;
    }

    if (token.startsWith('-') && token.length > 1) {
      excludes.push(token.slice(1).toLowerCase());
      continue;
    }

    keptTokens.push(token);
  }

  // Handle OR grouping: "alpha OR beta gamma"
  const orGroups: string[][] = [];
  const positiveTerms: string[] = [];

  let i = 0;
  while (i < keptTokens.length) {
    if (keptTokens[i + 1] === 'OR' && keptTokens[i + 2]) {
      const group: string[] = [keptTokens[i].toLowerCase()];
      while (keptTokens[i + 1] === 'OR' && keptTokens[i + 2]) {
        group.push(keptTokens[i + 2].toLowerCase());
        i += 2;
      }
      orGroups.push(group);
      positiveTerms.push(...group);
      i += 1;
    } else if (keptTokens[i] !== 'OR') {
      positiveTerms.push(keptTokens[i].toLowerCase());
      i += 1;
    } else {
      i += 1;
    }
  }

  return {
    raw,
    phrases,
    excludes,
    sites,
    filetypes,
    orGroups,
    positiveTerms,
  };
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1).fill(0);

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[n];
}

export function suggestSpelling(
  rawQuery: string,
  vocabulary: string[],
  knownTerms: Set<string>,
): string | null {
  const trimmed = rawQuery.trim();
  if (!trimmed || trimmed.includes('"') || trimmed.includes('site:') || trimmed.includes('filetype:')) {
    return null;
  }

  const words = trimmed.split(/\s+/);
  let changed = false;

  const corrected = words.map((word) => {
    const lower = word.toLowerCase();
    if (lower.length < 4 || knownTerms.has(lower) || /^\d+$/.test(lower)) {
      return word;
    }

    let bestWord = word;
    let bestDist = Infinity;
    const maxDist = lower.length <= 5 ? 1 : 2;

    for (const candidate of vocabulary) {
      if (Math.abs(candidate.length - lower.length) > maxDist) continue;
      if (candidate[0] !== lower[0] && levenshtein(candidate, lower) > 1) continue;
      const d = levenshtein(lower, candidate);
      if (d > 0 && d <= maxDist && d < bestDist) {
        bestDist = d;
        bestWord = candidate;
      }
    }

    if (bestWord !== word) {
      changed = true;
    }
    return bestWord;
  });

  return changed ? corrected.join(' ') : null;
}

// --- Safe arithmetic evaluator (shunting-yard, zero eval) ---

function evaluateSafeArithmetic(expr: string): number | null {
  const cleaned = expr.replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/');
  if (!/^[\d+\-*/().%^]+$/.test(cleaned) || !/\d/.test(cleaned)) {
    return null;
  }
  if (cleaned.length > 64) return null;

  // Tokenize numbers, unary minus, operators, parens
  const tokens: string[] = [];
  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\d|\./.test(ch)) {
      let num = '';
      while (i < cleaned.length && /[\d.]/.test(cleaned[i])) {
        num += cleaned[i];
        i += 1;
      }
      if (num.split('.').length > 2) return null;
      tokens.push(num);
    } else if ('+-*/%^()'.includes(ch)) {
      const prev = tokens[tokens.length - 1];
      if (ch === '-' && (tokens.length === 0 || '+-*/%^('.includes(prev))) {
        tokens.push('u-');
      } else {
        tokens.push(ch);
      }
      i += 1;
    } else {
      return null;
    }
  }

  const prec: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3, 'u-': 4 };
  const rightAssoc = new Set(['^', 'u-']);
  const output: string[] = [];
  const ops: string[] = [];

  for (const token of tokens) {
    if (/^\d/.test(token)) {
      output.push(token);
    } else if (token === '(') {
      ops.push(token);
    } else if (token === ')') {
      while (ops.length && ops[ops.length - 1] !== '(') {
        output.push(ops.pop()!);
      }
      if (!ops.length) return null;
      ops.pop();
    } else {
      while (
        ops.length &&
        ops[ops.length - 1] !== '(' &&
        (prec[ops[ops.length - 1]] > prec[token] ||
          (prec[ops[ops.length - 1]] === prec[token] && !rightAssoc.has(token)))
      ) {
        output.push(ops.pop()!);
      }
      ops.push(token);
    }
  }

  while (ops.length) {
    const op = ops.pop()!;
    if (op === '(') return null;
    output.push(op);
  }

  const stack: number[] = [];
  for (const token of output) {
    if (/^\d/.test(token)) {
      stack.push(Number(token));
    } else if (token === 'u-') {
      if (stack.length < 1) return null;
      stack.push(-stack.pop()!);
    } else {
      if (stack.length < 2) return null;
      const b = stack.pop()!;
      const a = stack.pop()!;
      if (token === '+') stack.push(a + b);
      else if (token === '-') stack.push(a - b);
      else if (token === '*') stack.push(a * b);
      else if (token === '/') {
        if (b === 0) return null;
        stack.push(a / b);
      } else if (token === '%') {
        if (b === 0) return null;
        stack.push(a % b);
      } else if (token === '^') {
        stack.push(Math.pow(a, b));
      }
    }
  }

  if (stack.length !== 1 || !Number.isFinite(stack[0])) return null;
  return stack[0];
}

const LENGTH_TO_METERS: Record<string, number> = {
  m: 1,
  meter: 1,
  meters: 1,
  km: 1000,
  kilometer: 1000,
  kilometers: 1000,
  cm: 0.01,
  mm: 0.001,
  mi: 1609.344,
  mile: 1609.344,
  miles: 1609.344,
  ft: 0.3048,
  foot: 0.3048,
  feet: 0.3048,
  in: 0.0254,
  inch: 0.0254,
  inches: 0.0254,
};

const MASS_TO_KG: Record<string, number> = {
  kg: 1,
  kilogram: 1,
  kilograms: 1,
  g: 0.001,
  gram: 0.001,
  grams: 0.001,
  lb: 0.45359237,
  lbs: 0.45359237,
  pound: 0.45359237,
  pounds: 0.45359237,
  oz: 0.028349523,
};

const CITY_TIMEZONES: Record<string, string> = {
  india: 'Asia/Kolkata',
  ist: 'Asia/Kolkata',
  mumbai: 'Asia/Kolkata',
  delhi: 'Asia/Kolkata',
  ahmedabad: 'Asia/Kolkata',
  gandhinagar: 'Asia/Kolkata',
  london: 'Europe/London',
  utc: 'UTC',
  gmt: 'UTC',
  tokyo: 'Asia/Tokyo',
  singapore: 'Asia/Singapore',
  dubai: 'Asia/Dubai',
  'new york': 'America/New_York',
  nyc: 'America/New_York',
  'san francisco': 'America/Los_Angeles',
  california: 'America/Los_Angeles',
  paris: 'Europe/Paris',
  berlin: 'Europe/Berlin',
};

function formatNum(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  return Number(value.toFixed(4)).toString();
}

export function computeInstantAnswer(rawQuery: string, now = new Date()): InstantAnswer | null {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  // 1. Unit conversions: "10 km to miles", "32 c to f", "5 kg in lbs"
  const convMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*([a-z°]+)\s+(?:to|in)\s+([a-z°]+)$/i);
  if (convMatch) {
    const val = Number(convMatch[1]);
    const from = convMatch[2].toLowerCase().replace('°', '');
    const to = convMatch[3].toLowerCase().replace('°', '');

    if ((from === 'c' || from === 'celsius') && (to === 'f' || to === 'fahrenheit')) {
      const out = (val * 9) / 5 + 32;
      return {
        type: 'unit',
        label: 'Temperature conversion',
        expression: `${val} °C`,
        result: `${formatNum(out)} °F`,
        detail: 'Formula: (°C × 9/5) + 32',
      };
    }
    if ((from === 'f' || from === 'fahrenheit') && (to === 'c' || to === 'celsius')) {
      const out = ((val - 32) * 5) / 9;
      return {
        type: 'unit',
        label: 'Temperature conversion',
        expression: `${val} °F`,
        result: `${formatNum(out)} °C`,
        detail: 'Formula: (°F − 32) × 5/9',
      };
    }

    if (from in LENGTH_TO_METERS && to in LENGTH_TO_METERS) {
      const out = (val * LENGTH_TO_METERS[from]) / LENGTH_TO_METERS[to];
      return {
        type: 'unit',
        label: 'Unit conversion',
        expression: `${val} ${from}`,
        result: `${formatNum(out)} ${to}`,
        detail: `Exact SI length conversion (${LENGTH_TO_METERS[from] / LENGTH_TO_METERS[to]} factor)`,
      };
    }

    if (from in MASS_TO_KG && to in MASS_TO_KG) {
      const out = (val * MASS_TO_KG[from]) / MASS_TO_KG[to];
      return {
        type: 'unit',
        label: 'Unit conversion',
        expression: `${val} ${from}`,
        result: `${formatNum(out)} ${to}`,
        detail: 'Exact SI mass conversion',
      };
    }
  }

  // 2. Time lookup: "time in ahmedabad", "time in tokyo", "current time"
  const timeMatch = trimmed.match(/^(?:current\s+)?time(?:\s+in\s+([a-z\s]+))?$/i);
  if (timeMatch) {
    const place = (timeMatch[1] ?? 'india').trim().toLowerCase();
    const tz = CITY_TIMEZONES[place];
    if (tz) {
      const formattedTime = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(now);
      const formattedDate = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      }).format(now);
      return {
        type: 'time',
        label: `Current time in ${place.replace(/\b\w/g, (c) => c.toUpperCase())}`,
        expression: tz,
        result: formattedTime,
        detail: formattedDate,
      };
    }
  }

  // 3. Safe calculator: "25 * 4 + 12", "(100 / 4)^2"
  if (/[+\-*/%^×÷]/.test(trimmed)) {
    const calcResult = evaluateSafeArithmetic(trimmed);
    if (calcResult !== null) {
      return {
        type: 'calculator',
        label: 'Calculator',
        expression: `${trimmed} =`,
        result: formatNum(calcResult),
        detail: 'Computed locally with safe arithmetic parser',
      };
    }
  }

  return null;
}
