import { stripFace } from "./expressions";
import { keywordAt } from "./keywords";

/**
 * Who stands on the Visual Novel (and RPG) stage: the last three characters
 * who spoke, the player's character included. No one has a special place:
 * Main characters, side characters and the player all count the same.
 *
 * Speakers come from the reply's hidden expression tag, which names every
 * character who speaks or acts in the reply with their mood:
 *
 *   <laisee-face>Ana: smug; Tamsin Hale: wary</laisee-face>
 *
 * A player's own message makes their character a speaker. A reply whose tag
 * names no one (an older reply, a model that skipped it, or a one-character
 * story's bare "<laisee-face>smug</laisee-face>") is read the old way: the
 * story's first main character speaks, plus up to two others the text names.
 *
 * The stage is worked out by playing the story through from the start: a new
 * speaker takes an empty place, else the place of whoever on stage spoke
 * longest ago. Those still on stage keep their places, so the others don't
 * shuffle when someone steps on or off. Someone who stays silent doesn't step
 * on, and someone who left the scene stays until three others have spoken.
 */

/** Most characters on the stage at once. */
export const STAGE_SIZE = 3;
/** Most others a reply without names brings on by naming them in its text. */
const MENTIONED_MAX = 2;

/** Someone who can stand on the stage. */
export interface StageCandidate {
  key: string;
  /** Names the model may call them by in the tag, compared without case: their name, their Form's name. */
  names: string[];
  /** Words that bring them on in a reply without names in its tag: their name and keywords. */
  keywords?: string[];
}

/** One message, oldest first. */
export interface StageTurn {
  role: "user" | "assistant";
  /** The stored text, tags and all. */
  raw: string;
  /** The text as shown, for finding names in a reply without names in its tag. Asked for only then. */
  text: () => string;
  /** Still being written: a reply whose tag hasn't arrived yet brings no one on. */
  streaming?: boolean;
}

/** Someone on the stage, in their place from left to right. */
export interface StageSpeaker {
  key: string;
  /** The mood the tag gave them when they last spoke; "" when it gave none. */
  mood: string;
}

export interface StageCast {
  /** The player's character; omitted when they don't stand on the stage. */
  player?: StageCandidate;
  /** The story's first main character, who a bare tag belongs to. */
  first?: StageCandidate;
  /** Everyone else: other Main characters and side characters. */
  others: StageCandidate[];
}

/** The pairs a tag names: "Ana: smug; Ben: none" → [["Ana","smug"],["Ben","none"]]. */
export function tagPairs(face: string): { name: string; mood: string }[] {
  return [...face.matchAll(/([^:;,]+?)\s*:\s*([^;]*)/g)].map((m) => ({ name: m[1]!.trim(), mood: m[2]!.trim() })).filter((p) => p.name);
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Who speaks in one reply, each with their mood, in the order the tag names them. */
export function replySpeakers(turn: StageTurn, cast: StageCast): StageSpeaker[] {
  const { face } = stripFace(turn.raw);
  // The tag comes first; until it's in, there's no telling who speaks.
  if (turn.streaming && !face && !stripFace(turn.raw).text.trim()) return [];
  const everyone = [...(cast.first ? [cast.first] : []), ...cast.others];
  const pairs = tagPairs(face);
  if (pairs.length) {
    const out: StageSpeaker[] = [];
    for (const p of pairs) {
      const who = everyone.find((c) => c.names.some((n) => n.trim() && same(n, p.name)));
      if (who && !out.some((s) => s.key === who.key)) out.push({ key: who.key, mood: p.mood });
    }
    // A tag that names only people we don't know (the player, a stranger) falls back below.
    if (out.length) return out.slice(0, STAGE_SIZE);
  }
  // No names: the first main character speaks, with the whole tag as their mood,
  // and anyone else the text names steps on too, earliest mention first.
  const out: StageSpeaker[] = cast.first ? [{ key: cast.first.key, mood: pairs.length ? "" : face }] : [];
  const text = cast.others.length ? turn.text() : "";
  const mentioned = cast.others
    .map((c) => ({ c, at: keywordAt(text, c.keywords ?? c.names) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .slice(0, MENTIONED_MAX);
  for (const { c } of mentioned) out.push({ key: c.key, mood: "" });
  return out;
}

/** The stage after every turn: up to STAGE_SIZE speakers, in their places from left to right. */
export function stageSpeakers(turns: StageTurn[], cast: StageCast): StageSpeaker[] {
  const slots: (StageSpeaker & { seen: number })[] = [];
  let clock = 0;
  const castId = JSON.stringify(cast);
  for (const turn of turns) {
    const speakers = turn.role === "user" ? (cast.player ? [{ key: cast.player.key, mood: "" }] : []) : cachedSpeakers(turn, cast, castId);
    for (const s of speakers) {
      clock += 1;
      const here = slots.find((x) => x.key === s.key);
      if (here) {
        here.mood = s.mood;
        here.seen = clock;
      } else if (slots.length < STAGE_SIZE) slots.push({ ...s, seen: clock });
      else {
        // The place of whoever spoke longest ago.
        const oldest = slots.reduce((a, b) => (b.seen < a.seen ? b : a));
        Object.assign(oldest, s, { seen: clock });
      }
    }
  }
  return slots.map(({ key, mood }) => ({ key, mood }));
}

// A turn's speakers, kept while the turn and the cast stay the same, so a long
// story isn't read through again for every streamed word. Pass the same turn
// object for an unchanged message to make use of it.
const seen = new WeakMap<StageTurn, { cast: string; speakers: StageSpeaker[] }>();
function cachedSpeakers(turn: StageTurn, cast: StageCast, id: string): StageSpeaker[] {
  const hit = seen.get(turn);
  if (hit && hit.cast === id) return hit.speakers;
  const speakers = replySpeakers(turn, cast);
  seen.set(turn, { cast: id, speakers });
  return speakers;
}
