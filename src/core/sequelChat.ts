/**
 * Planning a sequel in Lacy's campaign chat.
 *
 * Instead of the Create sequel review screen, the player can talk the sequel
 * over with Lacy. The chat opens with messages of its own: Lacy reads back
 * through the original and presents what the sequel autofill wrote (see
 * core/sequel): the "Previously on…" recap, where everyone stands with each
 * other, the open threads, and what changed for each character and card.
 * Then she asks what to adjust. Everything sits in the chat's side pane as
 * cards, which Lacy rewrites as the player decides, and Create sequel makes
 * the sequel from them. The original's own text is never changed.
 *
 * This module holds the pure parts: the draft's starting cards, the opening
 * messages, and what the finished draft means for the sequel.
 */
import { campaignPlan, roleOf, type CampaignCard, type CampaignDraft, type CampaignMessage, type CampaignPlan, type CharacterRole } from "./campaign";
import { CARD_TYPE_INFO, type CardType } from "./cards/types";
import { SEQUEL_PART_INFO, SEQUEL_PARTS, type SequelPart, type SequelSubject } from "./sequel";

/** A carried character's or card's starting card in the sequel chat. Text is filled in as the autofill writes it. */
export function carriedCard(s: SequelSubject, extra: { personality?: string; side?: string; keywords?: string[] } = {}): CampaignCard {
  const role: CharacterRole | undefined = s.kind === "character" ? (s.role ?? "side") : undefined;
  return {
    id: s.id,
    kind: s.kind === "character" ? "character" : s.kind,
    title: s.name,
    content: s.text,
    personality: extra.personality ?? "",
    keywords: extra.keywords ?? s.keywords ?? (role === "side" ? [s.name] : []),
    ...(role ? { role } : {}),
    ...(extra.side?.trim() ? { side: extra.side.trim() } : {}),
    libraryId: s.id,
  };
}

/** The sequel's own recap, relationships or open threads card in the chat draft. */
export function partCard(part: SequelPart, text: string): CampaignCard {
  return { id: `sequel-part-${part}`, kind: "custom", title: SEQUEL_PART_INFO[part].label, content: text, personality: "", keywords: [], sequelPart: part };
}

/** A sequel chat's starting draft: the carried cast and cards, and the sequel's own three cards, still empty. */
export function sequelChatDraft(o: { originalId: string; originalTitle: string; title: string; campaignId?: string; carried: CampaignCard[]; parts?: Partial<Record<SequelPart, string>> }): CampaignDraft {
  return {
    messages: [{ role: "assistant", content: readingMessage(o.originalTitle, o.title) }],
    cards: [...SEQUEL_PARTS.map((p) => partCard(p, o.parts?.[p] ?? "")), ...o.carried],
    ...(o.campaignId ? { campaignId: o.campaignId } : {}),
    sequel: { originalId: o.originalId, originalTitle: o.originalTitle, title: o.title, carried: o.carried.map((c) => c.id) },
  };
}

const q = (t: string) => `"${t.trim() || "the story"}"`;

/** Lacy's first message, while she reads back through the original. */
export function readingMessage(originalTitle: string, title: string): string {
  return `Welcome back! Let's plan ${q(title)}, the sequel to ${q(originalTitle)}. Give me a moment to read back through how ${q(originalTitle)} ended, and I'll show you what carries over.`;
}

/** Lacy presents one of the sequel's own cards; null when the original left nothing of the kind. */
export function partMessage(part: SequelPart, text: string, originalTitle: string): string | null {
  const t = text.trim();
  if (part === "recap") {
    return t
      ? `**Previously on ${originalTitle.trim() || "the story"}.** Here's the story so far, as the sequel will remember it:\n\n${t}`
      : `I couldn't put together a recap of ${q(originalTitle)}, so the sequel has no "Previously on…" card yet. Tell me the main beats and I'll write one.`;
  }
  if (part === "relationships") return t ? `**Where everyone stands.** At the end of ${q(originalTitle)}:\n\n${t}` : null;
  return t ? `**Still open.** Threads ${q(originalTitle)} left for the sequel to pick up:\n\n${t}` : null;
}

/** Labels for the details message: a character's role, or a card's type. */
function labelOf(c: CampaignCard): string {
  const role = roleOf(c);
  if (role) return role === "main" ? "main character" : role === "player" ? "played by you" : "side character";
  return c.kind in CARD_TYPE_INFO ? CARD_TYPE_INFO[c.kind as CardType].label.toLowerCase() : c.kind;
}

/** Lacy presents what changed for each carried character and card. */
export function detailsMessage(cards: CampaignCard[], originalTitle: string): string {
  const carried = cards.filter((c) => c.libraryId && !c.sequelPart);
  const changed = carried.filter((c) => c.details?.trim());
  const same = carried.filter((c) => !c.details?.trim());
  if (!carried.length) return `${q(originalTitle)} has no characters or cards to carry over, so the sequel starts with a clean slate.`;
  const out: string[] = [];
  if (changed.length) {
    out.push(`**What changed.** Each of these gets sequel details, sent after their own text in the sequel only; ${q(originalTitle)} stays exactly as it is:`);
    for (const c of changed) out.push(`**${c.title}** (${labelOf(c)}): ${c.details!.trim()}`);
  } else out.push(`Nothing in ${q(originalTitle)} changed its characters or cards enough to note, so they all carry over as they are.`);
  if (changed.length && same.length) out.push(`Carried over as they are: ${same.map((c) => c.title).join(", ")}.`);
  return out.join("\n\n");
}

/** Lacy's question once everything's on show. */
export function askMessage(): string {
  return [
    "That's everything, and it's all on the right. What would you like to change for the sequel? For example:",
    "- move time forward (a few weeks, or years) and update everyone to match",
    "- change where two characters stand, or resolve, drop or add an open thread",
    "- bring in someone or somewhere new, or leave someone behind",
    "- write an opening scene that bridges from the ending into the sequel",
    "",
    "Or, if it all looks right, press Create sequel on the right.",
  ].join("\n");
}

/** Every opening message at once, for a sequel brought over from the review screen. */
export function presentationMessages(cards: CampaignCard[], originalTitle: string, title: string): CampaignMessage[] {
  const text = (p: SequelPart) => cards.find((c) => c.sequelPart === p)?.content ?? "";
  const parts = SEQUEL_PARTS.map((p) => partMessage(p, text(p), originalTitle)).filter((m): m is string => !!m);
  return [readingMessage(originalTitle, title), ...parts, detailsMessage(cards, originalTitle), askMessage()].map((content) => ({ role: "assistant" as const, content }));
}

/** What a finished sequel draft makes. */
export interface SequelChatPlan {
  /** The sequel's own cards, in order, with text. */
  parts: { part: SequelPart; text: string }[];
  /** Carried (and library) characters and cards with sequel details or reused entries to add. */
  details: { id: string; character: boolean; text: string; reuse: string[] }[];
  /** Characters by role, in the draft's order: library ones by id, new ones as planned. */
  mains: ({ id: string } | { planned: CampaignPlan["mains"][number] })[];
  player: { id: string } | { planned: NonNullable<CampaignPlan["player"]> } | null;
  sides: ({ id: string; keywords: string[] } | { planned: CampaignPlan["sides"][number]["character"]; keywords: string[] })[];
  /** New narrative cards for the sequel, and the index of the first new location. */
  cards: CampaignPlan["cards"];
  startIndex: number | null;
  opening: string;
  /** Carried cards the player dropped: detached from the sequel. */
  droppedCards: string[];
}

/**
 * The sequel a finished chat draft makes. The cast follows the roles in the
 * draft (so Lacy or the player can promote, demote or drop someone); new
 * cards and characters come from the same plan as a new campaign's.
 */
export function sequelChatPlan(draft: CampaignDraft, isCharacter: (id: string) => boolean): SequelChatPlan {
  const own = draft.cards.filter((c) => !c.libraryId && !c.sequelPart);
  const plan = campaignPlan(own);
  const people = draft.cards.filter((c) => c.kind === "character" && c.title.trim());
  const newPerson = new Map<string, CampaignPlan["mains"][number]>();
  // The plan names its characters; match them back to the draft's cards in order.
  for (const p of [plan.character, ...plan.mains, plan.player, ...plan.sides.map((s) => s.character)]) {
    if (!p) continue;
    const card = own.find((c) => c.kind === "character" && c.title.trim() === p.name && !newPerson.has(c.id));
    if (card) newPerson.set(card.id, p);
  }
  const ref = (c: CampaignCard) => (c.libraryId ? { id: c.libraryId } : { planned: newPerson.get(c.id)! });
  const inPlan = (c: CampaignCard) => !!c.libraryId || newPerson.has(c.id);
  const mains = people.filter((c) => roleOf(c) === "main" && inPlan(c)).map(ref);
  const playerCard = people.find((c) => roleOf(c) === "player" && inPlan(c));
  const sides = people
    .filter((c) => roleOf(c) === "side" && inPlan(c))
    .map((c) => ({ ...ref(c), keywords: c.keywords.filter((k) => k.trim().toLowerCase() !== c.title.trim().toLowerCase()) }));
  const present = new Set(draft.cards.map((c) => c.libraryId).filter(Boolean));
  return {
    parts: SEQUEL_PARTS.map((part) => ({ part, text: draft.cards.find((c) => c.sequelPart === part)?.content.trim() ?? "" })).filter((p) => p.text),
    details: draft.cards
      .filter((c) => c.libraryId && (c.details?.trim() || c.reuse?.length))
      .map((c) => ({ id: c.libraryId!, character: c.kind === "character" && isCharacter(c.libraryId!), text: c.details?.trim() ?? "", reuse: c.reuse ?? [] })),
    mains,
    player: playerCard ? ref(playerCard) : null,
    sides,
    cards: plan.cards,
    startIndex: plan.startIndex,
    opening: plan.opening,
    droppedCards: (draft.sequel?.carried ?? []).filter((id) => !present.has(id) && !isCharacter(id)),
  };
}
