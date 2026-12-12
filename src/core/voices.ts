/**
 * The three-voice split for tête-à-tête mode: who says each part of a reply.
 * The stage has three boxes — the LOVER's lines on top, the NARRATOR in the
 * middle, the player (USER) at the bottom — and this module decides which
 * box every piece of a reply belongs to, in the order it was written.
 *
 * Two signals, strongest first (the spec's "tag reinforcement"):
 *
 * 1. **Speaker labels.** The mode's prompt asks for every paragraph with
 *    speech to start with the speaker's name and a colon:
 *    `Wren: "A second light." She glances away.` The quoted words belong to
 *    that speaker and the prose around them is narration. A labelled
 *    paragraph with no quotes at all is all speech (models drop the quotes
 *    once they've written a label). `Narrator:` labels narration.
 * 2. **Quotes and their speech tags**, for models that skip labels. Quoted
 *    spans are dialogue; each is attributed from its speech tag ("…,"
 *    Tamsin calls) or the clause before it (You whisper, "…"): the lover's
 *    name or he/she → lover, the player's name or "you" → user, another cast
 *    name → that speaker. Unattributed quotes default to the lover, the only
 *    other person in a two-hander.
 *
 * Quotes are paragraph bounded: an unclosed quote ends with its paragraph
 * unless the next paragraph opens with a quote (the multi-paragraph speech
 * convention), so one stray mark can't flip the rest of a reply. Asterisk
 * style (`*leans in* Tell me.`) reads asterisked text as narration and the
 * rest as speech.
 *
 * Input is expected pre-cleaned of tags: core/thoughts' splitReply strips the
 * thoughts block, face tag, choices and beats blocks first (stageText does
 * that). Like core/choices, nothing here throws, and a half-written reply
 * mid-stream splits as far as it goes.
 */

import { splitReply, type Thought } from "./thoughts";

/**
 * Which box a segment goes to. `other` is someone besides the lover and the
 * player speaking — a side character walking in — shown in the narrator box
 * under their own name so they never land in the lover's.
 */
export type Voice = "lover" | "narrator" | "user" | "other";

export interface VoiceSegment {
  voice: Voice;
  text: string;
  /** Who is speaking, for `other` (and for `lover`/`user` when a label named them). */
  speaker?: string;
}

/** The names the parser attributes speech by. Every list is optional; first names are matched too. */
export interface VoiceNames {
  /** The lover: the story's character, and any Form name they go by. */
  lover?: string[];
  /** The player: their persona's name. "you" always counts as the player. */
  user?: string[];
  /** Everyone else who might speak: side characters, NPC cards. */
  others?: string[];
}

const OPEN_Q = new Set(['"', "“"]);
const CLOSE_Q = new Set(['"', "”"]);

/** A paragraph-opening label: `Name:` (optionally bold), before speech. Up to four words. */
const LABEL_RE = /^\s*(?:\*\*|__)?([A-ZÀ-ɏ][\p{L}'’.-]*(?:\s+[A-ZÀ-ɏ][\p{L}'’.-]*){0,3})(?:\*\*|__)?\s*:(?:\*\*|__)?\s+/u;

const NARRATOR_LABELS = new Set(["narrator", "narration"]);

/** Third-person pronouns at the start of a speech tag: in a two-hander they are the lover. */
const LOVER_PRONOUN = /^(?:he|she|they|his|her|their)\b/i;
const USER_PRONOUN = /^(?:you|your)\b/i;

interface Who {
  voice: Voice;
  speaker?: string;
}

interface NameBook {
  find(text: string): Who | null;
  label(name: string): Who | null;
}

function nameBook(names: VoiceNames | undefined): NameBook {
  const entries: { re: RegExp; who: Who; full: string }[] = [];
  const add = (list: string[] | undefined, voice: Voice) => {
    for (const raw of list ?? []) {
      const name = raw.trim();
      if (!name) continue;
      const forms = new Set([name]);
      const first = name.split(/\s+/)[0]!;
      if (first.length >= 3) forms.add(first);
      for (const f of forms) {
        entries.push({
          re: new RegExp(`(?<![\\p{L}])${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u"),
          who: voice === "other" ? { voice, speaker: name } : { voice },
          full: name,
        });
      }
    }
  };
  // Longest names first, so "Tamsin Hale" wins over a lover also called "Hale".
  add(names?.others, "other");
  add(names?.user, "user");
  add(names?.lover, "lover");
  entries.sort((a, b) => b.full.length - a.full.length);
  return {
    find(text) {
      let best: { at: number; who: Who } | null = null;
      for (const e of entries) {
        const m = e.re.exec(text);
        if (m && (!best || m.index < best.at)) best = { at: m.index, who: e.who };
      }
      return best?.who ?? null;
    },
    label(name) {
      const n = name.trim();
      if (NARRATOR_LABELS.has(n.toLowerCase())) return { voice: "narrator" };
      if (/^(?:you|me|user|player)$/i.test(n)) return { voice: "user" };
      const lower = n.toLowerCase();
      for (const e of entries) {
        const full = e.full.toLowerCase();
        if (lower === full || lower === full.split(/\s+/)[0]) return { ...e.who, speaker: e.who.voice === "other" ? e.full : undefined };
      }
      return null;
    },
  };
}

/** Who a speech tag (the clause right before or after a quote) names, if anyone. */
function tagSpeaker(clause: string, book: NameBook): Who | null {
  const c = clause.trim().replace(/^[\s*_—–,-]+/, "");
  if (!c) return null;
  // Read the clause's subject: the first few words carry it ("Tamsin Hale calls", "you whisper").
  const head = c.split(/\s+/).slice(0, 4).join(" ");
  if (USER_PRONOUN.test(head)) return { voice: "user" };
  const named = book.find(head);
  if (named) return named;
  if (LOVER_PRONOUN.test(head)) return { voice: "lover" };
  return null;
}

/** The sentence a quote sits after, inside a paragraph's preceding narration. */
function lastSentence(text: string): string {
  const t = text.trimEnd();
  // A clause that leads straight into the quote ("You nod and whisper,") is its tag.
  const parts = t.split(/(?<=[.!?…])\s+/);
  return parts[parts.length - 1] ?? "";
}

/** The clause a quote is followed by, up to the end of its sentence. */
function firstClause(text: string): string {
  const m = /^[^.!?…"“]*/.exec(text.trimStart());
  return m ? m[0] : "";
}

interface RawPiece {
  kind: "quote" | "prose";
  text: string;
}

/** Cuts one paragraph into quoted spans and prose, in order. `openAtStart` continues an open quote. */
function cutQuotes(para: string, openAtStart: boolean): { pieces: RawPiece[]; openAtEnd: boolean } {
  const pieces: RawPiece[] = [];
  let start = 0;
  let inQuote = openAtStart;
  const push = (from: number, to: number, kind: RawPiece["kind"]) => {
    const slice = para.slice(from, to).trim();
    if (slice) pieces.push({ kind, text: slice });
  };
  for (let i = 0; i < para.length; i++) {
    const ch = para[i]!;
    if (!inQuote && OPEN_Q.has(ch)) {
      push(start, i, "prose");
      start = i;
      inQuote = true;
    } else if (inQuote && CLOSE_Q.has(ch) && i !== start) {
      push(start, i + 1, "quote");
      start = i + 1;
      inQuote = false;
    }
  }
  push(start, para.length, inQuote ? "quote" : "prose");
  return { pieces, openAtEnd: inQuote };
}

/** Asterisk style: `*action*` is narration, the words between are speech. */
function cutAsterisks(para: string): RawPiece[] {
  const out: RawPiece[] = [];
  const re = /\*([^*]+)\*?/g;
  let at = 0;
  for (let m = re.exec(para); m; m = re.exec(para)) {
    const before = para.slice(at, m.index).trim();
    if (before) out.push({ kind: "quote", text: before });
    const inner = m[0].trim();
    if (inner) out.push({ kind: "prose", text: inner });
    at = m.index + m[0].length;
  }
  const rest = para.slice(at).trim();
  if (rest) out.push({ kind: "quote", text: rest });
  return out;
}

/**
 * Splits reply prose into voice segments, in the order they were written.
 * `names` lets speech be attributed to the right person; without it every
 * quote is the lover's and every label stays the speaker it names.
 */
export function splitVoices(text: string, names?: VoiceNames): VoiceSegment[] {
  const book = nameBook(names);
  const out: VoiceSegment[] = [];
  const emit = (voice: Voice, t: string, speaker?: string) => {
    const s = t.trim();
    if (!s) return;
    const prev = out[out.length - 1];
    // Two narration pieces in a row (a label stripped between them) read as one.
    if (prev && voice === "narrator" && prev.voice === "narrator") prev.text = `${prev.text} ${s}`;
    else out.push(speaker ? { voice, text: s, speaker } : { voice, text: s });
  };

  const paras = text.split(/\n\s*\n/);
  let carry: Who | null = null; // a multi-paragraph quote's speaker, still open
  for (let p = 0; p < paras.length; p++) {
    let para = paras[p]!.trim();
    if (!para) continue;

    // 1. A speaker label leads the paragraph.
    let labelled: Who | null = null;
    const lm = LABEL_RE.exec(para);
    if (lm) {
      const who = book.label(lm[1]!);
      // An unknown name before a colon is a label only when speech follows it.
      const rest = para.slice(lm[0].length);
      const unknown = !who && /^["“*]/.test(rest);
      if (who || unknown) {
        labelled = who ?? { voice: "other", speaker: lm[1]!.trim() };
        para = rest;
      }
    }

    // Does an open quote continue into the next paragraph (the "no closing mark" convention)?
    const nextOpens = /^\s*["“]/.test(paras[p + 1] ?? "");
    const continuing: boolean = carry !== null && !OPEN_Q.has(para[0]!);
    const { pieces: cut, openAtEnd } = cutQuotes(para, continuing);
    const hasQuotes = cut.some((x) => x.kind === "quote");

    let pieces: RawPiece[] = cut;
    if (!hasQuotes && para.includes("*") && labelled?.voice !== "narrator") pieces = cutAsterisks(para);
    else if (!hasQuotes && labelled && labelled.voice !== "narrator") pieces = [{ kind: "quote", text: para }];

    let last: Who | null = continuing ? carry : null;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i]!;
      if (piece.kind === "prose") {
        emit("narrator", piece.text);
        continue;
      }
      let who: Who | null = labelled && labelled.voice !== "narrator" ? labelled : null;
      // The first quote of a paragraph that carries on an open speech (re-opened or not) keeps its speaker.
      if (!who && i === 0 && carry) who = carry;
      if (!who) {
        const after = pieces[i + 1]?.kind === "prose" ? pieces[i + 1]!.text : "";
        const before = pieces[i - 1]?.kind === "prose" ? pieces[i - 1]!.text : "";
        // A quote that ends mid-sentence (",", "?", "!", "—") is tagged by what follows it.
        const endsOpen = /[,?!—–-]\s*["”]?$/.test(piece.text) || /^\s*[a-z]/.test(after);
        who = (endsOpen ? tagSpeaker(firstClause(after), book) : null) ?? tagSpeaker(lastSentence(before), book) ?? last;
      }
      who ??= { voice: "lover" };
      emit(who.voice, piece.text, who.speaker);
      last = who;
    }
    carry = openAtEnd && nextOpens ? (last ?? { voice: "lover" }) : null;
  }
  return out;
}

/** What the tête-à-tête stage shows for one reply: its segments in order, and the thought. */
export interface StageText {
  segments: VoiceSegment[];
  thought: Thought | null;
}

/**
 * Splits a reply's stored text (thoughts block and tags still in it, as
 * rawMessageText gives it) into what the stage shows. Pass the raw text: the
 * thought is read from the block here, so already-cleaned text has none.
 */
export function stageText(raw: string, names?: VoiceNames): StageText {
  const parsed = splitReply(raw);
  return { segments: splitVoices(parsed.text, names), thought: parsed.thought };
}

/** The newest segment of each box at or before `step` (an index into segments). */
export function boxesAt(segments: readonly VoiceSegment[], step: number): { lover?: VoiceSegment; narrator?: VoiceSegment; user?: VoiceSegment } {
  const out: { lover?: VoiceSegment; narrator?: VoiceSegment; user?: VoiceSegment } = {};
  for (let i = 0; i <= step && i < segments.length; i++) {
    const s = segments[i]!;
    if (s.voice === "lover") out.lover = s;
    else if (s.voice === "user") out.user = s;
    else out.narrator = s; // narration and other speakers share the middle box
  }
  return out;
}
