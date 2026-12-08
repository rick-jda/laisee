import type { Character, DynamicShot, NarrativeCard } from "./cards/types";
import { stripFace } from "./expressions";
import { DEFAULT_FORM, namedForms } from "./forms";
import { keywordAt } from "./keywords";
import { visibleText } from "./thoughts";

/**
 * Dynamic Shots: a special pose or close-up kept on any card (a character, a
 * persona, a location, an item, an NPC…) that cuts in over the Visual Novel
 * stage for a moment, framed in a slice (a slanted triangle by default, or a
 * circle or square), while the scene behind it is darkened a little.
 *
 * When one fires:
 *
 * - A turn is one reply from the model. A reply fires a shot when one of the
 *   shot's keywords appears in it, or in the player's message it answers.
 * - Once a shot fires, none of its keywords fire it again for its cooldown
 *   (DEFAULT_COOLDOWN turns unless the shot says otherwise).
 * - When a turn could fire more than one shot, the keyword mentioned first
 *   wins; only one shot shows at a time.
 *
 * A character with Forms can give each Form shots of its own. While someone is
 * in a Form, only that Form's own shots fire for them; a Form with none fires
 * none (the default form's aren't inherited, unlike sprites and expressions;
 * the Form's Dynamic Shots page can import copies of them, or of another
 * Form's). Which Form counts is the one saved with the
 * reply (see core/forms), so an older reply keeps the shot it fired.
 *
 * It's worked out from the chat each time, like location pictures, so editing,
 * deleting or swiping to another version of a reply updates it. A shot only
 * stays on screen while the reply that fired it is the latest message: the
 * player's next prompt, or a Continue, sends it away (see VisualNovel.tsx).
 */

/** Turns a shot waits after firing before any of its keywords can fire it again. */
export const DEFAULT_COOLDOWN = 5;
/** Longest cooldown the editor allows. */
export const MAX_COOLDOWN = 99;
/** Most shots one card can hold. */
export const MAX_SHOTS = 24;

/** The shapes a shot can be cut in (Settings > Appearance). */
export const SHOT_SHAPES = ["triangle", "circle", "square"] as const;
export type ShotShape = (typeof SHOT_SHAPES)[number];

export const readShotShape = (v: string | null | undefined): ShotShape => (SHOT_SHAPES.includes(v as ShotShape) ? (v as ShotShape) : "triangle");

/** A shot's cooldown in turns, tidied. */
export function cooldownOf(shot: Pick<DynamicShot, "cooldown">): number {
  const n = Math.round(Number(shot.cooldown ?? DEFAULT_COOLDOWN));
  return Number.isFinite(n) ? Math.min(MAX_COOLDOWN, Math.max(0, n)) : DEFAULT_COOLDOWN;
}

/** A shot's focus point (what part of the picture the slice shows), each 0–1, centred by default. */
export function focusOf(shot: Pick<DynamicShot, "focus">): { x: number; y: number } {
  const clamp = (n: unknown, d: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : d);
  return { x: clamp(shot.focus?.x, 0.5), y: clamp(shot.focus?.y, 0.5) };
}

/** Keywords as the player typed them, tidied: trimmed, no empties, no repeats (ignoring case). */
export function cleanKeywords(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words) {
    const k = w.trim().replace(/\s+/g, " ");
    if (!k || seen.has(k.toLowerCase())) continue;
    seen.add(k.toLowerCase());
    out.push(k);
  }
  return out;
}

/** Shots as stored, ignoring anything malformed. */
export function parseShots(json: string | null | undefined): DynamicShot[] {
  try {
    return cleanShots(JSON.parse(json || "[]"));
  } catch {
    return [];
  }
}

/** Shots from any stored value (a column, or a Form's list), ignoring anything malformed. */
export function cleanShots(v: unknown): DynamicShot[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x): DynamicShot[] => {
    if (!x || typeof x !== "object") return [];
    const s = x as Partial<DynamicShot>;
    if (typeof s.image !== "string" || !s.image) return [];
    const keywords = cleanKeywords(Array.isArray(s.keywords) ? s.keywords.map(String) : []);
    const shot: DynamicShot = { id: typeof s.id === "string" && s.id ? s.id : `shot-${Math.random().toString(36).slice(2, 10)}`, name: typeof s.name === "string" ? s.name : "", image: s.image, keywords };
    if (s.cooldown !== undefined && cooldownOf(s) !== DEFAULT_COOLDOWN) shot.cooldown = cooldownOf(s);
    if (s.focus && typeof s.focus === "object") {
      const f = focusOf(s);
      if (f.x !== 0.5 || f.y !== 0.5) shot.focus = f;
    }
    return [shot];
  });
}

/** What kind of card a shot belongs to, for the Dynamic Shots page. */
export type ShotOwnerKind = "character" | "persona" | "card";

/** A shot that can fire in a story, with the name of the card it belongs to. */
export interface ShotEntry {
  shot: DynamicShot;
  owner: string;
  /**
   * For someone with Forms: their id (a character's, or an NPC card's) and
   * the forms in which this shot can fire. Missing for everyone else, whose
   * shots can always fire.
   */
  forms?: { who: string; in: string[] };
}

/** The form someone was in for the message at an index (DEFAULT_FORM when none was saved). */
export type FormAt = (index: number, who: string) => string;

/** A chat message as Dynamic Shots read it. */
export interface ShotMessage {
  id: string;
  role: "user" | "assistant" | "system";
  /** The stored text of the version shown; hidden tags and thoughts are left out before matching. */
  raw: string;
}

/** A shot that fired, and the reply that fired it. */
export interface FiredShot extends ShotEntry {
  messageId: string;
}

/** What a message says in the story, without hidden tags, thoughts or reasoning. */
const spoken = (raw: string) => stripFace(visibleText(raw)).text;

/**
 * Every shot fired in the chat so far, one at most per reply, in order (see the
 * rules at the top). Replies whose id is in `skip` (one still being written)
 * neither fire a shot nor count as a turn.
 */
export function firedShots(messages: ShotMessage[], shots: ShotEntry[], skip?: string | null, formAt?: FormAt): FiredShot[] {
  const usable = shots.filter((e) => e.shot.image && e.shot.keywords.length);
  if (!usable.length) return [];
  const out: FiredShot[] = [];
  /** The turn each shot last fired on, by shot id. */
  const last = new Map<string, number>();
  let turn = 0;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.role !== "assistant" || m.id === skip) continue;
    turn++;
    const before = messages[i - 1];
    const lead = before?.role === "user" ? spoken(before.raw) : "";
    const text = `${lead}\n\n${spoken(m.raw)}`;
    let best: { e: ShotEntry; at: number } | null = null;
    for (const e of usable) {
      if (e.forms && !e.forms.in.includes(formAt?.(i, e.forms.who) ?? DEFAULT_FORM)) continue;
      const was = last.get(e.shot.id);
      if (was !== undefined && turn - was <= cooldownOf(e.shot)) continue;
      const at = keywordAt(text, e.shot.keywords);
      if (at >= 0 && (!best || at < best.at)) best = { e, at };
    }
    if (best) {
      last.set(best.e.shot.id, turn);
      out.push({ ...best.e, messageId: m.id });
    }
  }
  return out;
}

/**
 * The shot to show now: the one fired by the latest message, when that's a
 * finished reply. Null when the latest message is the player's, or the reply
 * fired nothing.
 */
export function currentShot(messages: ShotMessage[], shots: ShotEntry[], streamingId?: string | null, formAt?: FormAt): FiredShot | null {
  const latest = messages.at(-1);
  if (!latest || latest.role !== "assistant" || latest.id === streamingId) return null;
  const fired = firedShots(messages, shots, streamingId, formAt);
  const hit = fired.at(-1);
  return hit && hit.messageId === latest.id ? hit : null;
}

/**
 * Everyone's shots for someone with Forms, each with the forms it can fire in:
 * a Form's own shots in that Form only, and the default form's in the default
 * form only (a Form with no shots of its own fires none). Empty for a
 * character with no Forms (their shots are listed as anyone's are).
 */
export function formShots(c: Pick<Character, "forms" | "shots">, who: string): { shots: DynamicShot[]; forms: { who: string; in: string[] } }[] {
  const forms = namedForms(c);
  if (!forms.length) return [];
  return [
    { shots: c.shots ?? [], forms: { who, in: [DEFAULT_FORM] } },
    ...forms.filter((f) => f.shots?.length).map((f) => ({ shots: f.shots!, forms: { who, in: [f.id] } })),
  ];
}

/**
 * The shots that can fire in a story: the story's character's, the player's
 * persona's, and those of every narrative card attached to it and not switched
 * off (any type). A linked NPC brings its source card's shots too. A shot is
 * listed once, under the first card that has it.
 *
 * targets are the story's characters with Forms, by id (see formTargetsFor):
 * for them each Form's own shots are listed too, and every shot carries the
 * forms it fires in.
 */
export function storyShots(input: {
  character?: { id?: string; name: string; shots?: DynamicShot[] } | null;
  persona?: { id?: string; name: string; shots?: DynamicShot[] } | null;
  cards: (Pick<NarrativeCard, "title" | "activation" | "link" | "shots"> & { id?: string })[];
  characters: { id: string; name: string; shots?: DynamicShot[] }[];
  personas: { id: string; name: string; shots?: DynamicShot[] }[];
  targets?: { id: string; character: Pick<Character, "forms" | "shots"> }[];
}): ShotEntry[] {
  const out: ShotEntry[] = [];
  const seen = new Set<string>();
  const add = (owner: string, shots: DynamicShot[] | undefined, forms?: ShotEntry["forms"]) => {
    for (const shot of shots ?? []) {
      if (seen.has(shot.id)) continue;
      seen.add(shot.id);
      out.push(forms ? { shot, owner, forms } : { shot, owner });
    }
  };
  /** Adds someone's shots: by Form when they have Forms in this story, else as they are. */
  const addOwn = (owner: string, who: string | undefined, shots: DynamicShot[] | undefined) => {
    const t = who ? input.targets?.find((x) => x.id === who) : undefined;
    const byForm = t ? formShots(t.character, t.id) : [];
    if (!byForm.length) return add(owner, shots);
    for (const g of byForm) add(owner, g.shots, g.forms);
  };
  if (input.character) addOwn(input.character.name, input.character.id, input.character.shots);
  if (input.persona) addOwn(input.persona.name, input.persona.id, input.persona.shots);
  for (const c of input.cards) {
    if (c.activation === "off") continue;
    add(c.title, c.shots);
    const link = c.link;
    if (link) {
      const src = link.kind === "character" ? input.characters.find((x) => x.id === link.id) : input.personas.find((x) => x.id === link.id);
      // An NPC card that follows a character with Forms is a Form target by the card's own id.
      addOwn(c.title, link.kind === "character" ? c.id : undefined, src?.shots);
    }
  }
  return out;
}
