/**
 * True when any keyword appears in the text as a whole word or phrase,
 * ignoring case. "Mira" matches "mira's" but not "Miranda".
 */
export function matchesKeywords(text: string, keywords: string[]): boolean {
  return keywords.some((k) => {
    const kw = k.trim();
    if (!kw) return false;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(kw)}(?![\\p{L}\\p{N}_])`, "iu");
    return pattern.test(text);
  });
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
