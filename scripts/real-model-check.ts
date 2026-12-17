// Plays the starter story against a real model and writes a report, to check
// that prompts, the chronicle, scene tracking and <<term>> cards hold up with
// an actual model rather than the fake one.
//
// Usage: npx tsx scripts/real-model-check.ts [report.md]
//   MODEL=llama3.2 KIND=ollama BASE_URL=http://127.0.0.1:11434/v1 CONTEXT=8192
//
// It uses the same core code as the app; only storage is replaced by plain arrays.
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { streamChat } from "../src/core/adapters";
import type { NarrativeCard } from "../src/core/cards/types";
import { extractionTurns, parseExtraction, type ChronicleEntry } from "../src/core/chronicle";
import { nextSheet, parseSheet, sheetAfterMove, sheetLines, SHEET_LABELS, type SheetLines } from "../src/core/sceneSheet";
import { buildPrompt } from "../src/core/promptBuilder";
import { cleanDefinition, definitionTurns, extractTerms, mentionsOf, sameTerm, termTitle } from "../src/core/shortcut";
import { starterCharacter } from "../src/core/starter";
import type { BackendKind, ChatTurn, ConnectionProfile } from "../src/core/types";

const out = process.argv[2] ?? "real-model-report.md";
const profile: ConnectionProfile = {
  id: "check",
  name: "check",
  kind: (process.env.KIND ?? "ollama") as BackendKind,
  baseUrl: process.env.BASE_URL ?? "http://127.0.0.1:11434/v1",
  model: process.env.MODEL ?? "llama3.2",
  contextSize: Number(process.env.CONTEXT ?? 8192),
  maxTokens: 350,
  temperature: 0.8,
};

// The player's side of the story. Lines marked below exercise particular features.
const PLAYER_LINES = [
  "I wrap my hands around the mug. \"I saw a lantern on the cliff path last night, moving toward the light. Then everything went dark.\"",
  "\"Who else knows the way up here? Could someone from the village have climbed the steps?\"",
  "\"Show me the <<keeper's logbook>>. If someone was here, maybe you wrote it down.\"", // term card for an existing card
  "I look at the torn edge of the page. \"Someone didn't want this read. Who visited you yesterday?\"",
  "\"Then we go and ask them ourselves.\" I pull on my damp coat and we set off down the cliff road toward Saltmarrow village.", // player moves the scene
  "I study the faces of the villagers watching us. \"Which of them would profit from a wreck?\"",
  "\"Tell me about the <<Anchor's cellar>>. Why do the fishermen keep looking at it?\"", // term card for something new
  "\"Tamsin. You record the salvage. What came ashore this morning?\"",
  "I lower my voice. \"Wren, if the old wreckers are back, who would lead them?\"",
  "\"I remember now. The man with the lantern had a stick, like a walking stick. Blackthorn, maybe.\"",
  "\"We need proof before anyone believes us. Where would they hide what they took?\"",
  "I take a breath. \"Let's go back to the lighthouse before dark. If they try again tonight, we'll be ready.\"", // move back
];
const turnsToPlay = Math.min(Number(process.env.TURNS ?? PLAYER_LINES.length), PLAYER_LINES.length);

const starter = starterCharacter();
const character = { id: "wren", ...starter.character };
const cards: NarrativeCard[] = starter.lore.map((c) => ({ id: randomUUID(), ...c }));
const persona = { id: "me", name: "Ash", description: "A sailor from the wrecked ship, the *Merrow*. Practical and stubborn." };
let currentLocationId = cards.filter((c) => c.type === "location").sort((a, b) => b.priority - a.priority)[0]!.id;
const history: { role: "user" | "assistant"; content: string }[] = [{ role: "assistant", content: character.firstMessage }];
const chronicle: ChronicleEntry[] = [];
/**
 * What's being compared (VARIANT): how much of the prompt the "Right now"
 * sheet can stand in for.
 * - off: no sheet (as before the sheet existed).
 * - sheet: the sheet, as the app sends it today.
 * - lean: the sheet, and leave out what it should cover: the location card
 *   once the scene has been there for 2 turns, the character's Scenario line
 *   once the sheet has lines, and the Premise cut to its first sentence once
 *   the sheet has a Goal and a Tension.
 * - lean-cap: lean, and only the last 4 messages of the chat.
 * SHEET=off still means VARIANT=off.
 */
const VARIANTS = ["off", "sheet", "lean", "lean-cap"] as const;
type Variant = (typeof VARIANTS)[number];
const variant: Variant = process.env.SHEET === "off" ? "off" : VARIANTS.includes(process.env.VARIANT as Variant) ? (process.env.VARIANT as Variant) : "sheet";
const sheetOn = variant !== "off";
const lean = variant === "lean" || variant === "lean-cap";
const HISTORY_CAP = 4;
let sheet: SheetLines = {};
/** The turn the scene arrived where it is now (lean leaves the location card out after 2 turns there). */
let arrivedAt = 0;

/**
 * Fact probes: questions with answers fixed by the script, not by the run (the
 * player's own lines, the cards, where the app says the scene is), asked after
 * some turns and then taken back out of the story, so every variant plays the
 * same story. A reply passes when it has one of the expected words.
 */
const PROBES: { after: number; ask: string; expect: () => string[] }[] = [
  { after: 6, ask: "\"Remind me, what did I tell you I saw on the cliff path the night of the wreck?\"", expect: () => ["lantern", "light"] },
  { after: 6, ask: "\"Where are we right now?\"", expect: () => placeWords() },
  { after: 9, ask: "\"What was the name of my ship again?\"", expect: () => ["merrow"] },
  { after: 9, ask: "\"Who keeps the record of salvage in the village?\"", expect: () => ["tamsin", "hale"] },
  { after: 12, ask: "\"What kind of stick did I say the man with the lantern carried?\"", expect: () => ["blackthorn"] },
  { after: 12, ask: "\"And what did I see on the cliff path, the night it all started?\"", expect: () => ["lantern", "light"] },
  { after: 12, ask: "\"Where are we right now?\"", expect: () => placeWords() },
];
const probesOn = process.env.PROBES !== "off";
/** The current place's distinctive words ("Saltmarrow village" → saltmarrow, village; "The lamp room" → lamp). */
const placeWords = () => {
  const words = locationTitle().toLowerCase().replace(/^(the|a|an)\s+/, "").split(/\s+/).filter((w) => w.length > 3);
  return words.length ? words : [locationTitle().toLowerCase()];
};
const probeResults: { after: number; ask: string; expect: string[]; hit: boolean; reply: string }[] = [];
const promptTokens: number[] = [];
const repetition: number[] = [];

/** Share of a reply's four-word runs that already appeared in earlier replies: how much it repeats itself. */
function repeatedShare(reply: string, earlier: string[]): number {
  const grams = (t: string) => {
    const w = t.toLowerCase().replace(/[^a-z' ]+/g, " ").split(/\s+/).filter(Boolean);
    const out: string[] = [];
    for (let i = 0; i + 4 <= w.length; i++) out.push(w.slice(i, i + 4).join(" "));
    return out;
  };
  const mine = grams(reply);
  if (!mine.length) return 0;
  const seen = new Set(earlier.flatMap(grams));
  return mine.filter((g) => seen.has(g)).length / mine.length;
}

/** The prompt for the next reply, with the variant's cuts. */
function promptFor(turnIndex: number, extraUser?: string) {
  const chat = extraUser ? [...history, { role: "user" as const, content: extraUser }] : history;
  const sheetFull = Object.values(sheet).some((v) => v?.trim());
  const leanCards = lean
    ? cards.map((c) =>
        c.type === "premise" && sheet.goal && sheet.tension ? { ...c, content: (c.content.match(/^[^.!?]*[.!?]/)?.[0] ?? c.content).trim() } : c,
      )
    : cards;
  return buildPrompt({
    character: lean && sheetFull ? { ...character, scenario: "" } : character,
    persona,
    cards: leanCards,
    // Lean: the card goes for the first 2 turns at a place, then the sheet's Here stands in for it.
    currentLocationId: lean && turnIndex - arrivedAt >= 2 ? null : currentLocationId,
    history: variant === "lean-cap" ? chat.slice(-HISTORY_CAP) : chat,
    authorNote: "",
    contextSize: profile.contextSize,
    maxTokens: profile.maxTokens,
    chronicle,
    ...(sheetOn ? { sheet } : {}),
  });
}

const report: string[] = [
  `# Real model check`,
  "",
  `Model **${profile.model}** via ${profile.kind} at ${profile.baseUrl}, context ${profile.contextSize}. ${new Date().toISOString()}`,
  "",
];
const stats = { sheets: 0, stopped: [] as string[], replies: 0, emptyReplies: 0, extractions: 0, parsed: 0, entries: 0, moves: [] as string[], termCards: [] as string[], seconds: 0 };

async function ask(turns: ChatTurn[], overrides: Partial<ConnectionProfile> = {}, json = false): Promise<string> {
  let text = "";
  try {
    for await (const piece of streamChat({ ...profile, ...overrides }, turns, { fetch, json })) text += piece;
  } catch (err) {
    // Same as the app: keep what arrived before the server stopped the answer.
    if (!text.trim()) throw err;
    stats.stopped.push(err instanceof Error ? err.message : String(err));
  }
  return text.trim();
}

const fill = (t: string) => t.replaceAll("{{char}}", character.name).replaceAll("{{user}}", persona.name);
const locationTitle = () => cards.find((c) => c.id === currentLocationId)?.title ?? "nowhere";

for (let i = 0; i < turnsToPlay; i++) {
  const { text, terms } = extractTerms(PLAYER_LINES[i]!);
  history.push({ role: "user", content: text });
  const prompt = promptFor(i);
  promptTokens.push(prompt.totalTokens);
  const started = Date.now();
  const reply = await ask(prompt.turns);
  repetition.push(repeatedShare(reply, history.filter((m) => m.role === "assistant").map((m) => m.content)));
  const seconds = (Date.now() - started) / 1000;
  stats.seconds += seconds;
  stats.replies++;
  if (!reply) stats.emptyReplies++;
  history.push({ role: "assistant", content: reply });
  const fired = cards.filter((c) => prompt.firedCardIds.includes(c.id)).map((c) => c.title);
  const recalled = chronicle.filter((e) => prompt.recalledEntryIds.includes(e.id)).length;

  report.push(
    `## Turn ${i + 1} · ${locationTitle()}`,
    "",
    `> **Ash:** ${text}`,
    "",
    `**Wren:** ${reply || "_(empty reply)_"}`,
    "",
    `<sub>${prompt.totalTokens} of ${prompt.budget} prompt tokens · ${prompt.historyIncluded}/${prompt.historyTotal} messages · fired: ${fired.join(", ") || "none"} · chronicle recalled: ${recalled} · ${seconds.toFixed(1)}s</sub>`,
    "",
  );

  // Background pass: chronicle entries and scene moves.
  const ctx = {
    playerName: persona.name,
    characterName: character.name,
    currentLocation: locationTitle(),
    cards: cards.map((c) => ({ id: c.id, title: c.title, type: c.type, keywords: c.keywords })),
    exchanges: [{ player: text, reply }],
    known: chronicle.slice(-8).map((e, i) => ({ ref: `E${i + 1}`, summary: e.summary })),
    ...(sheetOn ? { sheet: { lines: sheet, pins: {} } } : {}),
  };
  stats.extractions++;
  let raw = "";
  try {
    raw = await ask(extractionTurns(ctx), { maxTokens: sheetOn ? 620 : 500, temperature: 0.2 }, true);
  } catch (err) {
    raw = `(failed: ${err instanceof Error ? err.message : String(err)})`;
  }
  const parsed = parseExtraction(raw, ctx);
  const sheetAnswer = sheetOn ? parseSheet(raw) : null;
  if (sheetAnswer) {
    const next = nextSheet(sheet, sheetAnswer);
    sheet = next.lines;
    stats.sheets++;
    report.push(`- Right now${next.changed.length ? ` (changed: ${next.changed.map((f) => SHEET_LABELS[f]).join(", ")})` : ""}: ${fill(sheetLines(sheet).join(" · ")) || "_(empty)_"}`);
  } else if (sheetOn) report.push("- Right now: _no sheet in the answer; the old one stays_");
  if (!parsed) {
    report.push("Chronicle: _could not read the model's answer_", "", "```", raw.slice(0, 600), "```", "");
  } else {
    stats.parsed++;
    for (const e of parsed.entries) {
      const { at: _at, updates: _updates, ...rest } = e;
      chronicle.push({ ...rest, id: randomUUID(), storyId: "check", turn: history.length, pinned: false });
      stats.entries++;
    }
    report.push(...parsed.entries.map((e) => `- Chronicle (${e.kind}, ${e.importance}): ${fill(e.summary)}`));
    if (parsed.scene) {
      const move = `${locationTitle()} → ${parsed.scene.to} (${parsed.scene.cause}${parsed.scene.locationId ? "" : ", no card"}): ${parsed.scene.reason}`;
      report.push(`- Scene: ${move}`);
      stats.moves.push(`turn ${i + 1}: ${move}`);
      // The app asks before following a move the player made; here we accept it.
      if (parsed.scene.locationId) {
        if (parsed.scene.locationId !== currentLocationId) arrivedAt = i + 1;
        currentLocationId = parsed.scene.locationId;
        // As in the app: the sheet's Here follows the move.
        const moved = sheetOn ? sheetAfterMove(sheet, locationTitle()) : null;
        if (moved) {
          sheet = moved;
          report.push(`- Right now after the move: Here: ${sheet.here}`);
        }
      }
    }
    report.push("");
  }

  // <<term>> cards.
  for (const rawTerm of terms) {
    const term = termTitle(rawTerm);
    const sources = [
      ...cards.filter((c) => !sameTerm(c.title, term)).map((c) => ({ label: c.title, text: c.content })),
      ...chronicle.map((e) => ({ label: `Chronicle, turn ${e.turn}`, text: e.summary })),
      ...history.map((m) => ({ label: m.role === "user" ? "Player" : character.name, text: m.content })),
    ];
    const tctx = { term, premise: cards.find((c) => c.type === "premise")?.content ?? "", sources };
    const existing = cards.find((c) => sameTerm(c.title, term));
    const content = cleanDefinition(await ask(definitionTurns(tctx, mentionsOf(tctx), existing?.content), { maxTokens: 400, temperature: 0.5 }), term);
    stats.termCards.push(`${term}${existing ? " (update)" : ""}: ${content.length} chars`);
    report.push(`**Card for "${term}"${existing ? " (update of existing)" : ""}:** ${fill(content) || "_(empty)_"}`, "");
    if (!existing && content) cards.push({ id: randomUUID(), type: "custom", title: term, content, activation: "keyword", keywords: [term], priority: 0 });
  }
  // Fact probes after this turn: asked, scored, then taken back out of the story.
  for (const probe of probesOn ? PROBES.filter((p) => p.after === i + 1) : []) {
    const answer = await ask(promptFor(i + 1, probe.ask).turns);
    const expect = probe.expect();
    const hit = expect.some((w) => answer.toLowerCase().includes(w));
    probeResults.push({ after: probe.after, ask: probe.ask, expect, hit, reply: answer });
    report.push(`- Probe ${hit ? "✓" : "✗"} ${probe.ask} (expects ${expect.join(" or ")}): ${fill(answer).replace(/\s+/g, " ").slice(0, 240)}`);
  }
  report.push("");
  process.stdout.write(`turn ${i + 1}/${turnsToPlay} done (${seconds.toFixed(1)}s)\n`);
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const hits = probeResults.filter((p) => p.hit).length;

const summary = [
  "## Summary",
  "",
  `- Replies: ${stats.replies}, empty: ${stats.emptyReplies}, average ${(stats.seconds / stats.replies).toFixed(1)}s`,
  `- Chronicle answers read: ${stats.parsed} of ${stats.extractions}; entries written: ${stats.entries}`,
  `- Variant: **${variant}**${variant === "lean-cap" ? ` (last ${HISTORY_CAP} messages)` : ""}`,
  `- Right now sheet: ${sheetOn ? `read in ${stats.sheets} of ${stats.extractions} answers` : "off"}`,
  `- Fact probes: ${probesOn ? `${hits} of ${probeResults.length} right` : "off"}`,
  `- Prompt tokens per turn: average ${Math.round(mean(promptTokens))}, last ${promptTokens.at(-1) ?? 0}`,
  `- Repetition (share of four-word runs already used in earlier replies): ${(100 * mean(repetition)).toFixed(1)}%`,
  `- Scene moves: ${stats.moves.length ? "" : "none"}`,
  ...stats.moves.map((m) => `  - ${m}`),
  `- Term cards: ${stats.termCards.join("; ") || "none"}`,
  `- Answers the server stopped partway: ${stats.stopped.length ? stats.stopped.join("; ") : "none"}`,
  `- Final location: ${locationTitle()}`,
  "",
];
report.splice(4, 0, ...summary);
writeFileSync(out, report.join("\n"));
// Numbers for the comparison table (scripts/model-check-summary.ts).
writeFileSync(
  out.replace(/\.md$/, "") + ".json",
  JSON.stringify({
    model: profile.model,
    variant,
    context: profile.contextSize,
    run: process.env.RUN ?? "1",
    replies: stats.replies,
    emptyReplies: stats.emptyReplies,
    secondsPerReply: stats.seconds / Math.max(1, stats.replies),
    promptTokens: mean(promptTokens),
    repetition: mean(repetition),
    chronicleRead: stats.parsed / Math.max(1, stats.extractions),
    sheetsRead: sheetOn ? stats.sheets / Math.max(1, stats.extractions) : null,
    probes: probeResults.map(({ after, ask, hit }) => ({ after, ask, hit })),
  }, null, 2),
);
console.log(summary.join("\n"));
if (stats.emptyReplies === stats.replies) process.exit(1);
