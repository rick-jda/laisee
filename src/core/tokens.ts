/**
 * Rough token count for budgeting when the server can't count for us.
 * English prose runs about 4 characters per token; 3.5 leaves a safety margin.
 * CJK and other wide scripts run about one token per character on common
 * vocabularies, so counting them as Latin would undercount them ~3.5x and let
 * CJK-heavy stories overflow the context window without a warning.
 */
// Hiragana, katakana, CJK ideographs (incl. extension A), Hangul syllables and
// jamo, CJK compatibility forms, full-width forms. Each wide character counts
// as one token even though many vocabularies merge common ones into fewer —
// the estimate stays conservative, which is what budgeting needs.
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x11ff], // Hangul jamo
  [0x3040, 0x30ff], // Hiragana, katakana
  [0x3400, 0x4dbf], // CJK ideographs, extension A
  [0x4e00, 0x9fff], // CJK ideographs
  [0xac00, 0xd7af], // Hangul syllables
  [0xf900, 0xfaff], // CJK compatibility ideographs
  [0xff00, 0xffef], // Full-width forms
];

function isWide(code: number): boolean {
  return WIDE_RANGES.some(([lo, hi]) => code >= lo && code <= hi);
}

/**
 * Tokens a chat template adds around each message (role name, start/end markers).
 * Templates add roughly 3-10; history budgets count this per message so a long
 * chat can't creep past the context size.
 */
export const MESSAGE_OVERHEAD = 4;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let wide = 0;
  for (const ch of text) if (isWide(ch.codePointAt(0)!)) wide++;
  return wide + Math.ceil((text.length - wide) / 3.5);
}