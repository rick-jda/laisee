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

/**
 * The words that bring a keyword card into the prompt: its own keywords, or,
 * when it has none, its title (without a leading "the", "a" or "an" too, and an NPC's first name), so a card left
 * without keywords still comes in when it's named rather than never.
 */
export function cardKeywords(card: { type?: string; title: string; keywords: string[] }): string[] {
  const own = card.keywords.map((k) => k.trim()).filter(Boolean);
  if (own.length) return own;
  const title = card.title.trim();
  if (!title) return [];
  const out = [title];
  // "The wreckers" also comes in on "wreckers".
  const bare = title.replace(/^(the|a|an)\s+/i, "");
  if (bare && bare !== title) out.push(bare);
  const first = bare.split(/\s+/)[0] ?? "";
  if (card.type === "npc" && first && first !== bare) out.push(first);
  return out;
}
