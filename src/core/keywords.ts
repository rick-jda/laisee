/**
 * True when any keyword appears in the text as a whole word or phrase,
 * ignoring case. "Mira" matches "mira's" but not "Miranda".
 */
export function matchesKeywords(text: string, keywords: string[]): boolean {
  return keywordAt(text, keywords) >= 0;
}

/** Where the first of the keywords appears in the text (matched as in matchesKeywords), or -1. */
export function keywordAt(text: string, keywords: string[]): number {
  let best = -1;
  for (const k of keywords) {
    const kw = k.trim();
    if (!kw) continue;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(kw)}(?![\\p{L}\\p{N}_])`, "iu");
    const m = pattern.exec(text);
    if (m && (best < 0 || m.index < best)) best = m.index;
  }
  return best;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
