import type { Character, NarrativeCard, Persona } from "./cards/types";
import { formatEntry, recallEntries, type ChronicleEntry, type Recap } from "./chronicle";
import { EXPRESSION_REMINDER, expressionInstruction, expressionInstructionFor } from "./expressions";
import { faceNames, hasSprites } from "./sprites";
import { formById, formLines, formReminder, formsInstruction, withForm, type FormMap, type FormPicks, type FormTarget } from "./forms";
import { cardKeywords, matchesKeywords } from "./keywords";
import { DESKTOP_PROFILE } from "./limits";
import { fillMacros } from "./macros";
import { DEFAULT_MOODS, moodLine, toneLine, type MoodMap } from "./mood";
import { isNarrator } from "./narrator";
import { PACING_INSTRUCTION } from "./pacing";
import { DEFAULT_SYSTEM_PROMPT, SEVERAL_MAINS_PROMPT } from "./prompt";
import { joinNames } from "./storyCast";
import { NO_REPEAT_REMINDER, STYLE_INSTRUCTION } from "./style";
import { castNames, castSection } from "./cast";
import { campaignDetailLines } from "./campaignDetails";
import { ownName } from "./npcLink";
import { asUser } from "./persona";
import { endsWithPlayerTurn, LEAD_INSTRUCTION, LEAD_REMINDER, PLAYER_TURN_LABEL } from "./lead";
import { CHOICES_REMINDER, choicesInstruction } from "./choices";
import { effectiveFocus, historyForPrompt, thoughtsInstruction, thoughtsReminder } from "./thoughts";
import { estimateTokens, MESSAGE_OVERHEAD } from "./tokens";
import { limitPictures, pictureTokens } from "./pictures";
import { impersonateOverride, impersonateSystem } from "./impersonate";
import { effectiveMainPov, mainPovLocked, povSection, userPov, type MainPov } from "./pov";
import { relationshipInstruction, type RelationshipHeat } from "./relationship";
import { arcPosition, arcSection, filledBeats, lightTropes, tropeMode, tropeSection, type PlotState, type TropeMode } from "./plot";
import { sheetNote, type SheetLines } from "./sceneSheet";
import { eventNote, type EventForPrompt } from "./randomEvents";
import type { ChatTurn, Role } from "./types";

export interface PromptInput {
  character: Character | null;
  /**
   * The story's other main characters, after `character`. With any, no one
   * leads: the built-in storyteller prompt voices them all, each card's own
   * prompt goes in its section, and {{char}} is each card's own name in its
   * own text and all their names in shared text.
   */
  mains?: Character[];
  persona: Persona | null;
  /** Every card attached to the story; the builder decides which are sent. */
  cards: NarrativeCard[];
  currentLocationId: string | null;
  /** The story's current genre card; none sends no genre. */
  currentGenreId?: string | null;
  /** Chat history, oldest first, ending with the player's newest message. Player messages may carry pictures. */
  history: { role: Role; content: string; images?: string[] }[];
  /**
   * Whether the model can see pictures. False turns every picture into a
   * note in the text; true or unset sends the newest few (see core/pictures).
   */
  pictures?: boolean;
  authorNote: string;
  contextSize: number;
  maxTokens: number;
  /** How many recent messages are scanned for keywords. */
  scanDepth?: number;
  /** Most of the context that keyword-triggered cards may take. */
  triggeredShare?: number;
  /** The story's chronicle; entries are recalled when relevant and no longer visible. */
  chronicle?: ChronicleEntry[];
  /** The running recap of older events on this branch, sent every turn. */
  recap?: Pick<Recap, "text" | "uptoTurn"> | null;
  /** Most of the context that recalled chronicle entries may take. */
  chronicleShare?: number;
  /**
   * The "Right now" sheet on this branch, pinned lines included (see
   * core/sceneSheet). It goes last, with the newest message, so the model reads
   * what's true now right before it writes.
   */
  sheet?: SheetLines | null;
  /** Send characters' example dialogue (when it fits); false leaves it out. Default true. */
  exampleDialogue?: boolean;
  /** The player's tone override; empty is Auto and adds nothing. */
  tone?: string;
  /** Moods the player set, by character or NPC card id; missing is Auto. */
  moods?: MoodMap;
  /** Character's Thoughts: ask for an inner-thoughts block and keep the latest one in the history. */
  thoughts?: boolean;
  /** Whose thoughts the player picked for the thoughts box; empty is Auto. */
  thoughtsFocus?: string;
  /**
   * Side characters who have sprites, by card id, with the expression and
   * sprite keywords they can be shown with (see faceNames). When any of them
   * is sent, the expression tag names everyone who speaks, so the stage can
   * show the last three speakers with their moods (see core/stage).
   */
  sideFaces?: Record<string, string[]>;
  /** RPG mode: ask for up to three options for the player's next move at the end of each reply. */
  choices?: boolean;
  /** Tête-à-tête mode's heat level; present only in that mode (see core/relationship). */
  relationship?: { heat: RelationshipHeat; pace?: string };
  /** Everyone in the story with Forms: the story's character, NPC cards that follow a character card, and the player's character (player: true). */
  formTargets?: FormTarget[];
  /** The Form each of them is in now, by id. */
  forms?: FormMap;
  /** The Forms the player picked; anyone missing is on Auto, and the model may switch them. */
  formPicks?: FormPicks;
  /**
   * Impersonate: the model writes the player's next turn (see core/impersonate).
   * The cue goes last; the Author's note and every tag and reminder that's only
   * for a character's reply are left out.
   */
  impersonate?: string;
  /**
   * Campaign-Specific Details that apply in this story, by character id (see
   * core/campaignDetails). Each follows that character's text, whatever their
   * role: main, the player's, or a side character's NPC card.
   */
  campaignDetails?: Record<string, string[]>;
  /**
   * How the story refers to its Main character (see core/pov); third person
   * when unset, and always with several Mains or the Narrator. The player is
   * "you" when they play someone and third person when they play no one.
   */
  mainPov?: MainPov;
  /** Where the story stands in its Narrative Arcs, and its tropes' pins and progress (see core/plot). */
  plot?: PlotState;
  /** Characters' names by id, so a trope aimed at a character comes in when they're mentioned. */
  characterNames?: Record<string, string>;
  /**
   * A Random Event that happens in this reply (see core/randomEvents). It goes
   * with the newest message, after the "Right now" sheet, and the side
   * characters it involves are sent this turn whatever their keywords.
   */
  event?: EventForPrompt | null;
  countTokens?: (text: string) => number;
}

export interface PromptSection {
  name: string;
  tokens: number;
  /** The card this section is, for always-sent Lore, NPC, Item and Custom cards. */
  cardId?: string;
}

export interface BuiltPrompt {
  turns: ChatTurn[];
  sections: PromptSection[];
  /** Keyword cards that matched this turn, sent or not. */
  firedCardIds: string[];
  /** Keyword cards that matched but didn't fit. */
  skippedCardIds: string[];
  /** Chronicle entries sent this turn. */
  recalledEntryIds: string[];
  /** How each active trope went this turn: in full, in the light-touch list, or waiting for its targets. */
  tropeModes: Record<string, TropeMode>;
  /** True when the "Story so far" recap went with this turn: only once older messages fall out of the window. */
  recapSent: boolean;
  /** Tone and mood lines the player's switchers added, as sent. */
  overrides: string[];
  historyIncluded: number;
  historyTotal: number;
  /**
   * Index in the input history of the oldest message sent, the point where the
   * model's memory of the chat starts. Equals the history's length when no
   * message fits. Messages before it are out of the model's view.
   */
  firstIncludedIndex: number;
  /** The context size the prompt was built for, reply room included. */
  contextSize: number;
  /** Tokens kept free for the reply. */
  replyTokens: number;
  exampleDialogueIncluded: boolean;
  totalTokens: number;
  budget: number;
}

const ALWAYS_SENT_TYPES = new Set(["lore", "npc", "item", "custom"]);

/**
 * Builds the prompt for one turn, in the order the design spec sets out, and
 * fills whatever context is left with the newest chat history.
 */
export function buildPrompt(input: PromptInput): BuiltPrompt {
  const count = input.countTokens ?? estimateTokens;
  const extraMains = (input.mains ?? []).filter((m) => !isNarrator(m.id) && m.id !== input.character?.id);
  const several = extraMains.length > 0;
  const ch = input.character;
  // Everyone sent in full as a main character; the Narrator steps back when others share the story.
  const mains = several ? [...(ch && !isNarrator(ch.id) ? [ch] : []), ...extraMains] : ch ? [ch] : [];
  const mainIds = new Set(mains.map((m) => m.id));
  const user = input.persona?.name || "User";
  const names = { char: several ? joinNames(mains.map((m) => m.name)) : ch?.name || "Character", user };
  const fill = (s: string) => fillMacros(s, names).trim();
  /** A main character's own text: {{char}} is their own name. */
  const own = (m: Character, s: string) => fillMacros(s, { char: m.name, user }).trim();
  const budget = Math.max(0, input.contextSize - input.maxTokens);
  const moods = input.moods ?? {};
  // An NPC the player gave a mood to is in the scene, so it's sent every turn; so is one a Random Event involves, for its reply.
  const involved = new Set((!input.impersonate && input.event?.involved.map((p) => p.id)) || []);
  const cards = input.cards
    // A card with no text of its own may still have details for this campaign.
    // An arc's beats are its text.
    .filter((c) => (c.content.trim() || input.campaignDetails?.[c.id]?.length || (c.type === "arc" && filledBeats(c).length)) && c.activation !== "off" && !mainIds.has(c.id))
    .map((c) => (c.type === "npc" && (moods[c.id]?.trim() || involved.has(c.id) || (c.link && involved.has(c.link.id))) && c.activation === "keyword" ? { ...c, activation: "always" as const } : c));
  const overrides: string[] = [];
  const npcMood = (c: NarrativeCard) => (c.type === "npc" ? moodLine(c.title.trim(), moods[c.id] ?? "") : "");
  const formTargets = input.formTargets ?? [];
  const forms = input.forms ?? {};
  const npcForm = (c: NarrativeCard) => {
    const t = c.type === "npc" ? formTargets.find((x) => x.id === c.id) : undefined;
    return t ? formLines(t.character, forms[t.id], c.title) : [];
  };
  const sentNpcIds: string[] = [];
  /** A card's text, followed by its NPC's form and mood. */
  /** A linked NPC in a Form with its own Side Character Mode text is sent as that text. */
  const npcBody = (c: NarrativeCard) => {
    const t = c.type === "npc" && c.link?.kind === "character" ? formTargets.find((x) => x.id === c.id) : undefined;
    const own = t ? formById(t.character, forms[t.id])?.side?.trim() : "";
    return own ? ownName({ kind: "character", id: t!.character.id, name: c.title.trim() || t!.character.name, description: "" }, own) : c.content;
  };
  const details = input.campaignDetails ?? {};
  /** A side character's campaign details: their NPC card's id is theirs, or it links to them. */
  const npcDetails = (c: NarrativeCard) => {
    if (c.type !== "npc") return [];
    const id = c.link?.kind === "character" ? c.link.id : c.id;
    const src = { kind: "character" as const, id, name: c.title.trim(), description: "" };
    return campaignDetailLines(details[id]).map((l) => ownName(src, l));
  };
  /** Any other card's campaign details, after its own text. */
  const ownDetails = (c: NarrativeCard) => (c.type === "npc" ? [] : campaignDetailLines(details[c.id]));
  /** A card's own text with its campaign details after it. */
  const withDetails = (c: NarrativeCard, body: string) => [body, ...ownDetails(c)].filter((x) => x.trim()).join("\n");
  const cardText = (c: NarrativeCard) => {
    const extra = [...npcDetails(c), ...ownDetails(c), ...npcForm(c), npcMood(c)].filter(Boolean);
    return [`## ${c.title}`, npcBody(c), ...extra].filter((x, i) => i === 0 || x.trim()).join("\n");
  };
  const sections: PromptSection[] = [];
  const blocks: string[] = [];
  const add = (name: string, text: string, cardId?: string) => {
    const t = fill(text);
    if (!t) return;
    blocks.push(t);
    sections.push({ name, tokens: count(t), ...(cardId ? { cardId } : {}) });
  };

  // Impersonate: the model writes the player's turn, so it gets the player's role in place of the
  // storyteller's prompt, and none of the lines that tell the storyteller how to reply.
  const imp = Boolean(input.impersonate);
  const locked = mainPovLocked({ several, narrator: !ch || isNarrator(ch.id) });
  const playerPov = userPov(Boolean(input.persona));
  // 1. System prompt
  if (imp) add("Impersonate", impersonateSystem(playerPov));
  else add("System prompt", several ? SEVERAL_MAINS_PROMPT : ch?.systemPrompt.trim() ? ch.systemPrompt : DEFAULT_SYSTEM_PROMPT);
  // 1b. Pacing, whatever the card's own prompt says, so characters take initiative.
  if (!imp) add("Pacing", PACING_INSTRUCTION);
  // 1c. Style: no repeating earlier replies, no purple prose or stock phrases.
  if (!imp) add("Style", STYLE_INSTRUCTION);
  // 1d. Cast: who exists, so the model doesn't invent named characters or crowd the scene.
  add("Cast", castSection(castNames(input.character, input.persona, input.cards)));
  // 1e. Lead: the player's newest turn sets the direction.
  if (!imp) add("Lead", LEAD_INSTRUCTION);
  // 1f. Point of view: the Main's (picked per story) and the player's (from Playing as).
  // Tête-à-tête mode skips it: the mode's own section carries the perspective contract.
  if (!imp && !input.relationship) add("Point of view", povSection({ main: effectiveMainPov(input.mainPov, locked), locked, user: playerPov }));
  // 2. Rules, 2b. genre and 3. premise
  const always = (type: string) => cards.filter((c) => c.type === type && c.activation === "always");
  const rules = always("rule");
  if (rules.length) add("Rules", `## Rules\n${rules.map((c) => `- ${[c.content.trim(), ...ownDetails(c)].filter(Boolean).join("\n  ")}`).join("\n")}`);
  // The genre frames everything below it; the Tone line later refines it for the scene.
  const genre = input.currentGenreId ? cards.find((c) => c.id === input.currentGenreId && c.type === "genre" && c.activation === "current") : undefined;
  if (genre) add(`Genre: ${genre.title}`, withDetails(genre, `## Genre: ${genre.title}\n${genre.content}`));
  for (const c of always("premise")) add(`Premise: ${c.title}`, withDetails(c, `## Premise\n${c.content}`));
  // 4. Main characters, each in their own section.
  for (const m of mains) {
    const mood = own(m, moodLine(m.name, moods[m.id] ?? ""));
    if (mood) overrides.push(fill(mood));
    // A Form's personality stands in for the card's; with no Forms nothing changes.
    const form = forms[m.id];
    const shaped = withForm(m, form);
    const formText = formLines(m, form).map((l) => own(m, l));
    if (formText.length && input.formPicks?.[m.id]) overrides.push(fill(formText[0]!));
    add(
      several ? `Main character: ${m.name}` : "Character",
      [
        `## ${m.name}`,
        own(m, m.description),
        shaped.personality && `Personality: ${own(m, shaped.personality)}`,
        m.scenario && `Scenario: ${own(m, m.scenario)}`,
        several && !imp && m.systemPrompt.trim() && `How to play ${m.name}: ${own(m, m.systemPrompt)}`,
        ...campaignDetailLines(details[m.id]).map((l) => own(m, l)),
        ...formText,
        mood,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  // 5. Persona
  // The persona arrives already in its Form (its Side text and pictures); the Form's own lines follow.
  const playerTarget = input.persona ? formTargets.find((t) => t.player && t.id === input.persona!.id) : undefined;
  if (input.persona?.description.trim()) {
    // The mood the player set for their own character, if any.
    const mood = moodLine(input.persona.name, moods[input.persona.id] ?? "");
    if (mood) overrides.push(fill(mood));
    const formText = playerTarget ? formLines(playerTarget.character, forms[playerTarget.id], input.persona.name, true) : [];
    // In the player's own card {{char}} is them, so it becomes {{user}} like the rest of their text.
    const own = campaignDetailLines(details[input.persona.id]).map(asUser);
    add("Persona", [`## ${input.persona.name}`, input.persona.description, ...own, ...formText, mood].filter(Boolean).join("\n"));
  }
  // 6. Current location
  const location = cards.find((c) => c.id === input.currentLocationId && c.activation === "current");
  if (location) add(`Location: ${location.title}`, withDetails(location, `## Current location: ${location.title}\n${location.content}`));
  // 6b. The player's tone for the scene
  const tone = toneLine(input.tone ?? "");
  if (tone) {
    add("Tone", tone);
    overrides.unshift(fill(tone));
  }
  // 6c. Narrative Arcs: the beat the story is at and the next one to build toward (or stay put, while held).
  const plot = input.plot ?? {};
  const arcs = cards.filter((c) => c.type === "arc" && c.activation === "always");
  for (const c of arcs) add(`Arc: ${c.title}`, arcSection(c, plot));
  // 7. Always-on lore, NPCs, items, custom
  // A sequel's own cards go first, in story order: what happened, where everyone stands, what's still open.
  const partOrder = (c: NarrativeCard) => (c.sequelPart ? ["recap", "relationships", "threads"].indexOf(c.sequelPart) : 3);
  for (const c of cards.filter((c) => c.activation === "always" && ALWAYS_SENT_TYPES.has(c.type)).sort((a, b) => partOrder(a) - partOrder(b))) {
    add(`${c.title}`, cardText(c), c.id);
    sentNpcIds.push(c.id);
    if (npcMood(c)) overrides.push(fill(npcMood(c)));
  }
  const fixedTokens = sum(sections);

  // 8. Keyword-triggered cards, highest priority first, within their share.
  // Only what was said out loud fires cards; thoughts don't.
  const scanText = historyForPrompt(input.history, false)
    .slice(-(input.scanDepth ?? 4))
    .map((m) => m.content)
    .join("\n");
  const fired = cards
    .filter((c) => c.activation === "keyword" && matchesKeywords(scanText, cardKeywords(c)))
    .sort((a, b) => b.priority - a.priority);
  const triggeredCap = Math.floor(input.contextSize * (input.triggeredShare ?? DESKTOP_PROFILE.triggeredShare));
  let triggeredTokens = 0;
  const skipped: string[] = [];
  for (const c of fired) {
    const text = cardText(c);
    const t = count(fill(text));
    if (triggeredTokens + t > triggeredCap || fixedTokens + triggeredTokens + t > budget) {
      skipped.push(c.id);
      continue;
    }
    triggeredTokens += t;
    add(`${c.title} (keyword)`, text);
    sentNpcIds.push(c.id);
    if (npcMood(c)) overrides.push(fill(npcMood(c)));
  }

  // 8b. Tropes: those aimed at what's in this scene (or pinned) in full, the rest as a short list.
  const present = new Set<string>([...mainIds, ...sentNpcIds, ...(input.persona ? [input.persona.id] : [])]);
  for (const id of sentNpcIds) {
    const link = cards.find((c) => c.id === id)?.link;
    if (link) present.add(link.id);
  }
  const scene = {
    present,
    names: input.characterNames ?? {},
    scanText,
    locationId: location?.id ?? null,
    genreId: genre?.id ?? null,
    arcBeats: Object.fromEntries(arcs.map((a) => [a.id, arcPosition(a, plot).current?.id ?? null])),
  };
  const tropeModes: Record<string, TropeMode> = {};
  const tropes = cards.filter((c) => c.type === "trope" && c.activation === "always");
  for (const c of tropes) tropeModes[c.id] = tropeMode(c, plot, scene);
  const light = lightTropes(tropes.filter((c) => tropeModes[c.id] === "light"), plot);
  if (light) add("Tropes", light);
  for (const c of tropes.filter((c) => tropeModes[c.id] === "full")) add(`Trope: ${c.title}`, withDetails(c, tropeSection(c, plot)));

  // 12. Expressions and Character's Thoughts, last in the system message so they're fresh in the model's mind.
  // Sprites follow the same tag, so a character with only sprites is asked for it too.
  // Side characters with sprites who are in this prompt are named in the tag too, with the Mains.
  const sideFaces = input.sideFaces ?? {};
  const sides = [...new Set(sentNpcIds)]
    .filter((id) => sideFaces[id] && !mainIds.has(id))
    .map((id) => ({ name: cards.find((c) => c.id === id)!.title.trim(), faces: sideFaces[id]! }))
    .filter((p) => p.name);
  const faces = faceNames(ch);
  const named = several || sides.length > 0;
  const people = [...mains.filter((m) => !isNarrator(m.id)).map((m) => ({ name: m.name, faces: faceNames(m) })), ...sides];
  const hasFaces = named ? sides.length > 0 || mains.some((m) => faceNames(m).length || hasSprites(m)) : faces.length > 0;
  // In tête-à-tête mode the staging layer owns the visual state (core/staging):
  // no face tags to teach, and no Form-switching tag — the check decides both.
  const expressionText = imp || input.relationship || !hasFaces ? "" : fill(named ? expressionInstructionFor(people) : expressionInstruction(faces));
  const expressionTokens = expressionText ? count(expressionText) : 0;
  const focus = effectiveFocus(input.thoughtsFocus ?? "", ch?.name ?? "", isNarrator(ch?.id));
  const thoughtsText = input.thoughts && !imp ? fill(thoughtsInstruction({ narrator: isNarrator(ch?.id), moods: DEFAULT_MOODS, focus, choicesAfter: input.choices })) : "";
  const thoughtsTokens = thoughtsText ? count(thoughtsText) : 0;
  // RPG mode's options come last of all in the reply, so they're asked for last.
  const choicesText = input.choices && !imp ? fill(choicesInstruction({ afterThoughts: input.thoughts })) : "";
  const choicesTokens = choicesText ? count(choicesText) : 0;
  // Tête-à-tête mode's standing contract and its heat directive. The two modes
  // are mutually exclusive (one chatMode), so this never shares the reply with Choices.
  const relationshipText = input.relationship && !imp ? fill(relationshipInstruction(input.relationship.heat, input.relationship.pace)) : "";
  const relationshipTokens = relationshipText ? count(relationshipText) : 0;
  // Forms: on Auto the model may switch them with a tag; either way it's reminded which one is on.
  const formsHere = formTargets.filter((t) => mainIds.has(t.id) || sentNpcIds.includes(t.id) || (t === playerTarget && !!input.persona?.description.trim()));
  const formsText = imp || input.relationship ? "" : fill(formsInstruction(formsHere.filter((t) => !input.formPicks?.[t.id])));
  const formsTokens = formsText ? count(formsText) : 0;
  const formNotes = formsHere.map((t) => formReminder(t.character, forms[t.id], t.name));

  // 11. Post-history instructions and author's note travel with the last player message.
  const playerTurn = !imp && endsWithPlayerTurn(input.history);
  const postHistory = mains.map((m) => own(m, m.postHistoryInstructions ?? ""));
  const notes = [...postHistory, input.authorNote, ...formNotes, playerTurn ? LEAD_REMINDER : "", NO_REPEAT_REMINDER, hasFaces && !input.relationship ? EXPRESSION_REMINDER : "", input.thoughts ? thoughtsReminder(focus) : "", input.choices ? CHOICES_REMINDER : ""]
    .map(fill)
    .filter(Boolean);
  // Impersonating, the cue is the only note: the Author's note waits for the reply it was written for.
  // The "Right now" sheet comes first among the notes, in brackets of its own; impersonating, the cue stays alone.
  const sheetText = !imp && input.sheet ? fill(sheetNote(input.sheet)) : "";
  // A Random Event follows the sheet, so the model reads where things stand and then what happens now.
  const eventText = !imp && input.event?.text.trim() ? fill(eventNote(input.event)) : "";
  const noteParts = [sheetText && `[${sheetText}]`, eventText && `[${eventText}]`, notes.length ? `[${notes.join(" ")}]` : ""].filter(Boolean);
  const noteText = imp ? `\n\n${fill(input.impersonate!)}` : noteParts.length ? `\n\n${noteParts.join("\n")}` : "";
  const overrideText = imp ? fill(impersonateOverride(playerPov)) : "";
  const noteTokens = (noteText ? count(noteText) : 0) + (overrideText ? count(overrideText) : 0) + expressionTokens + thoughtsTokens + formsTokens + choicesTokens + relationshipTokens;

  // 9 and 10. Example dialogue and history share what's left. Examples go first when space runs short.
  // <START> lines only separate example chats in the card format; the model doesn't need them.
  const cleanExamples = (m: Character | null) => (m?.exampleDialogue ?? "").replace(/^\s*<START>\s*$/gim, "").replace(/\n{3,}/g, "\n\n").trim();
  // Example dialogue shows how the character speaks; impersonating, it would only pull the model into their voice.
  const noExamples = imp || input.exampleDialogue === false;
  const exampleText = several || noExamples ? "" : cleanExamples(ch);
  const examples = noExamples ? "" : several
    ? mains
        .filter((m) => cleanExamples(m))
        .map((m) => fill(`## Example dialogue: ${m.name}\n${own(m, cleanExamples(m))}`))
        .join("\n\n")
    : exampleText
      ? fill(`## Example dialogue\n${exampleText}`)
      : "";
  const exampleTokens = examples ? count(examples) : 0;
  // Thoughts and reasoning come out of every reply but the latest, whose thoughts stay when they're on.
  // Only the newest pictures go out; older ones (or all, for a model without vision) become a note.
  const history = historyForPrompt(limitPictures(input.history, { see: input.pictures !== false }), Boolean(input.thoughts), hasFaces)
    .map((m, i) => ({ role: m.role, content: fill(m.content), turn: i + 1, ...(m.images?.length ? { images: m.images } : {}) }))
    .filter((m) => m.content || m.images?.length);
  // The player's newest message is labeled as their turn, in the prompt only.
  const newest = history.at(-1);
  if (playerTurn && newest?.role === "user") newest.content = `${fill(PLAYER_TURN_LABEL)}\n${newest.content}`;

  // 8b. Chronicle: what happened earlier that has scrolled out of view. The recap goes
  // only at the edge of the context window: once older messages no longer fit, so the
  // model can't read them itself. Single entries come back when they matter now.
  let recalled: ChronicleEntry[] = [];
  let recapSent = false;
  const recapText = input.recap?.text.trim() ? fill(input.recap.text.trim()) : "";
  if (input.chronicle?.length || recapText) {
    const room = Math.max(0, budget - sum(sections) - noteTokens);
    const cap = Math.min(Math.floor(input.contextSize * (input.chronicleShare ?? DESKTOP_PROFILE.chronicleShare)), room);
    // What the window holds before the chronicle takes any room: if every message fits, nothing has fallen out.
    const provisional = fitNewest(history, room, count);
    const trimmed = history.length > 0 && provisional.length < history.length;
    const recapBlock = recapText && trimmed ? `## Story so far\n${recapText}` : "";
    const recapTokens = recapBlock && count(recapBlock) <= cap ? count(recapBlock) : 0;
    recapSent = recapTokens > 0;
    if (input.chronicle?.length) {
      recalled = recallEntries(input.chronicle, {
        scanText,
        currentLocationId: input.currentLocationId,
        firedCardIds: fired.map((c) => c.id),
        firstVisibleTurn: provisional[0]?.turn ?? Number.POSITIVE_INFINITY,
        maxTokens: cap - recapTokens,
        count,
        ...(recapTokens ? { recapUpto: input.recap!.uptoTurn } : {}),
      });
    }
    const list = recalled.map(formatEntry).join("\n");
    const parts = [recapTokens ? recapBlock : "", list ? `${recapTokens ? "Earlier events that matter now:" : "## Story so far"}\n${list}` : ""].filter(Boolean);
    if (parts.length) add("Chronicle", parts.join("\n\n"));
  }

  const left = budget - sum(sections) - noteTokens;
  let kept = fitNewest(history, left - exampleTokens, count);
  // Examples go only when the whole history fits as written: never at the cost of the newest message's words.
  const withExamples = Boolean(examples) && kept.length === history.length && kept.at(-1)?.content === history.at(-1)?.content;
  if (!withExamples) kept = fitNewest(history, left, count);
  if (withExamples) {
    blocks.push(examples);
    sections.push({ name: "Example dialogue", tokens: exampleTokens });
  }
  const historyTokens = kept.reduce((n, m) => n + messageTokens(m, count), 0);
  const pictureCount = kept.reduce((n, m) => n + (m.images?.length ?? 0), 0);
  const picturesLabel = pictureCount ? `, ${pictureCount} picture${pictureCount === 1 ? "" : "s"}` : "";
  sections.push({ name: `Chat history (${kept.length} of ${history.length} messages${picturesLabel})`, tokens: historyTokens });
  if (formsText) {
    blocks.push(formsText);
    sections.push({ name: "Forms", tokens: formsTokens });
  }
  if (expressionText) {
    blocks.push(expressionText);
    sections.push({ name: "Expression", tokens: expressionTokens });
  }
  if (thoughtsText) {
    blocks.push(thoughtsText);
    sections.push({ name: "Inner thoughts", tokens: thoughtsTokens });
  }
  if (relationshipText) {
    blocks.push(relationshipText);
    sections.push({ name: "Relationship mode", tokens: relationshipTokens });
  }
  if (choicesText) {
    blocks.push(choicesText);
    sections.push({ name: "Choices", tokens: choicesTokens });
  }
  if (overrideText) blocks.push(overrideText);
  if (imp) sections.push({ name: "Impersonate", tokens: noteTokens });
  else if (noteText) {
    // The sheet has a row of its own, so Inspect prompt shows what it costs.
    const sheetTokens = sheetText ? count(`[${sheetText}]`) : 0;
    if (sheetTokens) sections.push({ name: "Right now", tokens: sheetTokens });
    const eventTokens = eventText ? count(`[${eventText}]`) : 0;
    if (eventTokens) sections.push({ name: `Random event: ${input.event!.title}`, tokens: eventTokens });
    const rest = noteTokens - expressionTokens - thoughtsTokens - formsTokens - choicesTokens - sheetTokens - eventTokens;
    if (notes.length) sections.push({ name: "Author's note and instructions", tokens: rest });
  }

  const turns = shapeTurns(blocks.join("\n\n"), kept, noteText, imp);
  return {
    turns,
    sections,
    firedCardIds: fired.map((c) => c.id),
    skippedCardIds: skipped,
    recalledEntryIds: recalled.map((e) => e.id),
    tropeModes,
    recapSent,
    overrides,
    historyIncluded: kept.length,
    historyTotal: history.length,
    firstIncludedIndex: kept.length ? kept[0]!.turn - 1 : input.history.length,
    contextSize: input.contextSize,
    replyTokens: input.contextSize - budget,
    exampleDialogueIncluded: withExamples,
    totalTokens: sum(sections),
    budget,
  };
}

/** A history message's cost: its words, its pictures and the chat template's markers around it. */
function messageTokens(m: { content: string; images?: string[] }, count: (s: string) => number): number {
  return count(m.content) + pictureTokens(m) + MESSAGE_OVERHEAD;
}

/** Newest messages that fit in the token budget, oldest first. */
function fitNewest<T extends { content: string; images?: string[] }>(messages: T[], budget: number, count: (s: string) => number): T[] {
  const out: T[] = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    const t = messageTokens(m, count);
    if (used + t > budget) {
      // The newest message alone doesn't fit: keep its tail rather than nothing,
      // so the player's latest words still reach the model instead of a prompt
      // with no conversation at all. Cutting at `budget` characters fits under
      // any per-character counting (Latin runs ~3.5-4 characters per token, wide
      // scripts ~1), and the tail holds the newest content.
      const room = budget - pictureTokens(m) - MESSAGE_OVERHEAD;
      if (i === messages.length - 1 && room > 0 && m.content.length > room) {
        out.push({ ...m, content: m.content.slice(-room) });
      }
      break;
    }
    used += t;
    out.unshift(messages[i]!);
  }
  return out;
}

/**
 * Turns the pieces into chat messages that strict chat templates accept:
 * one system message first, then strictly alternating user and assistant turns
 * starting with the user.
 */
function shapeTurns(system: string, history: { role: Role; content: string; images?: string[] }[], note: string, ownTurn = false): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const m of history) {
    // Impersonating, the roles swap: the player's turns are the model's own earlier messages,
    // so it carries on as the player, and the story's replies are what it answers.
    const plain = m.role === "system" ? "user" : m.role;
    const role = ownTurn ? (plain === "user" ? "assistant" : "user") : plain;
    const last = turns.at(-1);
    // Pictures go only in user turns: chat APIs don't take them from the model's own (impersonating, the player's are).
    const images = m.images?.length && role === "user" ? m.images : undefined;
    if (last && last.role === role) {
      last.content = [last.content, m.content].filter(Boolean).join("\n\n");
      if (images) last.images = [...(last.images ?? []), ...images];
    } else turns.push({ role, content: m.content, ...(images ? { images } : {}) });
  }
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "[Begin the story.]" });
  if (note) {
    // The impersonate cue goes with the story's latest reply; after the player's own message it is a turn of its own.
    const lastUser = ownTurn && turns.at(-1)?.role !== "user" ? undefined : [...turns].reverse().find((t) => t.role === "user");
    if (lastUser) lastUser.content += note;
    else turns.push({ role: "user", content: note.trim() });
  }
  return [{ role: "system", content: system }, ...turns];
}

function sum(sections: PromptSection[]): number {
  return sections.reduce((n, s) => n + s.tokens, 0);
}
