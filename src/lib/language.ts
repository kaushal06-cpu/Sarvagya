// Universal Unicode tokenizer used by the optional local crawler index.
// Accepts any script (Latin, Devanagari, Gujarati, Arabic, CJK, Cyrillic, etc.).

const NOISE_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were',
  'will', 'with', 'this', 'these', 'those', 'their', 'into', 'about', 'can',
  'what', 'which', 'who', 'where', 'when', 'why', 'how', 'do', 'does', 'did',
  'kya', 'hai', 'hain', 'kaise', 'kab', 'kaha', 'kyun', 'ka', 'ki', 'ke', 'ko',
  'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'है', 'हैं', 'और', 'या',
  'અને', 'કે', 'માં', 'છે', 'ના', 'ની', 'નું', 'ને', 'પર', 'થી',
]);

export function tokenize(
  text: string,
  options: { removeStopWords?: boolean } = {},
): string[] {
  const { removeStopWords = true } = options;
  const normalized = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u200c\u200d]/g, '');

  const rawTokens = normalized.split(/[^\p{L}\p{N}\p{M}]+/u).filter((t) => t.length > 0);
  const out: string[] = [];
  for (const token of rawTokens) {
    if (token.length === 1 && !/[\p{N}]/u.test(token)) continue;
    if (removeStopWords && NOISE_WORDS.has(token)) continue;
    out.push(token);
  }
  return out;
}

export function isCommonNoiseWord(token: string): boolean {
  return NOISE_WORDS.has(token.toLowerCase());
}
