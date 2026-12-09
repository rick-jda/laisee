/**
 * Campaign IDs and Campaign-Specific Details.
 *
 * Every story (campaign) has a short, readable ID such as "drowned-bell",
 * unique across the library. A character card can carry any number of
 * Campaign-Specific Details entries: a text box of rules and descriptions
 * that apply only in the campaigns it names. That lets one character have a
 * different history or incarnation in each campaign.
 *
 * Only entries that name the open story's ID are sent, right after the
 * character's own text, whatever role the character has in the story (main,
 * side, or played by the player). Branches of a story share its ID, so the
 * details hold on every branch.
 */

export interface CampaignDetail {
  id: string;
  /** The campaign IDs this entry applies to. At least one; an entry with none is never sent. */
  campaigns: string[];
  /** Rules and descriptions true only in those campaigns. */
  text: string;
}

/** Longest campaign ID made from a title. A typed one may be longer, up to MAX_TYPED. */
const MAX_MADE = 24;
const MAX_TYPED = 48;

/**
 * A campaign ID in its one spelling: lower case letters, digits and single
 * hyphens, no accents, so "The Drowned Bell!" and "the-drowned-bell" are the
 * same ID. Empty when nothing usable is left.
 */
export function normalizeCampaignId(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_TYPED)
    .replace(/-+$/, "");
}

/** A short ID made from a story's title: "The Drowned Bell" is "drowned-bell". */
export function campaignIdFrom(title: string): string {
  const words = normalizeCampaignId(title).split("-").filter(Boolean);
  // "The" and "A" at the start add length and nothing else.
  if (words.length > 1 && ["the", "a", "an"].includes(words[0]!)) words.shift();
  let out = "";
  for (const w of words) {
    const next = out ? `${out}-${w}` : w;
    if (next.length > MAX_MADE) break;
    out = next;
  }
  return out || words[0]?.slice(0, MAX_MADE) || "campaign";
}

/** The ID itself if nobody has it, else the first free one of id-2, id-3 and so on. */
export function uniqueCampaignId(id: string, taken: Iterable<string>): string {
  const base = normalizeCampaignId(id) || "campaign";
  const used = new Set([...taken].map(normalizeCampaignId));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** The IDs in a comma-separated field, each in its one spelling, without repeats. */
export function parseCampaignList(raw: string): string[] {
  return [...new Set(raw.split(",").map(normalizeCampaignId).filter(Boolean))];
}

/** The texts of a character's entries that apply in the given campaign, in order. */
export function detailsFor(entries: CampaignDetail[] | undefined, campaignId: string): string[] {
  const id = normalizeCampaignId(campaignId);
  if (!id || !entries?.length) return [];
  return entries.filter((e) => e.text.trim() && e.campaigns.some((c) => normalizeCampaignId(c) === id)).map((e) => e.text.trim());
}

/**
 * The applying details of everyone who has some, by character id. Characters
 * reach the prompt as main characters, as the player's character and as side
 * characters' NPC cards, all keyed by the character's id.
 */
export function campaignDetailsMap(characters: { id: string; campaignDetails?: CampaignDetail[] }[], campaignId: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const c of characters) {
    const texts = detailsFor(c.campaignDetails, campaignId);
    if (texts.length) out[c.id] = texts;
  }
  return out;
}

/** How applying details follow a character's text in the prompt. */
export const CAMPAIGN_DETAILS_HEAD = "Campaign-specific details (true in this story; where they differ from the above, these win):";

/** The prompt lines for a character's applying details, or none. */
export function campaignDetailLines(texts: string[] | undefined): string[] {
  return texts?.length ? [CAMPAIGN_DETAILS_HEAD, ...texts] : [];
}

/** Entries with a new campaign ID in place of an old one, after a story's ID changes. Null when none named it. */
export function renameCampaign(entries: CampaignDetail[] | undefined, from: string, to: string): CampaignDetail[] | null {
  const a = normalizeCampaignId(from);
  const b = normalizeCampaignId(to);
  if (!entries?.length || !a || !b || a === b || !entries.some((e) => e.campaigns.includes(a))) return null;
  return entries.map((e) => (e.campaigns.includes(a) ? { ...e, campaigns: [...new Set(e.campaigns.map((c) => (c === a ? b : c)))] } : e));
}

/** Entries with a campaign added to the chosen ones and, if there's text, a new entry for it. */
export function addCampaignTo(entries: CampaignDetail[] | undefined, campaignId: string, reuse: string[], text: string, makeId: () => string): CampaignDetail[] {
  const id = normalizeCampaignId(campaignId);
  const out = (entries ?? []).map((e) => (reuse.includes(e.id) && !e.campaigns.includes(id) ? { ...e, campaigns: [...e.campaigns, id] } : e));
  if (text.trim()) out.push({ id: makeId(), campaigns: [id], text: text.trim() });
  return out;
}

/** Stored entries, ignoring anything malformed. Campaign IDs are kept in their one spelling. */
export function parseCampaignDetails(json: string | undefined | null): CampaignDetail[] {
  try {
    const v: unknown = JSON.parse(json || "[]");
    if (!Array.isArray(v)) return [];
    return v.flatMap((x, i) => {
      if (!x || typeof x !== "object") return [];
      const o = x as Record<string, unknown>;
      const text = typeof o.text === "string" ? o.text : "";
      const campaigns = Array.isArray(o.campaigns) ? parseCampaignList(o.campaigns.filter((c) => typeof c === "string").join(",")) : [];
      if (!text.trim() && !campaigns.length) return [];
      return [{ id: typeof o.id === "string" && o.id ? o.id : `detail-${i + 1}`, campaigns, text }];
    });
  } catch {
    return [];
  }
}

/** Entries as stored; empty ones are dropped. */
export function campaignDetailsJson(entries: CampaignDetail[] | undefined): string {
  const kept = (entries ?? []).filter((e) => e.text.trim() || e.campaigns.length);
  return kept.length ? JSON.stringify(kept.map((e) => ({ id: e.id, campaigns: e.campaigns, text: e.text }))) : "";
}

/** The problem with a typed campaign ID for a story, or null when it's fine. */
export function campaignIdProblem(raw: string, storyId: string | null, stories: { id: string; campaignId: string }[]): string | null {
  const id = normalizeCampaignId(raw);
  if (!id) return "A campaign ID needs at least one letter or digit.";
  const other = stories.find((s) => s.id !== storyId && normalizeCampaignId(s.campaignId) === id);
  return other ? `Another story already uses "${id}".` : null;
}
