import type { CampaignDetail } from "../campaignDetails";
import type { LocationTitleCard } from "../titleCards";
import type { ArcBeat, TropeTarget } from "../plot";
import type { EventSettings } from "../randomEvents";
export const CARD_TYPES = ["genre", "premise", "arc", "trope", "event", "location", "lore", "npc", "item", "rule", "custom"] as const;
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
  /** How the main sprite stands on the stage (see core/framing). */
  spriteFrame?: SpriteFrame;
  /** A location's sprite lighting for its main image (see core/lighting); its variants have their own. */
  light?: Lighting;
  /** A location's title card choices (see core/titleCards): its description in small print, its own style. */
  titleCard?: LocationTitleCard;
  /** Dynamic Shots: cut-in pictures for the Visual Novel view, fired by keywords (see core/dynamicShots). Any card type. */
  shots?: DynamicShot[];
  /**
   * Not a stored card: a side character of the open story, shown to the rest
   * of the app as a linked NPC card (see core/storyCast). Its id is the
   * character's. Never saved, and left out of the Library.
   */
  cast?: boolean;
  /** A main character after the story's first one (see core/storyCast): sent in full, every reply. */
  castMain?: boolean;
  /**
   * Campaign-Specific Details: text sent after the card's own in the
   * campaigns (stories) each entry names, so a sequel can say what became of
   * a place, item or faction without changing the card (see core/campaignDetails).
   */
  campaignDetails?: CampaignDetail[];
  /**
   * A sequel's own card, written from the story it continues (see
   * core/sequel): its "Previously on…" recap, relationship ledger or open
   * threads. Attached to that sequel only; the recap is shown as its opening.
   */
  sequelPart?: "recap" | "relationships" | "threads";
  /** A Narrative Arc's beats, in story order (see core/plot). Only arcs use it. */
  beats?: ArcBeat[];
  /**
   * What a trope is aimed at: characters, locations, arcs (or one of an arc's
   * beats) and genres. None: a light touch the model uses by its own judgment.
   * Several: sent in full only while all of them match (see core/plot).
   */
  targets?: TropeTarget[];
  /** A trope whose progress the chronicle keeps a short note on, such as a relationship thawing. */
  track?: boolean;
  /** A Random Event's chance, where it can happen, who it involves and whether it can happen again (see core/randomEvents). */
  event?: EventSettings;
}

/** The character card or persona a linked NPC follows. */
export interface CardLink {
  kind: "character" | "persona";
  id: string;
  /** Fingerprint of the source's name and text when the NPC's text was made, so a later edit is noticed. */
  basis: string;
}

export const CARD_TYPE_INFO: Record<CardType, { label: string; hint: string; defaultActivation: Activation }> = {
  genre: {
    label: "Genre",
    hint: "The story's tropes, prose style and pacing. Sent with every reply while it's the story's genre.",
    defaultActivation: "current",
  },
  premise: { label: "Premise", hint: "The story's setup and tone.", defaultActivation: "always" },
  arc: {
    label: "Narrative Arc",
    hint: "Key beats the story should build toward, in order: events that must happen, or changes in a character. The story is steered gently toward the next beat.",
    defaultActivation: "always",
  },
  trope: {
    label: "Trope",
    hint: "A convention the story should use when it fits, such as \"Defrosting Ice Queen\". Aim it at a character, place, arc beat or genre to bring it in only there.",
    defaultActivation: "always",
  },
  event: {
    label: "Random Event",
    hint: "A setpiece, scene or other event that may happen during the story at random, such as a bandit attack. When it comes up, the model adapts it to the scene it lands in.",
    defaultActivation: "always",
  },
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

/**
 * Card types sent every reply when set to Always that read just as well by
 * keyword: the always-sent check offers to switch them (see the Scene pane).
 */
export const KEYWORD_SWITCHABLE: ReadonlySet<CardType> = new Set<CardType>(["lore", "npc", "item", "custom"]);

/** A stored card set to Always that could be sent by keyword instead; a sequel's own cards stay always-sent. */
export function canSendByKeyword(c: NarrativeCard): boolean {
  return !c.cast && !c.castMain && !c.sequelPart && c.activation === "always" && KEYWORD_SWITCHABLE.has(c.type);
}

/** How a card can be switched on: a genre is only ever the story's current genre or off; "current" is for locations and genres. */
export function activationsFor(type: CardType): Activation[] {
  if (type === "genre") return ["current", "off"];
  if (type === "arc" || type === "trope" || type === "event") return ["always", "off"];
  return ACTIVATIONS.filter((a) => a !== "current" || type === "location");
}

/** What an activation means for a card of this type. */
export function activationLabel(type: CardType, a: Activation): string {
  if (type === "genre" && a === "current") return "Sent while it's the story's genre";
  if (type === "arc" && a === "always") return "Steers every story it's in";
  if (type === "trope" && a === "always") return "In play in every story it's in";
  if (type === "event" && a === "always") return "Can happen in every story it's in";
  return ACTIVATION_INFO[a];
}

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
  /** How the main sprite stands on the stage (see core/framing); variants follow it unless they have their own. */
  spriteFrame?: SpriteFrame;
  /** Core Sprites: the fixed poses beside the main (Neutral) sprite (see core/coreSprites). */
  coreSprites?: CoreSprites;
  /** Dynamic Shots: cut-in pictures for the Visual Novel view, fired by keywords (see core/dynamicShots). */
  shots?: DynamicShot[];
  /**
   * Side Character Mode: a short version of the character (about 1,000
   * characters) sent when they're a side character rather than the main one.
   * Empty means none yet (see core/side).
   */
  side?: string;
  /** Fingerprint of the name and text the side version was written from, so a later edit is noticed. */
  sideBasis?: string;
  /** The character's own pronouns ("she/her"), used when they have Forms. Optional. */
  pronouns?: string;
  /**
   * Other forms of the character (a disguise, a transformation), each with its
   * own optional name, pronouns, personality, appearance and pictures; what a
   * Form leaves empty is the card's (see core/forms). Optional.
   */
  forms?: CharacterForm[];
  /**
   * Campaign-Specific Details: rules and descriptions that apply only in the
   * campaigns (stories) each entry names, so the same character can have a
   * different history in each one (see core/campaignDetails). Optional.
   */
  campaignDetails?: CampaignDetail[];
  /**
   * The card's original data object, kept so export can return every field
   * LAISEE doesn't edit (extensions, V3 assets, and so on) unchanged.
   */
  sourceData: Record<string, unknown>;
}

/**
 * One Form of a character. Every field but id and name is optional; empty
 * ones are the default card's. A picture of NO_IMAGE ("none") means no
 * picture, rather than the default's.
 */
export interface CharacterForm {
  id: string;
  /** What the Form is called in menus and by the model: "Disguise", "Werewolf". */
  name: string;
  /** What others call the character while in it: "Sir Ashby". Empty keeps the card's name. */
  displayName?: string;
  pronouns?: string;
  personality?: string;
  appearance?: string;
  avatar?: string;
  expressions?: Expression[];
  sprite?: string;
  sprites?: Expression[];
  /** How this Form's own main sprite stands on the stage (see core/framing). */
  spriteFrame?: SpriteFrame;
  /** This Form's own Core Sprites (see core/coreSprites). */
  coreSprites?: CoreSprites;
  /** This Form's own Side Character Mode text; empty uses the card's (see core/side). */
  side?: string;
  /** Fingerprint of what this Form's side version was written from. */
  sideBasis?: string;
  /** This Form's own Dynamic Shots. While in it, only these fire; none means no shots (see core/dynamicShots). */
  shots?: DynamicShot[];
  /** A secret identity: only those in knownBy know who it really is. */
  secret?: boolean;
  /** Names of those who know, with {{user}} for the player's persona. */
  knownBy?: string[];
  /** Anything else about the secret: "the innkeeper suspects". */
  knownNote?: string;
}

/** One extra portrait for a character. */
export interface Expression {
  /** What the model writes to pick it, such as "smug". */
  name: string;
  /** The image as a data: URL. */
  image: string;
  /** More keywords that show this picture, such as "amused" and "glad" for "happy". */
  also?: string[];
  /** A location variant's sprite lighting (see core/lighting). Only location variants use it. */
  light?: Lighting;
  /** A sprite variant's own framing on the stage (see core/framing). Only sprites use it. */
  frame?: SpriteFrame;
  /** Set on a core pose matched by one of its keywords (see core/sprites). Never stored. */
  pose?: string;
}

/**
 * A Dynamic Shot: a special pose or close-up that cuts in over the Visual Novel
 * stage for a moment when one of its keywords comes up (see core/dynamicShots).
 */
export interface DynamicShot {
  id: string;
  /** A label for the editor ("Sword drawn"). */
  name: string;
  /** The picture as a data: URL. */
  image: string;
  /** Words or phrases that fire it, matched as whole words in any case. */
  keywords: string[];
  /** Turns before it can fire again; DEFAULT_COOLDOWN (5) when left out. */
  cooldown?: number;
  /** The point of the picture the slice centres on, each 0–1; the middle when left out. */
  focus?: { x: number; y: number };
}

/**
 * How a sprite picture stands on the Visual Novel stage (see core/framing):
 * size and distance as multiples, x and y as shares, crop as shares of each edge.
 */
export interface SpriteFrame {
  size: number;
  distance: number;
  x: number;
  y: number;
  crop: { top: number; right: number; bottom: number; left: number };
  /**
   * The square cut from the picture for the speaker head icon (see core/framing
   * headCrop); none uses the top third of what the stage shows.
   */
  head?: HeadCrop;
}

/**
 * Where a sprite's head icon is cut from its picture: a square whose side is
 * `size` (a share of the picture's height), its top edge at `y` (a share of
 * the height) and its middle at `x` (a share of the width).
 */
export interface HeadCrop {
  x: number;
  y: number;
  size: number;
}

/** One Core Sprite pose's picture, with its own framing (else it stands like the main sprite). */
export interface CoreSprite {
  image: string;
  frame?: SpriteFrame;
  /**
   * Words that show this pose in normal play, matched like a mood sprite's
   * keyword. None: the pose only shows when a game mechanic calls for it.
   */
  keywords?: string[];
}

/** Core Sprites by pose; a pose left out shows the main (Neutral) sprite (see core/coreSprites). */
export type CoreSprites = Partial<Record<"ready" | "action" | "attack" | "defend" | "injured" | "defeated" | "dying", CoreSprite>>;

/** How a location's light falls on sprites: each -100 to 100, 0 is as drawn (see core/lighting). */
export interface Lighting {
  brightness: number;
  warmth: number;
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
  /** How the main sprite stands on the stage (see core/framing). */
  spriteFrame?: SpriteFrame;
  /** Core Sprites (see core/coreSprites). */
  coreSprites?: CoreSprites;
  /** Dynamic Shots (see core/dynamicShots). */
  shots?: DynamicShot[];
}
