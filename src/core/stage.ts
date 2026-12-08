import { PRESENT_KEY, stripFace } from "./expressions";

export { PRESENT_KEY };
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
 * The tag ends with who is present: everyone still in the scene when the reply
 * ends, silent ones included (the player is never named):
 *
 *   <laisee-face>Ana: smug; Ben: wary; present: Ana, Ben, Kel</laisee-face>
 *
 * The stage is worked out by playing the story through from the start. After
 * a reply that says who is present:
 *   1. Anyone on the stage who isn't present has left, and steps off at once.
 *   2. Speakers who are present step on: a free place, else the place of
 *      whoever on stage spoke longest ago. A silent character has spoken
 *      longer ago than this reply's speakers, so speakers always win a place.
 *   3. Places still free go to present characters who stayed silent, the
 *      one who spoke most recently first.
 * A reply without the present list (an older reply, or a model that left it
 * out) works the old way: speakers step on, and no one steps off until pushed.
 * The player is never pushed off by the present list: they step on when they
 * speak and leave only when three others have spoken since.
 *
 * Those still on stage keep their places, so the others don't shuffle when
 * someone steps on or off.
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
const isPresentPair = (p: { name: string }) => same(p.name, PRESENT_KEY);

/**
 * The names in the tag's present list ("present: Ana, Ben" → ["Ana", "Ben"]),
 * or null when the tag has no present list. "present: none" is an empty list.
 */
export function presentNames(face: string): string[] | null {
  const entry = tagPairs(face).find(isPresentPair);
  if (!entry) return null;
  return entry.mood
    .split(/,|\band\b/i)
    .map((n) => n.trim())
    .filter((n) => n && !same(n, "none") && !same(n, "nobody") && !same(n, "no one"));
}

/** Everyone who can stand on the stage, the player aside. */
const castMembers = (cast: StageCast) => [...(cast.first ? [cast.first] : []), ...cast.others];
const whoIs = (cast: StageCast, name: string) => castMembers(cast).find((c) => c.names.some((n) => n.trim() && same(n, name)));

/**
 * Who the reply says is still in the scene when it ends, as stage keys in the
 * order it names them, or null when it doesn't say (no present list, or still
 * streaming in). Names we don't know (a stranger, a character with no sprite) are left out.
 */
export function replyPresent(turn: StageTurn, cast: StageCast): string[] | null {
  const names = presentNames(stripFace(turn.raw).face);
  if (!names) return null;
  const out: string[] = [];
  for (const n of names) {
    const who = whoIs(cast, n);
    if (who && !out.includes(who.key)) out.push(who.key);
  }
  return out;
}

/** Who speaks in one reply, each with their mood, in the order the tag names them. */
export function replySpeakers(turn: StageTurn, cast: StageCast): StageSpeaker[] {
  const { face } = stripFace(turn.raw);
  // The tag comes first; until it's in, there's no telling who speaks.
  if (turn.streaming && !face && !stripFace(turn.raw).text.trim()) return [];
  const all = tagPairs(face);
  const pairs = all.filter((p) => !isPresentPair(p));
  if (pairs.length) {
    const out: StageSpeaker[] = [];
    for (const p of pairs) {
      const who = whoIs(cast, p.name);
      if (who && !out.some((s) => s.key === who.key)) out.push({ key: who.key, mood: p.mood });
    }
    // A tag that names only people we don't know (the player, a stranger) falls back below.
    if (out.length) return out.slice(0, STAGE_SIZE);
  }
  // A tag that says who is present but names no speaker: a reply where no one we know
  // speaks (narration, a stranger); the present list alone decides who stays.
  if (all.length > pairs.length && !pairs.length) return [];
  // No names: the first main character speaks, with the whole tag as their mood,
  // and anyone else the text names steps on too, earliest mention first.
  const out: StageSpeaker[] = cast.first ? [{ key: cast.first.key, mood: all.length ? "" : face }] : [];
  const text = cast.others.length ? turn.text() : "";
  const mentioned = cast.others
    .map((c) => ({ c, at: keywordAt(text, c.keywords ?? c.names) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .slice(0, MENTIONED_MAX);
  for (const { c } of mentioned) out.push({ key: c.key, mood: "" });
  return out;
}

/** The stage after every turn: up to STAGE_SIZE characters, in their places from left to right. */
export function stageSpeakers(turns: StageTurn[], cast: StageCast): StageSpeaker[] {
  const slots: (StageSpeaker & { seen: number })[] = [];
  // When each character last spoke, and with what mood, for those who step back on in silence.
  const spoke = new Map<string, { seen: number; mood: string }>();
  let clock = 0;
  const castId = JSON.stringify(cast);
  const stepOn = (s: StageSpeaker, seen: number) => {
    const here = slots.find((x) => x.key === s.key);
    if (here) Object.assign(here, s, { seen });
    else if (slots.length < STAGE_SIZE) slots.push({ ...s, seen });
    else {
      // The place of whoever spoke longest ago.
      const oldest = slots.reduce((a, b) => (b.seen < a.seen ? b : a));
      Object.assign(oldest, s, { seen });
    }
  };
  for (const turn of turns) {
    if (turn.role === "user") {
      if (cast.player) {
        clock += 1;
        stepOn({ key: cast.player.key, mood: "" }, clock);
      }
      continue;
    }
    const { speakers, present } = cachedReply(turn, cast, castId);
    const here = present ? new Set(present) : null;
    // 1. Whoever has left steps off; the player is never in the list and stays.
    if (here) {
      for (let i = slots.length - 1; i >= 0; i--) {
        if (slots[i]!.key !== cast.player?.key && !here.has(slots[i]!.key)) slots.splice(i, 1);
      }
    }
    // 2. Speakers step on (a speaker who left by the end of the reply doesn't).
    for (const s of speakers) {
      clock += 1;
      spoke.set(s.key, { seen: clock, mood: s.mood });
      if (!here || here.has(s.key)) stepOn(s, clock);
    }
    // 3. Free places go to present characters who stayed silent, the most recent speaker first.
    if (present) {
      const waiting = present
        .filter((key) => !slots.some((x) => x.key === key))
        .map((key, order) => ({ key, order, last: spoke.get(key) }))
        .sort((a, b) => (b.last?.seen ?? 0) - (a.last?.seen ?? 0) || a.order - b.order);
      for (const w of waiting) {
        if (slots.length >= STAGE_SIZE) break;
        slots.push({ key: w.key, mood: w.last?.mood ?? "", seen: w.last?.seen ?? 0 });
      }
    }
  }
  return slots.map(({ key, mood }) => ({ key, mood }));
}

// A turn's speakers and present list, kept while the turn and the cast stay the same,
// so a long story isn't read through again for every streamed word. Pass the same
// turn object for an unchanged message to make use of it.
type ReadReply = { speakers: StageSpeaker[]; present: string[] | null };
const seen = new WeakMap<StageTurn, { cast: string; read: ReadReply }>();
function cachedReply(turn: StageTurn, cast: StageCast, id: string): ReadReply {
  const hit = seen.get(turn);
  if (hit && hit.cast === id) return hit.read;
  const read = { speakers: replySpeakers(turn, cast), present: replyPresent(turn, cast) };
  seen.set(turn, { cast: id, read });
  return read;
}
