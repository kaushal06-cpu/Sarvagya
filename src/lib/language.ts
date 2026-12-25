import type { LanguageCode } from './types';

const EN_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were',
  'will', 'with', 'this', 'these', 'those', 'their', 'into', 'about', 'can',
]);

const HI_STOP_WORDS = new Set([
  'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'है', 'हैं', 'था', 'थे', 'थी',
  'और', 'या', 'यह', 'वह', 'इस', 'उस', 'एक', 'लिए', 'भी', 'ने', 'हो', 'होता',
  'कर', 'करने', 'किया', 'साथ', 'तथा', 'जो', 'तो', 'ही',
]);

const GU_STOP_WORDS = new Set([
  'અને', 'કે', 'માં', 'છે', 'હતા', 'હતું', 'હતી', 'ના', 'ની', 'નું', 'ને',
  'પર', 'થી', 'એક', 'આ', 'તે', 'પણ', 'માટે', 'જે', 'તો', 'જ', 'હોય', 'થાય',
  'કરી', 'કરવા', 'અથવા', 'સાથે', 'અહીં', 'ત્યાં',
]);

export const SYNONYM_MAP: Record<string, string[]> = {
  search: ['index', 'retrieval', 'lookup', 'खोज', 'શોધ'],
  crawler: ['spider', 'bot', 'scraper', 'क्रॉलर'],
  solar: ['photovoltaic', 'renewable', 'सौर', 'સૌર'],
  energy: ['power', 'electricity', 'ऊर्जा', 'ઊર્જા'],
  space: ['astronomy', 'isro', 'orbit', 'अंतरिक्ष', 'અવકાશ'],
  observatory: ['telescope', 'astronomy', 'वेधशाला'],
  stepwell: ['vav', 'baoli', 'architecture', 'વાવ', 'बावड़ी'],
  gujarat: ['ahmedabad', 'gandhinagar', 'patan', 'ગુજરાત', 'गुजरात'],
  hindi: ['devanagari', 'literature', 'हिंदी', 'हिन्दी'],
  gujarati: ['ગુજરાતી', 'gujarat'],
  python: ['fastapi', 'scrapy', 'py'],
  docker: ['container', 'compose', 'kubernetes'],
  database: ['postgresql', 'postgres', 'sql', 'storage'],
  ranking: ['bm25', 'pagerank', 'relevance', 'scoring'],
  privacy: ['security', 'encryption', 'safe'],
};

export function detectLanguage(text: string): LanguageCode {
  let devanagari = 0;
  let gujarati = 0;
  let latin = 0;

  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x0900 && code <= 0x097f) {
      devanagari += 1;
    } else if (code >= 0x0a80 && code <= 0x0aff) {
      gujarati += 1;
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      latin += 1;
    }
  }

  if (gujarati > devanagari && gujarati >= Math.max(3, latin * 0.25)) {
    return 'gu';
  }
  if (devanagari > gujarati && devanagari >= Math.max(3, latin * 0.25)) {
    return 'hi';
  }
  return 'en';
}

export function stemToken(token: string, lang: LanguageCode): string {
  if (token.length <= 3) return token;

  if (lang === 'en') {
    if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
    if (token.endsWith('ing') && token.length > 5) return token.slice(0, -3);
    if (token.endsWith('ers') && token.length > 5) return token.slice(0, -3);
    if (token.endsWith('ed') && token.length > 4) return token.slice(0, -2);
    if (token.endsWith('es') && token.length > 4) return token.slice(0, -2);
    if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) return token.slice(0, -1);
    return token;
  }

  if (lang === 'hi') {
    const hiSuffixes = ['ियों', 'ियाँ', 'ाओं', 'ेगा', 'ेगी', 'कर', 'ना', 'ता', 'ती', 'ते', 'ों', 'ें'];
    for (const suffix of hiSuffixes) {
      if (token.endsWith(suffix) && token.length > suffix.length + 2) {
        return token.slice(0, -suffix.length);
      }
    }
    return token;
  }

  // Gujarati light suffix strip
  const guSuffixes = ['માંથી', 'વાળા', 'ઓની', 'ઓમાં', 'નું', 'ની', 'ના', 'થી', 'માં', 'ઓ'];
  for (const suffix of guSuffixes) {
    if (token.endsWith(suffix) && token.length > suffix.length + 2) {
      return token.slice(0, -suffix.length);
    }
  }
  return token;
}

export function isStopWord(token: string, lang: LanguageCode): boolean {
  if (lang === 'hi') return HI_STOP_WORDS.has(token);
  if (lang === 'gu') return GU_STOP_WORDS.has(token);
  return EN_STOP_WORDS.has(token);
}

/**
 * Splits Unicode text including Devanagari & Gujarati combining marks (\p{M})
 * so Indic scripts are preserved accurately.
 */
export function tokenize(
  text: string,
  lang?: LanguageCode,
  options: { removeStopWords?: boolean; stem?: boolean } = {},
): string[] {
  const { removeStopWords = true, stem = true } = options;
  const resolvedLang = lang ?? detectLanguage(text);

  const normalized = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u200c\u200d]/g, '');

  const rawTokens = normalized.split(/[^\p{L}\p{N}\p{M}]+/u).filter((t) => t.length > 0);
  const output: string[] = [];

  for (const token of rawTokens) {
    if (token.length === 1 && !/[\p{N}]/u.test(token)) continue;
    if (removeStopWords && isStopWord(token, resolvedLang)) continue;
    output.push(stem ? stemToken(token, resolvedLang) : token);
  }
  return output;
}

export function expandWithSynonyms(terms: string[]): string[] {
  const expanded = new Set<string>();
  for (const term of terms) {
    const lower = term.toLowerCase();
    expanded.add(lower);
    const syns = SYNONYM_MAP[lower];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  return Array.from(expanded);
}

export function languageDisplayName(lang: LanguageCode): string {
  if (lang === 'hi') return 'Hindi';
  if (lang === 'gu') return 'Gujarati';
  return 'English';
}
