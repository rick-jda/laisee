import { LIMITS } from "./limits";
import { matchesKeywords } from "./keywords";
import type { ChatTurn } from "./types";

const TERM = /<<\s*([^<>\n]{1,60}?)\s*>>/g;

/**
 * Finds <<term>> markers in a player's message. Returns the message with the
 * brackets removed (the roleplay should read normally) and the unique terms.
 */
export function extractTerms(message: string): { text: string; terms: string[] } {
  const terms: string[] = [];
  const text = message.replace(TERM, (_, term: string) => {
    const t = term.trim();
    if (t && !terms.some((x) => x.toLowerCase() === t.toLowerCase())) terms.push(t);
    return t;
  });
  return { text, terms };
}

export interface TermContext {
  term: string;
  premise: string;
  /** Text from messages, chronicle entries and cards; only passages that mention the term are used. */
  sources: { label: string; text: string }[];
}

/** The passages that mention the term, newest last, capped to keep the request small. */
export function mentionsOf(ctx: TermContext, maxChars = 6000): string[] {
  const found = ctx.sources.filter((s) => matchesKeywords(s.text, [ctx.term]));
  const out: string[] = [];
  let used = 0;
  for (let i = found.length - 1; i >= 0; i--) {
    const s = found[i]!;
    const line = `${s.label}: ${s.text.trim()}`;
    if (used + line.length > maxChars) break;
    used += line.length;
    out.unshift(line);
  }
  return out;
}

/** The prompt that asks the model to write a card for the term. */
export function definitionTurns(ctx: TermContext, mentions: string[], existing?: string): ChatTurn[] {
  const limit = LIMITS.custom;
  const system = [
    "You write reference cards for a roleplay story's world. A card is read by the storyteller model before each reply,",
    "so it must state facts plainly: what the thing is, how it looks or works, and how it matters in this story.",
    `Write in present tense, at most ${Math.floor(limit * 0.9)} characters, with no heading and no preamble.`,
    "Only use facts from the material given. Where the material is silent, invent details that fit the premise and stay consistent with it.",
  ].join(" ");
  const parts = [
    `Term: ${ctx.term}`,
    ctx.premise ? `Premise: ${ctx.premise}` : "",
    existing ? `Current card text, to update with anything new:\n${existing}` : "",
    mentions.length ? `Where it appears in the story so far:\n${mentions.join("\n")}` : "It hasn't been mentioned yet. Draft something that fits.",
  ].filter(Boolean);
  return [
    { role: "system", content: system },
    { role: "user", content: parts.join("\n\n") },
  ];
}

/** Cleans the model's answer into card content within the custom card limit. */
export function cleanDefinition(text: string, term?: string): string {
  let t = text.trim().replace(/^```\w*\n?|```$/g, "").trim();
  // Small models sometimes echo the request's "Term: ..." line before the answer.
  t = t.replace(/^(term|premise)\s*:[^\n]*\n+/gim, "").trim();
  if (term) {
    // "Keeper's logbook: a worn, leather-bound book" → "A worn, leather-bound book"
    const name = termTitle(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const prefix = new RegExp(`^\\**(the |a |an )?${name}\\**\\s*[:\u2014-]\\s*`, "i");
    if (prefix.test(t)) {
      t = t.replace(prefix, "");
      t = t.charAt(0).toUpperCase() + t.slice(1);
    }
  }
  t = t.replace(/^(#+\s*)?[^\n]{0,60}:\s*\n/, ""); // a heading line like "Silver Lantern:" before the body
  if (t.length > LIMITS.custom) {
    const cut = t.slice(0, LIMITS.custom);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
    t = end > LIMITS.custom * 0.6 ? cut.slice(0, end + 1) : cut.trimEnd();
  }
  return t;
}

/**
 * The card title for a term: "the brass compass" becomes "Brass compass", so
 * its keyword also fires when the story says "a brass compass" or "that brass compass".
 */
export function termTitle(term: string): string {
  const t = term.trim().replace(/^(the|a|an)\s+/i, "");
  return t ? t[0]!.toUpperCase() + t.slice(1) : term.trim();
}

/** Whether a card title and a term name the same thing: "The keeper's logbook" and "keeper's logbook" do. */
export function sameTerm(title: string, term: string): boolean {
  return termTitle(title).toLowerCase() === termTitle(term).toLowerCase();
}
