import { create } from "zustand";
import { isAbort, listModels, streamChat } from "../core/adapters";
import { parsePresets, type SamplerPreset } from "../core/samplers";
import { isLocalUrl } from "../core/backends";
import { readCharacterFile } from "../core/cards/characterCard";
import { builderTurns, campaignPlan, draftCampaignId, GREETING, libraryCampaignCard, normalizeCampaignCard, mergeCards, mergeDetails, ROLE_LABELS, splitCampaignReply, type CampaignCard, type CampaignDraft, type PlannedCharacter } from "../core/campaign";
import { addCampaignTo, campaignDetailsMap, campaignIdFrom, campaignIdProblem, uniqueCampaignId } from "../core/campaignDetails";
import { askMessage, carriedCard, detailsMessage, partMessage, presentationMessages, sequelChatDraft, sequelChatPlan } from "../core/sequelChat";
import { cleanSequelDetail, cleanSequelPart, ledgerPeople, needsSequelDetail, SEQUEL_DETAIL_LIMIT, SEQUEL_PART_INFO, SEQUEL_PARTS, sequelDetailTurns, sequelPartCard, sequelPartTurns, sequelSubjects, sequelTitle, withSequelDetail, type SequelDetailDraft, type SequelPart, type SequelRole, type SequelSource, type SequelSubject } from "../core/sequel";
import { canSendByKeyword, CARD_TYPE_INFO } from "../core/cards/types";
import { limitsProfile, replyTokens, setLimitsProfile, type LimitsProfileName } from "../core/limits";
import { CATCH_UP_LIMIT, cleanRecap, entriesForRecap, extractionTurns, latestRecap, outdatedIds, parseExtraction, readKey, recapLooksSane, recapTurns, type ChronicleEntry, type Recap } from "../core/chronicle";
import { SIDE_TARGET, cleanSide, cutSide, sideBasisOf, sideSource, sideTurns, type SideSource } from "../core/side";
import { asPlayer, castCards, moreMains, playerInForm, type CastEntry } from "../core/storyCast";
import { CONTINUE_ADVANCE_CUE, CONTINUE_FINISH_CUE, looksCutOff, travelCue } from "../core/pacing";
import { NARRATOR_ID, isNarrator, storyCharacter } from "../core/narrator";
import { STARTER_NAME, starterCharacter } from "../core/starter";
import { storyToMarkdown } from "../core/storyExport";
import { backupToJson, isStoryBackup, parseStoryBackup, planImport, type BackupSummary, type Differing, type StoryBackup } from "../core/storyBackup";
import { missingStarterGenres } from "../core/genres";
import { emptyGenreDraft, genreCardFrom, genreTurns, mergeGenreCards, readGenreDraft, splitGenreReply, withLibraryGenre, type GenreDraft, type GenreDraftCard } from "../core/genreChat";
import { cleanDefinition, definitionTurns, extractTerms, mentionsOf, sameTerm, termTitle } from "../core/shortcut";
import type { Character, NarrativeCard, Persona } from "../core/cards/types";
import type { LibraryFilter } from "../core/library";
import { detectBackends, type DetectedBackend } from "../core/detect";
import { buildPrompt, type BuiltPrompt } from "../core/promptBuilder";
import { userPov } from "../core/pov";
import { heatDirective, parseHeat, type RelationshipHeat } from "../core/relationship";
import { STAGING_MAX_TOKENS, parseStagingVerdict, stagingFormId, stagingInventory, stagingTurns } from "../core/staging";
import { SCENE_PLAN_TITLE, scenePlanTurns, tidyScenePlan } from "../core/scenePlan";
import { IMPERSONATE_MAX_TOKENS, impersonateCue, tidyImpersonation } from "../core/impersonate";
import { THEATER_NUDGE_AFTER, THEATER_USER_GUIDE, parseAutoStop, theaterPlayerNext } from "../core/theater";
import { CHOICES_EXTRA_TOKENS, choicesTurns, parseChoicesAnswer, withChoices } from "../core/choices";
import { readContextSize, type ServerContext } from "../core/adapters/contextSize";
import { readVision } from "../core/adapters/vision";
import type { VisionSupport } from "../core/pictures";
import type { ConnectionProfile } from "../core/types";
import { DEFAULT_MOODS } from "../core/mood";
import { actionText, faceTag, withFace } from "../core/expressions";
import { parseSceneLook, sceneLookKey, type SceneLook } from "../core/locationImages";
import { effectiveSheet, latestSheet, nextSheet, sheetAfterMove, parseSheet, parseSheetPins, cleanLine, fitSheet, sheetPinsKey, type SceneSheet, type SheetField, type SheetLines } from "../core/sceneSheet";
import { presentNames } from "../core/stage";
import { stripFace } from "../core/expressions";
import { DEFAULT_IMAGE_STYLE, DEFAULT_IMAGE_URL, imageUrlNotLocal, readImageUrl, cleanLook, fallbackLook, generateImage, lookKey, lookTurns, parseLook, testImageServer, type ImageLook, type ImageRequest, type ImageServerInfo } from "../core/imageGen";
import { effectiveFocus, isPlayersThought, namesMatch, parseThoughtsAnswer, splitReply, stripReasoning, THOUGHTS_EXTRA_TOKENS, thoughtsTurns, withThought, continuedReply } from "../core/thoughts";
import { messageForms, messageMood, messageText, newId, rawMessageText, type Message, type Story } from "../db/repo";
import { activePath, branchKey, branchScenesKey, branchSpot, chronicleAlong, newestUnder, noteScene, parseBranchScenes, pruneScenes, sceneAlong } from "../core/branches";
import { DEFAULT_FORM, bracketSwitches, formById, formDisplayName, formTargetsFor, formsAfterReply, formsNow, looksInForm, unbracketForms, type FormMap, type FormTarget } from "../core/forms";
import { faceNames, hasSprites } from "../core/sprites";
import { npcLooks } from "../core/npcLink";
import { apiKeys, getRepo, httpFetch, saveFile } from "../platform";
import { readShotShape, type ShotOwnerKind, type ShotShape } from "../core/dynamicShots";
import { arcPosition, cleanProgress, tropeGist, withBeat, withHold, withoutSuggestion, withTrope, type PlotState } from "../core/plot";
import { clampGap, eventSettings, pruneFired, rollEvent, withFired, withoutFired, withQueued, type EventForPrompt } from "../core/randomEvents";
import { readTitleCardsWhen, readTitleStyle, type TitleCardsWhen, type TitleStyle } from "../core/titleCards";

const ACTIVE_PROFILE = "activeProfileId";
const DEFAULT_PERSONA = "defaultPersonaId";
/** Set once personas and NPC cards have been moved into Characters. */
const CHARACTERS_UNIFIED = "charactersUnified";
const CHRONICLE_EVERY = "chronicleEvery";
const THEME = "theme";
const TEXT_SIZE = "textSize";
const THOUGHTS_ON = "thoughtsOn";
const THOUGHTS_SPOILER = "thoughtsSpoiler";
const THOUGHTS_PLACE = "thoughtsPlace";
const HIDDEN_REROLL = "hiddenReroll";
/** Story size: "standard" or "compact" limits (see core/limits). */
const LIMITS_PROFILE = "limitsProfile";
const NOTE_ONCE = "noteOnce";
const SAMPLER_PRESETS = "samplerPresets";
const CAMPAIGN_DRAFT = "campaignDraft";
/** A Quick start campaign put aside while the chat plans a sequel; it comes back afterwards. */
const CAMPAIGN_SHELVED = "campaignDraftShelved";
const GENRE_DRAFT = "genreChatDraft";
const SCENE_PANE = "scenePaneOpen";
const SCENE_FOLDED = "sceneFolded";
const CARDS_LAYOUT = "cardsLayout";
const TONE_MOOD_BAR = "toneMoodShown";
const BACKDROP_ON = "backdropOn";
const BACKDROP_STRENGTH = "backdropStrength";
const BUBBLE_OPACITY = "bubbleOpacity";
const CHAT_MODE = "chatMode";
const RELATIONSHIP_HEAT = "relationshipHeat";
const THEATER_AUTO_STOP = "theaterAutoStop";
const VN_SHOW_ME = "vnShowMe";
const VN_BOX_OPACITY = "vnBoxOpacity";
const VN_FADE = "vnFade";
const VN_HEAD_ICON = "vnHeadIcon";
const SHOT_SHAPE = "shotShape";
const VN_TEXT_SPEED = "vnTextSpeed";
const VN_AUTO = "vnAuto";
const VN_AUTO_WAIT = "vnAutoWait";
const TITLE_CARDS = "titleCards";
const TITLE_STYLE = "titleStyle";

/** How dark the Visual Novel text box is over the scene, by default. */
export const DEFAULT_VN_BOX_OPACITY = 0.55;

/** How quickly Visual Novel sprites fade when they change: off swaps them at once. */
export type VnFade = "off" | "fast" | "normal" | "slow";
/** The fade's length in milliseconds for each speed. */
export const VN_FADE_MS: Record<VnFade, number> = { off: 0, fast: 200, normal: 450, slow: 900 };
/**
 * How long the Visual Novel text box steps aside when someone changes on the
 * stage, so the change gets the player's attention. It follows the fade speed,
 * about a second at Normal; Off means no pause.
 */
export const VN_PAUSE_MS: Record<VnFade, number> = { off: 0, fast: 500, normal: 1000, slow: 1600 };
function readVnFade(raw: string | null): VnFade {
  return raw === "off" || raw === "fast" || raw === "slow" ? raw : "normal";
}

/**
 * When the speaker head icon shows in the RPG text (RPG mode only): always (the
 * default, so the text names who's talking without a name), only when the
 * speaker isn't standing on the stage, or never. It never shows the player.
 */
export type VnHeadIcon = "always" | "offstage" | "off";
function readVnHeadIcon(raw: string | null): VnHeadIcon {
  return raw === "offstage" || raw === "off" ? raw : "always";
}

/** How fast a new reply's words appear in the Visual Novel and RPG views: off shows them at once. */
export type VnTextSpeed = "off" | "slow" | "normal" | "fast";
/** Characters a second for each text speed. */
export const VN_TEXT_CPS: Record<VnTextSpeed, number> = { off: 0, slow: 25, normal: 50, fast: 100 };
function readVnTextSpeed(raw: string | null): VnTextSpeed {
  return raw === "off" || raw === "slow" || raw === "fast" ? raw : "normal";
}
/** How long auto-advance waits on a finished page before turning it. */
export type VnAutoWait = "short" | "normal" | "long";
export const VN_AUTO_WAIT_MS: Record<VnAutoWait, number> = { short: 1500, normal: 3000, long: 5000 };
function readVnAutoWait(raw: string | null): VnAutoWait {
  return raw === "short" || raw === "long" ? raw : "normal";
}

/** How strongly the location picture shows behind the chat (its opacity over the page colour), by default. */
export const DEFAULT_BACKDROP_STRENGTH = 0.5;
/** How solid message bubbles are while a picture is behind them, by default. */
export const DEFAULT_BUBBLE_OPACITY = 0.8;

/** A stored fraction from 0 to 1, or the fallback when missing or unreadable. */
function readFraction(raw: string | null, fallback: number): number {
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}

/** The Scene pane categories saved as folded: a JSON list of names, or none when missing or unreadable. */
function readFolded(raw: string | null): string[] {
  try {
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
const IMAGE_URL = "imageServerUrl";
const IMAGE_STYLE = "imageStyle";

const emptyCampaign = (): CampaignDraft => ({ messages: [{ role: "assistant", content: GREETING }], cards: [] });

export type Theme = "system" | "light" | "dark";
export type TextSize = "small" | "medium" | "large";
/** Where Character's Thoughts sits: just above the prompt box (default) or under the story header. */
export type ThoughtsPlace = "composer" | "top";
/**
 * How a story is shown: chat bubbles, one text box over the scene with sprites
 * (Visual Novel), the scene with the text on a soft shade and choices to
 * pick from (RPG), or the intimate two-hander with their lines and the
 * narration in boxes of their own (tête-à-tête, internal key "relationship").
 */
export type ChatMode = "chat" | "vn" | "rpg" | "relationship";

/** A move under way in the VN or RPG view: the travel reply, the location it goes to, and when it began. */
export interface Travel {
  storyId: string;
  messageId: string;
  toId: string;
  at: number;
}
/** How the Narrative cards screen lists its cards: compact rows, or tiles with each card's picture. */
export type CardsLayout = "list" | "tiles";


/** A message across the top of the window, optionally with buttons. */
export interface Notice {
  text: string;
  actions?: { label: string; run: () => void | Promise<void> }[];
}

export type View =
  | { name: "chat" }
  | { name: "settings" }
  | { name: "character"; id: string | null }
  /** A character's expressions, or a location card's pictures when location is true. */
  | {
      name: "expressions";
      id: string;
      location?: boolean;
      form?: string;
      /** A location variant's keyword to open at (its lighting in the preview). */
      focus?: string;
      /** "chat": opened from the story (the Visual Novel view), so Back returns there. */
      back?: "chat";
    }
  /** A character's sprites (full-body pictures for the Visual Novel view). form: one of the character's Forms. */
  | { name: "sprites"; id: string; form?: string }
  /** The Dynamic Shots of a character or narrative card (any type). back "chat": opened from the story. */
  | { name: "shots"; id: string; kind: ShotOwnerKind; back?: "chat"; /** A Form of the character, for its own shots. */ form?: string }
  /**
   * id opens that card or character.
   * attachTo: a story id. Opens a new card that's added to that story when saved, then returns to its chat.
   * filter: which kind of card the list shows (the sidebar's entries under Narrative cards); all when left out.
   */
  | { name: "cards"; id?: string | null; attachTo?: string; filter?: LibraryFilter }
  | { name: "campaign" }
  /** The genre chat with Lacy, under the Genres library entry. */
  | { name: "genreChat" }
  /** Create sequel: reviewing the sequel's details before it's made. */
  | { name: "sequel" };

interface State {
  ready: boolean;
  view: View;
  profiles: ConnectionProfile[];
  activeProfileId: string | null;
  characters: Character[];
  cards: NarrativeCard[];
  /** Every character but the Narrator, in the shape of the player's character (see core/storyCast). */
  personas: Persona[];
  /** The character new stories are played as by default. */
  defaultPersonaId: string | null;
  /** The open story's side characters. They're also in cards (as NPC cards marked cast) and storyCardIds. */
  cast: CastEntry[];
  stories: Story[];
  activeStoryId: string | null;
  /** The branch of the open story on show, oldest first. Everything worked out from the chat reads this. */
  messages: Message[];
  /** Every message of the open story, on every branch, oldest first (see core/branches). */
  allMessages: Message[];
  /**
   * After "Branch from here": the end of the branch the player was on, so they
   * can go back to it before writing anything. null otherwise.
   */
  forkReturnId: string | null;
  storyCardIds: string[];
  /** The prompt sent for the latest reply in the open story, for the inspector. */
  lastPrompt: BuiltPrompt | null;
  /** Id of the assistant message being streamed, if any. */
  streamingId: string | null;
  /** The reply version the server reported cut at max tokens; Continue trusts it over the punctuation guess. */
  lastReplyCut: { messageId: string; swipe: number } | null;
  /** True while the Visual Novel stage pauses for a sprite change: the text box is hidden and the prompt box waits. */
  stagePaused: boolean;
  setStagePaused(on: boolean): void;
  /** The open branch's chronicle entries. */
  chronicle: ChronicleEntry[];
  /** Every chronicle entry of the open story, on every branch. */
  allChronicle: ChronicleEntry[];
  /** Write chronicle entries after every Nth reply; 0 turns it off. */
  chronicleEvery: number;
  /** Every recap of the open story, on every branch. */
  allRecaps: Recap[];
  /** The open branch's newest recap: older events condensed, sent only once older messages fall out of the window. */
  recap: Recap | null;
  /** Every "Right now" sheet of the open story, on every branch (see core/sceneSheet). */
  allSheets: SceneSheet[];
  /** The sheet for the reply version on show: the newest on the open branch. */
  sheet: SceneSheet | null;
  /** Lines the player pinned for the open story; they win over the sheet and the pass keeps them. */
  sheetPins: SheetLines;
  /** Reply versions the chronicle has read (core/chronicle readKey). */
  chronicleReads: string[];
  /** Background work in progress, shown quietly in the scene panel. */
  busy: string | null;
  /** Why the last chronicle pass was skipped, if it was. */
  chronicleNote: string | null;
  error: string | null;
  notice: Notice | null;

  init(): Promise<void>;
  setView(view: View): void;
  setError(error: string | null): void;
  setNotice(notice: string | Notice | null): void;
  setChronicleEvery(n: number): Promise<void>;

  saveProfile(p: ConnectionProfile, makeActive?: boolean): Promise<void>;
  deleteProfile(id: string): Promise<void>;
  setActiveProfile(id: string): Promise<void>;
  detect(): Promise<DetectedBackend[]>;
  testProfile(p: ConnectionProfile): Promise<string[]>;
  /** What each connection's server reported about its context size, by profile id; null when it doesn't say. */
  serverContext: Record<string, ServerContext | null>;
  /** Asks a connection's server for its model's context size and remembers the answer. It asks whether the model sees pictures too. */
  checkContextSize(p: ConnectionProfile): Promise<ServerContext | null>;
  /** Whether each connection's model can see pictures, by profile id, for the model it was asked about. */
  serverVision: Record<string, { model: string; vision: VisionSupport }>;

  importCharacter(file: File): Promise<Character | null>;
  /** Adds the bundled starter character (once) and starts a story with it. */
  addStarter(): Promise<void>;
  theme: Theme;
  textSize: TextSize;
  setAppearance(patch: { theme?: Theme; textSize?: TextSize }): Promise<void>;
  /** Character's Thoughts: whether replies carry the character's inner thoughts. Off by default. */
  thoughtsOn: boolean;
  /** Blurs the thoughts strip until the player reveals it. */
  thoughtsSpoiler: boolean;
  thoughtsPlace: ThoughtsPlace;
  setThoughts(patch: { on?: boolean; spoiler?: boolean; place?: ThoughtsPlace }): Promise<void>;
  /**
   * Hidden reroll: each reply to a new player turn is written twice and only the
   * second is shown. The first is thrown away unseen and never saved. On by default.
   */
  hiddenReroll: boolean;
  /** True while the thrown-away first pass of a hidden reroll is being written. */
  hiddenPass: boolean;
  setHiddenReroll(on: boolean): Promise<void>;
  /**
   * Story size: Standard limits, or Compact for small models (shorter fields,
   * smaller shares of the context, shorter replies, no example dialogue).
   */
  limitsProfile: LimitsProfileName;
  setLimitsProfileName(name: LimitsProfileName): Promise<void>;
  /** Set always-sent Lore, NPC, Item and Custom cards to be sent by keyword instead. */
  sendByKeyword(ids: string[]): Promise<void>;
  /**
   * "Remove note after next message": the Author's note is cleared once the next
   * reply has been written with it. On by default; off keeps it until it's changed.
   */
  noteOnce: boolean;
  setNoteOnce(on: boolean): Promise<void>;
  /** Sampler presets the player saved; the built-in ones live in core/samplers. */
  samplerPresets: SamplerPreset[];
  saveSamplerPreset(p: SamplerPreset): Promise<void>;
  deleteSamplerPreset(id: string): Promise<void>;
  /** Story layout: whether the Scene pane and the Tone/Mood switchers are shown. Both on by default. */
  scenePaneOpen: boolean;
  toneMoodShown: boolean;
  /** Scene pane categories the player has folded shut (all open by default). */
  sceneFolded: string[];
  /** Folds a Scene pane category shut, or opens it again; remembered for next time. */
  toggleSceneFold(id: string): Promise<void>;
  /** The current location's picture behind the chat (on by default), how strongly it shows, and how solid bubbles are over it. */
  backdropOn: boolean;
  backdropStrength: number;
  bubbleOpacity: number;
  /** Chat or Visual Novel view (chat by default), whether your own sprite stands on the VN stage (off by default), and how dark the VN text box is. */
  chatMode: ChatMode;
  /** Tête-à-tête mode's heat dial: the explicitness its prompt directives aim for. */
  relationshipHeat: RelationshipHeat;
  /** The Theater auto-stop setting as written: a turn count, or "off"/empty for off. */
  theaterAutoStop: string;
  vnShowMe: boolean;
  vnBoxOpacity: number;
  /** How quickly a sprite fades into its next picture, or onto and off the stage (normal by default). */
  vnFade: VnFade;
  /** When the speaker head icon shows in RPG mode (always by default). */
  vnHeadIcon: VnHeadIcon;
  /** How fast new words appear in the VN and RPG views (normal by default; off shows them at once). */
  vnTextSpeed: VnTextSpeed;
  /** Whether VN and RPG pages turn on their own once read (off by default), and how long that waits. */
  vnAuto: boolean;
  vnAutoWait: VnAutoWait;
  /** The shape Dynamic Shots cut in as (a slanted triangle by default). */
  shotShape: ShotShape;
  /** When a location's title card shows during a move in the VN and RPG views (before the travel reply by default), and its style. */
  titleCards: TitleCardsWhen;
  titleStyle: TitleStyle;
  /**
   * A move under way from the Scene pane's "Move to X?": the travel reply being
   * written and where it goes. The VN and RPG stage play the move around that
   * reply (see VisualNovel.tsx) and end it with endTravel.
   */
  travel: Travel | null;
  endTravel(messageId: string): void;
  /** How the Narrative cards screen lists cards: rows (the default) or picture tiles. */
  cardsLayout: CardsLayout;
  setLayout(patch: {
    scenePaneOpen?: boolean;
    toneMoodShown?: boolean;
    backdropOn?: boolean;
    backdropStrength?: number;
    bubbleOpacity?: number;
    chatMode?: ChatMode;
    relationshipHeat?: RelationshipHeat;
    theaterAutoStop?: string;
    vnShowMe?: boolean;
    vnBoxOpacity?: number;
    vnFade?: VnFade;
    vnHeadIcon?: VnHeadIcon;
    vnTextSpeed?: VnTextSpeed;
    vnAuto?: boolean;
    vnAutoWait?: VnAutoWait;
    shotShape?: ShotShape;
    titleCards?: TitleCardsWhen;
    titleStyle?: TitleStyle;
    cardsLayout?: CardsLayout;
  }): Promise<void>;
  /** Picture making (Draw Things): the server's address and the style added to every picture. */
  imageServerUrl: string;
  imageStyle: string;
  setImageSettings(patch: { url?: string; style?: string }): Promise<void>;
  testImageServer(url: string): Promise<ImageServerInfo>;
  /** A character's or persona's look for pictures (appearance tags and seed), made up on first use. */
  getLook(id: string): Promise<ImageLook>;
  saveLook(id: string, look: ImageLook): Promise<void>;
  /** Asks the text model for a character's (or a place's) looks as picture tags; without one, uses the description's start. */
  describeLook(src: { name: string; description: string; personality?: string }, subject?: "character" | "place"): Promise<string>;
  /** Makes one picture with the picture server. Returns null when stopped. */
  drawPicture(r: ImageRequest): Promise<string | null>;
  stopPicture(): void;
  /** Saves the open story as a readable Markdown transcript or a full JSON backup. */
  exportStory(format: "md" | "json"): Promise<void>;
  /** A backup file that was picked, waiting for the player to confirm the import. */
  storyImport: { backup: StoryBackup; summary: BackupSummary } | null;
  /** Reads a story backup and shows what importing it would add. */
  readStoryBackup(file: File): Promise<void>;
  /** Imports the backup waiting in storyImport and opens the story. */
  importStory(differing: Differing): Promise<void>;
  cancelStoryImport(): void;
  saveCharacter(c: Character): Promise<void>;
  deleteCharacter(id: string): Promise<void>;
  saveCard(c: NarrativeCard): Promise<void>;
  deleteCard(id: string): Promise<void>;
  /** Writes a character's (or a Form's) Side Character Mode text with the model, or cuts the description without one. Saves nothing. */
  writeSideVersion(src: SideSource): Promise<{ text: string; how: "model" | "cut" }>;
  /** Saves the pictures of a character given in the player's-character shape (its text is the character's own). */
  savePersona(p: Persona): Promise<void>;
  setDefaultPersona(id: string): Promise<void>;
  /**
   * Adds a character to the open story as a side character. One with no side
   * version yet gets one written first (and saved on their card).
   */
  addToCast(characterId: string): Promise<void>;
  /** Changes how a side character is sent in the open story. */
  saveCastEntry(entry: CastEntry): Promise<void>;
  removeFromCast(characterId: string): Promise<void>;
  /** Adds a main character to the open story; a Narrator story makes them its first. */
  addMain(characterId: string): Promise<void>;
  /** Makes someone in the open story a main or a side character. */
  setCastRole(characterId: string, role: "main" | "side"): Promise<void>;
  /** Takes a main character out of the open story; the next main becomes the first. */
  removeMain(characterId: string): Promise<void>;

  /** Starts a story with a character, or with just the Narrator when none is given. */
  newStory(characterId?: string | null): Promise<void>;
  openStory(id: string): Promise<void>;
  updateStory(fields: Parameters<Awaited<ReturnType<typeof getRepo>>["updateStory"]>[1]): Promise<void>;
  /**
   * Changes the open story's campaign ID. Campaign-Specific Details that named
   * the old one follow it. Returns what's wrong with it, or null once saved.
   */
  setCampaignId(raw: string): Promise<string | null>;
  setStoryCard(cardId: string, attached: boolean): Promise<void>;
  /** Makes a genre card the open story's genre (attaching it first if needed); null is none. Takes effect on the next turn. */
  setGenre(cardId: string | null): Promise<void>;
  /** Adds the starter genre cards the library doesn't have yet. Returns how many were added. */
  addStarterGenres(): Promise<number>;
  /** Moves one of the open story's Narrative Arcs to a beat ("Beat reached", or back a step). */
  setArcBeat(arcId: string, beatId: string): Promise<void>;
  /** Hold on current beat: the arc stays where it is instead of steering on. */
  setArcHold(arcId: string, hold: boolean): Promise<void>;
  /** Pins a trope in the open story, so it's sent in full whatever its targets. */
  pinTrope(tropeId: string, pinned: boolean): Promise<void>;
  /** Clears a tracked trope's progress note, so it starts over. */
  clearTropeProgress(tropeId: string): Promise<void>;
  /** Drops the chronicle's "next beat happened?" suggestion. */
  dismissBeatSuggestion(): Promise<void>;
  /** "Next reply": a Random Event the next reply (or reroll) brings in whatever its chance; null cancels. */
  queueEvent(eventId: string | null): Promise<void>;
  /** How many quiet replies must pass after a Random Event before another can happen. */
  setEventGap(gap: number): Promise<void>;
  /** Rerolls the newest reply without the Random Event it was written with. */
  rerollWithoutEvent(): Promise<void>;
  /** When the open story's scene arrived at its location, and the picture the player picked there (see core/locationImages). */
  sceneLook: SceneLook | null;
  /** Shows a variant of the current location ("main" for the main image) until something else is mentioned. */
  pickLocationPicture(pick: string): Promise<void>;
  /** Sets the open story's tone; "" is Auto. */
  setTone(tone: string): Promise<void>;
  /** Sets a character's or NPC's mood in the open story; "" is Auto. */
  setMood(targetId: string, mood: string): Promise<void>;
  /** Picks a character's or NPC's Form in the open story; "" is Auto. */
  setForm(targetId: string, formId: string): Promise<void>;
  /**
   * Switches whose inner thoughts the thoughts box follows in this story (a
   * name; empty is Auto). The model is asked for that character's thoughts
   * from now on, and the latest reply's thoughts are read again for them.
   */
  setThoughtsFocus(name: string): Promise<void>;
  deleteStory(id: string): Promise<void>;

  /** Builds the prompt the open story would send now, without sending it. */
  previewPrompt(extraUserText?: string, impersonate?: string): BuiltPrompt | null;
  /** Sends the player's message, with any pictures attached to it (data URLs) for a vision model to see. */
  send(text: string, images?: string[]): Promise<void>;
  /** True while the model writes the player's next turn for them (Impersonate). */
  impersonating: boolean;
  /** Theater: tête-à-tête mode's auto-play. Session-only — a reload never resumes it. */
  theater: boolean;
  /** The player's turn typing into the box during Theater's Impersonate pass. */
  theaterUserDraft: string;
  /** The advisory nudge: the run has written a stretch of turns and asks about pausing. */
  theaterNudge: boolean;
  /**
   * Impersonate: the model writes the player's next turn as their character,
   * in their current Form and mood. Text already typed is a direction to write
   * out. onText gets the text as it streams in; the finished text is returned,
   * or null when nothing came back. Nothing is sent, and the Author's note stays.
   */
  impersonate(guide: string, onText: (text: string) => void): Promise<string | null>;
  /** Writes a new alternative for the last reply. */
  regenerate(): Promise<void>;
  /** Extends the last reply. */
  continueReply(): Promise<void>;
  /**
   * Moves the open story to a location picked in the Scene pane. With a story
   * under way the model first writes a short reply that takes everyone there,
   * and the scene switches once it's written; nothing changes if no reply
   * comes back. Returns whether the scene moved.
   */
  travelTo(locationId: string | null): Promise<boolean>;
  /** Moves between alternatives; past the last one on the latest reply, writes a new one. */
  swipe(messageId: string, direction: -1 | 1): Promise<void>;
  editMessage(messageId: string, text: string): Promise<void>;
  deleteMessage(messageId: string): Promise<void>;
  /**
   * Starts a new branch from a message: the chat goes back to it, and what
   * comes next starts the branch. From a player's message a new reply is written
   * at once; from a reply, the player's next message starts it.
   */
  branchFrom(messageId: string): Promise<void>;
  /** Shows the next (1) or previous (-1) branch that splits off where a message does. */
  switchBranch(messageId: string, direction: -1 | 1): Promise<void>;
  /** Goes back to the branch the player was on before "Branch from here". */
  cancelBranch(): Promise<void>;
  saveChronicleEntry(e: ChronicleEntry): Promise<void>;
  deleteChronicleEntry(id: string): Promise<void>;
  /** Saves the player's own wording of the open branch's recap. */
  saveRecapText(text: string): Promise<void>;
  /** Folds what has scrolled out of view into the recap now, without waiting for enough to pile up. */
  refreshRecap(): Promise<void>;
  /** The player's own wording of one "Right now" line; on a pinned line, the pin changes. Empty clears it. */
  saveSheetLine(field: SheetField, text: string): Promise<void>;
  /** Pins a line as it reads now (the pass then keeps it), or unpins it. */
  toggleSheetPin(field: SheetField): Promise<void>;
  stop(): void;
  /** Theater: start or pause the auto-play (the stage's own toggle). */
  toggleTheater(): void;
  /** The nudge's Dismiss: stop asking about pausing this run. */
  dismissTheaterNudge(): void;
  /** Hand a kept takeover draft to the composer, once. */
  clearTheaterUserDraft(): void;

  /** Quick Campaign Creator: the chat and the cards written in it so far. Kept until the campaign is created. */
  campaign: CampaignDraft;
  /** True while Lacy, the campaign assistant, is writing a reply. */
  campaignStreaming: boolean;
  campaignSend(text: string): Promise<void>;
  /** Writes the builder's last reply again. */
  campaignReroll(): Promise<void>;
  campaignStop(): void;
  saveCampaignCard(card: CampaignCard): Promise<void>;
  /** Brings a character from the library into the campaign, and tells Lacy, who asks about campaign-specific details. */
  campaignAddCharacter(characterId: string): Promise<void>;
  /** Sets the campaign ID the new story will get; empty makes one from the title. */
  setCampaignDraftId(raw: string): Promise<void>;
  deleteCampaignCard(id: string): Promise<void>;
  /** Clears the chat and cards and starts over. While planning a sequel, drops the sequel and brings back any campaign put aside for it. */
  resetCampaign(): Promise<void>;
  /** While Lacy reads back through the original story to open a sequel chat: what she's writing now. */
  campaignFilling: string | null;
  /**
   * Plans a sequel to the open story in Lacy's chat: opens it with messages
   * that present what the sequel autofill writes (recap, relationships, open
   * threads, each character's and card's sequel details), for the player to
   * talk over and adjust. A Quick start campaign in progress is put aside
   * and comes back once the sequel is made or dropped.
   */
  startSequelChat(): Promise<void>;
  /** Moves the sequel being reviewed into Lacy's chat, with what's written so far. */
  sequelToChat(): Promise<void>;
  /** Renames the sequel a sequel chat plans. */
  setCampaignSequelTitle(title: string): Promise<void>;
  /**
   * Saves the character, cards and opening scene, and opens the new story.
   * "talk" (the default) has the model play the main character; "play" makes
   * the main character the player's own persona, with the Narrator telling the story.
   */
  createCampaign(): Promise<void>;

  /** Genre chat: a chat with Lacy that writes genre cards, kept until cleared. */
  genreChat: GenreDraft;
  /** True while Lacy is writing a reply in the genre chat. */
  genreStreaming: boolean;
  genreSend(text: string): Promise<void>;
  genreReroll(): Promise<void>;
  genreStop(): void;
  saveGenreDraftCard(card: GenreDraftCard): Promise<void>;
  deleteGenreDraftCard(id: string): Promise<void>;
  /** Saves a genre card from the chat to the library, or updates the library card it was saved as. */
  saveGenreToLibrary(id: string): Promise<void>;
  /** Opens a library genre card in the genre chat to work on it with Lacy. */
  refineGenre(cardId: string): Promise<void>;
  resetGenreChat(): Promise<void>;

  /** Create sequel: the sequel being prepared from the open story, while the player reviews it. */
  sequel: SequelDraft | null;
  /** Starts a sequel to the open story: opens the review and writes each character's and card's details for it. */
  startSequel(): Promise<void>;
  setSequel(patch: Partial<Pick<SequelDraft, "title" | "campaignId" | "opening">>): void;
  setSequelItem(subjectId: string, patch: Partial<Pick<SequelItem, "text" | "keep">>): void;
  /** The sequel's own recap, relationships or open threads: edit the text, or tick or untick it. */
  setSequelPart(part: SequelPart, patch: Partial<Pick<SequelPartItem, "text" | "keep">>): void;
  /** Writes the recap, relationships or open threads again from the original. */
  rewriteSequelPart(part: SequelPart): Promise<void>;
  /** Writes one entry again. */
  rewriteSequelItem(subjectId: string): Promise<void>;
  /** Stops writing; what's written so far stays. */
  stopSequel(): void;
  /** Makes the sequel with the reviewed details and opens it. */
  createSequel(): Promise<void>;
  /** Drops the sequel being prepared and goes back to the story. */
  cancelSequel(): void;
}

/** One character or card in the sequel review. */
export interface SequelItem extends SequelDetailDraft {
  role?: SequelRole;
  /** Added to the sequel when it's made. */
  keep: boolean;
  /** Written (or skipped) by the autofill; false while waiting. */
  written: boolean;
}

/** The sequel's own "Previously on…", relationships or open threads card, as the player reviews it. */
export interface SequelPartItem {
  part: SequelPart;
  text: string;
  /** Made into a card for the sequel when it's made. */
  keep: boolean;
  written: boolean;
  /** The model found nothing of the kind. */
  unchanged?: boolean;
  error?: string;
}

/** What SequelDraft.writing holds while a part is written. */
export const partKey = (part: SequelPart) => `part:${part}`;

export interface SequelDraft {
  originalId: string;
  originalTitle: string;
  title: string;
  campaignId: string;
  opening: string;
  items: SequelItem[];
  /** The sequel's own recap, relationships and open threads. */
  parts: SequelPartItem[];
  /** The subject (or partKey) being written now, or null. */
  writing: string | null;
}

let abort: AbortController | null = null;
/** The stream slot claimed by a send() that hasn't reached generate() yet. */
const PENDING_STREAM = "pending-send";
/** Set by stop() (Stop, a story switch or delete) while a send() holds PENDING_STREAM. */
let pendingSendStopped = false;
/** The running background pass (thoughts, choices, chronicle, recap), for Stop to reach. */
let backgroundAbort: AbortController | null = null;
/** Bumped to stop the sequel autofill (stop, cancel, or a new run). */
let sequelRun = 0;
let sequelSubjectsNow: SequelSubject[] = [];
let sequelSourceNow: SequelSource | null = null;
/** An earlier sequel's own parts, when the original was itself a sequel. */
let sequelCarriedNow: Partial<Record<SequelPart, string>> = {};
let impersonateAbort: AbortController | null = null;
/** Bumped whenever a Theater run is retired (pause, stop, toggle): stale loops exit at their next check. */
let theaterRun = 0;
/** Settles when the newest Theater run has fully exited (its after-passes included). */
let theaterExit: Promise<void> = Promise.resolve();
let stagingAbort: AbortController | null = null;
/** The newest staging check's promise: Theater awaits it before its next written turn, so a Form switch lands in the prompt that follows it. */
let stagingPending: Promise<void> | null = null;
let planAbort: AbortController | null = null;
/** The scene-plan pass in flight, if any: a boundary during a pass is skipped, not doubled. */
let planPending: Promise<void> | null = null;
/**
 * The Author's note kept with a message of yours: only when it holds *mood*
 * actions or [bracketed] words, which then work as if typed in the message.
 */
function noteCues(note: string): string {
  const t = note.trim();
  return t && (actionText(t) || /\[[^\]\n]+\]/.test(t)) ? t : "";
}

/** The message with its note's cues before it, so the message's own [Form] brackets win. */
function withNote(text: string, note: string | undefined): string {
  return note ? `${note}\n${text}` : text;
}

// A one-time Author's note, once spent: kept with the reply it was written for, so a
// reroll or a Continue of that same reply is still written with it.
let spentNote: { messageId: string; note: string } | null = null;
// While a prompt is rebuilt for that reply, the spent note stands in for the empty one.
let noteOverride: string | null = null;
// The Random Event a reply is being written with, while its prompt is built; undefined is "the queued one, if any" (for Inspect prompt).
let eventOverride: EventForPrompt | null | undefined = undefined;
let campaignAbort: AbortController | null = null;
/** Bumped to stop a sequel chat's opening (cancel, a new one, or the sequel being made). */
let sequelChatRun = 0;
/** The sequel chat run the player pressed Stop on: what's written so far is presented. */
let fillStopped = -1;
let genreAbort: AbortController | null = null;
let pictureAbort: AbortController | null = null;

type ChatTurnList = Parameters<typeof streamChat>[1];

/** Sets the colour scheme and text size on the page root; CSS does the rest. */
function applyAppearance(theme: Theme, textSize: TextSize) {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  root.dataset.textSize = textSize;
}

export const useStore = create<State>((rawSet, get) => {
  /**
   * Sets state. A change to the branch on show (messages) is copied into the
   * whole story (allMessages): changed messages are updated and new ones added.
   * Taking a message out of the story is done on both by whoever removes it.
   */
  const set = (patch: Partial<State>) => {
    if (patch.messages && !patch.allMessages) {
      const changed = new Map(patch.messages.map((m) => [m.id, m]));
      const known = new Set(get().allMessages.map((m) => m.id));
      patch = {
        ...patch,
        allMessages: [...get().allMessages.map((m) => changed.get(m.id) ?? m), ...patch.messages.filter((m) => !known.has(m.id))],
      };
    }
    // The chronicle on show is the open branch's.
    if ((patch.messages || patch.allChronicle) && !patch.chronicle) {
      patch = { ...patch, chronicle: chronicleAlong(patch.allChronicle ?? get().allChronicle, patch.messages ?? get().messages) };
    }
    if ((patch.messages || patch.allRecaps) && !("recap" in patch)) {
      patch = { ...patch, recap: recapAlong(patch.allRecaps ?? get().allRecaps, patch.messages ?? get().messages) };
    }
    if ((patch.messages || patch.allSheets) && !("sheet" in patch)) {
      patch = { ...patch, sheet: latestSheet(chronicleAlong(patch.allSheets ?? get().allSheets, patch.messages ?? get().messages)) };
    }
    rawSet(patch);
  };
  const refresh = {
    async stories() {
      set({ stories: await (await getRepo()).listStories() });
    },
    async library() {
      const repo = await getRepo();
      const [characters, cards] = await Promise.all([repo.listCharacters(), repo.listCards()]);
      syncCast({ characters, cards, personas: characters.filter((c) => !isNarrator(c.id)).map(asPlayer) });
    },
  };

  /**
   * Puts the open story's side characters into cards and storyCardIds as NPC
   * cards (see core/storyCast), after a change to the library, the cast or
   * the open story. patch is set along with it.
   */
  function syncCast(patch: Partial<State> = {}) {
    const s = { ...get(), ...patch };
    const before = new Set(get().cards.filter((c) => c.cast).map((c) => c.id));
    const stored = s.cards.filter((c) => !c.cast);
    const extra = s.activeStoryId ? castCards(s.cast, s.characters) : [];
    const ids = s.storyCardIds.filter((id) => !before.has(id) && !extra.some((c) => c.id === id));
    set({ ...patch, cards: [...stored, ...extra], storyCardIds: [...ids, ...extra.map((c) => c.id)] });
  }

  /** NPC cards written after the move to Characters (Quick start's, the starter story's) become characters too. */
  async function absorbNpcCards() {
    const repo = await getRepo();
    const moved = await repo.unifyCharacters(false);
    if (!moved.npcs) return;
    await refresh.library();
    const id = get().activeStoryId;
    if (id) syncCast({ cast: await repo.listCast(id) });
  }

  const activeStory = () => get().stories.find((s) => s.id === get().activeStoryId) ?? null;

  /** Remembers which branch of the open story is on show: the one ending at its last message. */
  async function saveLeaf() {
    const id = get().activeStoryId;
    if (!id) return;
    if (get().forkReturnId) set({ forkReturnId: null });
    await (await getRepo()).setSetting(branchKey(id), get().messages.at(-1)?.id ?? "");
  }

  /** Shows the branch of the open story that ends at a message, with the scene it had there. */
  async function showBranch(leafId: string, forkReturnId: string | null = null) {
    const story = activeStory();
    if (!story) return;
    const path = activePath(get().allMessages, leafId);
    set({ messages: path, forkReturnId, lastPrompt: null, stagePaused: false });
    await (await getRepo()).setSetting(branchKey(story.id), path.at(-1)?.id ?? "");
    await followScene(story, path);
  }

  /**
   * Puts the story where the scene was at the end of a branch. The location is
   * stored with the story, not the messages, so each change is noted against the
   * message the branch ended at (see core/branches).
   */
  async function followScene(story: Story, path: Message[]) {
    const repo = await getRepo();
    const along = sceneAlong(path, parseBranchScenes(await repo.getSetting(branchScenesKey(story.id))));
    if (!along) return;
    const locationId = along.locationId && get().cards.some((c) => c.id === along.locationId) ? along.locationId : null;
    if (locationId === story.currentLocationId) return;
    // Straight to the database: this isn't a new move to note.
    await repo.updateStory(story.id, { currentLocationId: locationId });
    const at = path.find((m) => m.id === along.atId)?.createdAt ?? 0;
    await saveSceneLook(story.id, locationId ? { locationId, at, pick: "" } : null);
    await refresh.stories();
  }

  /**
   * Saves a campaign's other main characters and puts them in the story. With
   * no main character of its own yet (a Narrator story), the first of them
   * becomes the story's first. Returns how many were added.
   */
  async function addCampaignMains(storyId: string, mains: PlannedCharacter[], hasFirst: boolean, save?: (p: PlannedCharacter) => Promise<Character>): Promise<number> {
    const repo = await getRepo();
    let first = hasFirst;
    for (const m of mains) {
      const made = save ? await save(m) : await repo.importCharacter({ spec: "v2", character: m, lore: [] });
      if (!first) {
        await repo.updateStory(storyId, { characterId: made.id });
        first = true;
      } else await repo.saveCastEntry(storyId, { characterId: made.id, role: "main", activation: "always", keywords: [], priority: 0 });
    }
    return mains.length;
  }

  /**
   * The Random Event a reply is written with: the one the player queued, or
   * for a new reply a roll, and for a reroll the event its reply already had.
   * Travel and other replies with a cue of their own get none, and neither
   * does tête-à-tête mode.
   * Whatever is picked is saved against the reply before it's written.
   */
  async function eventFor(target: Message, mode: "new" | "swipe", ownCue?: string): Promise<EventForPrompt | null> {
    const story = activeStory();
    if (!story || get().chatMode === "relationship" || (mode === "new" && ownCue)) return null;
    const events = story.plot.events ?? {};
    const attached = new Set(get().storyCardIds);
    const cards = get().cards.filter((c) => c.type === "event" && attached.has(c.id) && c.activation === "always" && c.content.trim());
    let id: string | null = null;
    if (events.queued && cards.some((c) => c.id === events.queued)) id = events.queued;
    else if (mode === "swipe") id = events.fired?.[target.id] ?? null;
    else {
      const branch = get().messages.filter((m) => m.id !== target.id).map((m) => ({ id: m.id, role: m.role }));
      id = rollEvent(cards, { events, branch, locationId: story.currentLocationId });
    }
    // An event taken off the story (or switched off) since its reply doesn't come back on a reroll.
    const event = id && cards.some((c) => c.id === id) ? eventForPrompt(story, id) : null;
    if (event && events.fired?.[target.id] !== id) {
      const all = new Set(get().allMessages.map((m) => m.id));
      all.add(target.id);
      await (await getRepo()).updateStory(story.id, { plot: { ...story.plot, events: withFired(pruneFired(events, all), target.id, id!) } });
      await refresh.stories();
    }
    return event;
  }

  /** A Random Event as the prompt names it, with whoever it involves; someone the story hasn't met yet comes with a few words about them. */
  function eventForPrompt(story: Story, eventId: string): EventForPrompt | null {
    const { cards, characters, storyCardIds, cast } = get();
    const card = cards.find((c) => c.id === eventId && c.type === "event");
    if (!card?.content.trim()) return null;
    const attached = new Set(storyCardIds);
    const known = new Set<string>([story.characterId ?? "", story.personaId ?? "", ...cast.map((x) => x.characterId)]);
    for (const c of cards) {
      if (!attached.has(c.id) || c.type !== "npc") continue;
      known.add(c.id);
      if (c.link) known.add(c.link.id);
    }
    const involved = eventSettings(card).involved.flatMap((id) => {
      const ch = characters.find((x) => x.id === id);
      const name = ch?.name.trim();
      if (!ch || !name) return [];
      const about = known.has(id) ? "" : tropeGist(ch.side?.trim() || ch.description, 140);
      return [{ id, name, ...(about ? { about } : {}) }];
    });
    return { title: card.title.trim() || "Untitled", text: card.content, involved };
  }

  /**
   * Streams a reply into a message: a brand-new reply, a new alternative
   * (swipe), or more text on the end (continue). Returns the finished text,
   * or null if nothing came back.
   */
  async function generate(target: Message, mode: "new" | "swipe" | "continue", hiddenReroll = false, ownCue?: string): Promise<string | null> {
    const profile = get().profiles.find((p) => p.id === get().activeProfileId);
    if (!profile?.model) {
      set({ error: "Connect a model first." });
      return null;
    }
    const repo = await getRepo();
    // Continue picks up the words, not the thoughts block at the end; the old thoughts
    // come back afterwards if the continuation brings none of its own.
    const before = mode === "continue" ? splitReply(rawMessageText(target)) : null;
    const base = before?.text ?? "";
    // While a continuation streams in, the reply keeps its expression on show.
    const face = before?.face ? `${faceTag(before.face)}\n` : "";
    const shown = (raw: string): Message => {
      const text = face && raw ? face + raw : raw;
      return mode === "swipe"
        ? { ...target, swipes: [...target.swipes, text], activeSwipe: target.swipes.length }
        : { ...target, swipes: target.swipes.map((s, i) => (i === target.activeSwipe ? text : s)) };
    };
    set({ messages: get().messages.map((m) => (m.id === target.id ? shown(base) : m)) });
    // Swipe and continue rebuild the prompt as it was before this reply. A reply that
    // follows another reply (Continue on a finished one) is asked to move the scene on.
    const all = get().messages;
    const prev = all[all.findIndex((m) => m.id === target.id) - 1];
    const cue = ownCue ?? (prev?.role === "assistant" ? CONTINUE_ADVANCE_CUE : undefined);
    noteOverride = mode !== "new" && spentNote?.messageId === target.id ? spentNote.note : null;
    // A new reply rolls for a Random Event; a reroll keeps the one its reply had (see core/randomEvents).
    eventOverride = mode === "continue" ? null : await eventFor(target, mode, ownCue);
    let prompt: BuiltPrompt;
    try {
      prompt =
        mode === "continue"
          ? get().previewPrompt(CONTINUE_FINISH_CUE)!
          : withoutMessage(target.id, () => get().previewPrompt(cue)!);
    } finally {
      noteOverride = null;
      eventOverride = undefined;
    }

    set({ streamingId: target.id, lastPrompt: prompt });
    abort = new AbortController();
    let added = "";
    // The server reports when it stops a reply at max tokens; the punctuation
    // guess in continueReply can't see a cut that lands on a full stop.
    const truncated = { value: false };
    let pending = false;
    const join = (extra: string) => (base && extra && !/^\s/.test(extra) && !/\s$/.test(base) ? `${base} ${extra}` : base + extra);
    const flush = () => {
      pending = false;
      if (get().streamingId !== target.id) return;
      set({ messages: get().messages.map((m) => (m.id === target.id ? shown(join(added)) : m)) });
    };
    try {
      // With thoughts on, leave room for the block after a full-length reply.
      const room = { ...profile, maxTokens: replyTokens(profile.maxTokens) + extraReplyTokens() };
      // Hidden reroll: the same prompt is answered once in the background and the answer
      // dropped unseen. It never reaches the bubble, the database or anything that reads
      // replies (thoughts, moods, choices, Forms, shots, scene moves, the chronicle).
      if (hiddenReroll) {
        set({ hiddenPass: true });
        try {
          for await (const piece of streamChat(room, prompt.turns, { fetch: httpFetch, signal: abort.signal })) void piece;
        } finally {
          set({ hiddenPass: false });
        }
      }
      for await (const piece of streamChat(room, prompt.turns, { fetch: httpFetch, signal: abort.signal, truncatedOut: truncated })) {
        added += piece;
        // Repaint at most once per frame while tokens pour in.
        if (!pending) {
          pending = true;
          requestAnimationFrame(flush);
        }
      }
    } catch (err) {
      if (!isAbort(err)) set({ error: describe(err) });
    } finally {
      abort = null;
    }

    try {
      let finalMsg: Message;
      // A reasoning model's working is never kept.
      added = stripReasoning(added);
      if (!added.trim()) {
        if (mode === "new") {
          // Nothing came back: drop the empty bubble rather than saving it.
          await repo.deleteMessage(target.id);
          set({ messages: get().messages.filter((m) => m.id !== target.id), allMessages: get().allMessages.filter((m) => m.id !== target.id), streamingId: null });
          await saveLeaf();
        } else {
          set({ messages: get().messages.map((m) => (m.id === target.id ? target : m)), streamingId: null });
        }
        return null;
      }
      // The mood the player set for the character now is saved with the reply, so the
      // portrait it shows now stays once newer replies arrive.
      const story = activeStory();
      const speaker = story ? storyCharacter(story.characterId, get().characters) : null;
      const mood = story && speaker ? (story.moods[speaker.id] ?? "").trim() : "";
      // The Forms in effect after this reply: the player's pick, or on Auto a switch the model tagged.
      const targets = story ? storyFormTargets(story) : [];
      const earlier = get().messages.slice(0, Math.max(0, get().messages.findIndex((m) => m.id === target.id)));
      const formsBefore = mode === "continue" ? (messageForms(target) ?? formsNow(earlier.map(messageForms), {}, targets)) : formsNow(earlier.map(messageForms), {}, targets);
      // Whoever the player switched with a [bracket] in the message this answers keeps that Form for this reply.
      const asked = earlier.map((m) => m.role).lastIndexOf("user");
      const held = asked >= 0 && targets.length ? Object.keys(bracketSwitches(withNote(rawMessageText(earlier[asked]!), earlier[asked]!.note), targets, formsNow(earlier.slice(0, asked).map(messageForms), {}, targets))) : [];
      // In this mode the staging layer owns the reply's visual state, so a
      // [bracket]/Form tag the model writes in the reply must not switch
      // anything behind its back: an empty raw text keeps the player's picks,
      // the held Form and the current state, and nothing else.
      const forms: FormMap = targets.length && story ? formsAfterReply(get().chatMode === "relationship" ? "" : added, formsBefore, story.forms, targets, held) : {};
      if (mode === "swipe") finalMsg = await repo.addSwipe(target, added.trim(), mood, forms);
      else if (mode === "continue") {
        finalMsg = await repo.setMessageText(target, continuedReply(rawMessageText(target), join(added)), mood || messageMood(target), forms);
      } else finalMsg = await repo.setMessageText(target, added, mood, forms);
      set({ messages: get().messages.map((m) => (m.id === target.id ? finalMsg : m)), streamingId: null, lastReplyCut: truncated.value ? { messageId: finalMsg.id, swipe: finalMsg.activeSwipe } : null });
      // The staging layer judges this reply's visual state next (tête-à-tête
      // mode only; the function guards). Theater holds the promise in
      // stagingPending and awaits it before the next written turn.
      if (get().chatMode === "relationship") stagingPending = runStaging(finalMsg);
      // A story without its plan card gets one drafted after a committed
      // reply: the scene's plan is its start, a failed pass simply leaves the
      // card absent, and the next reply would try again.
      if (get().chatMode === "relationship") {
        const attached = new Set(get().storyCardIds);
        const hasPlan = get().cards.some((c) => attached.has(c.id) && c.title === SCENE_PLAN_TITLE);
        if (!hasPlan) startScenePlan(finalMsg.storyId, "opening");
      }
      return messageText(finalMsg);
    } catch (err) {
      // Saving the reply failed after the stream finished: clear the stream
      // claim (it would stick forever and leave the composer disabled) and
      // roll the bubble back, so the view matches what the database holds.
      if (!isAbort(err)) set({ error: describe(err) });
      if (mode === "new") {
        try {
          await repo.deleteMessage(target.id);
        } catch {
          // The database is misbehaving; the banner above is what the player sees.
        }
        set({ messages: get().messages.filter((m) => m.id !== target.id), allMessages: get().allMessages.filter((m) => m.id !== target.id), streamingId: null });
        // The branch pointer still names the deleted bubble; point it at the message before.
        if (get().activeStoryId === target.storyId) {
          try {
            await saveLeaf();
          } catch {
            // As above.
          }
        }
      } else {
        set({ messages: get().messages.map((m) => (m.id === target.id ? target : m)), streamingId: null, lastReplyCut: null });
      }
      return null;
    }
  }

  /**
   * Saves the player's turn the way a send does — the mood and Form it was
   * written in, [bracket] Form switches, the Author's note's cues — shows it
   * while its story is the one on show, and names an untitled story after it.
   * Shared by send() and Theater's player turn, so an auto-written turn is
   * saved exactly like a typed one. Returns null if the story switched away
   * (the message stays saved in its own story).
   */
  async function commitPlayerTurn(story: Story, text: string, images?: string[]): Promise<Message | null> {
    const repo = await getRepo();
    const last = get().messages.at(-1) ?? null;
    // Your persona's mood is saved with your message, so its portrait stays as it was.
    const personaMood = story.personaId ? (story.moods[story.personaId] ?? "").trim() : "";
    // So is the Form your character is in, so its portrait keeps that look too,
    // and any Form you switched by writing its name in [brackets].
    const formTargets = storyFormTargets(story);
    const player = formTargets.find((t) => t.player);
    const formsBefore = formsNow(get().messages.map(messageForms), story.forms, formTargets);
    // *Moods* and [Forms] in the Author's note count as if typed in the message, which wins where they differ.
    const cues = noteCues(story.authorNote);
    const switched = bracketSwitches(withNote(text, cues), formTargets, formsBefore);
    const stamp: FormMap = { ...(player && formsBefore[player.id] ? { [player.id]: formsBefore[player.id]! } : {}), ...switched };
    const pictures = images?.length ? images : undefined;
    const userMsg = await repo.addMessage(story.id, "user", text, last?.id ?? null, personaMood, Object.keys(stamp).length ? stamp : undefined, cues, pictures);
    await followBrackets(story, switched);
    if (get().activeStoryId !== story.id) return null;
    set({ messages: [...get().messages, userMsg], error: null });

    // Name an untitled story after the player's first line.
    if (story.title === "New story" && !get().messages.some((m) => m.role === "user" && m.id !== userMsg.id)) {
      const title = text.trim() ? titleFrom(text) : "A picture";
      await repo.updateStory(story.id, { title });
      // Its campaign ID, still the placeholder's, follows the new title.
      if (/^new-story(-\d+)?$/.test(story.campaignId)) {
        await repo.setCampaignId(story.id, uniqueCampaignId(campaignIdFrom(title), takenCampaignIds().filter((x) => x !== story.campaignId)));
      }
    }
    return userMsg;
  }

  /**
   * The scene-plan pass: drafts the rough arc at scene boundaries — a story's
   * first committed reply ("opening") or a move to a new place ("move") — and
   * lands it as the always-sent plan card the later turns and the staging
   * check read. Background by design: it never blocks the scene, it fails
   * silently into "no plan" (the next reply retries, which is the retry), and
   * it keeps its own abort so Stop reaches it.
   */
  async function scenePlanPass(storyId: string, reason: "opening" | "move"): Promise<void> {
    try {
      if (get().chatMode !== "relationship") return;
      const story = activeStory();
      if (!story || story.id !== storyId) return;
      const profile = get().profiles.find((p) => p.id === get().activeProfileId);
      if (!profile?.model) return;
      const character = storyCharacter(story.characterId, get().characters);
      // A narrator scene has no lover's arc to plan.
      if (!character || isNarrator(character.id)) return;
      const here = get().cards.find((c) => c.id === story.currentLocationId && c.type === "location");
      const recent = get()
        .messages.slice(-12)
        .map((m) => `${m.role === "user" ? "Player" : character.name}: ${messageText(m)}`)
        .join("\n");
      const turns = scenePlanTurns({
        charName: character.name,
        locationTitle: here?.title,
        heatLine: heatDirective(get().relationshipHeat),
        reason,
        recent,
      });
      const room = { ...profile, maxTokens: Math.min(profile.maxTokens, 300) };
      planAbort = new AbortController();
      let out = "";
      try {
        for await (const piece of streamChat(room, turns, { fetch: httpFetch, signal: planAbort.signal })) out += piece;
      } finally {
        planAbort = null;
      }
      const plan = tidyScenePlan(out);
      if (!plan) return;
      // The story may have moved on while the pass ran: land nothing on a
      // story that is no longer the one on show.
      const now = activeStory();
      if (!now || now.id !== storyId) return;
      const attached = new Set(get().storyCardIds);
      const existing = get().cards.find((c) => attached.has(c.id) && c.title === SCENE_PLAN_TITLE);
      const card: NarrativeCard = existing
        ? { ...existing, content: plan }
        : { id: newId(), type: "custom", title: SCENE_PLAN_TITLE, content: plan, activation: CARD_TYPE_INFO.custom.defaultActivation, keywords: [], priority: 0 };
      // The store's own save path, so the cards state carries it; a replan
      // replaces the draft — a boundary is exactly when the arc is redrawn.
      await get().saveCard(card);
      if (!existing) await get().setStoryCard(card.id, true);
    } catch {
      // No plan is a fine outcome: the scene proceeds on its directives alone.
    }
  }

  /** Starts a plan pass unless one is already in flight; a boundary during a pass is skipped, not doubled. */
  function startScenePlan(storyId: string, reason: "opening" | "move") {
    if (planPending) return;
    planPending = scenePlanPass(storyId, reason).finally(() => {
      planPending = null;
    });
  }

  /** The pace the newest committed reply's beats named, for the mode's next prompt. */
  function latestBeatPace(messages: Message[]): string | undefined {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]!;
      if (m.role === "assistant") return splitReply(rawMessageText(m)).beats?.pace;
    }
    return undefined;
  }

  /**
   * The staging check for one committed reply: the small, focused call that
   * decides the character's visual state for the turn that was just written
   * (see core/staging). It runs only in tête-à-tête mode and only for a
   * character with sprites or Forms to stage; a failed, stalled or malformed
   * check keeps what stands. Theater awaits the returned promise (held in
   * stagingPending) before its next written turn, so a Form switch lands in
   * the prompt that follows it; every other path lets it finish on its own.
   */
  async function runStaging(reply: Message): Promise<void> {
    try {
      if (get().chatMode !== "relationship") return;
      const story = activeStory();
      const profile = get().profiles.find((p) => p.id === get().activeProfileId);
      if (!story || !profile?.model) return;
      const character = storyCharacter(story.characterId, get().characters);
      const inv = stagingInventory(character);
      if (!character || isNarrator(character.id) || !inv.any) return;
      // The evidence is what the stage shows for the reply, with the beats it
      // carried: a pace beat is one of the check's criteria already. Scene
      // plans join the criteria when the mode's plans land.
      const parsed = splitReply(rawMessageText(reply));
      const firedForms = story.forms[character.id] ?? "";
      // The scene's plan, when the story has one: the check's pacing criterion.
      const attached = new Set(get().storyCardIds);
      const plan = get().cards.find((c) => attached.has(c.id) && c.title === SCENE_PLAN_TITLE)?.content;
      const turns = stagingTurns({
        charName: character.name,
        inv,
        currentForm: firedForms && firedForms !== DEFAULT_FORM ? formDisplayName(character, firedForms) : "",
        heatLine: heatDirective(get().relationshipHeat),
        pace: parsed.beats?.pace,
        plan,
        excerpt: parsed.text,
      });
      const room = { ...profile, maxTokens: Math.min(profile.maxTokens, STAGING_MAX_TOKENS) };
      stagingAbort = new AbortController();
      let out = "";
      try {
        for await (const piece of streamChat(room, turns, { fetch: httpFetch, signal: stagingAbort.signal })) out += piece;
      } finally {
        stagingAbort = null;
      }
      // The story may have moved on while the check ran: apply against what
      // is on show now, so a late verdict can't switch on the strength of a
      // Form map the run has already left behind.
      const now = activeStory();
      if (!now || now.id !== story.id) return;
      const verdict = parseStagingVerdict(stripReasoning(out), inv);
      // Forms first — the real switch, so the next prompt sees it — then the
      // expression, stamped on the reply it was judged from like any mood.
      const formId = stagingFormId(character, verdict);
      if (formId && formId !== (now.forms[character.id] ?? "")) {
        await get().updateStory({ forms: { ...now.forms, [character.id]: formId } });
        await refresh.stories();
      }
      if (verdict.sprite) {
        const repo = await getRepo();
        const live = get().messages.find((m) => m.id === reply.id);
        if (live) {
          const stamped = await repo.setMessageText(live, messageText(live), verdict.sprite, messageForms(live));
          if (get().activeStoryId === story.id) set({ messages: get().messages.map((m) => (m.id === stamped.id ? stamped : m)) });
        }
      }
    } catch {
      // A check that fails keeps what stands: the neutral fallback is the
      // parse default, and a staging failure is never a story failure.
    }
  }

  /**
   * Theater's auto-play: alternate the written turn (the usual reply
   * pipeline) with the player's turn (the Impersonate pass, committed to the
   * branch instead of landed in the box), until the player pauses, stops, or
   * an error ends the run. Every turn is its own call on the usual trimmed
   * context, so a long run never becomes one giant prompt. The run picks up
   * whoever is next: when the branch ends on a reply (the opening, a reply
   * to a typed line, or a pause after the story's turn) the player's turn
   * comes first, and every turn follows the branch's newest message, so
   * starting or resuming never forks the story. The generation counter
   * retires a paused run so its stale iterations exit at their next check;
   * an exit the player didn't ask for still disengages, so the composer
   * never stays locked with nothing writing.
   */
  async function theaterLoop(run: number) {
    const startStory = get().activeStoryId;
    const alive = () => get().theater && theaterRun === run && get().activeStoryId === startStory;
    const dropReply = async (id: string, storyId: string) => {
      const repo = await getRepo();
      await repo.deleteMessage(id);
      set({ messages: get().messages.filter((m) => m.id !== id), allMessages: get().allMessages.filter((m) => m.id !== id) });
      // As generate()'s rollback: re-point the branch only while this story is
      // the one on show, and never let a failed pointer save take the run down.
      if (get().activeStoryId === storyId) {
        try {
          await saveLeaf();
        } catch {
          // The database is misbehaving; the deleted bubble is what matters.
        }
      }
    };
    let turnsWritten = 0;
    try {
      while (alive()) {
        const story = activeStory();
        if (!story) break;
        if (theaterPlayerNext(get().messages)) {
          if (!(await theaterUserTurn(run, story.id))) break;
          continue;
        }
        // The set-and-forget brake: a configured count of written turns ends
        // the run cleanly, the way an error or a pause does — checked before
        // the story's turn, so the player's answer to the last one still lands.
        const auto = parseAutoStop(get().theaterAutoStop);
        if (auto > 0 && turnsWritten >= auto) break;
        // The previous turn's staging check lands before the next written
        // turn is asked for, so the new prompt sees the Form it switched to.
        if (stagingPending) {
          const pending = stagingPending;
          stagingPending = null;
          await pending;
          if (!alive()) break;
        }
        const repo = await getRepo();
        // The written turn follows the branch's newest message; an empty story opens with none.
        const last = get().messages.at(-1) ?? null;
        const reply = await repo.addMessage(story.id, "assistant", "", last?.id ?? null);
        if (!alive()) {
          await dropReply(reply.id, story.id);
          break;
        }
        set({ messages: [...get().messages, reply], error: null });
        await saveLeaf();
        if (!alive()) {
          await dropReply(reply.id, story.id);
          break;
        }
        // As send(): the Author's note in force is spent by a reply when the
        // player chose "Remove note after next message", and the hidden
        // reroll setting applies to Theater's turns too.
        const note = activeStory()?.authorNote ?? "";
        const written = await generate(reply, "new", get().hiddenReroll);
        if (written) {
          await spendNote(reply.id, note);
          turnsWritten++;
          // The advisory brake: after a stretch of turns, ask — never decide.
          if (turnsWritten === THEATER_NUDGE_AFTER && !get().theaterNudge) set({ theaterNudge: true });
          await refresh.stories();
          const playerTurn = last?.role === "user" ? messageText(last) : "";
          await afterReply(playerTurn, written, []);
        }
        if (!alive() || !written) break;
      }
    } catch (err) {
      // A run is fire-and-forget: an error ends it and says so, never as an unhandled rejection.
      if (!isAbort(err)) set({ error: describe(err) });
    } finally {
      // Only this run's exit clears the theater state: a newer run (or the
      // player's pause, which retires the generation) already did its own.
      // The disengaging set stays atomic so the stage can't pick a half-cleared
      // takeover draft up against the wrong story.
      if (theaterRun === run) {
        if (get().theater) set({ theater: false, theaterUserDraft: "" });
        else set({ theaterUserDraft: "" });
      }
      // The run-end checkpoint: fold what scrolled out into the recap so the
      // next run — or a manual continue — starts from clean context.
      if (turnsWritten > 0) await get().refreshRecap();
    }
  }

  /**
   * The player's turn in Theater: the Impersonate pass under the mode's guide,
   * typed into the player's box as it arrives (the illusion is the box being
   * written), then committed through the same path as a typed send — mood,
   * Form, [bracket] switches, the Author's note's cues, the story's title —
   * so the next turn answers it. A turn that outlives its run — paused,
   * stopped or switched away mid-write — is dropped rather than
   * half-committed; unlike a written turn, which Stop keeps as far as it got
   * (the app's standing Stop semantics).
   */
  async function theaterUserTurn(run: number, storyId: string): Promise<boolean> {
    set({ theaterUserDraft: "" });
    const text = await get().impersonate(THEATER_USER_GUIDE, (t) => {
      if (theaterRun === run) set({ theaterUserDraft: t });
    });
    if (theaterRun !== run || get().activeStoryId !== storyId) {
      // A takeover mid-typewriter keeps whatever had been typed as an editable
      // draft (the spec: you interrupted a sentence, you get to finish or
      // delete it); a run that ended with nothing typed clears the box.
      if (!get().theaterUserDraft.trim()) set({ theaterUserDraft: "" });
      return false;
    }
    set({ theaterUserDraft: "" });
    if (!text) return false;
    const story = activeStory();
    if (!story || story.id !== storyId) return false;
    const userMsg = await commitPlayerTurn(story, text);
    if (!userMsg) return false;
    await saveLeaf();
    return true;
  }

  /**
   * Whether the server said it cut this reply at max tokens. The record names
   * one message and version, so deleting it, swiping to another version,
   * switching branch or editing it leaves Continue to the punctuation guess.
   */
  function serverCut(m: Message): boolean {
    const cut = get().lastReplyCut;
    return !!cut && cut.messageId === m.id && cut.swipe === m.activeSwipe;
  }

  /** Everyone in the story with Forms (see core/forms). */
  function storyFormTargets(story: Story): FormTarget[] {
    const { characters, cards, storyCardIds } = get();
    const attached = new Set(storyCardIds);
    const player = story.personaId ? (characters.find((c) => c.id === story.personaId) ?? null) : null;
    return formTargetsFor(storyCharacter(story.characterId, characters), cards.filter((c) => attached.has(c.id)), characters, isNarrator, player);
  }

  /**
   * A [bracketed] Form switch wins over a pick in the Form switcher: the pick is
   * cleared, so the Form saved with the message is the one in effect (and for
   * someone the model plays, it's on Auto again from there).
   */
  async function followBrackets(story: Story, switched: FormMap) {
    const ids = Object.keys(switched).filter((id) => id in story.forms);
    if (!ids.length) return;
    const forms = { ...story.forms };
    for (const id of ids) delete forms[id];
    await get().updateStory({ forms });
  }

  /** The player's character as the prompt sends them: in the Form they're in now (see core/storyCast). */
  function playerNow(story: Story, targets: FormTarget[], forms: FormMap): Persona | null {
    const persona = get().personas.find((p) => p.id === story.personaId) ?? null;
    const t = persona ? targets.find((x) => x.player && x.id === persona.id) : undefined;
    return t ? playerInForm(t.character, forms[t.id]) : persona;
  }

  /** Runs fn as if the given message (and anything after it) weren't in the chat yet. */
  function withoutMessage<T>(id: string, fn: () => T): T {
    const all = get().messages;
    const idx = all.findIndex((m) => m.id === id);
    set({ messages: idx < 0 ? all : all.slice(0, idx) });
    try {
      return fn();
    } finally {
      set({ messages: all });
    }
  }

  /** Background work after each reply: chronicle entries, scene moves, and <<term>> cards. */
  /**
   * With "Remove note after next message" on, the Author's note a reply was just written
   * with is cleared. A note changed while the reply was written is a new one and stays.
   */
  async function spendNote(messageId: string, note: string) {
    const story = activeStory();
    if (!get().noteOnce || !note.trim() || !story || story.authorNote !== note) return;
    spentNote = { messageId, note };
    await get().updateStory({ authorNote: "" });
  }

  async function afterReply(playerText: string, reply: string | null, terms: string[]) {
    const storyId = get().activeStoryId;
    try {
      // RPG choices first: the player is waiting on them to carry on.
      if (reply && get().chatMode === "rpg") await fillMissingChoices(playerText);
      if (reply && get().thoughtsOn) await fillMissingThought(playerText);
      if (reply) {
        const replies = get().messages.filter((m) => m.role === "assistant").length;
        const every = get().chronicleEvery;
        if (every > 0 && replies % every === 0) await updateChronicle();
      }
      for (const term of terms) await writeTermCard(term);
    } catch (err) {
      // Background helpers never interrupt the story; say what failed and move on.
      if (get().activeStoryId === storyId) set({ error: `Background update failed: ${describe(err)}` });
    } finally {
      set({ busy: null });
    }
  }

  /**
   * Small models sometimes leave the thoughts block off, and a long reply can
   * run out of room partway through it. Ask once more, briefly, for just the
   * thoughts on the reply, and tuck them onto it in place of any cut-off ones.
   */
  async function fillMissingThought(playerText: string, backToAuto = false) {
    const story = activeStory();
    const target = get().messages.at(-1);
    if (!story || !target || target.role !== "assistant") return;
    const raw = rawMessageText(target);
    const existing = splitReply(raw).thought;
    const { characters, personas } = get();
    const playerName = personas.find((p) => p.id === story.personaId)?.name ?? "The player";
    const character = storyCharacter(story.characterId, characters);
    const narrator = isNarrator(character?.id);
    const focus = effectiveFocus(story.thoughtsFocus, character?.name ?? "", narrator);
    // Whose thoughts belong here: the player's pick. On Auto anyone's will do, except right after
    // switching back to Auto, when the story's own character's are wanted again.
    const wanted = focus || (backToAuto && !narrator ? (character?.name ?? "") : "");
    // A thought with no name is the story's own character's.
    const thinker = existing && (existing.who || (narrator ? "" : (character?.name ?? "")));
    const rightPerson = !wanted || namesMatch(thinker || "", wanted);
    // The model wrote the player's own thoughts, or someone other than the one the player picked: ask again.
    if (existing && !existing.cut && !isPlayersThought(existing, playerName) && rightPerson) return;
    set({ busy: `Reading ${focus || (isNarrator(character?.id) ? "the scene" : (character?.name ?? "the character"))}'s thoughts…` });
    const answer = parseThoughtsAnswer(
      await backgroundCall(
        thoughtsTurns({
          characterName: character?.name ?? "The character",
          playerName,
          narrator: isNarrator(character?.id),
          playerMessage: playerText,
          reply: splitReply(raw).text,
          moods: DEFAULT_MOODS,
          focus,
        }),
        300,
        0.7,
      ),
    );
    // The block was asked for with the picked name, but small models drop the line.
    const thought = answer && focus && !answer.who ? { ...answer, who: focus } : answer;
    // The player may have moved on (another story, a reroll, an edit) while this ran.
    const now = get().messages.find((m) => m.id === target.id);
    if (!thought || get().activeStoryId !== story.id || !now || rawMessageText(now) !== raw) return;
    const updated = await (await getRepo()).setMessageText(now, withThought(raw, thought));
    set({ messages: get().messages.map((m) => (m.id === now.id ? updated : m)) });
  }

  /**
   * RPG mode: a reply that came back without options (small models forget the
   * block, and a long reply can run out of room) gets them from a short second
   * call, tucked onto its end.
   */
  async function fillMissingChoices(playerText: string) {
    const story = activeStory();
    const target = get().messages.at(-1);
    if (!story || !target || target.role !== "assistant") return;
    const raw = rawMessageText(target);
    if (splitReply(raw).choices?.length) return;
    const { characters, personas } = get();
    const character = storyCharacter(story.characterId, characters);
    set({ busy: "Thinking of choices…" });
    const choices = parseChoicesAnswer(
      await backgroundCall(
        choicesTurns({
          characterName: isNarrator(character?.id) ? "Narrator" : (character?.name ?? "The character"),
          playerName: personas.find((p) => p.id === story.personaId)?.name ?? "The player",
          playerMessage: playerText,
          reply: splitReply(raw).text,
        }),
        160,
        0.8,
      ),
    );
    // The player may have moved on (another story, a reroll, an edit) while this ran.
    const now = get().messages.find((m) => m.id === target.id);
    if (!choices.length || get().activeStoryId !== story.id || !now || rawMessageText(now) !== raw) return;
    const updated = await (await getRepo()).setMessageText(now, withChoices(raw, choices));
    set({ messages: get().messages.map((m) => (m.id === now.id ? updated : m)) });
  }

  /** Room asked for beyond the reply itself: the thoughts block, and RPG mode's choices. */
  function extraReplyTokens(): number {
    return (get().thoughtsOn ? THOUGHTS_EXTRA_TOKENS : 0) + (get().chatMode === "rpg" ? CHOICES_EXTRA_TOKENS : 0);
  }

  async function backgroundCall(turns: ChatTurnList, maxTokens: number, temperature: number, json = false): Promise<string> {
    const profile = get().profiles.find((p) => p.id === get().activeProfileId);
    if (!profile?.model) return "";
    // Stop reaches background passes too. A stopped pass answers with nothing,
    // never with what it got so far: callers save what they're given (a recap
    // that retires the entries it covers, chronicle entries salvaged from cut
    // JSON that mark the whole batch read, a card definition), and an empty
    // answer is what each of them already skips and retries later. Concurrent
    // passes are rare; Stop reaches the most recent one.
    const ctl = new AbortController();
    backgroundAbort = ctl;
    let out = "";
    try {
      // Background passes (chronicle, mood, recap) skip the story samplers:
      // DRY, XTC and stop words can break their short structured answers.
      for await (const piece of streamChat({ ...profile, maxTokens, temperature, samplers: undefined }, turns, { fetch: httpFetch, json, signal: ctl.signal })) out += piece;
    } catch (err) {
      if (isAbort(err)) return "";
      // A server can stop a run-on answer partway (Ollama: "token repeat limit
      // reached"); what came before the stop is often still usable.
      if (!out.trim()) throw err;
    } finally {
      if (backgroundAbort === ctl) backgroundAbort = null;
    }
    // An adapter may end quietly on abort instead of throwing.
    return ctl.signal.aborted ? "" : out;
  }

  /**
   * Reads every reply on the branch the chronicle hasn't read yet (the newest
   * few, in one call): replies skipped by an every-N setting, a failed pass, a
   * cut-off reply that was finished, or an edited one. The pass sees the
   * newest entries so it doesn't repeat them, and can mark one out of date.
   */
  async function updateChronicle() {
    const story = activeStory();
    if (!story) return;
    const msgs = get().messages;
    const reads = new Set(get().chronicleReads);
    // The opening message sets the scene; nothing has happened yet.
    const unread = msgs
      .map((m, i) => ({ m, i }))
      .filter(({ m, i }) => i > 0 && m.role === "assistant" && m.id !== get().streamingId && messageText(m).trim() && !reads.has(readKey(m.id, m.activeSwipe)));
    if (!unread.length) return;
    // The newest unread replies, within a size a small model can take in at once.
    const batch: typeof unread = [];
    let size = 0;
    for (const x of unread.slice(-CATCH_UP_LIMIT).reverse()) {
      const prev = msgs[x.i - 1];
      const len = messageText(x.m).length + (prev?.role === "user" ? messageText(prev).length : 0);
      if (batch.length && size + len > 9000) break;
      size += len;
      batch.unshift(x);
    }
    set({ busy: "Updating the chronicle…" });
    const { cards, storyCardIds, characters, personas } = get();
    const attached = cards.filter((c) => storyCardIds.includes(c.id));
    const known = [...attached, ...cards.filter((c) => c.type === "location" && !storyCardIds.includes(c.id))];
    const outdated = outdatedIds(get().chronicle);
    const recent = get()
      .chronicle.filter((e) => !outdated.has(e.id))
      .slice(-12);
    const refs = new Map(recent.map((e, i) => [`E${i + 1}`, e.id]));
    const activeArcs = attached.filter((c) => c.type === "arc" && c.activation === "always" && c.title.trim());
    const trackedTropes = attached.filter((c) => c.type === "trope" && c.activation === "always" && c.track && c.title.trim());
    const ctx = {
      playerName: personas.find((p) => p.id === story.personaId)?.name ?? "The player",
      characterName: storyCharacter(story.characterId, characters)?.name ?? "The character",
      currentLocation: cards.find((c) => c.id === story.currentLocationId)?.title ?? null,
      cards: known.map((c) => ({ id: c.id, title: c.title, type: c.type, keywords: c.keywords })),
      exchanges: batch.map(({ m, i }) => {
        const prev = msgs[i - 1];
        return { player: prev?.role === "user" ? messageText(prev) : "", reply: messageText(m) };
      }),
      known: recent.map((e, i) => ({ ref: `E${i + 1}`, summary: e.summary })),
      // Arcs that are moving on, so the pass can say when the next beat happened (the player decides), and tracked tropes' progress.
      arcs: activeArcs.flatMap((a) => {
        const p = arcPosition(a, story.plot);
        return p.current && p.next && !p.hold ? [{ title: a.title.trim(), now: p.current.text.trim(), next: p.next.text.trim() }] : [];
      }),
      tropes: trackedTropes.map((t) => ({ title: t.title.trim(), about: tropeGist(t.content, 160), progress: story.plot.tropes?.[t.id]?.progress ?? "" })),
      // The "Right now" sheet as it stands, so the pass writes the next one (see core/sceneSheet).
      sheet: { lines: get().sheet?.lines ?? {}, pins: get().sheetPins },
      present: presentNames(stripFace(rawMessageText(batch.at(-1)!.m)).face) ?? undefined,
    };
    // A failed pass is skipped and noted, never retried in a loop: its replies stay
    // unread, and the next pass picks them up.
    let parsed: ReturnType<typeof parseExtraction> = null;
    let sheetAnswer: SheetLines | null = null;
    let problem = "";
    try {
      const plotRoom = (ctx.arcs.length ? 40 : 0) + 60 * ctx.tropes.length;
      const sheetRoom = 120;
      const answer = await backgroundCall(extractionTurns(ctx), 500 + 150 * (batch.length - 1) + plotRoom + sheetRoom, 0.2, true);
      parsed = parseExtraction(answer, ctx);
      // The sheet is read on its own, so it's kept even when the rest of the answer is broken.
      sheetAnswer = parseSheet(answer);
      if (!parsed) problem = "the model's answer wasn't in the expected format";
    } catch (err) {
      problem = describe(err);
    }
    if (get().activeStoryId !== story.id) return;
    set({ chronicleNote: parsed ? null : `Skipped ${batch.length > 1 ? `${batch.length} replies` : "the last reply"}: ${problem}.` });
    if (sheetAnswer) await saveSheetFromPass(story.id, batch.at(-1)!, sheetAnswer, ctx.sheet.lines);
    if (!parsed) return;

    const repo = await getRepo();
    for (const e of parsed.entries) {
      const { at, updates, ...rest } = e;
      const from = batch[at] ?? batch.at(-1)!;
      const replaces = updates ? refs.get(updates) : undefined;
      const entry: ChronicleEntry = {
        ...rest,
        id: newId(),
        storyId: story.id,
        turn: from.i + 1,
        pinned: false,
        messageId: from.m.id,
        swipe: from.m.activeSwipe,
        ...(replaces ? { replaces } : {}),
      };
      await repo.saveChronicleEntry(entry);
      set({ allChronicle: [...get().allChronicle, entry].sort((a, b) => a.turn - b.turn) });
    }
    for (const { m } of batch) await repo.setChronicleRead(story.id, m.id, m.activeSwipe, true);
    set({ chronicleReads: [...new Set([...get().chronicleReads, ...batch.map(({ m }) => readKey(m.id, m.activeSwipe))])] });
    await notePlot(story.id, parsed, activeArcs, trackedTropes);
    // Where the scene is now only follows from the newest reply.
    if (parsed.scene && batch.at(-1)!.m.id === get().messages.at(-1)?.id) await moveScene(parsed.scene);
    await updateRecap();
  }

  /**
   * Saves the sheet the pass wrote, tied to the newest reply version it read.
   * Lines it left blank keep what they said; pinned lines aren't stored here
   * (they're the story's own and always win).
   */
  async function saveSheetFromPass(storyId: string, newest: { m: Message; i: number }, answer: SheetLines, previous: SheetLines) {
    const { lines, changed } = nextSheet(previous, answer);
    // Pinned lines don't count as changed: the player's version is what shows.
    const pins = get().sheetPins;
    const next: SceneSheet = {
      id: newId(),
      storyId,
      turn: newest.i + 1,
      messageId: newest.m.id,
      swipe: newest.m.activeSwipe,
      lines,
      changed: changed.filter((f) => !pins[f]),
    };
    await (await getRepo()).saveSheet(next);
    if (get().activeStoryId === storyId) set({ allSheets: [...get().allSheets, next] });
  }

  /**
   * After a move, the sheet's Here names the new place (unless it already does,
   * or the player pinned it). Saved as a new sheet for the message on show.
   */
  async function sheetFollowsMove(storyId: string, place: string) {
    if (get().activeStoryId !== storyId || get().sheetPins.here) return;
    const sheet = get().sheet;
    const lines = sheetAfterMove(sheet?.lines ?? {}, place);
    if (!lines) return;
    const last = get().messages.at(-1);
    const next: SceneSheet = {
      id: newId(),
      storyId,
      turn: get().messages.length,
      ...(last ? { messageId: last.id, swipe: last.activeSwipe } : {}),
      lines,
      changed: ["here"],
    };
    await (await getRepo()).saveSheet(next);
    set({ allSheets: [...get().allSheets, next] });
  }

  /**
   * What the chronicle pass said about the plot: a tracked trope's new progress
   * is saved; an arc's next beat having happened is only offered to the
   * player, who decides with "Beat reached".
   */
  async function notePlot(storyId: string, parsed: NonNullable<ReturnType<typeof parseExtraction>>, arcs: NarrativeCard[], tropes: NarrativeCard[]) {
    const story = get().stories.find((x) => x.id === storyId);
    if (!story || (!parsed.beatsReached?.length && !parsed.tropes?.length)) return;
    let plot: PlotState = story.plot;
    for (const t of parsed.tropes ?? []) {
      const card = tropes.find((c) => c.title.trim() === t.title);
      const progress = cleanProgress(t.progress);
      if (card && progress) plot = withTrope(plot, card.id, { progress });
    }
    const arc = arcs.find((c) => parsed.beatsReached?.includes(c.title.trim()));
    const next = arc ? arcPosition(arc, plot).next : null;
    if (arc && next) plot = { ...plot, suggest: { arc: arc.id, beat: next.id } };
    await (await getRepo()).updateStory(storyId, { plot });
    await refresh.stories();
  }

  /**
   * Folds entries that have scrolled out of the model's view into the running
   * recap, once enough have piled up (or now, when the player asks).
   */
  async function updateRecap(force = false) {
    const story = activeStory();
    if (!story) return;
    const prompt = get().previewPrompt();
    if (!prompt) return;
    const firstVisibleTurn = prompt.historyIncluded ? prompt.firstIncludedIndex + 1 : Number.POSITIVE_INFINITY;
    const recap = get().recap;
    const fresh = entriesForRecap(get().chronicle, recap, firstVisibleTurn, force)?.slice(0, 40);
    if (!fresh) {
      if (force) set({ chronicleNote: "Nothing new has scrolled out of the model's view since the recap was written." });
      return;
    }
    set({ busy: "Updating the story recap…" });
    const { characters, personas } = get();
    const names = {
      playerName: personas.find((p) => p.id === story.personaId)?.name ?? "The player",
      characterName: storyCharacter(story.characterId, characters)?.name ?? "The character",
    };
    let text = "";
    try {
      text = cleanRecap(await backgroundCall(recapTurns(recap?.text ?? "", fresh, names), 700, 0.3));
    } catch (err) {
      if (get().activeStoryId === story.id) set({ chronicleNote: `Couldn't update the recap: ${describe(err)}.` });
      return;
    }
    if (get().activeStoryId !== story.id) return;
    if (!text) {
      set({ chronicleNote: "Couldn't update the recap: the model's answer was empty." });
      return;
    }
    if (!recapLooksSane(recap?.text ?? null, fresh, text)) {
      // The answer didn't read like a recap of these turns (a model's "Sure! Here
      // is a summary…" or a fragment). Keep the old recap; the entries stay
      // unread so a later pass summarizes them again.
      set({ chronicleNote: "Couldn't update the recap: the model's answer didn't match the story so far." });
      return;
    }
    const last = fresh.at(-1)!;
    const next: Recap = {
      id: newId(),
      storyId: story.id,
      uptoTurn: last.turn,
      text,
      ...(last.messageId ? { messageId: last.messageId } : {}),
      ...(last.swipe !== undefined ? { swipe: last.swipe } : {}),
    };
    await (await getRepo()).saveRecap(next);
    set({ allRecaps: [...get().allRecaps, next], chronicleNote: null });
  }

  /** Runs a chronicle pass outside the usual after-reply work (an edit, a finished reply). */
  async function chronicleNow() {
    if (get().chronicleEvery <= 0) return;
    const storyId = get().activeStoryId;
    try {
      await updateChronicle();
    } catch (err) {
      if (get().activeStoryId === storyId) set({ error: `Background update failed: ${describe(err)}` });
    } finally {
      set({ busy: null });
    }
  }

  /**
   * A reply version's entries no longer describe it (it was edited or added to):
   * mark it unread so the next pass reads it again. `drop` also removes its
   * entries the player hasn't pinned, for when what it says has changed.
   */
  async function rereadReply(m: Message, drop: boolean) {
    const repo = await getRepo();
    if (drop) {
      const stale = get().allChronicle.filter((e) => e.messageId === m.id && !e.pinned && (e.swipe === undefined || e.swipe === m.activeSwipe));
      for (const e of stale) await repo.deleteChronicleEntry(e.id);
      set({ allChronicle: get().allChronicle.filter((e) => !stale.includes(e)) });
    }
    await repo.setChronicleRead(m.storyId, m.id, m.activeSwipe, false);
    const key = readKey(m.id, m.activeSwipe);
    set({ chronicleReads: get().chronicleReads.filter((k) => k !== key) });
  }

  /** When the player's latest message was written, or now when there is none. */
  function lastPlayerMessageAt(): number {
    const last = [...get().messages].reverse().find((m) => m.role === "user");
    return last?.createdAt ?? Date.now();
  }

  /** Notes when the open story's scene arrived at a location, so only mentions from then on pick its picture. */
  async function arriveAt(locationId: string | null, at: number) {
    const story = activeStory();
    if (!story) return;
    await saveSceneLook(story.id, locationId ? { locationId, at, pick: "" } : null);
  }

  async function saveSceneLook(storyId: string, look: SceneLook | null) {
    if (get().activeStoryId === storyId) set({ sceneLook: look });
    await (await getRepo()).setSetting(sceneLookKey(storyId), look ? JSON.stringify(look) : "");
  }

  /**
   * `since`: when the exchange that moved the scene began (the player's last
   * message), so a landmark named in it ("we reach the Great Tree") shows at once.
   */
  async function moveScene(scene: NonNullable<ReturnType<typeof parseExtraction>>["scene"] & object, since = lastPlayerMessageAt()) {
    const story = activeStory();
    if (!story) return;
    const previous = story.currentLocationId;
    const why = scene.reason ? `: ${scene.reason.replace(/\.$/, "")}` : "";
    const undo = { label: "Undo", run: () => get().updateStory({ currentLocationId: previous }) };
    // The player moves by their own choice; the app only moves the scene for them
    // when someone or something else in the story does it first.
    if (scene.cause === "player") {
      const locationId = scene.locationId;
      if (locationId === previous) return;
      set({
        notice: {
          text: `Your character seems to be heading to ${scene.to}.`,
          actions: [
            {
              label: "Move the scene there",
              run: () => moveScene({ ...scene, cause: "story", reason: "" }, since),
            },
          ],
        },
      });
      return;
    }
    if (scene.locationId) {
      if (scene.locationId === previous) return;
      if (!get().storyCardIds.includes(scene.locationId)) await get().setStoryCard(scene.locationId, true);
      await get().updateStory({ currentLocationId: scene.locationId });
      await arriveAt(scene.locationId, since);
      set({ notice: { text: `Scene moved to ${scene.to}${why}.`, actions: [undo] } });
      return;
    }
    // A place with no card yet: offer to make one from the story's description.
    set({
      notice: {
        text: `The scene seems to have moved to ${scene.to}${why}. It has no location card yet.`,
        actions: [
          {
            label: "Create it and move there",
            run: async () => {
              const card = {
                id: newId(),
                type: "location" as const,
                title: scene.to,
                content: scene.description || `${scene.to}.`,
                activation: "current" as const,
                keywords: [scene.to],
                priority: 0,
                draft: true,
              };
              await get().saveCard(card);
              await get().setStoryCard(card.id, true);
              await get().updateStory({ currentLocationId: card.id });
              await arriveAt(card.id, since);
              set({ notice: { text: `Created ${scene.to} and moved the scene there.`, actions: [{ label: "Edit card", run: () => get().setView({ name: "cards", id: card.id }) }, undo] } });
            },
          },
        ],
      },
    });
  }

  async function writeTermCard(rawTerm: string) {
    const term = termTitle(rawTerm);
    const story = activeStory();
    if (!story) return;
    set({ busy: `Writing a card for ${term}…` });
    const { messages, chronicle, cards, storyCardIds, characters } = get();
    const character = storyCharacter(story.characterId, characters);
    const premise = cards
      .filter((c) => c.type === "premise" && storyCardIds.includes(c.id))
      .map((c) => c.content)
      .join(" ");
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    const sources = [
      ...cards.filter((c) => !sameTerm(c.title, term)).map((c) => ({ label: `${CARD_TYPE_INFO[c.type].label} card "${c.title}"`, text: c.content })),
      ...chronicle.map((e) => ({ label: `Chronicle, turn ${e.turn}`, text: e.summary })),
      ...messages.map((m) => ({ id: m.id, label: m.role === "user" ? "Player" : (character?.name ?? "Character"), text: messageText(m) })),
    ];
    const ctx = { term, premise, sources };
    const mentions = mentionsOf(ctx);
    // The player's own <<term>> message doesn't count as the story having mentioned it.
    const storyMentioned = mentionsOf({ ...ctx, sources: sources.filter((x) => !("id" in x) || x.id !== lastUser?.id) }).length > 0;
    const existing = cards.find((c) => sameTerm(c.title, term));

    if (existing) {
      set({
        busy: null,
        notice: {
          text: `There's already a card called ${existing.title}.`,
          actions: [
            {
              label: "Update it with the new context",
              run: async () => {
                set({ busy: `Updating ${existing.title}…` });
                try {
                  const content = cleanDefinition(await backgroundCall(definitionTurns(ctx, mentions, existing.content), 400, 0.5), term);
                  if (content) await get().saveCard({ ...existing, content });
                  if (!get().storyCardIds.includes(existing.id)) await get().setStoryCard(existing.id, true);
                  set({ notice: { text: `Updated ${existing.title}.`, actions: [{ label: "Edit", run: () => get().setView({ name: "cards", id: existing.id }) }] } });
                } finally {
                  set({ busy: null });
                }
              },
            },
            { label: "Open it", run: () => get().setView({ name: "cards", id: existing.id }) },
          ],
        },
      });
      return;
    }

    const content = cleanDefinition(await backgroundCall(definitionTurns(ctx, mentions), 400, 0.5), term);
    if (!content) throw new Error(`the model returned nothing for ${term}`);
    const card = {
      id: newId(),
      type: "custom" as const,
      title: term,
      content,
      activation: "keyword" as const,
      keywords: [term],
      priority: 0,
      ...(storyMentioned ? {} : { draft: true }),
    };
    await get().saveCard(card);
    if (get().activeStoryId === story.id) await get().setStoryCard(card.id, true);
    set({
      notice: {
        text: storyMentioned ? `Created a card for ${term}.` : `Drafted a card for ${term}. It hadn't come up yet, so check it.`,
        actions: [
          { label: "Edit or change type", run: () => get().setView({ name: "cards", id: card.id }) },
          { label: "Undo", run: () => get().deleteCard(card.id) },
        ],
      },
    });
  }


  async function saveCampaign() {
    await (await getRepo()).setSetting(CAMPAIGN_DRAFT, JSON.stringify(get().campaign));
  }

  async function saveGenreChat() {
    await (await getRepo()).setSetting(GENRE_DRAFT, JSON.stringify(get().genreChat));
  }

  /** Streams Lacy's next reply in the genre chat, then adds any genre card she wrote to the side pane. */
  async function genreReply() {
    const profile = get().profiles.find((p) => p.id === get().activeProfileId);
    if (!profile?.model) {
      set({ error: profile ? "Pick a model in Settings first." : "Connect a model first." });
      return;
    }
    const library = get().cards.filter((c) => c.type === "genre" && !c.cast).map((c) => c.title);
    const turns = genreTurns(get().genreChat, library, profile.contextSize, profile.maxTokens);
    const base = get().genreChat.messages;
    const show = (content: string) => set({ genreChat: { ...get().genreChat, messages: [...base, { role: "assistant", content }] } });
    show("");
    set({ genreStreaming: true, error: null });
    genreAbort = new AbortController();
    let out = "";
    let pending = false;
    try {
      // A whole card needs room: never ask for fewer than 800 tokens.
      for await (const piece of streamChat({ ...profile, maxTokens: Math.max(profile.maxTokens, 800) }, turns, { fetch: httpFetch, signal: genreAbort.signal })) {
        out += piece;
        if (!pending) {
          pending = true;
          requestAnimationFrame(() => {
            pending = false;
            if (get().genreStreaming) show(out);
          });
        }
      }
    } catch (err) {
      if (!isAbort(err)) set({ error: describe(err) });
    } finally {
      genreAbort = null;
    }
    out = stripReasoning(out).trim();
    const { cards } = splitGenreReply(out);
    set({
      genreStreaming: false,
      genreChat: {
        messages: out ? [...base, { role: "assistant", content: out }] : base,
        cards: mergeGenreCards(get().genreChat.cards, cards, newId),
      },
    });
    await saveGenreChat();
    if (cards.length) set({ notice: { text: `Lacy wrote ${cards.map((c) => c.title).join(", ")}. Save it to your library from the right.` } });
  }

  /** Streams the builder's next reply, then adds any cards it wrote to the side pane. */
  async function campaignReply() {
    const profile = get().profiles.find((p) => p.id === get().activeProfileId);
    if (!profile?.model) {
      set({ error: profile ? "Pick a model in Settings first." : "Connect a model first." });
      return;
    }
    const turns = builderTurns(get().campaign, profile.contextSize, profile.maxTokens, { campaignId: draftCampaignId(get().campaign, takenCampaignIds()), entriesOf });
    const base = get().campaign.messages;
    const show = (content: string) => set({ campaign: { ...get().campaign, messages: [...base, { role: "assistant", content }] } });
    show("");
    set({ campaignStreaming: true, error: null });
    campaignAbort = new AbortController();
    let out = "";
    let pending = false;
    try {
      // Card text needs room: never ask for fewer than 800 tokens.
      for await (const piece of streamChat({ ...profile, maxTokens: Math.max(profile.maxTokens, 800) }, turns, { fetch: httpFetch, signal: campaignAbort.signal })) {
        out += piece;
        if (!pending) {
          pending = true;
          requestAnimationFrame(() => {
            pending = false;
            if (get().campaignStreaming) show(out);
          });
        }
      }
    } catch (err) {
      if (!isAbort(err)) set({ error: describe(err) });
    } finally {
      campaignAbort = null;
    }
    out = stripReasoning(out).trim();
    const { cards, details } = splitCampaignReply(out);
    set({
      campaignStreaming: false,
      campaign: {
        ...get().campaign,
        messages: out ? [...base, { role: "assistant", content: out }] : base,
        cards: mergeDetails(mergeCards(get().campaign.cards, cards, newId), details, entriesOf),
      },
    });
    await saveCampaign();
    if (cards.length || details.length) {
      const names = [...cards.map((c) => c.title), ...details.map((d) => `${d.title}'s campaign details`)].join(", ");
      set({ notice: { text: `Added to the campaign: ${names}.` } });
    }
  }

  /** A library character's (or, in a sequel chat, a carried card's) existing Campaign-Specific Details. */
  function entriesOf(libraryId: string) {
    return get().characters.find((c) => c.id === libraryId)?.campaignDetails ?? get().cards.find((c) => c.id === libraryId)?.campaignDetails ?? [];
  }

  /** How a campaign saves its characters: new ones, or library ones found by id, with this campaign's details added. */
  async function campaignSaver(campaignId: string, notes: string[]) {
    const repo = await getRepo();
    /**
     * Saves a planned character, or finds the library character it is, and adds
     * this campaign's Campaign-Specific Details to them.
     */
    const save = async (p: PlannedCharacter, lore: Omit<NarrativeCard, "id">[] = []): Promise<Character> => {
      const { libraryId, details, reuse, ...character } = p;
      const found = libraryId ? await repo.getCharacter(libraryId) : null;
      let c = found ?? (await repo.importCharacter({ spec: "v2", character, lore }));
      if (details?.trim() || reuse?.length) {
        c = { ...c, campaignDetails: addCampaignTo(c.campaignDetails, campaignId, reuse ?? [], details ?? "", newId) };
        await repo.saveCharacter(c);
      }
      return c;
    };
    // Characters sent as their side version get one written by the model when the builder left it out.
    const withSide = async (c: Character): Promise<Character> => {
      if (c.side?.trim()) return c;
      const src = sideSource(c);
      const made = await get().writeSideVersion(src);
      const saved = { ...c, side: made.text, sideBasis: sideBasisOf(src) };
      await repo.saveCharacter(saved);
      if (made.how === "model") notes.push(`The model wrote ${c.name}'s Side Character Mode text; check it on their card.`);
      else notes.push(`No model answered, so ${c.name}'s description was cut short for their Side Character Mode text; edit it on their card.`);
      return saved;
    };
    return { save, withSide };
  }

  /** The campaign IDs stories use now. */
  function takenCampaignIds() {
    return get().stories.map((s) => s.campaignId).filter(Boolean);
  }

  /**
   * A story with the campaign's cards attached, starting in its first location
   * with the opening scene: told by the Narrator, or by a main character from
   * the library, whose own greeting then follows the opening as a swipe.
   */
  async function narratorStory(
    plan: { title: string; cards: Omit<NarrativeCard, "id">[]; opening: string; startIndex: number | null },
    personaId: string | null,
    campaignId?: string,
    characterId: string = NARRATOR_ID,
  ): Promise<string> {
    const repo = await getRepo();
    const story = await repo.createStory(plan.title, { characterId, personaId, ...(campaignId ? { campaignId } : {}) });
    const [greeting] = await repo.listMessages(story.id);
    let start: string | null = null;
    let genre: string | null = null;
    for (const [i, c] of plan.cards.entries()) {
      const id = newId();
      await repo.saveCard({ ...c, id });
      await repo.setStoryCard(story.id, id, true);
      if (i === plan.startIndex) start = id;
      if (c.type === "genre" && !genre) genre = id;
    }
    if (start) await repo.updateStory(story.id, { currentLocationId: start });
    if (genre) await repo.updateStory(story.id, { currentGenreId: genre });
    if (plan.opening && greeting) await repo.setMessageText({ ...greeting, swipes: [plan.opening, ...greeting.swipes], activeSwipe: 0 }, plan.opening);
    else if (plan.opening) await repo.addMessage(story.id, "assistant", plan.opening, null);
    return story.id;
  }

  return {
    ready: false,
    view: { name: "chat" },
    profiles: [],
    activeProfileId: null,
    characters: [],
    cards: [],
    personas: [],
    defaultPersonaId: null,
    cast: [],
    stories: [],
    activeStoryId: null,
    messages: [],
    allMessages: [],
    forkReturnId: null,
    storyCardIds: [],
    lastPrompt: null,
    streamingId: null,
    lastReplyCut: null,
    impersonating: false,
    theater: false,
    theaterUserDraft: "",
    theaterNudge: false,
    stagePaused: false,
    setStagePaused(on) {
      if (get().stagePaused !== on) set({ stagePaused: on });
    },
    chronicle: [],
    allChronicle: [],
    allRecaps: [],
    recap: null,
    allSheets: [],
    sheet: null,
    sheetPins: {},
    chronicleReads: [],
    sceneLook: null,
    chronicleEvery: 1,
    theme: "system",
    textSize: "medium",
    thoughtsOn: false,
    thoughtsSpoiler: false,
    hiddenReroll: true,
    limitsProfile: "standard",
    noteOnce: true,
    samplerPresets: [],
    hiddenPass: false,
    thoughtsPlace: "composer",
    scenePaneOpen: true,
    toneMoodShown: true,
    sceneFolded: [],
    backdropOn: true,
    backdropStrength: DEFAULT_BACKDROP_STRENGTH,
    bubbleOpacity: DEFAULT_BUBBLE_OPACITY,
    chatMode: "chat",
    relationshipHeat: "steady",
    theaterAutoStop: "off",
    vnShowMe: false,
    vnBoxOpacity: DEFAULT_VN_BOX_OPACITY,
    vnFade: "normal",
    vnHeadIcon: "always",
    vnTextSpeed: "normal",
    vnAuto: false,
    vnAutoWait: "normal",
    shotShape: "triangle",
    titleCards: "before",
    titleStyle: "modern",
    travel: null,
    endTravel(messageId) {
      if (get().travel?.messageId === messageId) set({ travel: null });
    },
    cardsLayout: "list",
    imageServerUrl: DEFAULT_IMAGE_URL,
    imageStyle: DEFAULT_IMAGE_STYLE,
    busy: null,
    chronicleNote: null,
    error: null,
    notice: null,
    campaign: emptyCampaign(),
    campaignStreaming: false,
    campaignFilling: null,
    genreChat: emptyGenreDraft(),
    genreStreaming: false,
    sequel: null,

    async init() {
      try {
        const repo = await getRepo();
        // Personas and NPC cards became characters; move them over once, before anything reads stories.
        // A failure here must not brick every later launch: the flag is set only
        // after success, so the move retries on the next launch (it is
        // crash-convergent), and meanwhile the app opens with a named error
        // instead of failing every boot behind a generic database message.
        if (!(await repo.getSetting(CHARACTERS_UNIFIED))) {
          try {
            await repo.unifyCharacters();
            await repo.setSetting(CHARACTERS_UNIFIED, "1");
          } catch (err) {
            set({ error: `Character move didn't finish — it will retry on the next launch: ${describe(err)}` });
          }
        } else await repo.unifyCharacters(false);
        // Stories from before campaign IDs get one made from their title.
        await repo.ensureCampaignIds();
        const [profiles, stories, savedActive, savedPersona, every, theme, textSize, thoughtsOn, thoughtsSpoiler, thoughtsPlace, campaign, genreDraft, scenePane, toneMoodBar, imageUrl, imageStyle, backdropOn, backdropStrength, bubbleOpacity, chatMode, vnShowMe, vnBoxOpacity, cardsLayout, vnFade, shotShape, hiddenReroll, sceneFolded, noteOnce, vnTextSpeed, vnAuto, vnAutoWait, samplerPresets, titleCards, titleStyle, relationshipHeatSaved, theaterAutoStopSaved, vnHeadIcon, limitsSaved] = await Promise.all([
          repo.listProfiles(),
          repo.listStories(),
          repo.getSetting(ACTIVE_PROFILE),
          repo.getSetting(DEFAULT_PERSONA),
          repo.getSetting(CHRONICLE_EVERY),
          repo.getSetting(THEME),
          repo.getSetting(TEXT_SIZE),
          repo.getSetting(THOUGHTS_ON),
          repo.getSetting(THOUGHTS_SPOILER),
          repo.getSetting(THOUGHTS_PLACE),
          repo.getSetting(CAMPAIGN_DRAFT),
          repo.getSetting(GENRE_DRAFT),
          repo.getSetting(SCENE_PANE),
          repo.getSetting(TONE_MOOD_BAR),
          repo.getSetting(IMAGE_URL),
          repo.getSetting(IMAGE_STYLE),
          repo.getSetting(BACKDROP_ON),
          repo.getSetting(BACKDROP_STRENGTH),
          repo.getSetting(BUBBLE_OPACITY),
          repo.getSetting(CHAT_MODE),
          repo.getSetting(VN_SHOW_ME),
          repo.getSetting(VN_BOX_OPACITY),
          repo.getSetting(CARDS_LAYOUT),
          repo.getSetting(VN_FADE),
          repo.getSetting(SHOT_SHAPE),
          repo.getSetting(HIDDEN_REROLL),
          repo.getSetting(SCENE_FOLDED),
          repo.getSetting(NOTE_ONCE),
          repo.getSetting(VN_TEXT_SPEED),
          repo.getSetting(VN_AUTO),
          repo.getSetting(VN_AUTO_WAIT),
          repo.getSetting(SAMPLER_PRESETS),
          repo.getSetting(TITLE_CARDS),
          repo.getSetting(TITLE_STYLE),
          repo.getSetting(RELATIONSHIP_HEAT),
          repo.getSetting(THEATER_AUTO_STOP),
          repo.getSetting(VN_HEAD_ICON),
          repo.getSetting(LIMITS_PROFILE),
        ]);
        const limitsName: LimitsProfileName = limitsSaved === "compact" ? "compact" : "standard";
        setLimitsProfile(limitsName);
        set({
          chronicleEvery: every === null ? 1 : Number(every) || 0,
          theme: theme === "light" || theme === "dark" ? theme : "system",
          textSize: textSize === "small" || textSize === "large" ? textSize : "medium",
          thoughtsOn: thoughtsOn === "1",
          thoughtsSpoiler: thoughtsSpoiler === "1",
          hiddenReroll: hiddenReroll !== "0",
          limitsProfile: limitsName,
          noteOnce: noteOnce !== "0",
          samplerPresets: parsePresets(samplerPresets),
          thoughtsPlace: thoughtsPlace === "top" ? "top" : "composer",
          campaign: readCampaign(campaign),
          genreChat: readGenreDraft(genreDraft),
          scenePaneOpen: scenePane !== "0",
          toneMoodShown: toneMoodBar !== "0",
          sceneFolded: readFolded(sceneFolded),
          backdropOn: backdropOn !== "0",
          backdropStrength: readFraction(backdropStrength, DEFAULT_BACKDROP_STRENGTH),
          bubbleOpacity: readFraction(bubbleOpacity, DEFAULT_BUBBLE_OPACITY),
          chatMode: chatMode === "vn" || chatMode === "rpg" || chatMode === "relationship" ? chatMode : "chat",
          relationshipHeat: parseHeat(relationshipHeatSaved),
          theaterAutoStop: theaterAutoStopSaved ?? "off",
          vnShowMe: vnShowMe === "1",
          vnBoxOpacity: readFraction(vnBoxOpacity, DEFAULT_VN_BOX_OPACITY),
          vnFade: readVnFade(vnFade),
          vnHeadIcon: readVnHeadIcon(vnHeadIcon),
          vnTextSpeed: readVnTextSpeed(vnTextSpeed),
          vnAuto: vnAuto === "1",
          vnAutoWait: readVnAutoWait(vnAutoWait),
          shotShape: readShotShape(shotShape),
          titleCards: readTitleCardsWhen(titleCards),
          titleStyle: readTitleStyle(titleStyle),
          cardsLayout: cardsLayout === "tiles" ? "tiles" : "list",
          imageServerUrl: readImageUrl(imageUrl),
          imageStyle: imageStyle ?? DEFAULT_IMAGE_STYLE,
        });
        applyAppearance(get().theme, get().textSize);
        await repo.ensureNarrator();
        await refresh.library();
        const activeProfileId = profiles.some((p) => p.id === savedActive) ? savedActive : (profiles[0]?.id ?? null);
        set({
          profiles: await withSavedKeys(profiles),
          stories,
          activeProfileId,
          defaultPersonaId: savedPersona,
          view: profiles.length ? (get().characters.some((c) => !isNarrator(c.id)) || stories.length ? { name: "chat" } : { name: "cards", filter: "character" }) : { name: "settings" },
          ready: true,
        });
        const active = get().profiles.find((p) => p.id === activeProfileId);
        if (active) void get().checkContextSize(active);
        if (stories[0]) {
          await get().openStory(stories[0].id);
          if (profiles.length) set({ view: { name: "chat" } });
        }
      } catch (err) {
        set({ ready: true, error: `Couldn't open the database: ${describe(err)}` });
      }
    },

    setView: (view) => set({ view }),
    setError: (error) => set({ error }),
    setNotice: (notice) => set({ notice: typeof notice === "string" ? { text: notice } : notice }),

    async setChronicleEvery(n) {
      await (await getRepo()).setSetting(CHRONICLE_EVERY, String(n));
      set({ chronicleEvery: n });
    },

    async saveProfile(p, makeActive = false) {
      if (!isLocalUrl(p.baseUrl)) {
        throw new Error("LAISEE only talks to servers on this computer (localhost or 127.0.0.1).");
      }
      const repo = await getRepo();
      const apiKey = p.apiKey?.trim() || undefined;
      // Key first: if the keychain refuses it, nothing is half-saved.
      await apiKeys.set(p.id, apiKey ?? "");
      await repo.saveProfile(p);
      set({ profiles: keepKeys(await repo.listProfiles(), [...get().profiles, { ...p, apiKey }]) });
      if (makeActive || !get().activeProfileId) await get().setActiveProfile(p.id);
      void get().checkContextSize({ ...p, apiKey });
    },

    async deleteProfile(id) {
      const repo = await getRepo();
      await repo.deleteProfile(id);
      await apiKeys.set(id, "").catch(() => undefined);
      const profiles = keepKeys(await repo.listProfiles(), get().profiles);
      set({ profiles });
      if (get().activeProfileId === id) {
        const next = profiles[0]?.id ?? null;
        set({ activeProfileId: next });
        if (next) await repo.setSetting(ACTIVE_PROFILE, next);
      }
    },

    async setActiveProfile(id) {
      await (await getRepo()).setSetting(ACTIVE_PROFILE, id);
      set({ activeProfileId: id });
      const profile = get().profiles.find((p) => p.id === id);
      if (profile) void get().checkContextSize(profile);
    },

    detect: () => detectBackends(httpFetch),

    serverContext: {},
    serverVision: {},
    async checkContextSize(p) {
      if (!isLocalUrl(p.baseUrl)) return null;
      void readVision(p, httpFetch).then((vision) => set({ serverVision: { ...get().serverVision, [p.id]: { model: p.model, vision } } }));
      const info = await readContextSize(p, httpFetch);
      set({ serverContext: { ...get().serverContext, [p.id]: info } });
      return info;
    },

    async testProfile(p) {
      if (!isLocalUrl(p.baseUrl)) throw new Error("Use an address on this computer, like http://127.0.0.1:11434/v1.");
      return listModels(p.baseUrl, httpFetch, { apiKey: p.apiKey });
    },

    async importCharacter(file) {
      try {
        if (/\.json$/i.test(file.name) && isStoryBackup(await file.text())) {
          await get().readStoryBackup(file);
          return null;
        }
        const imported = await readCharacterFile(new Uint8Array(await file.arrayBuffer()));
        const character = await (await getRepo()).importCharacter(imported);
        await refresh.library();
        const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
        const faces = character.expressions?.length ?? 0;
        const parts = [imported.lore.length ? plural(imported.lore.length, "lore card") : "", faces ? plural(faces, "expression") : ""].filter(Boolean);
        const skipped = imported.skippedExpressions
          ? ` ${plural(imported.skippedExpressions, "expression image")} couldn't be loaded (images on the web aren't downloaded).`
          : "";
        set({ notice: { text: `Imported ${character.name}${parts.length ? ` with ${parts.join(" and ")}` : ""}.${skipped}` }, error: null });
        return character;
      } catch (err) {
        set({ error: `Couldn't import ${file.name}: ${describe(err)}` });
        return null;
      }
    },

    async addStarter() {
      const repo = await getRepo();
      let character = get().characters.find((c) => c.name === STARTER_NAME && (c.creator === "LAISEE" || c.creator === "LMRP"));
      if (!character) {
        character = await repo.importCharacter(starterCharacter());
        await refresh.library();
      }
      await get().newStory(character.id);
      // The starter's NPC comes as an NPC card; it becomes a character, a side character of this story.
      await absorbNpcCards();
    },

    async setAppearance(patch) {
      const repo = await getRepo();
      if (patch.theme) await repo.setSetting(THEME, patch.theme);
      if (patch.textSize) await repo.setSetting(TEXT_SIZE, patch.textSize);
      set(patch);
      applyAppearance(get().theme, get().textSize);
    },

    async setThoughts(patch) {
      const repo = await getRepo();
      if (patch.on !== undefined) await repo.setSetting(THOUGHTS_ON, patch.on ? "1" : "0");
      if (patch.spoiler !== undefined) await repo.setSetting(THOUGHTS_SPOILER, patch.spoiler ? "1" : "0");
      if (patch.place !== undefined) await repo.setSetting(THOUGHTS_PLACE, patch.place);
      set({
        ...(patch.on !== undefined ? { thoughtsOn: patch.on } : {}),
        ...(patch.spoiler !== undefined ? { thoughtsSpoiler: patch.spoiler } : {}),
        ...(patch.place !== undefined ? { thoughtsPlace: patch.place } : {}),
      });
    },

    async setNoteOnce(on) {
      await (await getRepo()).setSetting(NOTE_ONCE, on ? "1" : "0");
      set({ noteOnce: on });
    },

    async saveSamplerPreset(p) {
      const { builtIn: _, ...preset } = p;
      const list = get().samplerPresets;
      const next = list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? preset : x)) : [...list, preset];
      await (await getRepo()).setSetting(SAMPLER_PRESETS, JSON.stringify(next));
      set({ samplerPresets: next });
    },

    async deleteSamplerPreset(id) {
      const next = get().samplerPresets.filter((x) => x.id !== id);
      await (await getRepo()).setSetting(SAMPLER_PRESETS, JSON.stringify(next));
      set({ samplerPresets: next });
    },

    async setLimitsProfileName(name) {
      await (await getRepo()).setSetting(LIMITS_PROFILE, name);
      setLimitsProfile(name);
      set({ limitsProfile: name });
    },

    async sendByKeyword(ids) {
      const wanted = new Set(ids);
      for (const c of get().cards) {
        if (!wanted.has(c.id) || !canSendByKeyword(c)) continue;
        await get().saveCard({ ...c, activation: "keyword" });
      }
    },

    async setHiddenReroll(on) {
      await (await getRepo()).setSetting(HIDDEN_REROLL, on ? "1" : "0");
      set({ hiddenReroll: on });
    },

    async setImageSettings(patch) {
      const repo = await getRepo();
      if (patch.url !== undefined) {
        const url = patch.url.trim() || DEFAULT_IMAGE_URL;
        if (!isLocalUrl(url)) throw new Error(imageUrlNotLocal(url));
        set({ imageServerUrl: url });
        await repo.setSetting(IMAGE_URL, url);
      }
      if (patch.style !== undefined) {
        set({ imageStyle: patch.style });
        await repo.setSetting(IMAGE_STYLE, patch.style);
      }
    },

    testImageServer(url) {
      return testImageServer(httpFetch, url);
    },

    async getLook(id) {
      const repo = await getRepo();
      const raw = await repo.getSetting(lookKey(id));
      const look = parseLook(raw);
      // Keep a new seed at once, so every picture of this character starts alike.
      if (!raw) await repo.setSetting(lookKey(id), JSON.stringify(look));
      return look;
    },

    async saveLook(id, look) {
      const repo = await getRepo();
      await repo.setSetting(lookKey(id), JSON.stringify(look));
    },

    async describeLook(src, subject = "character") {
      try {
        const text = cleanLook(stripReasoning(await backgroundCall(lookTurns(src, subject), 200, 0.3)));
        if (text) return text;
      } catch {
        // Fall back to the description below.
      }
      return fallbackLook(src.description);
    },

    async drawPicture(r) {
      pictureAbort?.abort();
      const ctl = new AbortController();
      pictureAbort = ctl;
      try {
        return await generateImage(httpFetch, get().imageServerUrl, r, ctl.signal);
      } catch (err) {
        if (ctl.signal.aborted) return null;
        throw err;
      } finally {
        if (pictureAbort === ctl) pictureAbort = null;
      }
    },

    stopPicture() {
      pictureAbort?.abort();
      pictureAbort = null;
    },

    async toggleSceneFold(id) {
      const folded = get().sceneFolded;
      const next = folded.includes(id) ? folded.filter((x) => x !== id) : [...folded, id];
      set({ sceneFolded: next });
      await (await getRepo()).setSetting(SCENE_FOLDED, JSON.stringify(next));
    },

    async setLayout(patch) {
      // Show the change at once; saving it is only so it sticks next time.
      set(patch);
      const repo = await getRepo();
      if (patch.scenePaneOpen !== undefined) await repo.setSetting(SCENE_PANE, patch.scenePaneOpen ? "1" : "0");
      if (patch.toneMoodShown !== undefined) await repo.setSetting(TONE_MOOD_BAR, patch.toneMoodShown ? "1" : "0");
      if (patch.backdropOn !== undefined) await repo.setSetting(BACKDROP_ON, patch.backdropOn ? "1" : "0");
      if (patch.backdropStrength !== undefined) await repo.setSetting(BACKDROP_STRENGTH, String(patch.backdropStrength));
      if (patch.bubbleOpacity !== undefined) await repo.setSetting(BUBBLE_OPACITY, String(patch.bubbleOpacity));
      if (patch.chatMode !== undefined) await repo.setSetting(CHAT_MODE, patch.chatMode);
      if (patch.relationshipHeat !== undefined) await repo.setSetting(RELATIONSHIP_HEAT, patch.relationshipHeat);
      if (patch.theaterAutoStop !== undefined) await repo.setSetting(THEATER_AUTO_STOP, patch.theaterAutoStop.trim());
      if (patch.vnShowMe !== undefined) await repo.setSetting(VN_SHOW_ME, patch.vnShowMe ? "1" : "0");
      if (patch.vnBoxOpacity !== undefined) await repo.setSetting(VN_BOX_OPACITY, String(patch.vnBoxOpacity));
      if (patch.vnFade !== undefined) await repo.setSetting(VN_FADE, patch.vnFade);
      if (patch.vnHeadIcon !== undefined) await repo.setSetting(VN_HEAD_ICON, patch.vnHeadIcon);
      if (patch.vnTextSpeed !== undefined) await repo.setSetting(VN_TEXT_SPEED, patch.vnTextSpeed);
      if (patch.vnAuto !== undefined) await repo.setSetting(VN_AUTO, patch.vnAuto ? "1" : "0");
      if (patch.vnAutoWait !== undefined) await repo.setSetting(VN_AUTO_WAIT, patch.vnAutoWait);
      if (patch.shotShape !== undefined) await repo.setSetting(SHOT_SHAPE, patch.shotShape);
      if (patch.titleCards !== undefined) await repo.setSetting(TITLE_CARDS, patch.titleCards);
      if (patch.titleStyle !== undefined) await repo.setSetting(TITLE_STYLE, patch.titleStyle);
      if (patch.cardsLayout !== undefined) await repo.setSetting(CARDS_LAYOUT, patch.cardsLayout);
    },

    async exportStory(format) {
      const story = activeStory();
      if (!story) return;
      try {
        const base = story.title.replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 80) || "story";
        let done: boolean;
        if (format === "md") {
          const { messages, chronicle, recap, characters, personas } = get();
          const text = storyToMarkdown({
            story,
            messages,
            chronicle,
            recap: recap?.text ?? null,
            sheet: effectiveSheet(get().sheet?.lines, get().sheetPins),
            character: storyCharacter(story.characterId, characters),
            persona: personas.find((p) => p.id === story.personaId) ?? null,
          });
          done = await saveFile(`${base}.md`, new TextEncoder().encode(text), { name: "Markdown", extensions: ["md"] });
        } else {
          const rows = await (await getRepo()).storyBackupRows(story.id);
          if (!rows) throw new Error("The story isn't in the database.");
          done = await saveFile(`${base}.json`, new TextEncoder().encode(backupToJson(rows, Date.now())), { name: "LAISEE story", extensions: ["json"] });
        }
        if (done) set({ notice: { text: `Exported "${story.title}".` } });
      } catch (err) {
        set({ error: `Export failed: ${describe(err)}` });
      }
    },

    storyImport: null,
    async readStoryBackup(file) {
      try {
        const backup = parseStoryBackup(await file.text(), newId);
        const { summary } = planImport(backup, await (await getRepo()).backupLibrary(), "library", newId, Date.now());
        set({ storyImport: { backup, summary }, error: null });
      } catch (err) {
        set({ error: `Couldn't import ${file.name}: ${describe(err)}` });
      }
    },
    async importStory(differing) {
      const waiting = get().storyImport;
      if (!waiting) return;
      // Taken at once, so a second click can't import it twice.
      set({ storyImport: null });
      try {
        const repo = await getRepo();
        const plan = planImport(waiting.backup, await repo.backupLibrary(), differing, newId, Date.now());
        await repo.importBackup(plan);
        await Promise.all([refresh.stories(), refresh.library()]);
        await get().openStory(plan.storyId);
        // Backups from before the move to Characters still hold NPC cards.
        await absorbNpcCards();
        set({ notice: { text: `Imported "${get().stories.find((s) => s.id === plan.storyId)?.title ?? waiting.summary.title}".` }, error: null });
      } catch (err) {
        set({ error: `Couldn't import the story: ${describe(err)}` });
      }
    },
    cancelStoryImport: () => set({ storyImport: null }),

    async saveCharacter(c) {
      await (await getRepo()).saveCharacter(c);
      await refresh.library();
    },

    async deleteCharacter(id) {
      if (isNarrator(id)) return;
      await (await getRepo()).deleteCharacter(id);
      syncCast({ cast: get().cast.filter((e) => e.characterId !== id) });
      await Promise.all([refresh.library(), refresh.stories()]);
      if (get().defaultPersonaId === id) {
        set({ defaultPersonaId: null });
        await (await getRepo()).setSetting(DEFAULT_PERSONA, "");
      }
    },

    async saveCard(c) {
      await (await getRepo()).saveCard(c);
      await refresh.library();
    },

    async deleteCard(id) {
      await (await getRepo()).deleteCard(id);
      await Promise.all([refresh.library(), refresh.stories()]);
      set({ storyCardIds: get().storyCardIds.filter((x) => x !== id) });
    },

    async savePersona(p) {
      const c = get().characters.find((x) => x.id === p.id);
      if (!c) return;
      await get().saveCharacter({ ...c, avatar: p.avatar ?? "", expressions: p.expressions, sprite: p.sprite, sprites: p.sprites, spriteFrame: p.spriteFrame, coreSprites: p.coreSprites, shots: p.shots });
    },

    async writeSideVersion(src) {
      set({ busy: `Writing ${src.name}'s side version…` });
      try {
        const text = stripReasoning(await backgroundCall(sideTurns(src), Math.ceil(SIDE_TARGET / 2), 0.3)).trim();
        if (text) return { text: cleanSide(text, src), how: "model" };
      } catch {
        // Fall through to the cut; the field says so.
      } finally {
        set({ busy: null });
      }
      return { text: cutSide(src), how: "cut" };
    },

    async addToCast(characterId) {
      const story = activeStory();
      const c = get().characters.find((x) => x.id === characterId);
      if (!story || !c || isNarrator(c.id)) return;
      let how: "side" | "model" | "cut" = "side";
      if (!c.side?.trim()) {
        const src = sideSource(c);
        const made = await get().writeSideVersion(src);
        how = made.how;
        await (await getRepo()).saveCharacter({ ...c, side: made.text, sideBasis: sideBasisOf(src) });
        await refresh.library();
      }
      if (get().activeStoryId !== story.id) return;
      await get().saveCastEntry(get().cast.find((e) => e.characterId === characterId) ?? { characterId, activation: "keyword", keywords: [], priority: 0 });
      const note =
        how === "model"
          ? ` The model wrote their Side Character Mode text; check it on their card.`
          : how === "cut"
            ? ` No model answered, so their description was cut short for their Side Character Mode text; edit it on their card.`
            : "";
      set({
        notice: {
          text: `Added ${c.name} to this story as a side character, sent when their name comes up.${note}`,
          actions: [{ label: "Open their card", run: () => get().setView({ name: "character", id: c.id }) }],
        },
      });
    },

    async saveCastEntry(entry) {
      const story = activeStory();
      if (!story) return;
      await (await getRepo()).saveCastEntry(story.id, entry);
      const cast = get().cast.some((e) => e.characterId === entry.characterId)
        ? get().cast.map((e) => (e.characterId === entry.characterId ? entry : e))
        : [...get().cast, entry];
      syncCast({ cast });
    },

    async removeFromCast(characterId) {
      const story = activeStory();
      if (!story) return;
      await (await getRepo()).removeCastEntry(story.id, characterId);
      syncCast({ cast: get().cast.filter((e) => e.characterId !== characterId) });
    },

    async addMain(characterId) {
      const story = activeStory();
      const c = get().characters.find((x) => x.id === characterId);
      if (!story || !c || isNarrator(c.id) || c.id === story.characterId) return;
      const repo = await getRepo();
      if (story.personaId === c.id) await repo.updateStory(story.id, { personaId: null });
      const first = storyCharacter(story.characterId, get().characters);
      let greeted = false;
      if (!first || isNarrator(first.id)) {
        // The Narrator steps back: the story now has a main character of its own.
        await repo.removeCastEntry(story.id, c.id);
        await repo.updateStory(story.id, { characterId: c.id });
        greeted = await repo.addMainGreetings(story.id, c.name, c);
        syncCast({ cast: get().cast.filter((e) => e.characterId !== c.id) });
      } else {
        const entry = get().cast.find((e) => e.characterId === c.id);
        await get().saveCastEntry({ ...(entry ?? { characterId: c.id, keywords: [], priority: 0 }), activation: "always", role: "main" });
        greeted = await repo.addMainGreetings(story.id, first.name, c);
      }
      await refresh.stories();
      if (greeted && get().activeStoryId === story.id) set({ messages: await repo.listMessages(story.id) });
      set({
        notice: {
          text: `${c.name} is now a main character in this story, sent in full with every reply.${greeted ? " Their greetings were added to the opening message; swipe it to pick one." : ""}`,
        },
      });
    },

    async setCastRole(characterId, role) {
      const story = activeStory();
      if (!story) return;
      if (role === "main") return get().addMain(characterId);
      const isFirst = story.characterId === characterId;
      if (isFirst || get().cast.some((e) => e.characterId === characterId && e.role === "main")) {
        // Out of the mains first, then in as a side character (which writes their side version if needed).
        if (isFirst && !get().cast.some((e) => e.role === "main")) return;
        await get().removeMain(characterId);
      }
      await get().addToCast(characterId);
    },

    async removeMain(characterId) {
      const story = activeStory();
      if (!story) return;
      const repo = await getRepo();
      if (story.characterId !== characterId) {
        await get().removeFromCast(characterId);
        return;
      }
      // The next main character becomes the first; with none left the Narrator tells the story.
      const next = get().cast.find((e) => e.role === "main");
      if (next) await repo.removeCastEntry(story.id, next.characterId);
      await repo.updateStory(story.id, { characterId: next?.characterId ?? NARRATOR_ID });
      await refresh.stories();
      syncCast({ cast: get().cast.filter((e) => e.characterId !== next?.characterId) });
    },

    async setDefaultPersona(id) {
      await (await getRepo()).setSetting(DEFAULT_PERSONA, id);
      set({ defaultPersonaId: id });
    },

    async newStory(characterId = NARRATOR_ID) {
      const repo = await getRepo();
      const character = get().characters.find((c) => c.id === characterId);
      // Narrator stories are named after the player's first line, like any untitled story.
      const title = character && !isNarrator(character.id) ? `Story with ${character.name}` : "New story";
      const story = await repo.createStory(title, {
        characterId,
        personaId: get().personas.some((p) => p.id === get().defaultPersonaId && p.id !== characterId) ? get().defaultPersonaId : null,
      });
      await refresh.stories();
      await get().openStory(story.id);
    },

    async openStory(id) {
      if (get().streamingId) get().stop();
      const repo = await getRepo();
      let [allMessages, storyCardIds, cast] = await Promise.all([repo.listMessages(id), repo.storyCardIds(id), repo.listCast(id)]);
      // A reply cut off by a crash or force-quit leaves an empty message behind; tidy it away.
      const empty = allMessages.filter((m) => m.role === "assistant" && !messageText(m).trim());
      for (const m of empty) await repo.deleteMessage(m.id);
      if (empty.length) allMessages = await repo.listMessages(id);
      // The branch the player was last on (see core/branches).
      const messages = activePath(allMessages, (await repo.getSetting(branchKey(id))) || null);
      const [allChronicle, allRecaps, chronicleReads, allSheets, pinsRaw] = await Promise.all([
        repo.listChronicle(id),
        repo.listRecaps(id),
        repo.listChronicleReads(id),
        repo.listSheets(id),
        repo.getSetting(sheetPinsKey(id)),
      ]);
      const sceneLook = parseSceneLook(await repo.getSetting(sceneLookKey(id)));
      // The old story's side characters go before the new story's ids are in.
      syncCast({ activeStoryId: null, cast: [] });
      syncCast({
        activeStoryId: id,
        messages,
        allMessages,
        forkReturnId: null,
        storyCardIds,
        cast,
        allChronicle,
        chronicle: chronicleAlong(allChronicle, messages),
        allRecaps,
        recap: recapAlong(allRecaps, messages),
        allSheets,
        sheet: latestSheet(chronicleAlong(allSheets, messages)),
        sheetPins: parseSheetPins(pinsRaw),
        chronicleReads,
        sceneLook,
        lastPrompt: null,
        view: { name: "chat" },
      });
    },

    async setCampaignId(raw) {
      const story = activeStory();
      if (!story) return "Open a story first.";
      const problem = campaignIdProblem(raw, story.id, get().stories);
      if (problem) return problem;
      const repo = await getRepo();
      const saved = await repo.setCampaignId(story.id, raw);
      if (!saved) return "That campaign ID can't be used.";
      await Promise.all([refresh.stories(), refresh.library()]);
      return null;
    },

    async updateStory(fields) {
      const story = activeStory();
      if (!story) return;
      const repo = await getRepo();
      await repo.updateStory(story.id, fields);
      if (fields.currentLocationId !== undefined && fields.currentLocationId !== story.currentLocationId) {
        // Noted against the end of the branch on show, so other branches keep their own scene.
        const key = branchScenesKey(story.id);
        const scenes = parseBranchScenes(await repo.getSetting(key));
        await repo.setSetting(key, JSON.stringify(noteScene(scenes, get().messages.at(-1)?.id ?? null, story.currentLocationId, fields.currentLocationId)));
        // A new location starts on its main image; only what's said from now on picks a variant.
        await arriveAt(fields.currentLocationId, Date.now());
        // The "Right now" sheet's Here follows, so the old place isn't sent another turn.
        const place = get().cards.find((c) => c.id === fields.currentLocationId)?.title;
        if (place) await sheetFollowsMove(story.id, place);
        // A move is a scene boundary: the plan is redrawn for the new place.
        if (get().chatMode === "relationship") startScenePlan(story.id, "move");
      }
      await refresh.stories();
    },

    async pickLocationPicture(pick) {
      const story = activeStory();
      if (!story?.currentLocationId) return;
      await saveSceneLook(story.id, { locationId: story.currentLocationId, at: Date.now(), pick });
    },

    async setTone(tone) {
      const story = activeStory();
      if (!story || story.tone === tone.trim()) return;
      await get().updateStory({ tone: tone.trim() });
    },

    async setForm(targetId, formId) {
      const story = activeStory();
      if (!story) return;
      const was = story.forms[targetId];
      const forms = { ...story.forms };
      if (formId) forms[targetId] = formId;
      else delete forms[targetId];
      await get().updateStory({ forms });
      // Back to Auto from a picked form: the story carries on in that form, so the latest
      // reply keeps it (it was showing it already) and the model switches from there.
      const last = [...get().messages].reverse().find((m) => m.role === "assistant");
      if (!formId && was && last && !get().streamingId && messageForms(last)?.[targetId] !== was) {
        const updated = await (await getRepo()).setMessageText(last, rawMessageText(last), undefined, { ...messageForms(last), [targetId]: was });
        set({ messages: get().messages.map((m) => (m.id === last.id ? updated : m)) });
      }
    },

    async setMood(targetId, mood) {
      const story = activeStory();
      if (!story) return;
      const moods = { ...story.moods };
      if (mood.trim()) moods[targetId] = mood.trim();
      else delete moods[targetId];
      await get().updateStory({ moods });
    },

    async setThoughtsFocus(name) {
      const story = activeStory();
      if (!story || story.thoughtsFocus === name.trim()) return;
      await get().updateStory({ thoughtsFocus: name.trim() });
      const last = get().messages.at(-1);
      if (!get().thoughtsOn || get().streamingId || get().busy || last?.role !== "assistant") return;
      const lastUser = [...get().messages].reverse().find((m) => m.role === "user");
      try {
        await fillMissingThought(lastUser ? messageText(lastUser) : "", !name.trim());
      } catch (err) {
        set({ error: `Couldn't read the new thoughts: ${describe(err)}` });
      } finally {
        set({ busy: null });
      }
    },

    async setStoryCard(cardId, attached) {
      const story = activeStory();
      if (!story) return;
      // A side character's card isn't stored: it comes and goes with the cast.
      if (get().cards.some((c) => c.id === cardId && c.cast) || get().characters.some((c) => c.id === cardId)) {
        if (attached) await get().addToCast(cardId);
        else await get().removeFromCast(cardId);
        return;
      }
      await (await getRepo()).setStoryCard(story.id, cardId, attached);
      const ids = new Set(get().storyCardIds);
      if (attached) ids.add(cardId);
      else ids.delete(cardId);
      set({ storyCardIds: [...ids] });
      if (!attached && story.currentLocationId === cardId) await get().updateStory({ currentLocationId: null });
      if (!attached && story.currentGenreId === cardId) await get().updateStory({ currentGenreId: null });
      // The first genre attached to a story without one becomes its genre.
      const card = get().cards.find((c) => c.id === cardId);
      if (attached && card?.type === "genre" && card.activation === "current" && !story.currentGenreId) await get().updateStory({ currentGenreId: cardId });
    },

    async setGenre(cardId) {
      const story = activeStory();
      if (!story) return;
      if (cardId && !get().storyCardIds.includes(cardId)) {
        await (await getRepo()).setStoryCard(story.id, cardId, true);
        set({ storyCardIds: [...get().storyCardIds, cardId] });
      }
      if (story.currentGenreId !== cardId) await get().updateStory({ currentGenreId: cardId });
    },

    async setArcBeat(arcId, beatId) {
      const story = activeStory();
      if (story) await get().updateStory({ plot: withBeat(story.plot, arcId, beatId) });
    },

    async setArcHold(arcId, hold) {
      const story = activeStory();
      if (story) await get().updateStory({ plot: withHold(story.plot, arcId, hold) });
    },

    async pinTrope(tropeId, pinned) {
      const story = activeStory();
      if (story) await get().updateStory({ plot: withTrope(story.plot, tropeId, { pinned }) });
    },

    async clearTropeProgress(tropeId) {
      const story = activeStory();
      if (story) await get().updateStory({ plot: withTrope(story.plot, tropeId, { progress: "" }) });
    },

    async dismissBeatSuggestion() {
      const story = activeStory();
      if (story?.plot.suggest) await get().updateStory({ plot: withoutSuggestion(story.plot) });
    },

    async queueEvent(eventId) {
      const story = activeStory();
      if (story) await get().updateStory({ plot: { ...story.plot, events: withQueued(story.plot.events ?? {}, eventId) } });
    },

    async setEventGap(gap) {
      const story = activeStory();
      if (story) await get().updateStory({ plot: { ...story.plot, events: { ...story.plot.events, gap: clampGap(gap) } } });
    },

    async rerollWithoutEvent() {
      const story = activeStory();
      const last = get().messages.at(-1);
      if (!story || !last || last.role !== "assistant" || get().streamingId) return;
      const events = story.plot.events ?? {};
      if (events.fired?.[last.id]) await get().updateStory({ plot: { ...story.plot, events: withQueued(withoutFired(events, last.id), null) } });
      await get().regenerate();
    },

    async addStarterGenres() {
      const repo = await getRepo();
      const missing = missingStarterGenres(get().cards);
      for (const g of missing) await repo.saveCard({ ...g, id: newId() });
      await refresh.library();
      set({
        notice: {
          text: missing.length
            ? `Added ${missing.length} starter genre${missing.length === 1 ? "" : "s"}: ${missing.map((g) => g.title).join(", ")}.`
            : "You have every starter genre already.",
        },
      });
      return missing.length;
    },

    async deleteStory(id) {
      const repo = await getRepo();
      if (get().activeStoryId === id && get().streamingId) get().stop();
      await repo.deleteStory(id);
      await refresh.stories();
      if (get().activeStoryId === id) {
        const next = get().stories[0];
        if (next) await get().openStory(next.id);
        else syncCast({ activeStoryId: null, messages: [], allMessages: [], allChronicle: [], allRecaps: [], allSheets: [], sheetPins: {}, chronicleReads: [], forkReturnId: null, storyCardIds: [], cast: [] });
      }
    },

    previewPrompt(extraUserText, impersonate) {
      const { profiles, activeProfileId, characters, cards, storyCardIds, messages, chronicle, recap } = get();
      const story = activeStory();
      const profile = profiles.find((p) => p.id === activeProfileId);
      if (!story || !profile) return null;
      const attached = new Set(storyCardIds);
      const formTargets = storyFormTargets(story);
      // A [Form] the player wrote reaches the model as a plain word.
      const history = messages
        .filter((m) => m.id !== get().streamingId)
        .map((m) => ({
          role: m.role,
          content: m.role === "user" ? unbracketForms(rawMessageText(m), formTargets) : rawMessageText(m),
          ...(m.images?.length ? { images: m.images } : {}),
        }));
      if (extraUserText) history.push({ role: "user", content: extraUserText });
      const shown = messages.filter((m) => m.id !== get().streamingId);
      const formsNowMap = formsNow(shown.map(messageForms), story.forms, formTargets);
      // Side characters with sprites, so the tag names them when they speak (see core/stage).
      const sideFaces: Record<string, string[]> = {};
      for (const c of cards) {
        if (!attached.has(c.id) || c.type !== "npc" || c.castMain) continue;
        const src = c.link?.kind === "character" ? (characters.find((x) => x.id === c.link!.id) ?? null) : null;
        const looks = looksInForm(npcLooks(c, characters, get().personas), src, formsNowMap[c.id]);
        if (hasSprites(looks)) sideFaces[c.id] = faceNames(looks);
      }
      return buildPrompt({
        sideFaces,
        formTargets,
        forms: formsNowMap,
        formPicks: story.forms,
        character: storyCharacter(story.characterId, characters),
        mains: moreMains(get().cast, characters),
        persona: playerNow(story, formTargets, formsNowMap),
        cards: cards.filter((c) => attached.has(c.id)),
        currentLocationId: story.currentLocationId,
        currentGenreId: story.currentGenreId,
        history,
        // A model its server says can't see pictures gets a note in their place.
        pictures: visionOf(get(), profile) !== false,
        // As in messages, a [Form] in the note reaches the model as a plain word.
        authorNote: unbracketForms(noteOverride && !story.authorNote.trim() ? noteOverride : story.authorNote, formTargets),
        tone: story.tone,
        moods: story.moods,
        thoughts: get().thoughtsOn,
        thoughtsFocus: story.thoughtsFocus,
        mainPov: story.mainPov,
        plot: story.plot,
        characterNames: Object.fromEntries(characters.map((c) => [c.id, c.name])),
        // Characters' and cards' ids never clash (UUIDs), so one map holds both; side characters' cast cards carry none of their own.
        campaignDetails: campaignDetailsMap([...characters, ...cards.filter((c) => !c.cast && attached.has(c.id))], story.campaignId),
        contextSize: profile.contextSize,
        maxTokens: replyTokens(profile.maxTokens) + extraReplyTokens(),
        // Story size (Settings > Replies): how the context is shared out and what's left out.
        triggeredShare: limitsProfile().triggeredShare,
        chronicleShare: limitsProfile().chronicleShare,
        scanDepth: limitsProfile().scanDepth,
        exampleDialogue: limitsProfile().exampleDialogue,
        choices: get().chatMode === "rpg",
        relationship:
          get().chatMode === "relationship"
            ? { heat: get().relationshipHeat, pace: latestBeatPace(messages) }
            : undefined,
        chronicle,
        recap,
        sheet: effectiveSheet(get().sheet?.lines, get().sheetPins),
        // While a reply is written, the event it rolled; otherwise (Inspect prompt) the one queued for the next reply.
        event: eventOverride !== undefined ? eventOverride : story.plot.events?.queued && attached.has(story.plot.events.queued) ? eventForPrompt(story, story.plot.events.queued) : null,
        impersonate,
      });
    },

    async impersonate(guide, onText) {
      if (get().streamingId || get().impersonating) return null;
      const story = activeStory();
      const profile = get().profiles.find((p) => p.id === get().activeProfileId);
      if (!story) return null;
      if (!profile?.model) {
        set({ error: profile ? "Pick a model in Settings first." : "Connect a model first." });
        return null;
      }
      const { characters, cards, storyCardIds, personas, messages } = get();
      const player = personas.find((p) => p.id === story.personaId) ?? null;
      const playerName = player?.name ?? "";
      // The player's character as they are now: their Form and the mood they set.
      const targets = storyFormTargets(story);
      const t = targets.find((x) => x.player);
      const formId = t ? formsNow(messages.map(messageForms), story.forms, targets)[t.id] : undefined;
      const form = t ? formById(t.character, formId)?.name.trim() || "" : "";
      const mood = player ? (story.moods[player.id] ?? "").trim() : "";
      const cue = impersonateCue({ mood, form, guide, hasOwnTurns: messages.some((m) => m.role === "user"), pov: userPov(Boolean(player)) });
      const prompt = get().previewPrompt(undefined, cue);
      if (!prompt) return null;
      // Everyone else in the story, so a line of theirs ends the player's turn.
      const attached = new Set(storyCardIds);
      const others = [
        storyCharacter(story.characterId, characters)?.name ?? "",
        ...moreMains(get().cast, characters).map((m) => m.name),
        ...cards.filter((c) => attached.has(c.id) && c.type === "npc").map((c) => c.title),
      ];
      set({ impersonating: true, error: null });
      impersonateAbort = new AbortController();
      let out = "";
      try {
        for await (const piece of streamChat({ ...profile, maxTokens: Math.min(profile.maxTokens, IMPERSONATE_MAX_TOKENS) }, prompt.turns, { fetch: httpFetch, signal: impersonateAbort.signal })) {
          out += piece;
          onText(tidyImpersonation(out, playerName, others));
        }
      } catch (err) {
        if (!isAbort(err)) set({ error: describe(err) });
      } finally {
        impersonateAbort = null;
        set({ impersonating: false });
      }
      const text = tidyImpersonation(stripReasoning(out), playerName, others);
      return text || null;
    },

    /**
     * Theater on or off. Off is the takeover the mode promises, with Stop's
     * own semantics: the run is retired and whatever was mid-write is dealt
     * with the way Stop deals with it (a written turn is kept as far as it
     * got; a player's turn in flight is dropped). On starts the auto-play
     * loop when the stage is idle; the UI disables the button while busy.
     */
    toggleTheater() {
      if (get().theater) {
        get().stop();
        return;
      }
      if (get().streamingId || get().impersonating) return;
      const run = ++theaterRun;
      set({ theater: true, theaterUserDraft: "", theaterNudge: false });
      // A paused run may still be finishing its reply's after-passes (thoughts,
      // chronicle); the new run starts once that one has fully exited, so two
      // runs never write to the branch at the same time.
      const before = theaterExit;
      theaterExit = before.then(() => theaterLoop(run));
    },

    /** The nudge's Dismiss: stop asking about pausing this run. */
    dismissTheaterNudge() {
      set({ theaterNudge: false });
    },

    /** Hand a kept takeover draft to the composer, once. */
    clearTheaterUserDraft() {
      set({ theaterUserDraft: "" });
    },

    async send(rawText, images) {
      const { activeProfileId, profiles, streamingId } = get();
      const profile = profiles.find((p) => p.id === activeProfileId);
      if (streamingId) return;
      // Theater drives the composer: a hand-typed send landing between turns
      // would race the loop with a second writer. The UI locks the box; this
      // is the contract underneath it.
      if (get().theater) return;
      if (!profile?.model) {
        set({ error: profile ? "Pick a model in Settings first." : "Connect a model first.", view: { name: "settings" } });
        return;
      }
      // Claim the stream slot before the first await: the database writes below
      // would otherwise leave a window where a second send (Enter key-repeat,
      // RPG pick + keyboard) passes the streamingId guard and runs in parallel.
      // generate() takes the claim over when it starts, and Stop reaches the
      // stream from that point on.
      set({ streamingId: PENDING_STREAM, error: null });
      pendingSendStopped = false;
      try {
        // <<term>> asks for a card; the brackets come out so the roleplay reads normally.
        const { text, terms } = extractTerms(rawText);

        const repo = await getRepo();
        if (!get().activeStoryId) await get().newStory();
        const story = activeStory()!;
        // A story switch during the awaits above ends this send: the player's
        // message stays saved in the story it was typed in, but nothing else
        // may touch the story that is open now.
        // Stop pressed (or the story switched or deleted, which call stop()) before
        // the reply started streaming ends this send the same way.
        const here = () => get().activeStoryId === story.id;
        const mine = () => !pendingSendStopped && here();

        const userMsg = await commitPlayerTurn(story, text, images);
        // A Stop keeps the player's message on show; only a story switch hides it.
        if (!userMsg || !mine()) return;

        const reply = await repo.addMessage(story.id, "assistant", "", userMsg.id);
        // The empty reply bubble goes again if this send ended while it was being saved.
        const dropReply = async () => {
          await repo.deleteMessage(reply.id);
          if (get().activeStoryId !== story.id) return;
          set({ messages: get().messages.filter((m) => m.id !== reply.id), allMessages: get().allMessages.filter((m) => m.id !== reply.id) });
          await saveLeaf();
        };
        if (!mine()) return void (await dropReply());
        set({ messages: [...get().messages, reply] });
        await saveLeaf();
        if (!mine()) return void (await dropReply());
        const note = activeStory()?.authorNote ?? "";
        const written = await generate(reply, "new", get().hiddenReroll);
        if (written) await spendNote(reply.id, note);
        await refresh.stories();
        if (written) await afterReply(text, written, terms);
        else if (terms.length) await afterReply(text, null, terms);
      } catch (err) {
        if (!isAbort(err)) set({ error: describe(err) });
      } finally {
        // Clear the claim only if generate() never took it over.
        if (get().streamingId === PENDING_STREAM) set({ streamingId: null });
      }
    },

    async regenerate() {
      const lastMsg = get().messages.at(-1);
      if (!lastMsg || lastMsg.role !== "assistant" || get().streamingId) return;
      const before = messageText(lastMsg);
      const oldSwipe = lastMsg.activeSwipe;
      const written = await generate(lastMsg, "swipe");
      if (written && written !== before) {
        // The old version's entries stay with that version, for when the player swipes back.
        // Entries from before versions were noted are taken to be the old version's.
        const turn = get().messages.length;
        const repo = await getRepo();
        const untied = get().chronicle.filter((e) => e.messageId === lastMsg.id && e.swipe === undefined);
        for (const e of untied) await repo.saveChronicleEntry({ ...e, swipe: oldSwipe });
        const stale = get().chronicle.filter((e) => !e.messageId && e.turn >= turn);
        for (const e of stale) await repo.deleteChronicleEntry(e.id);
        set({
          allChronicle: get()
            .allChronicle.filter((e) => !stale.includes(e))
            .map((e) => (untied.includes(e) ? { ...e, swipe: oldSwipe } : e)),
        });
        const userText = [...get().messages].reverse().find((m) => m.role === "user");
        await afterReply(userText ? messageText(userText) : "", written, []);
      }
    },

    async continueReply() {
      const lastMsg = get().messages.at(-1);
      if (!lastMsg || lastMsg.role !== "assistant" || get().streamingId) return;
      // A reply cut off mid-sentence gets finished; a finished one gets a new
      // reply that moves the scene forward. The server's finish_reason wins
      // when it has one: a cut landing on a full stop fools the punctuation guess.
      if (looksCutOff(splitReply(rawMessageText(lastMsg)).text) || serverCut(lastMsg)) {
        const written = await generate(lastMsg, "continue");
        // The rest of the reply may hold events too; what was already noted stays and isn't repeated.
        if (written) {
          await rereadReply(lastMsg, false);
          await chronicleNow();
        }
        return;
      }
      const reply = await (await getRepo()).addMessage(lastMsg.storyId, "assistant", "", lastMsg.id);
      set({ messages: [...get().messages, reply], error: null });
      await saveLeaf();
      const note = activeStory()?.authorNote ?? "";
      const written = await generate(reply, "new");
      if (written) await spendNote(reply.id, note);
      await refresh.stories();
      if (written) await afterReply("", written, []);
    },

    async travelTo(locationId) {
      const story = activeStory();
      if (!story || get().streamingId) return false;
      if (locationId === story.currentLocationId) return true;
      const { cards } = get();
      const dest = locationId ? cards.find((c) => c.id === locationId) : undefined;
      const last = get().messages.at(-1);
      // Nothing to carry over yet, or nowhere in particular to go: just switch.
      if (!dest || !last) {
        await get().updateStory({ currentLocationId: locationId });
        return true;
      }
      const from = cards.find((c) => c.id === story.currentLocationId)?.title ?? null;
      const reply = await (await getRepo()).addMessage(story.id, "assistant", "", last.id);
      // The VN and RPG stage play the move around this reply; the chat and tête-à-tête views have nothing to play.
      const staged = get().chatMode === "vn" || get().chatMode === "rpg";
      set({ messages: [...get().messages, reply], error: null, travel: staged ? { storyId: story.id, messageId: reply.id, toId: dest.id, at: Date.now() } : null });
      await saveLeaf();
      const written = await generate(reply, "new", false, travelCue(from, dest.title, dest.content));
      if (!written || get().activeStoryId !== story.id) {
        get().endTravel(reply.id);
        return false;
      }
      await get().updateStory({ currentLocationId: dest.id });
      // Landmarks the travel reply names already count toward the picture shown.
      await arriveAt(dest.id, reply.createdAt);
      await afterReply("", written, []);
      return true;
    },

    async swipe(messageId, direction) {
      const msgs = get().messages;
      const m = msgs.find((x) => x.id === messageId);
      if (!m || get().streamingId) return;
      const isLast = msgs.at(-1)?.id === m.id;
      const next = m.activeSwipe + direction;
      if (next >= m.swipes.length) {
        if (isLast && m.role === "assistant") await get().regenerate();
        return;
      }
      if (next < 0) return;
      const updated = await (await getRepo()).setActiveSwipe(m, next);
      set({ messages: get().messages.map((x) => (x.id === m.id ? updated : x)) });
    },

    async editMessage(messageId, text) {
      const m = get().messages.find((x) => x.id === messageId);
      if (!m || !text.trim()) return;
      // The editor shows only the words; the reply keeps its thoughts and expression.
      const before = m.role === "assistant" ? splitReply(rawMessageText(m)) : null;
      const edited = splitReply(text);
      let next = before?.thought && !edited.thought ? withThought(text, before.thought) : text;
      if (before?.face && !edited.face) next = withFace(next, before.face);
      // RPG choices stay too.
      if (before?.choices?.length && !edited.choices) next = withChoices(next, before.choices);
      const changed = next !== rawMessageText(m);
      // An edited message of yours is read again for [Form] switches.
      const story = activeStory();
      const formTargets = m.role === "user" && story ? storyFormTargets(story) : [];
      const idx = get().messages.findIndex((x) => x.id === m.id);
      const switched = formTargets.length ? bracketSwitches(withNote(next, m.note), formTargets, formsNow(get().messages.slice(0, idx).map(messageForms), story!.forms, formTargets)) : {};
      const stamp = Object.keys(switched).length ? { ...messageForms(m), ...switched } : undefined;
      const updated = await (await getRepo()).setMessageText(m, next, undefined, stamp);
      // Only your latest message takes over from the switcher; an older one just changes its own stretch of the story.
      const latestOwn = [...get().messages].reverse().find((x) => x.role === "user");
      if (story && stamp && latestOwn?.id === m.id) await followBrackets(story, switched);
      set({ messages: get().messages.map((x) => (x.id === m.id ? updated : x)) });
      // An edited reply was finished by hand (or rewritten): the server's cut no longer describes it.
      if (changed && get().lastReplyCut?.messageId === m.id) set({ lastReplyCut: null });
      // An edited reply is read again, so the chronicle says what it says now.
      if (changed && m.role === "assistant" && get().messages[0]?.id !== m.id) {
        await rereadReply(updated, true);
        await chronicleNow();
      }
    },

    async deleteMessage(messageId) {
      const idx = get().messages.findIndex((x) => x.id === messageId);
      if (idx < 0 || get().streamingId) return;
      const repo = await getRepo();
      const m = get().messages[idx]!;
      await repo.deleteMessage(m.id);
      // Entries written from this reply describe something that no longer happened.
      const stale = get().chronicle.filter((e) => (e.messageId ? e.messageId === m.id : e.turn === idx + 1));
      for (const e of stale) await repo.deleteChronicleEntry(e.id);
      // What followed it, on any branch, now follows the message before it (see Repo.deleteMessage).
      const parentId = get().allMessages.find((x) => x.id === m.id)?.parentId ?? null;
      const allMessages = get().allMessages.filter((x) => x.id !== m.id).map((x) => (x.parentId === m.id ? { ...x, parentId } : x));
      set({
        allMessages,
        messages: get().messages.filter((x) => x.id !== m.id).map((x) => (x.parentId === m.id ? { ...x, parentId } : x)),
        allChronicle: get().allChronicle.filter((e) => !stale.includes(e)),
      });
      await saveLeaf();
      const key = branchScenesKey(m.storyId);
      const scenes = parseBranchScenes(await repo.getSetting(key));
      if (scenes[m.id] !== undefined) await repo.setSetting(key, JSON.stringify(pruneScenes(scenes, allMessages)));
    },

    async branchFrom(messageId) {
      const story = activeStory();
      const msgs = get().messages;
      const m = msgs.find((x) => x.id === messageId);
      const back = msgs.at(-1);
      if (!story || !m || !back || get().streamingId) return;
      // Already at the end of the branch, only a player's message still waiting for its reply gets one.
      if (back.id !== m.id) await showBranch(m.id, back.id);
      if (m.role !== "user") return;
      // From the player's own message, the branch starts with a new reply to it.
      const reply = await (await getRepo()).addMessage(story.id, "assistant", "", m.id);
      set({ messages: [...get().messages, reply], error: null });
      await saveLeaf();
      const written = await generate(reply, "new", get().hiddenReroll);
      await refresh.stories();
      if (written) await afterReply(messageText(m), written, []);
    },

    async switchBranch(messageId, direction) {
      if (get().streamingId) return;
      const all = get().allMessages;
      const spot = branchSpot(messageId, all);
      const next = spot.siblings[spot.index + direction];
      if (next) await showBranch(newestUnder(next, all));
    },

    async cancelBranch() {
      const last = get().messages.at(-1);
      if (!last || get().streamingId) return;
      await showBranch(get().forkReturnId ?? newestUnder(last.id, get().allMessages));
    },

    async saveChronicleEntry(e) {
      await (await getRepo()).saveChronicleEntry(e);
      const others = get().allChronicle.filter((x) => x.id !== e.id);
      set({ allChronicle: [...others, e].sort((a, b) => a.turn - b.turn) });
    },

    async saveRecapText(text) {
      const story = activeStory();
      if (!story) return;
      const recap = get().recap;
      const trimmed = text.trim();
      if (recap && trimmed === recap.text) return;
      const repo = await getRepo();
      if (recap && !trimmed) {
        // Cleared: the branch goes back to the recap before it, if any.
        await repo.deleteRecap(recap.id);
        set({ allRecaps: get().allRecaps.filter((r) => r.id !== recap.id) });
        return;
      }
      if (!trimmed) return;
      const next: Recap = recap ? { ...recap, text: trimmed } : { id: newId(), storyId: story.id, uptoTurn: 0, text: trimmed };
      await repo.saveRecap(next);
      set({ allRecaps: [...get().allRecaps.filter((r) => r.id !== next.id), next] });
    },

    async refreshRecap() {
      if (get().streamingId) return;
      const storyId = get().activeStoryId;
      try {
        await updateRecap(true);
      } catch (err) {
        if (get().activeStoryId === storyId) set({ error: `Recap update failed: ${describe(err)}` });
      } finally {
        set({ busy: null });
      }
    },

    async saveSheetLine(field, text) {
      const story = activeStory();
      if (!story) return;
      const value = cleanLine(text, field);
      const repo = await getRepo();
      const pins = get().sheetPins;
      if (pins[field]) {
        // A pinned line: the pin is what changes. Emptied, it's unpinned.
        const next = { ...pins };
        if (value) next[field] = value;
        else delete next[field];
        set({ sheetPins: next });
        await repo.setSetting(sheetPinsKey(story.id), JSON.stringify(next));
        return;
      }
      const sheet = get().sheet;
      if ((sheet?.lines[field] ?? "") === value) return;
      const lines = fitSheet({ ...(sheet?.lines ?? {}), [field]: value });
      if (!value) delete lines[field];
      const changed = (sheet?.changed ?? []).filter((f) => f !== field);
      // With no sheet yet on this branch, the player's starts one, tied to the message on show.
      const last = get().messages.at(-1);
      const next: SceneSheet = sheet
        ? { ...sheet, lines, changed }
        : { id: newId(), storyId: story.id, turn: get().messages.length, ...(last ? { messageId: last.id, swipe: last.activeSwipe } : {}), lines, changed };
      await repo.saveSheet(next);
      set({ allSheets: [...get().allSheets.filter((x) => x.id !== next.id), next] });
    },

    async toggleSheetPin(field) {
      const story = activeStory();
      if (!story) return;
      const pins = { ...get().sheetPins };
      if (pins[field]) delete pins[field];
      else {
        const now = get().sheet?.lines[field]?.trim();
        if (!now) return;
        pins[field] = now;
      }
      set({ sheetPins: pins });
      await (await getRepo()).setSetting(sheetPinsKey(story.id), JSON.stringify(pins));
    },

    async deleteChronicleEntry(id) {
      await (await getRepo()).deleteChronicleEntry(id);
      set({ allChronicle: get().allChronicle.filter((e) => e.id !== id) });
    },

    stop() {
      if (get().streamingId === PENDING_STREAM) pendingSendStopped = true;
      // Stop is a pause for Theater too: retire the run so its loop exits at
      // the next check. Whatever had been typed into the player's box is KEPT
      // for the takeover — you interrupted a sentence, you get to finish or
      // delete it, not lose it (the view picks it up into the composer).
      if (get().theater) {
        theaterRun++;
        set({ theater: false });
      }
      abort?.abort();
      impersonateAbort?.abort();
      backgroundAbort?.abort();
      stagingAbort?.abort();
      planAbort?.abort();
    },

    async campaignSend(text) {
      if (get().campaignStreaming || !text.trim()) return;
      set({ campaign: { ...get().campaign, messages: [...get().campaign.messages, { role: "user", content: text.trim() }] } });
      await saveCampaign();
      await campaignReply();
    },

    async campaignReroll() {
      const msgs = get().campaign.messages;
      // The greeting (and a sequel chat's opening messages) are the app's own and can't be rewritten.
      if (get().campaignStreaming || get().campaignFilling || msgs.at(-1)?.role !== "assistant" || msgs.at(-2)?.role !== "user") return;
      set({ campaign: { ...get().campaign, messages: msgs.slice(0, -1) } });
      await campaignReply();
    },

    campaignStop() {
      campaignAbort?.abort();
      if (get().campaignFilling) fillStopped = sequelChatRun;
    },

    async saveCampaignCard(card) {
      const cards = get().campaign.cards;
      const next = cards.some((c) => c.id === card.id) ? cards.map((c) => (c.id === card.id ? card : c)) : [...cards, card];
      set({ campaign: { ...get().campaign, cards: next } });
      await saveCampaign();
    },

    async campaignAddCharacter(characterId) {
      const c = get().characters.find((x) => x.id === characterId);
      if (!c || get().campaign.cards.some((x) => x.libraryId === characterId)) return;
      const card = libraryCampaignCard(c, get().campaign.cards, newId());
      set({ campaign: { ...get().campaign, cards: [...get().campaign.cards, card] } });
      await saveCampaign();
      // Lacy hears about it from the player, so she can ask about campaign-specific details.
      const role = ROLE_LABELS[card.role ?? "main"].toLowerCase();
      if (get().campaignStreaming) return;
      await get().campaignSend(`I've brought ${c.name} in from my characters as a ${role}.`);
    },

    async setCampaignDraftId(raw) {
      set({ campaign: { ...get().campaign, campaignId: raw } });
      await saveCampaign();
    },

    async deleteCampaignCard(id) {
      set({ campaign: { ...get().campaign, cards: get().campaign.cards.filter((c) => c.id !== id) } });
      await saveCampaign();
    },

    async resetCampaign() {
      campaignAbort?.abort();
      sequelChatRun++;
      const wasSequel = !!get().campaign.sequel;
      set({ campaign: wasSequel ? await unshelveCampaign() : emptyCampaign(), campaignFilling: null });
      await saveCampaign();
    },

    async startSequelChat() {
      const story = activeStory();
      if (!story) return;
      campaignAbort?.abort();
      const { characters, cards, storyCardIds, cast } = get();
      const attached = new Set(storyCardIds);
      const subjects = sequelSubjects({ mainId: story.characterId, playerId: story.personaId, cast, characters, cards: cards.filter((c) => attached.has(c.id)), isNarrator });
      const src = sequelSource();
      const carried: Partial<Record<SequelPart, string>> = {};
      for (const c of cards) if (c.sequelPart && attached.has(c.id) && c.content.trim()) carried[c.sequelPart] = c.content;
      const carriedCards = subjects.map((x) => {
        if (x.kind !== "character") return carriedCard(x);
        const c = characters.find((y) => y.id === x.id);
        const entry = cast.find((e) => e.characterId === x.id);
        return carriedCard(x, { personality: c?.personality ?? "", side: c?.side ?? "", keywords: x.role === "side" ? [x.name, ...(entry?.keywords ?? [])] : [] });
      });
      await shelveCampaign();
      const title = sequelTitle(story.title);
      sequelChatRun++;
      set({ campaign: sequelChatDraft({ originalId: story.id, originalTitle: story.title, title, carried: carriedCards }), view: { name: "campaign" } });
      await saveCampaign();
      await fillSequelChat(subjects, src, carried);
    },

    async setCampaignSequelTitle(title) {
      const c = get().campaign;
      if (!c.sequel) return;
      set({ campaign: { ...c, sequel: { ...c.sequel, title } } });
      await saveCampaign();
    },

    async sequelToChat() {
      const sq = get().sequel;
      if (!sq || sq.writing) return;
      sequelRun++;
      const { characters, cast } = get();
      const carriedCards = sequelSubjectsNow.map((x) => {
        const item = sq.items.find((i) => i.subjectId === x.id);
        const c = characters.find((y) => y.id === x.id);
        const entry = cast.find((e) => e.characterId === x.id);
        const card = x.kind === "character" ? carriedCard(x, { personality: c?.personality ?? "", side: c?.side ?? "", keywords: x.role === "side" ? [x.name, ...(entry?.keywords ?? [])] : [] }) : carriedCard(x);
        return item?.keep && item.text.trim() ? { ...card, details: item.text.trim() } : card;
      });
      const parts: Partial<Record<SequelPart, string>> = {};
      for (const p of sq.parts) if (p.keep && p.text.trim()) parts[p.part] = p.text.trim();
      await shelveCampaign();
      sequelChatRun++;
      const draft = sequelChatDraft({ originalId: sq.originalId, originalTitle: sq.originalTitle, title: sq.title, campaignId: sq.campaignId, carried: carriedCards, parts });
      set({ campaign: { ...draft, messages: presentationMessages(draft.cards, sq.originalTitle, sq.title) }, sequel: null, campaignFilling: null, view: { name: "campaign" } });
      await saveCampaign();
    },

    async genreSend(text) {
      if (get().genreStreaming || !text.trim()) return;
      set({ genreChat: { ...get().genreChat, messages: [...get().genreChat.messages, { role: "user", content: text.trim() }] } });
      await saveGenreChat();
      await genreReply();
    },

    async genreReroll() {
      const msgs = get().genreChat.messages;
      // Only Lacy's written replies, which answer the player, can be rerolled; not the greeting or the app's "Let's work on…" line.
      if (get().genreStreaming || msgs.at(-1)?.role !== "assistant" || msgs.at(-2)?.role !== "user") return;
      set({ genreChat: { ...get().genreChat, messages: msgs.slice(0, -1) } });
      await genreReply();
    },

    genreStop() {
      genreAbort?.abort();
    },

    async saveGenreDraftCard(card) {
      const cards = get().genreChat.cards;
      const next = cards.some((c) => c.id === card.id) ? cards.map((c) => (c.id === card.id ? card : c)) : [...cards, card];
      set({ genreChat: { ...get().genreChat, cards: next } });
      await saveGenreChat();
    },

    async deleteGenreDraftCard(id) {
      set({ genreChat: { ...get().genreChat, cards: get().genreChat.cards.filter((c) => c.id !== id) } });
      await saveGenreChat();
    },

    async saveGenreToLibrary(id) {
      const draft = get().genreChat.cards.find((c) => c.id === id);
      if (!draft?.content.trim()) return;
      const updating = !!draft.savedId && get().cards.some((c) => c.id === draft.savedId);
      const card = genreCardFrom(draft, get().cards, newId);
      await get().saveCard(card);
      await get().saveGenreDraftCard({ ...draft, title: card.title, savedId: card.id });
      set({
        notice: {
          text: updating ? `Updated ${card.title} in your genres.` : `Saved ${card.title} to your genres. Pick it under Genre in a story's Scene pane.`,
          actions: [{ label: "Open card", run: () => get().setView({ name: "cards", id: card.id, filter: "genre" }) }],
        },
      });
    },

    async refineGenre(cardId) {
      const card = get().cards.find((c) => c.id === cardId && c.type === "genre");
      if (!card) return;
      if (get().genreStreaming) get().genreStop();
      set({ genreChat: withLibraryGenre(get().genreChat, card, newId), view: { name: "genreChat" } });
      await saveGenreChat();
    },

    async resetGenreChat() {
      genreAbort?.abort();
      set({ genreChat: emptyGenreDraft() });
      await saveGenreChat();
    },

    async createCampaign() {
      const plan = campaignPlan(get().campaign.cards);
      if (!plan.cards.length && !plan.character && !plan.opening && !plan.player && !plan.sides.length) return;
      if (get().campaignStreaming) get().campaignStop();
      const repo = await getRepo();
      const typed = get().campaign.campaignId?.trim() ?? "";
      const taken = typed ? campaignIdProblem(typed, null, get().stories) : null;
      if (taken) {
        set({ error: `${taken} Pick another campaign ID, or clear it to have one made from the title.` });
        return;
      }
      const campaignId = draftCampaignId(get().campaign, takenCampaignIds());
      const notes: string[] = [];
      if (get().campaign.sequel) {
        await createSequelFromChat(campaignId, notes);
        return;
      }
      const { save, withSide } = await campaignSaver(campaignId, notes);
      // The one the player plays.
      let player: Character | null = null;
      if (plan.player) {
        player = await withSide(await save(plan.player));
        if (!get().defaultPersonaId) await get().setDefaultPersona(player.id);
      }
      const personaId = player?.id ?? (get().characters.some((c) => c.id === get().defaultPersonaId) ? get().defaultPersonaId : null);
      let storyId: string;
      if (plan.character?.libraryId) {
        // A main character from the library keeps their own card and greeting; the campaign's
        // cards and opening go to the story instead.
        const character = await save(plan.character);
        storyId = await narratorStory(plan, player?.id ?? null, campaignId, character.id);
        await addCampaignMains(storyId, plan.mains, true, save);
      } else if (plan.character) {
        // The first main character owns the cards, like an imported card's lorebook: every
        // story started with it gets them, starts in its first location, and opens with the
        // opening scene as its greeting. The other main characters join as equals.
        const character = await save(plan.character, plan.cards);
        storyId = (await repo.createStory(plan.title, { characterId: character.id, personaId: player?.id ?? null, campaignId })).id;
        await addCampaignMains(storyId, plan.mains, true, save);
      } else {
        storyId = await narratorStory(plan, personaId, campaignId);
      }
      // Side characters are saved as characters and join the story's side list.
      for (const side of plan.sides) {
        const made = await withSide(await save(side.character));
        await repo.saveCastEntry(storyId, { characterId: made.id, activation: "keyword", keywords: side.keywords, priority: 0 });
      }
      await absorbNpcCards();
      await Promise.all([refresh.library(), refresh.stories()]);
      set({ campaign: emptyCampaign() });
      await saveCampaign();
      await get().openStory(storyId);
      // Only characters made here are new to the library; ones brought in from it were already there.
      const people = [plan.character, ...plan.mains, ...plan.sides.map((x) => x.character), plan.player].filter((p) => p && !p.libraryId).length;
      const as = player ? ` You're playing as ${player.name}.` : "";
      set({
        notice: {
          text: `Created "${plan.title}"${[plan.cards.length ? `${plan.cards.length} card${plan.cards.length === 1 ? "" : "s"}` : "", people ? `${people} character${people === 1 ? "" : "s"} (saved to your characters)` : ""].filter(Boolean).reduce((t, part, i) => `${t}${i ? " and " : " with "}${part}`, "")}.${as}${notes.length ? ` ${notes.join(" ")}` : ""}`,
          ...(player ? { actions: [{ label: `Open ${player.name}'s card`, run: () => get().setView({ name: "character", id: player.id }) }] } : {}),
        },
      });
    },

    async startSequel() {
      const story = activeStory();
      if (!story) return;
      const { characters, cards, storyCardIds, cast } = get();
      const attached = new Set(storyCardIds);
      const subjects = sequelSubjects({
        mainId: story.characterId,
        playerId: story.personaId,
        cast,
        characters,
        cards: cards.filter((c) => attached.has(c.id)),
        isNarrator,
      });
      const title = sequelTitle(story.title);
      sequelRun++;
      set({
        sequel: {
          originalId: story.id,
          originalTitle: story.title,
          title,
          campaignId: uniqueCampaignId(campaignIdFrom(title), takenCampaignIds()),
          opening: "",
          items: subjects.map((x) => ({ subjectId: x.id, kind: x.kind, name: x.name, text: "", keep: true, written: false, ...(x.role ? { role: x.role } : {}) })),
          parts: SEQUEL_PARTS.map((part) => ({ part, text: "", keep: true, written: false })),
          writing: null,
        },
        view: { name: "sequel" },
      });
      sequelSubjectsNow = subjects;
      sequelSourceNow = sequelSource();
      sequelCarriedNow = {};
      for (const c of cards) if (c.sequelPart && attached.has(c.id) && c.content.trim()) sequelCarriedNow[c.sequelPart] = c.content;
      const run = sequelRun;
      // The story so far, relationships and open threads first, then each character and card.
      for (const part of SEQUEL_PARTS) {
        if (run !== sequelRun || !get().sequel) return;
        await writeSequelPart(part, run);
      }
      for (const subject of subjects) {
        if (run !== sequelRun || !get().sequel) return;
        await writeSequelItem(subject, run);
      }
      if (run === sequelRun && get().sequel) set({ sequel: { ...get().sequel!, writing: null } });
    },

    setSequel(patch) {
      const sq = get().sequel;
      if (sq) set({ sequel: { ...sq, ...patch } });
    },

    setSequelItem(subjectId, patch) {
      const sq = get().sequel;
      if (sq) set({ sequel: { ...sq, items: sq.items.map((i) => (i.subjectId === subjectId ? { ...i, ...patch, ...(patch.text?.trim() ? { unchanged: false } : {}) } : i)) } });
    },

    setSequelPart(part, patch) {
      const sq = get().sequel;
      if (sq) set({ sequel: { ...sq, parts: sq.parts.map((p) => (p.part === part ? { ...p, ...patch, ...(patch.text?.trim() ? { unchanged: false } : {}) } : p)) } });
    },

    async rewriteSequelPart(part) {
      if (!get().sequel || get().sequel!.writing) return;
      await writeSequelPart(part, sequelRun);
      if (get().sequel) set({ sequel: { ...get().sequel!, writing: null } });
    },

    async rewriteSequelItem(subjectId) {
      const subject = sequelSubjectsNow.find((x) => x.id === subjectId);
      if (!subject || !get().sequel || get().sequel!.writing) return;
      await writeSequelItem(subject, sequelRun, true);
      if (get().sequel) set({ sequel: { ...get().sequel!, writing: null } });
    },

    stopSequel() {
      sequelRun++;
      const sq = get().sequel;
      const stopped = <T extends { written: boolean }>(i: T): T => (i.written ? i : { ...i, written: true, error: "Stopped before it was written." });
      if (sq) set({ sequel: { ...sq, writing: null, items: sq.items.map(stopped), parts: sq.parts.map(stopped) } });
    },

    cancelSequel() {
      sequelRun++;
      set({ sequel: null, view: { name: "chat" } });
    },

    async createSequel() {
      const sq = get().sequel;
      if (!sq) return;
      const problem = campaignIdProblem(sq.campaignId, null, get().stories);
      if (problem) {
        set({ error: `${problem} Pick another campaign ID for the sequel.` });
        return;
      }
      sequelRun++;
      const repo = await getRepo();
      const original = get().stories.find((x) => x.id === sq.originalId);
      const story = await repo.createSequelStory(sq.originalId, {
        title: sq.title.trim() || sequelTitle(sq.originalTitle),
        campaignId: sq.campaignId,
        opening: sq.opening,
        // The open branch's location, which may differ from the story's.
        ...(original ? { currentLocationId: original.currentLocationId, currentGenreId: original.currentGenreId } : {}),
      });
      if (!story) {
        set({ error: "The original story is gone, so the sequel can't be made." });
        return;
      }
      let added = 0;
      for (const item of sq.items) {
        if (!item.keep || !item.text.trim()) continue;
        if (item.kind === "character") {
          const c = await repo.getCharacter(item.subjectId);
          if (!c) continue;
          await repo.saveCharacter({ ...c, campaignDetails: withSequelDetail(c.campaignDetails, story.campaignId, item.text, newId) });
        } else {
          const c = (await repo.listCards()).find((x) => x.id === item.subjectId);
          if (!c) continue;
          await repo.saveCard({ ...c, campaignDetails: withSequelDetail(c.campaignDetails, story.campaignId, item.text, newId) });
        }
        added++;
      }
      // Its own recap, relationships and open threads: new cards, attached to the sequel only.
      const made: string[] = [];
      for (const p of sq.parts) {
        if (!p.keep || !p.text.trim()) continue;
        const card = { id: newId(), ...sequelPartCard(p.part, p.text, sq.originalTitle) };
        await repo.saveCard(card);
        await repo.setStoryCard(story.id, card.id, true);
        made.push(card.title);
      }
      await Promise.all([refresh.library(), refresh.stories()]);
      set({ sequel: null });
      await get().openStory(story.id);
      const parts = made.length ? ` Its own ${made.length === 1 ? "card" : "cards"}: ${made.map((t) => `"${t}"`).join(", ")}, sent with every reply.` : "";
      set({
        notice: {
          text: `Created "${story.title}", a sequel to "${sq.originalTitle}" (campaign ID ${story.campaignId})${added ? `, with ${added} sequel detail ${added === 1 ? "entry" : "entries"} on its characters and cards` : ""}.${parts} The original is unchanged.`,
          actions: [{ label: `Open "${sq.originalTitle}"`, run: () => void get().openStory(sq.originalId) }],
        },
      });
    },
  };

  /** What the open story left behind, for the sequel's details: along the open branch. */
  function sequelSource(): SequelSource {
    const story = activeStory()!;
    const { characters, messages, chronicle, recap } = get();
    const player = characters.find((c) => c.id === story.personaId);
    const main = characters.find((c) => c.id === story.characterId);
    const teller = main && !isNarrator(main.id) ? main.name : "Story";
    return {
      title: story.title,
      campaignId: story.campaignId,
      playerName: player?.name ?? "",
      mainName: main && !isNarrator(main.id) ? main.name : "",
      recap: recap?.text ?? "",
      entries: chronicle,
      messages: messages.map((m) => ({ speaker: m.role === "user" ? player?.name || "Player" : teller, text: messageText(m) })),
    };
  }

  /** Writes one of the sequel's own cards with the model: its text, or why it couldn't. */
  async function composePart(part: SequelPart, src: SequelSource, title: string, people: string[], carried?: string): Promise<{ text: string; error?: string }> {
    if (!get().profiles.find((p) => p.id === get().activeProfileId)?.model) return { text: "", error: "No model is connected" };
    try {
      return { text: cleanSequelPart(await backgroundCall(sequelPartTurns(part, src, title, people, carried), 700, 0.4), part) };
    } catch (err) {
      return { text: "", error: describe(err) };
    }
  }

  /** Writes one character's or card's sequel details with the model; empty when nothing changed. */
  async function composeItem(subject: SequelSubject, src: SequelSource, title: string): Promise<{ text: string; error?: string }> {
    if (!needsSequelDetail(subject, src)) return { text: "" };
    if (!get().profiles.find((p) => p.id === get().activeProfileId)?.model) return { text: "", error: "No model is connected" };
    try {
      return { text: cleanSequelDetail(await backgroundCall(sequelDetailTurns(subject, src, title), 600, 0.4), subject.name) };
    } catch (err) {
      return { text: "", error: describe(err) };
    }
  }

  /** Puts a Quick start campaign in progress aside while the chat plans a sequel. */
  async function shelveCampaign() {
    const now = get().campaign;
    if (now.sequel || (now.messages.length <= 1 && !now.cards.length)) return;
    await (await getRepo()).setSetting(CAMPAIGN_SHELVED, JSON.stringify(now));
  }

  /** The campaign put aside for a sequel, or a fresh one; it's taken off the shelf. */
  async function unshelveCampaign(): Promise<CampaignDraft> {
    const repo = await getRepo();
    const raw = await repo.getSetting(CAMPAIGN_SHELVED);
    if (raw) await repo.setSetting(CAMPAIGN_SHELVED, "");
    return readCampaign(raw || null);
  }

  /**
   * Opens a sequel chat: writes the sequel's own cards and each carried
   * character's and card's details, presenting each as Lacy's message as it
   * comes, then asks what to change. Stop presents what's written so far.
   */
  async function fillSequelChat(subjects: SequelSubject[], src: SequelSource, carried: Partial<Record<SequelPart, string>>) {
    const run = sequelChatRun;
    const alive = () => run === sequelChatRun && !!get().campaign.sequel;
    const stopped = () => fillStopped === run;
    const say = (content: string) => set({ campaign: { ...get().campaign, messages: [...get().campaign.messages, { role: "assistant", content }] } });
    const putCard = (match: (c: CampaignCard) => boolean, patch: Partial<CampaignCard>) =>
      set({ campaign: { ...get().campaign, cards: get().campaign.cards.map((c) => (match(c) ? { ...c, ...patch } : c)) } });
    const title = () => get().campaign.sequel?.title ?? "";
    const originalTitle = src.title;
    const people = ledgerPeople(subjects);
    const failed: string[] = [];
    try {
      for (const part of SEQUEL_PARTS) {
        if (!alive() || stopped()) break;
        set({ campaignFilling: `Writing ${SEQUEL_PART_INFO[part].label === "Previously on…" ? "the recap" : SEQUEL_PART_INFO[part].label.toLowerCase()}…` });
        const r = await composePart(part, src, title(), people, carried[part]);
        if (!alive()) break;
        if (r.error) failed.push(`${SEQUEL_PART_INFO[part].label} (${r.error})`);
        putCard((c) => c.sequelPart === part, { content: r.text });
        const msg = r.error && part !== "recap" ? null : partMessage(part, r.text, originalTitle);
        if (msg) say(msg);
        await saveCampaign();
      }
      for (const [i, subject] of subjects.entries()) {
        if (!alive() || stopped()) break;
        set({ campaignFilling: `Writing what changed for ${subject.name}… (${i + 1} of ${subjects.length})` });
        const r = await composeItem(subject, src, title());
        if (!alive()) break;
        if (r.error) failed.push(`${subject.name} (${r.error})`);
        if (r.text) putCard((c) => c.libraryId === subject.id && !c.sequelPart, { details: r.text });
      }
      if (!alive()) return;
      say(detailsMessage(get().campaign.cards, originalTitle));
      if (stopped()) say("I stopped there, so some sequel details weren't written. Ask me to write any of them, or write them on the right.");
      if (failed.length) say(`I couldn't write these: ${failed.join("; ")}. Ask me to try them in the chat, or write them on the right.`);
      say(askMessage());
    } finally {
      if (run === sequelChatRun) {
        set({ campaignFilling: null });
        await saveCampaign();
      }
    }
  }

  /**
   * Makes the sequel a sequel chat planned: copies the original's cast and
   * cards as Create sequel does, then follows the draft: the cast by its
   * roles, the sequel details on each carried character and card, its own
   * three cards, new characters and cards, and the opening.
   */
  async function createSequelFromChat(campaignId: string, notes: string[]) {
    const draft = get().campaign;
    const sq = draft.sequel!;
    const repo = await getRepo();
    const original = get().stories.find((x) => x.id === sq.originalId);
    const known = new Set(get().characters.map((c) => c.id));
    const plan = sequelChatPlan(draft, (id) => known.has(id));
    const story = await repo.createSequelStory(sq.originalId, {
      title: sq.title.trim() || sequelTitle(sq.originalTitle),
      campaignId,
      opening: plan.opening,
      ...(original ? { currentLocationId: original.currentLocationId, currentGenreId: original.currentGenreId } : {}),
    });
    if (!story) {
      set({ error: "The original story is gone, so the sequel can't be made." });
      return;
    }
    const { save, withSide } = await campaignSaver(story.campaignId, notes);
    const idOf = async (r: { id: string } | { planned: PlannedCharacter }, side = false) => {
      if ("id" in r) return side ? (await withSide((await repo.getCharacter(r.id))!)).id : r.id;
      const c = await save(r.planned);
      return (side ? await withSide(c) : c).id;
    };
    // The cast, as the draft has it.
    const copied = await repo.listCast(story.id);
    const mains: string[] = [];
    for (const m of plan.mains) mains.push(await idOf(m));
    const player = plan.player ? await idOf(plan.player, true) : null;
    const sides: { id: string; keywords: string[] }[] = [];
    for (const x of plan.sides) sides.push({ id: await idOf(x, true), keywords: x.keywords });
    // A story the Narrator tells keeps the Narrator, with every main character beside it.
    const narrated = !original || isNarrator(original.characterId);
    const first = narrated ? (original?.characterId ?? NARRATOR_ID) : (mains[0] ?? NARRATOR_ID);
    for (const e of copied) await repo.removeCastEntry(story.id, e.characterId);
    for (const id of mains.filter((m) => m !== first)) {
      const was = copied.find((e) => e.characterId === id);
      await repo.saveCastEntry(story.id, { characterId: id, role: "main", activation: "always", keywords: [], priority: was?.priority ?? 0 });
    }
    for (const x of sides) {
      if (x.id === first || mains.includes(x.id) || x.id === player) continue;
      const was = copied.find((e) => e.characterId === x.id && e.role !== "main");
      await repo.saveCastEntry(story.id, was ? { ...was, keywords: x.keywords } : { characterId: x.id, activation: "keyword", keywords: x.keywords, priority: 0 });
    }
    await repo.updateStory(story.id, { characterId: first, personaId: player });
    // Sequel details on carried characters and cards (new characters got theirs when saved).
    let added = 0;
    const allCards = await repo.listCards();
    for (const d of plan.details) {
      if (d.character) {
        const c = await repo.getCharacter(d.id);
        if (!c) continue;
        await repo.saveCharacter({ ...c, campaignDetails: addCampaignTo(c.campaignDetails, story.campaignId, d.reuse, d.text.slice(0, SEQUEL_DETAIL_LIMIT), newId) });
      } else {
        const c = allCards.find((x) => x.id === d.id);
        if (!c) continue;
        await repo.saveCard({ ...c, campaignDetails: addCampaignTo(c.campaignDetails, story.campaignId, d.reuse, d.text.slice(0, SEQUEL_DETAIL_LIMIT), newId) });
        // A card from the library that the original didn't have joins the sequel.
        await repo.setStoryCard(story.id, c.id, true);
      }
      added++;
    }
    for (const id of plan.droppedCards) await repo.setStoryCard(story.id, id, false);
    // New cards, the first new location being where the sequel starts.
    let start: string | null = null;
    for (const [i, c] of plan.cards.entries()) {
      const id = newId();
      await repo.saveCard({ ...c, id });
      await repo.setStoryCard(story.id, id, true);
      if (i === plan.startIndex) start = id;
      if (c.type === "genre") await repo.updateStory(story.id, { currentGenreId: id });
    }
    const dropped = new Set(plan.droppedCards);
    if (start) await repo.updateStory(story.id, { currentLocationId: start });
    else if (story.currentLocationId && dropped.has(story.currentLocationId)) await repo.updateStory(story.id, { currentLocationId: null });
    if (story.currentGenreId && dropped.has(story.currentGenreId) && !plan.cards.some((c) => c.type === "genre")) await repo.updateStory(story.id, { currentGenreId: null });
    // Its own recap, relationships and open threads.
    const made: string[] = [];
    for (const p of plan.parts) {
      const card = { id: newId(), ...sequelPartCard(p.part, p.text, sq.originalTitle) };
      await repo.saveCard(card);
      await repo.setStoryCard(story.id, card.id, true);
      made.push(card.title);
    }
    await absorbNpcCards();
    await Promise.all([refresh.library(), refresh.stories()]);
    sequelChatRun++;
    set({ campaign: await unshelveCampaign(), campaignFilling: null });
    await saveCampaign();
    await get().openStory(story.id);
    const fresh = plan.cards.length + [...plan.mains, plan.player, ...plan.sides].filter((r) => r && "planned" in r).length;
    set({
      notice: {
        text: `Created "${story.title}", a sequel to "${sq.originalTitle}" (campaign ID ${story.campaignId})${added ? `, with ${added} sequel detail ${added === 1 ? "entry" : "entries"}` : ""}${made.length ? `, ${made.length} sequel ${made.length === 1 ? "card" : "cards"} of its own` : ""}${fresh ? ` and ${fresh} new ${fresh === 1 ? "card or character" : "cards and characters"}` : ""}. The original is unchanged.${notes.length ? ` ${notes.join(" ")}` : ""}`,
        actions: [{ label: `Open "${sq.originalTitle}"`, run: () => void get().openStory(sq.originalId) }],
      },
    });
  }

  /** Writes the sequel's recap, relationships or open threads with the model. */
  async function writeSequelPart(part: SequelPart, run: number) {
    const src = sequelSourceNow;
    const sq = get().sequel;
    if (!src || !sq) return;
    const put = (patch: Partial<SequelPartItem>) => {
      const now = get().sequel;
      if (run !== sequelRun || !now) return;
      set({ sequel: { ...now, parts: now.parts.map((p) => (p.part === part ? { ...p, ...patch } : p)) } });
    };
    if (!get().profiles.find((p) => p.id === get().activeProfileId)?.model) {
      put({ written: true, error: "No model is connected, so this wasn't written. Write it yourself, or connect a model in Settings and press Write again." });
      return;
    }
    set({ sequel: { ...sq, writing: partKey(part) } });
    put({ error: undefined });
    try {
      const raw = await backgroundCall(sequelPartTurns(part, src, get().sequel?.title ?? "", ledgerPeople(sequelSubjectsNow), sequelCarriedNow[part]), 700, 0.4);
      const text = cleanSequelPart(raw, part);
      put({ written: true, text, unchanged: !text, error: undefined });
    } catch (err) {
      put({ written: true, error: `Couldn't write this: ${describe(err)}.` });
    }
  }

  /** Writes one character's or card's sequel details with the model, or marks it untouched. */
  async function writeSequelItem(subject: SequelSubject, run: number, force = false) {
    const src = sequelSourceNow;
    const sq = get().sequel;
    if (!src || !sq) return;
    const put = (patch: Partial<SequelItem>) => {
      const now = get().sequel;
      if (run !== sequelRun || !now) return;
      set({ sequel: { ...now, items: now.items.map((i) => (i.subjectId === subject.id ? { ...i, ...patch } : i)) } });
    };
    if (!force && !needsSequelDetail(subject, src)) {
      put({ written: true, unchanged: true });
      return;
    }
    if (!get().profiles.find((p) => p.id === get().activeProfileId)?.model) {
      put({ written: true, error: "No model is connected, so this wasn't written. Write it yourself, or connect a model in Settings and press Write again." });
      return;
    }
    set({ sequel: { ...sq, writing: subject.id } });
    put({ error: undefined });
    try {
      const raw = await backgroundCall(sequelDetailTurns(subject, src, get().sequel?.title ?? ""), 600, 0.4);
      const text = cleanSequelDetail(raw, subject.name);
      put({ written: true, text, unchanged: !text, error: undefined });
    } catch (err) {
      put({ written: true, error: `Couldn't write this: ${describe(err)}.` });
    }
  }
});

/** Reads a saved campaign, falling back to a fresh one if it's missing or damaged. */
function readCampaign(raw: string | null): CampaignDraft {
  if (!raw) return emptyCampaign();
  try {
    const parsed = JSON.parse(raw) as Partial<CampaignDraft>;
    if (!Array.isArray(parsed.messages) || !Array.isArray(parsed.cards)) return emptyCampaign();
    return {
      messages: parsed.messages.length ? parsed.messages : emptyCampaign().messages,
      cards: parsed.cards.map(normalizeCampaignCard),
      ...(typeof parsed.campaignId === "string" && parsed.campaignId ? { campaignId: parsed.campaignId } : {}),
      ...(parsed.sequel && typeof parsed.sequel.originalId === "string" ? { sequel: { ...parsed.sequel, carried: Array.isArray(parsed.sequel.carried) ? parsed.sequel.carried : [] } } : {}),
    };
  } catch {
    return emptyCampaign();
  }
}

/**
 * Whether a connection's model can see pictures, as its server last said:
 * null when it hasn't said, or was asked about another model.
 */
export function visionOf(state: Pick<State, "serverVision">, profile: Pick<ConnectionProfile, "id" | "model"> | undefined): VisionSupport {
  const known = profile ? state.serverVision[profile.id] : undefined;
  return known && known.model === profile?.model ? known.vision : null;
}

function titleFrom(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > 40 ? `${line.slice(0, 40).trimEnd()}…` : line || "New story";
}

/** Adds each connection's API key from the keychain. A key that can't be read is left out. */
async function withSavedKeys(profiles: ConnectionProfile[]): Promise<ConnectionProfile[]> {
  return Promise.all(
    profiles.map(async (p) => ({ ...p, apiKey: await apiKeys.get(p.id).catch(() => undefined) })),
  );
}

/** Carries keys already in memory over to a fresh list from the database (which never holds them). */
function keepKeys(fresh: ConnectionProfile[], known: ConnectionProfile[]): ConnectionProfile[] {
  const keys = new Map(known.map((k) => [k.id, k.apiKey])); // Later entries win.
  return fresh.map((p) => ({ ...p, apiKey: keys.get(p.id) }));
}

export function describe(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

/** The newest recap that belongs to a branch (see core/branches chronicleAlong). */
function recapAlong(recaps: Recap[], path: Message[]): Recap | null {
  const along = chronicleAlong(
    recaps.map((r) => ({ ...r, turn: r.uptoTurn })),
    path,
  );
  return latestRecap(along.map(({ turn: _turn, ...r }) => r));
}
