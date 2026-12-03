export const CARD_TYPES = ["premise", "location", "lore", "npc", "item", "rule", "custom"] as const;
export type CardType = (typeof CARD_TYPES)[number];

export const ACTIVATIONS = ["always", "keyword", "current", "off"] as const;
export type Activation = (typeof ACTIVATIONS)[number];

export interface NarrativeCard {
  id: string;
  type: CardType;
  title: string;
  content: string;
  activation: Activation;
  keywords: string[];
  /** Higher goes first when keyword-triggered cards compete for space. */
  priority: number;
  /** Written by the model for a term the story hadn't mentioned yet; worth a check. */
  draft?: boolean;
  /**
   * An NPC made from a character card or persona: its name and text follow that
   * card, and it shows that card's portrait and expressions (see core/npcLink).
   */
  link?: CardLink;
  /** An NPC's own portrait as a data: URL, kept when a linked NPC becomes a separate copy. */
  avatar?: string;
  /** An NPC's own extra portraits, kept the same way. */
  expressions?: Expression[];
  /** An NPC's own full-body sprite and sprite variants for the Visual Novel view, kept the same way. */
  sprite?: string;
  sprites?: Expression[];
}

/** The character card or persona a linked NPC follows. */
export interface CardLink {
  kind: "character" | "persona";
  id: string;
  /** Fingerprint of the source's name and text when the NPC's text was made, so a later edit is noticed. */
  basis: string;
}

export const CARD_TYPE_INFO: Record<CardType, { label: string; hint: string; defaultActivation: Activation }> = {
  premise: { label: "Premise", hint: "The story's setup, tone and genre.", defaultActivation: "always" },
  location: { label: "Location", hint: "A place: what it looks like, who is there, the mood.", defaultActivation: "current" },
  lore: { label: "Lore", hint: "World facts, history, magic, factions.", defaultActivation: "keyword" },
  npc: { label: "NPC", hint: "A side character the main character may meet.", defaultActivation: "keyword" },
  item: { label: "Item", hint: "An object that matters to the plot.", defaultActivation: "keyword" },
  rule: { label: "Rule", hint: "How the story should be written, e.g. \"second person, no romance\".", defaultActivation: "always" },
  custom: { label: "Custom", hint: "Anything else.", defaultActivation: "keyword" },
};

export const ACTIVATION_INFO: Record<Activation, string> = {
  always: "Always sent",
  keyword: "Sent when a keyword appears",
  current: "Sent while it's the current location",
  off: "Off",
};

export interface Character {
  id: string;
  name: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  alternateGreetings: string[];
  exampleDialogue: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  creatorNotes: string;
  creator: string;
  characterVersion: string;
  tags: string[];
  /** PNG or other image as a data: URL, or empty. */
  avatar: string;
  /**
   * Extra portraits, each under a name the model can pick with a reply
   * ("smug", "angry"). Optional so cards from older backups still load.
   */
  expressions?: Expression[];
  /**
   * Full-body picture for the Visual Novel view, as a data: URL, or empty.
   * Optional so older data still loads.
   */
  sprite?: string;
  /** Sprite variants, picked by the same keywords and moods as expressions (see core/sprites). */
  sprites?: Expression[];
  /**
   * The card's original data object, kept so export can return every field
   * LAISEE doesn't edit (extensions, V3 assets, and so on) unchanged.
   */
  sourceData: Record<string, unknown>;
}

/** One extra portrait for a character. */
export interface Expression {
  /** What the model writes to pick it, such as "smug". */
  name: string;
  /** The image as a data: URL. */
  image: string;
  /** More keywords that show this picture, such as "amused" and "glad" for "happy". */
  also?: string[];
}

export interface Persona {
  id: string;
  name: string;
  description: string;
  /** Portrait as a data: URL, or empty. Optional so older data still loads. */
  avatar?: string;
  /** Extra portraits, picked by mood like a character's (see core/expressions). */
  expressions?: Expression[];
  /** Full-body sprite and its variants for the Visual Novel view (see core/sprites). */
  sprite?: string;
  sprites?: Expression[];
}
