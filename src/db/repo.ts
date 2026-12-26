import type { ImportedCharacter } from "../core/cards/characterCard";
import type { Activation, CardType, Character, DynamicShot, Expression, NarrativeCard } from "../core/cards/types";
import { readKey, type ChronicleEntry, type ChronicleKind, type Recap } from "../core/chronicle";
import { SHEET_FIELDS, type SceneSheet, type SheetField, type SheetLines } from "../core/sceneSheet";
import { parseExpressions } from "../core/expressions";
import { parseShots } from "../core/dynamicShots";
import { parseLighting } from "../core/lighting";
import { parseTitleCard, titleCardJson } from "../core/titleCards";
import { frameJson, parseFrame, type SpriteFrame } from "../core/framing";
import { coreField, parseCoreSprites, coreJson } from "../core/coreSprites";
import { campaignDetailsJson, campaignIdFrom, normalizeCampaignId, parseCampaignDetails, renameCampaign, uniqueCampaignId } from "../core/campaignDetails";
import { formsJson, parseForms, type FormMap, type FormPicks } from "../core/forms";
import { npcKeywords, parseLink } from "../core/npcLink";
import { parseCastActivation, type CastEntry } from "../core/storyCast";
import { parseMoods, type MoodMap } from "../core/mood";
import type { MainPov } from "../core/pov";
import { NARRATOR_ID, NARRATOR_SYSTEM_PROMPT, narratorCharacter, PREVIOUS_NARRATOR_SYSTEM_PROMPTS } from "../core/narrator";
import type { BackendKind, ConnectionProfile, Role } from "../core/types";
import { DEFAULT_SAMPLERS, parseSamplers, serializeSamplers } from "../core/samplers";
import { visibleText } from "../core/thoughts";
import { eventSettingsJson, parseEventSettings } from "../core/randomEvents";
import { parseBeats, parsePlot, parseTargets, plotJson, type PlotState } from "../core/plot";
import { BACKUP_TABLES, type BackupLibrary, type BackupPlan, type BackupRows, type BackupTable, type Column, type Row } from "../core/storyBackup";
import type { Db } from "./types";

/**
 * Quotes a value as a SQL literal for transaction statements, which carry no
 * parameter binding: text has its single quotes doubled ('' is SQL's escape),
 * numbers go as themselves, booleans as 1/0, nothing as NULL. Only for values
 * the repository builds itself — generated ids, indices, JSON documents and
 * titles; ordinary queries keep their $1… binding.
 */
function lit(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  return `'${String(value).replace(/'/g, "''")}'`;
}

export interface Story {
  id: string;
  title: string;
  systemPrompt: string;
  characterId: string | null;
  /** The character the player plays (stories.player_id); null is no one. */
  personaId: string | null;
  currentLocationId: string | null;
  /** The story's current genre card, sent with every reply; null is none. */
  currentGenreId: string | null;
  authorNote: string;
  /** The player's tone for the scene; empty is Auto. */
  tone: string;
  /** Moods the player set, by character or NPC card id; missing is Auto. */
  moods: MoodMap;
  /** Whose inner thoughts the thoughts box follows, by name; empty is Auto. */
  thoughtsFocus: string;
  /** The Form the player picked, by character or NPC card id; missing is Auto. */
  forms: FormPicks;
  /** How the story refers to its Main character: "I" or third person (see core/pov). */
  mainPov: MainPov;
  /**
   * The story's campaign ID: short, readable and unique across stories. A
   * character's Campaign-Specific Details that name it are sent in this story
   * (see core/campaignDetails).
   */
  campaignId: string;
  /** The story this one is a sequel to, or null (see core/sequel). */
  prequelId: string | null;
  /** Where the story stands in its Narrative Arcs, and its tropes' pins and progress (see core/plot). */
  plot: PlotState;
  createdAt: number;
  updatedAt: number;
}

export interface NewStoryOptions {
  characterId?: string | null;
  /** The character the player plays. */
  personaId?: string | null;
  /** The campaign ID to use; missing or taken, one is made from the title (made unique). */
  campaignId?: string;
  /** The story this one continues. */
  prequelId?: string | null;
  /** The opening message in place of the main character's greetings; empty for none. */
  opening?: string;
}

/** A sequel's own settings; the rest comes from the story it continues. */
export interface SequelOptions {
  title: string;
  campaignId: string;
  /** The opening message; empty starts the sequel with the player's first message. */
  opening: string;
  /** Where the sequel starts, and its genre; the original's when left out. */
  currentLocationId?: string | null;
  currentGenreId?: string | null;
}

export interface Message {
  id: string;
  storyId: string;
  parentId: string | null;
  role: Role;
  swipes: string[];
  activeSwipe: number;
  createdAt: number;
  /**
   * The mood the player had set in the chat header for the speaker when each
   * version was written (same order as swipes; "" for none). It keeps the
   * portrait a message showed once newer messages arrive.
   */
  moods?: string[];
  /**
   * The Forms in effect when each version was written, by character or NPC
   * card id (same order as swipes). Only characters with Forms are in it.
   */
  forms?: FormMap[];
  /**
   * The Author's note a message of yours was sent with, kept only when it holds
   * *mood* or [Form] cues, so they keep working for that message as if typed in it.
   */
  note?: string;
  /** Pictures attached to a message of yours, as data URLs, for vision models to see. */
  images?: string[];
}

/** The mood saved with the message's active version, or "". */
export function messageMood(m: Message): string {
  return m.moods?.[m.activeSwipe] ?? "";
}

/** The Forms saved with the message's active version, if any. */
export function messageForms(m: Message): FormMap | undefined {
  const f = m.forms?.[m.activeSwipe];
  return f && Object.keys(f).length ? f : undefined;
}

/** The meta column for a message: only what's set. */
function metaJson(moods: string[] | undefined, forms?: FormMap[], note?: string, images?: string[]): string {
  const meta: { moods?: string[]; forms?: FormMap[]; note?: string; images?: string[] } = {};
  if (moods?.some((x) => x)) meta.moods = moods;
  if (forms?.some((f) => f && Object.keys(f).length)) meta.forms = forms;
  if (note) meta.note = note;
  if (images?.length) meta.images = images;
  return JSON.stringify(meta);
}

/** Forms lined up with swipes, padded with {}. */
function padForms(forms: FormMap[] | undefined, length: number): FormMap[] {
  return Array.from({ length }, (_, i) => forms?.[i] ?? {});
}

/** Moods lined up with swipes, padded with "". */
function padMoods(moods: string[] | undefined, length: number): string[] {
  return Array.from({ length }, (_, i) => moods?.[i] ?? "");
}

/** The text currently shown for a message, without the character's thoughts or a model's reasoning. */
export function messageText(m: Message): string {
  return visibleText(rawMessageText(m));
}

/** The stored text of the message's active version, thoughts block included. */
export function rawMessageText(m: Message): string {
  return m.swipes[m.activeSwipe] ?? "";
}

export const newId = (): string => crypto.randomUUID();

/** Data access for LAISEE. Every method is one or two small queries. */
export class Repo {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  // Connection profiles

  async listProfiles(): Promise<ConnectionProfile[]> {
    const rows = await this.db.select<ProfileRow[]>(
      "SELECT * FROM connection_profiles ORDER BY created_at",
    );
    return rows.map(toProfile);
  }

  async saveProfile(p: ConnectionProfile): Promise<void> {
    await this.db.execute(
      `INSERT INTO connection_profiles (id, name, kind, base_url, model, context_size, max_tokens, temperature, samplers, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, base_url = excluded.base_url,
         model = excluded.model, context_size = excluded.context_size, max_tokens = excluded.max_tokens,
         temperature = excluded.temperature, samplers = excluded.samplers`,
      [p.id, p.name, p.kind, p.baseUrl, p.model, p.contextSize, p.maxTokens, p.temperature, serializeSamplers(p.samplers, p.presetId), this.now()],
    );
  }

  async deleteProfile(id: string): Promise<void> {
    await this.db.execute("DELETE FROM connection_profiles WHERE id = $1", [id]);
  }

  // Settings

  async getSetting(key: string): Promise<string | null> {
    const rows = await this.db.select<{ value: string }[]>("SELECT value FROM settings WHERE key = $1", [key]);
    return rows[0]?.value ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.db.execute(
      "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      [key, value],
    );
  }

  // Stories

  async listStories(): Promise<Story[]> {
    const rows = await this.db.select<StoryRow[]>("SELECT * FROM stories ORDER BY updated_at DESC");
    return rows.map(toStory);
  }

  /**
   * Creates a story. With a character, the character's own cards are attached
   * and its greeting becomes the first message, with alternate greetings as swipes.
   */
  async createStory(title: string, options: NewStoryOptions = {}): Promise<Story> {
    const t = this.now();
    const story: Story = {
      id: newId(),
      title,
      systemPrompt: "",
      characterId: options.characterId ?? null,
      personaId: options.personaId ?? null,
      currentLocationId: null,
      currentGenreId: null,
      authorNote: "",
      tone: "",
      moods: {},
      thoughtsFocus: "",
      forms: {},
      mainPov: "third",
      campaignId: uniqueCampaignId(normalizeCampaignId(options.campaignId ?? "") || campaignIdFrom(title), await this.campaignIds()),
      prequelId: options.prequelId ?? null,
      plot: {},
      createdAt: t,
      updatedAt: t,
    };
    await this.db.execute(
      `INSERT INTO stories (id, title, system_prompt, character_id, player_id, campaign_id, prequel_id, created_at, updated_at)
       VALUES ($1, $2, '', $3, $4, $6, $7, $5, $5)`,
      [story.id, story.title, story.characterId, story.personaId, t, story.campaignId, story.prequelId],
    );
    if (story.characterId) {
      await this.db.execute(
        "INSERT INTO story_cards (story_id, card_id) SELECT $1, card_id FROM character_cards WHERE character_id = $2",
        [story.id, story.characterId],
      );
      // A character that comes with locations starts the story in its first (highest priority) one.
      const [start] = await this.db.select<{ id: string }[]>(
        `SELECT nc.id FROM narrative_cards nc JOIN character_cards cc ON cc.card_id = nc.id
         WHERE cc.character_id = $1 AND nc.type = 'location' ORDER BY nc.priority DESC, nc.created_at LIMIT 1`,
        [story.characterId],
      );
      if (start) {
        story.currentLocationId = start.id;
        await this.db.execute("UPDATE stories SET current_location_id = $2 WHERE id = $1", [story.id, start.id]);
      }
      // And with its first genre card, if it comes with one, as the story's genre.
      const [genre] = await this.db.select<{ id: string }[]>(
        `SELECT nc.id FROM narrative_cards nc JOIN character_cards cc ON cc.card_id = nc.id
         WHERE cc.character_id = $1 AND nc.type = 'genre' AND nc.activation = 'current' ORDER BY nc.priority DESC, nc.created_at LIMIT 1`,
        [story.characterId],
      );
      if (genre) {
        story.currentGenreId = genre.id;
        await this.db.execute("UPDATE stories SET current_genre_id = $2 WHERE id = $1", [story.id, genre.id]);
      }
      const character = options.opening === undefined ? await this.getCharacter(story.characterId) : null;
      const greetings = character ? [character.firstMessage, ...character.alternateGreetings].filter((g) => g.trim()) : [];
      if (greetings.length) {
        const first = await this.addMessage(story.id, "assistant", greetings[0]!, null);
        if (greetings.length > 1) {
          await this.db.execute("UPDATE messages SET swipes = $2 WHERE id = $1", [first.id, JSON.stringify(greetings)]);
        }
      }
    }
    if (options.opening?.trim()) await this.addMessage(story.id, "assistant", options.opening.trim(), null);
    return story;
  }

  /**
   * Makes a sequel to a story: a new story with its own campaign ID that
   * names the original as its prequel, with the same main character, player
   * character, main and side characters, attached cards and system prompt.
   * Nothing is copied or changed: the sequel's own Campaign-Specific Details
   * are added separately (see core/sequel). Null when the original is gone.
   */
  async createSequelStory(originalId: string, o: SequelOptions): Promise<Story | null> {
    const [row] = await this.db.select<StoryRow[]>("SELECT * FROM stories WHERE id = $1", [originalId]);
    if (!row) return null;
    const original = toStory(row);
    const story = await this.createStory(o.title.trim() || original.title, {
      characterId: original.characterId,
      personaId: original.personaId,
      campaignId: o.campaignId,
      prequelId: original.id,
      opening: o.opening,
    });
    // An earlier sequel's own recap, relationships and open threads stay with it; the new sequel gets fresh ones.
    await this.db.execute(
      `INSERT OR IGNORE INTO story_cards (story_id, card_id)
       SELECT $1, sc.card_id FROM story_cards sc JOIN narrative_cards nc ON nc.id = sc.card_id WHERE sc.story_id = $2 AND nc.sequel_part = ''`,
      [story.id, original.id],
    );
    await this.db.execute(
      `INSERT OR IGNORE INTO story_cast (story_id, character_id, role, activation, keywords, priority, created_at)
       SELECT $1, character_id, role, activation, keywords, priority, created_at FROM story_cast WHERE story_id = $2`,
      [story.id, original.id],
    );
    const fields = {
      systemPrompt: original.systemPrompt,
      currentLocationId: o.currentLocationId === undefined ? original.currentLocationId : o.currentLocationId,
      currentGenreId: o.currentGenreId === undefined ? original.currentGenreId : o.currentGenreId,
      thoughtsFocus: original.thoughtsFocus,
      mainPov: original.mainPov,
    };
    await this.updateStory(story.id, fields);
    return { ...story, ...fields };
  }

  /** The stories that continue this one, oldest first. */
  async sequelsOf(storyId: string): Promise<string[]> {
    const rows = await this.db.select<{ id: string }[]>("SELECT id FROM stories WHERE prequel_id = $1 ORDER BY created_at", [storyId]);
    return rows.map((r) => r.id);
  }

  async updateStory(
    id: string,
    fields: Partial<Pick<Story, "title" | "characterId" | "systemPrompt" | "authorNote" | "personaId" | "currentLocationId" | "currentGenreId" | "tone" | "moods" | "thoughtsFocus" | "forms" | "mainPov" | "plot">>,
  ): Promise<void> {
    const columns: Record<string, string> = {
      title: "title",
      characterId: "character_id",
      systemPrompt: "system_prompt",
      authorNote: "author_note",
      personaId: "player_id",
      currentLocationId: "current_location_id",
      currentGenreId: "current_genre_id",
      tone: "tone",
      moods: "moods",
      thoughtsFocus: "thoughts_focus",
      forms: "forms",
      mainPov: "main_pov",
      plot: "plot",
    };
    const sets: string[] = [];
    const params: unknown[] = [id];
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || !(key in columns)) continue;
      params.push(key === "plot" ? plotJson(value as PlotState) : key === "moods" || key === "forms" ? JSON.stringify(value) : value);
      sets.push(`${columns[key]} = $${params.length}`);
    }
    params.push(this.now());
    sets.push(`updated_at = $${params.length}`);
    await this.db.execute(`UPDATE stories SET ${sets.join(", ")} WHERE id = $1`, params);
  }

  /** Every story's campaign ID. */
  async campaignIds(): Promise<string[]> {
    const rows = await this.db.select<{ campaign_id: string }[]>("SELECT campaign_id FROM stories WHERE campaign_id <> ''");
    return rows.map((r) => r.campaign_id);
  }

  /** Gives every story without a campaign ID one made from its title, oldest first. Returns how many got one. */
  async ensureCampaignIds(): Promise<number> {
    const rows = await this.db.select<{ id: string; title: string }[]>("SELECT id, title FROM stories WHERE campaign_id = '' ORDER BY created_at");
    if (!rows.length) return 0;
    const taken = await this.campaignIds();
    for (const r of rows) {
      const id = uniqueCampaignId(campaignIdFrom(r.title), taken);
      taken.push(id);
      await this.db.execute("UPDATE stories SET campaign_id = $2 WHERE id = $1", [r.id, id]);
    }
    return rows.length;
  }

  /**
   * Changes a story's campaign ID. Characters' and cards' Campaign-Specific Details that
   * named the old ID name the new one, so they keep applying. Returns the ID
   * as saved, or null when it's empty or another story has it.
   */
  async setCampaignId(storyId: string, raw: string): Promise<string | null> {
    const id = normalizeCampaignId(raw);
    if (!id) return null;
    const [row] = await this.db.select<{ campaign_id: string }[]>("SELECT campaign_id FROM stories WHERE id = $1", [storyId]);
    if (!row) return null;
    if (row.campaign_id === id) return id;
    const [clash] = await this.db.select<{ id: string }[]>("SELECT id FROM stories WHERE campaign_id = $1 AND id <> $2", [id, storyId]);
    if (clash) return null;
    const stmts: string[] = [`UPDATE stories SET campaign_id = ${lit(id)}, updated_at = ${lit(this.now())} WHERE id = ${lit(storyId)}`];
    if (row.campaign_id) {
      for (const table of ["characters", "narrative_cards"]) {
        const rows = await this.db.select<{ id: string; campaign_details: string }[]>(`SELECT id, campaign_details FROM ${table} WHERE campaign_details <> ''`);
        for (const c of rows) {
          const renamed = renameCampaign(parseCampaignDetails(c.campaign_details), row.campaign_id, id);
          if (renamed) stmts.push(`UPDATE ${table} SET campaign_details = ${lit(campaignDetailsJson(renamed))} WHERE id = ${lit(c.id)}`);
        }
      }
    }
    // One transaction: the story's new ID and the details that named it land
    // together, or not at all.
    await this.db.transaction(stmts);
    return id;
  }

  async deleteStory(id: string): Promise<void> {
    // One transaction: a crash between the deletes used to leave orphan rows.
    await this.db.transaction([
      `DELETE FROM chronicle_entries WHERE story_id = ${lit(id)}`,
      `DELETE FROM chronicle_reads WHERE story_id = ${lit(id)}`,
      `DELETE FROM chronicle_recaps WHERE story_id = ${lit(id)}`,
      `DELETE FROM scene_sheets WHERE story_id = ${lit(id)}`,
      `DELETE FROM messages WHERE story_id = ${lit(id)}`,
      `DELETE FROM story_cards WHERE story_id = ${lit(id)}`,
      `DELETE FROM story_cast WHERE story_id = ${lit(id)}`,
      `UPDATE stories SET prequel_id = NULL WHERE prequel_id = ${lit(id)}`,
      `DELETE FROM stories WHERE id = ${lit(id)}`,
    ]);
  }

  // Story backups (see core/storyBackup)

  /** Everything saved with a story: its own rows, and the characters and cards it uses. Null when it's gone. */
  async storyBackupRows(storyId: string): Promise<BackupRows | null> {
    const story = lit(storyId);
    const ofStory = (table: BackupTable, order = "rowid") => this.db.select<Row[]>(`SELECT * FROM ${table} WHERE story_id = ${story} ORDER BY ${order}`);
    const [row] = await this.db.select<Row[]>(`SELECT * FROM stories WHERE id = ${story}`);
    if (!row) return null;
    // The old personas table, which nothing uses any more.
    delete row.persona_id;
    const characterIds = `SELECT character_id FROM story_cast WHERE story_id = ${story}
      UNION SELECT character_id FROM stories WHERE id = ${story} UNION SELECT player_id FROM stories WHERE id = ${story}`;
    const cardIds = `SELECT card_id FROM story_cards WHERE story_id = ${story}
      UNION SELECT current_location_id FROM stories WHERE id = ${story} UNION SELECT current_genre_id FROM stories WHERE id = ${story}
      UNION SELECT card_id FROM character_cards WHERE character_id IN (${characterIds})`;
    const characters = await this.db.select<Row[]>(`SELECT * FROM characters WHERE id IN (${characterIds})`);
    const cards = await this.db.select<Row[]>(`SELECT * FROM narrative_cards WHERE id IN (${cardIds})`);
    // Settings kept per story, character or card are named "what:id".
    const owners = new Set([storyId, ...characters.map((c) => c.id), ...cards.map((c) => c.id)]);
    const settings = await this.db.select<Row[]>("SELECT * FROM settings WHERE instr(key, ':') > 0");
    return {
      stories: [row],
      characters,
      narrative_cards: cards,
      character_cards: await this.db.select<Row[]>(`SELECT * FROM character_cards WHERE character_id IN (${characterIds})`),
      story_cards: await ofStory("story_cards"),
      story_cast: await ofStory("story_cast"),
      messages: await ofStory("messages", "created_at, rowid"),
      chronicle_entries: await ofStory("chronicle_entries"),
      chronicle_reads: await ofStory("chronicle_reads"),
      chronicle_recaps: await ofStory("chronicle_recaps"),
      scene_sheets: await ofStory("scene_sheets"),
      settings: settings.filter((s) => owners.has(String(s.key).slice(String(s.key).indexOf(":") + 1))),
    };
  }

  /** What an import is compared with: the stories, the library, and the columns this version has. */
  async backupLibrary(): Promise<BackupLibrary> {
    const columns = {} as Record<BackupTable, Column[]>;
    for (const t of BACKUP_TABLES) columns[t] = await this.db.select<Column[]>(`SELECT name, type FROM pragma_table_info(${lit(t)})`);
    return {
      stories: await this.db.select("SELECT id, campaign_id FROM stories"),
      characters: await this.db.select("SELECT * FROM characters"),
      cards: await this.db.select("SELECT * FROM narrative_cards"),
      columns,
    };
  }

  /** Adds an imported story, all of it or none of it. The plan's columns were checked against the database's own. */
  async importBackup(plan: BackupPlan): Promise<void> {
    // SQLite ends a statement at a NUL character, so none may be in the text.
    const value = (v: string | number | null) => lit(typeof v === "string" ? v.replaceAll("\0", "") : v);
    const statements = plan.inserts.map(({ table, row }) => {
      const names = Object.keys(row);
      const how = table === "settings" ? "INSERT OR REPLACE" : "INSERT";
      return `${how} INTO ${table} (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map((n) => value(row[n]!)).join(", ")})`;
    });
    for (const d of plan.details) statements.push(`UPDATE ${d.table} SET campaign_details = ${value(d.json)} WHERE id = ${value(d.id)}`);
    try {
      await this.db.transaction(statements);
    } catch (err) {
      // The database's message repeats the whole statement, pictures and all.
      const why = (err instanceof Error ? err.message : String(err)).split(" — in: ")[0]!.slice(0, 200);
      throw new Error(`The backup is damaged, so nothing was imported (${why}).`);
    }
  }

  // Messages

  async listMessages(storyId: string): Promise<Message[]> {
    const rows = await this.db.select<MessageRow[]>(
      "SELECT * FROM messages WHERE story_id = $1 ORDER BY created_at, rowid",
      [storyId],
    );
    return rows.map(toMessage);
  }

  async addMessage(storyId: string, role: Role, text: string, parentId: string | null, mood = "", forms?: FormMap, note = "", images?: string[]): Promise<Message> {
    const message: Message = {
      id: newId(),
      storyId,
      parentId,
      role,
      swipes: [text],
      activeSwipe: 0,
      createdAt: this.now(),
      ...(mood ? { moods: [mood] } : {}),
      ...(forms && Object.keys(forms).length ? { forms: [forms] } : {}),
      ...(note ? { note } : {}),
      ...(images?.length ? { images } : {}),
    };
    await this.db.execute(
      `INSERT INTO messages (id, story_id, parent_id, role, swipes, active_swipe, created_at, meta)
       VALUES ($1, $2, $3, $4, $5, 0, $6, $7)`,
      [message.id, storyId, parentId, role, JSON.stringify(message.swipes), message.createdAt, metaJson(message.moods, message.forms, message.note, message.images)],
    );
    await this.db.execute("UPDATE stories SET updated_at = $2 WHERE id = $1", [storyId, message.createdAt]);
    return message;
  }

  /** Replaces the text of the message's active swipe; with `mood` or `forms`, also what's saved with it. */
  async setMessageText(message: Message, text: string, mood?: string, forms?: FormMap): Promise<Message> {
    const swipes = message.swipes.slice();
    swipes[message.activeSwipe] = text;
    let moods = message.moods;
    if (mood !== undefined) {
      moods = padMoods(message.moods, swipes.length);
      moods[message.activeSwipe] = mood;
    }
    let savedForms = message.forms;
    if (forms !== undefined) {
      savedForms = padForms(message.forms, swipes.length);
      savedForms[message.activeSwipe] = forms;
    }
    await this.db.execute("UPDATE messages SET swipes = $2, meta = $3 WHERE id = $1", [message.id, JSON.stringify(swipes), metaJson(moods, savedForms, message.note, message.images)]);
    return { ...message, swipes, ...(moods ? { moods } : {}), ...(savedForms ? { forms: savedForms } : {}) };
  }

  /** Adds a new alternative reply and shows it, with the mood in effect when it was written. */
  async addSwipe(message: Message, text: string, mood = "", forms: FormMap = {}): Promise<Message> {
    const swipes = [...message.swipes, text];
    const moods = [...padMoods(message.moods, message.swipes.length), mood];
    const savedForms = [...padForms(message.forms, message.swipes.length), forms];
    const updated = { ...message, swipes, activeSwipe: swipes.length - 1, moods, forms: savedForms };
    await this.db.execute("UPDATE messages SET swipes = $2, active_swipe = $3, meta = $4 WHERE id = $1", [
      message.id,
      JSON.stringify(swipes),
      updated.activeSwipe,
      metaJson(moods, savedForms, message.note, message.images),
    ]);
    return updated;
  }

  async setActiveSwipe(message: Message, index: number): Promise<Message> {
    const activeSwipe = Math.min(Math.max(0, index), message.swipes.length - 1);
    await this.db.execute("UPDATE messages SET active_swipe = $2 WHERE id = $1", [message.id, activeSwipe]);
    return { ...message, activeSwipe };
  }

  /** Removes one alternative reply, keeping at least one. */
  async removeSwipe(message: Message, index: number): Promise<Message> {
    if (message.swipes.length < 2) return message;
    const swipes = message.swipes.filter((_, i) => i !== index);
    const moods = message.moods && padMoods(message.moods, message.swipes.length).filter((_, i) => i !== index);
    const forms = message.forms && padForms(message.forms, message.swipes.length).filter((_, i) => i !== index);
    const a = message.activeSwipe;
    const activeSwipe = a > index ? a - 1 : Math.min(a, swipes.length - 1);
    // The chronicle's ties to this reply's versions move down with them. One
    // transaction: a crash between the deletes and the shifts used to leave
    // the surviving versions' entries attributed to the wrong reply forever.
    await this.db.transaction([
      `DELETE FROM chronicle_entries WHERE message_id = ${lit(message.id)} AND swipe = ${lit(index)}`,
      `UPDATE chronicle_entries SET swipe = swipe - 1 WHERE message_id = ${lit(message.id)} AND swipe > ${lit(index)}`,
      `DELETE FROM chronicle_reads WHERE message_id = ${lit(message.id)} AND swipe = ${lit(index)}`,
      `UPDATE chronicle_reads SET swipe = swipe - 1 WHERE message_id = ${lit(message.id)} AND swipe > ${lit(index)}`,
      `DELETE FROM chronicle_recaps WHERE message_id = ${lit(message.id)} AND swipe = ${lit(index)}`,
      `UPDATE chronicle_recaps SET swipe = swipe - 1 WHERE message_id = ${lit(message.id)} AND swipe > ${lit(index)}`,
      `DELETE FROM scene_sheets WHERE message_id = ${lit(message.id)} AND swipe = ${lit(index)}`,
      `UPDATE scene_sheets SET swipe = swipe - 1 WHERE message_id = ${lit(message.id)} AND swipe > ${lit(index)}`,
      `UPDATE messages SET swipes = ${lit(JSON.stringify(swipes))}, active_swipe = ${lit(activeSwipe)}, meta = ${lit(metaJson(moods, forms, message.note, message.images))} WHERE id = ${lit(message.id)}`,
    ]);
    return { ...message, swipes, activeSwipe, ...(moods ? { moods } : {}), ...(forms ? { forms } : {}) };
  }

  async deleteMessage(id: string): Promise<void> {
    // Whatever followed it, on every branch, now follows the message before it.
    await this.db.transaction([
      `UPDATE messages SET parent_id = (SELECT parent_id FROM messages WHERE id = ${lit(id)}) WHERE parent_id = ${lit(id)}`,
      `DELETE FROM messages WHERE id = ${lit(id)}`,
      `DELETE FROM chronicle_reads WHERE message_id = ${lit(id)}`,
    ]);
  }
  // Characters

  async listCharacters(): Promise<Character[]> {
    const rows = await this.db.select<CharacterRow[]>("SELECT * FROM characters ORDER BY name COLLATE NOCASE");
    return rows.map(toCharacter);
  }

  async getCharacter(id: string): Promise<Character | null> {
    const rows = await this.db.select<CharacterRow[]>("SELECT * FROM characters WHERE id = $1", [id]);
    return rows[0] ? toCharacter(rows[0]) : null;
  }

  async saveCharacter(c: Character): Promise<void> {
    const t = this.now();
    await this.db.execute(
      `INSERT INTO characters (id, name, description, personality, scenario, first_message, alternate_greetings,
         example_dialogue, system_prompt, post_history_instructions, creator_notes, creator, character_version,
         tags, avatar, expressions, source_data, created_at, updated_at, sprite, sprites, forms, sprite_frame, shots,
         side_description, side_basis, core_sprites, campaign_details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, description = excluded.description,
         personality = excluded.personality, scenario = excluded.scenario, first_message = excluded.first_message,
         alternate_greetings = excluded.alternate_greetings, example_dialogue = excluded.example_dialogue,
         system_prompt = excluded.system_prompt, post_history_instructions = excluded.post_history_instructions,
         creator_notes = excluded.creator_notes, creator = excluded.creator,
         character_version = excluded.character_version, tags = excluded.tags, avatar = excluded.avatar,
         expressions = excluded.expressions, source_data = excluded.source_data, updated_at = excluded.updated_at,
         sprite = excluded.sprite, sprites = excluded.sprites, forms = excluded.forms,
         sprite_frame = excluded.sprite_frame, shots = excluded.shots,
         side_description = excluded.side_description, side_basis = excluded.side_basis, core_sprites = excluded.core_sprites,
         campaign_details = excluded.campaign_details`,
      [
        c.id,
        c.name,
        c.description,
        c.personality,
        c.scenario,
        c.firstMessage,
        JSON.stringify(c.alternateGreetings),
        c.exampleDialogue,
        c.systemPrompt,
        c.postHistoryInstructions,
        c.creatorNotes,
        c.creator,
        c.characterVersion,
        JSON.stringify(c.tags),
        c.avatar,
        JSON.stringify(c.expressions ?? []),
        JSON.stringify(c.sourceData),
        t,
        c.sprite ?? "",
        JSON.stringify(c.sprites ?? []),
        formsJson(c),
        frameJson(c.spriteFrame),
        JSON.stringify(c.shots ?? []),
        c.side?.trim() ? c.side : "",
        c.side?.trim() ? (c.sideBasis ?? "") : "",
        coreJson(c.coreSprites),
        campaignDetailsJson(c.campaignDetails),
      ],
    );
  }

  /** Saves an imported card: the character, its lorebook as lore cards, and the links between them. */
  async importCharacter(imported: ImportedCharacter): Promise<Character> {
    const character: Character = { id: newId(), ...imported.character };
    await this.saveCharacter(character);
    for (const lore of imported.lore) {
      const card: NarrativeCard = { id: newId(), ...lore };
      await this.saveCard(card);
      await this.db.execute("INSERT INTO character_cards (character_id, card_id) VALUES ($1, $2)", [
        character.id,
        card.id,
      ]);
    }
    return character;
  }

  /** Adds the built-in Narrator if the library doesn't have it yet. Edits to it are kept. */
  async ensureNarrator(): Promise<void> {
    const existing = await this.getCharacter(NARRATOR_ID);
    if (!existing) {
      await this.saveCharacter(narratorCharacter());
      return;
    }
    // An unedited Narrator picks up the newest built-in prompt; edits are left alone.
    if (PREVIOUS_NARRATOR_SYSTEM_PROMPTS.includes(existing.systemPrompt)) {
      await this.saveCharacter({ ...existing, systemPrompt: NARRATOR_SYSTEM_PROMPT });
    }
  }

  /**
   * Deletes a character. Its stories stay and fall back to the Narrator; its own
   * cards stay in the library. The Narrator itself can't be deleted.
   */
  async deleteCharacter(id: string): Promise<void> {
    if (id === NARRATOR_ID) throw new Error("The Narrator is built in and can't be deleted.");
    await this.db.transaction([
      `UPDATE stories SET character_id = NULL WHERE character_id = ${lit(id)}`,
      `UPDATE stories SET player_id = NULL WHERE player_id = ${lit(id)}`,
      `DELETE FROM story_cast WHERE character_id = ${lit(id)}`,
      `DELETE FROM character_cards WHERE character_id = ${lit(id)}`,
      `DELETE FROM characters WHERE id = ${lit(id)}`,
    ]);
  }

  async characterCardIds(characterId: string): Promise<string[]> {
    const rows = await this.db.select<{ card_id: string }[]>(
      "SELECT card_id FROM character_cards WHERE character_id = $1",
      [characterId],
    );
    return rows.map((r) => r.card_id);
  }

  // Story cast: side characters

  async listCast(storyId: string): Promise<CastEntry[]> {
    const rows = await this.db.select<{ character_id: string; role: string; activation: string; keywords: string; priority: number }[]>(
      "SELECT character_id, role, activation, keywords, priority FROM story_cast WHERE story_id = $1 ORDER BY created_at, rowid",
      [storyId],
    );
    return rows.map((r) => ({
      characterId: r.character_id,
      ...(r.role === "main" ? { role: "main" as const } : {}),
      activation: parseCastActivation(r.activation),
      keywords: jsonList(r.keywords),
      priority: Number(r.priority) || 0,
    }));
  }

  /** Adds a side or main character to the story, or changes their role or how they're sent. */
  async saveCastEntry(storyId: string, e: CastEntry): Promise<void> {
    await this.db.execute(
      `INSERT INTO story_cast (story_id, character_id, role, activation, keywords, priority, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (story_id, character_id) DO UPDATE SET role = excluded.role, activation = excluded.activation, keywords = excluded.keywords, priority = excluded.priority`,
      [storyId, e.characterId, e.role ?? "side", e.activation, JSON.stringify(e.keywords), e.priority, this.now()],
    );
  }

  /**
   * A main character added before the story has moved past its greeting
   * brings their greetings along, as more versions (swipes) of the opening
   * message. {{char}} in each greeting is written out as the name of the one
   * it belongs to, since with several main characters it would mean them all.
   * Returns whether anything was added.
   */
  async addMainGreetings(storyId: string, firstName: string, c: Character): Promise<boolean> {
    const messages = await this.listMessages(storyId);
    if (messages.length > 1 || (messages[0] && messages[0].role !== "assistant")) return false;
    const named = (text: string, name: string) => text.replace(/\{\{\s*char\s*\}\}|<bot>/gi, name);
    const added = [c.firstMessage, ...c.alternateGreetings].filter((g) => g.trim()).map((g) => named(g, c.name));
    if (!added.length) return false;
    const first = messages[0];
    if (!first) {
      const m = await this.addMessage(storyId, "assistant", added[0]!, null);
      if (added.length > 1) await this.db.execute("UPDATE messages SET swipes = $2 WHERE id = $1", [m.id, JSON.stringify(added)]);
      return true;
    }
    const swipes = [...first.swipes.map((g) => named(g, firstName)), ...added];
    await this.db.execute("UPDATE messages SET swipes = $2 WHERE id = $1", [first.id, JSON.stringify(swipes)]);
    return true;
  }

  async removeCastEntry(storyId: string, characterId: string): Promise<void> {
    await this.db.execute("DELETE FROM story_cast WHERE story_id = $1 AND character_id = $2", [storyId, characterId]);
  }

  /**
   * Moves personas and NPC cards into Characters, once (see core/storyCast).
   * Every step can run again safely, so an interrupted move finishes on the
   * next launch. Returns how many personas and NPC cards were moved.
   *
   * - A persona becomes a character with the same id, its text as both its
   *   description and its side version ({{user}} in it, the persona itself,
   *   becomes {{char}}); stories playing as it play as the character.
   * - An NPC card linked to a character or persona gives its text to that
   *   character's side version (unless it has one) and becomes a side
   *   character entry in each of its stories.
   * - Any other NPC card (a separate copy included) becomes a character with
   *   the card's id, its text as description and side version ({{char}} in
   *   it, the story's main character, written out by name), and its
   *   pictures; it's a side character in each of its stories.
   *
   * Moods and Forms saved for a linked NPC card (by the story and with each
   * message) move to its character's id. NPC cards are kept in
   * npc_cards_before_characters before they're deleted.
   *
   * withPersonas false skips the personas, for later runs: NPC cards written
   * after the move (Quick start's) still become characters.
   */
  async unifyCharacters(withPersonas = true): Promise<{ personas: number; npcs: number }> {
    const t = this.now();
    // Personas move only once: a character made from one may be deleted later, and must stay deleted.
    const personaRows = withPersonas ? await this.db.select<{ id: string }[]>("SELECT id FROM personas WHERE id NOT IN (SELECT id FROM characters)") : [];
    if (withPersonas) await this.db.execute(
      `INSERT OR IGNORE INTO characters (id, name, description, avatar, expressions, sprite, sprites, sprite_frame, shots, side_description, created_at, updated_at)
       SELECT id, name, own, avatar, expressions, sprite, sprites, sprite_frame, shots, own, created_at, $1
       FROM (SELECT *, REPLACE(REPLACE(REPLACE(description, '{{user}}', '{{char}}'), '{{User}}', '{{char}}'), '{{USER}}', '{{char}}') AS own FROM personas)`,
      [t],
    );
    await this.db.execute(
      "UPDATE stories SET player_id = persona_id WHERE player_id IS NULL AND persona_id IS NOT NULL AND persona_id IN (SELECT id FROM characters)",
    );
    const npcs = await this.db.select<CardRow[]>("SELECT * FROM narrative_cards WHERE type = 'npc' ORDER BY created_at");
    for (const row of npcs) {
      const card = toCard(row);
      const storyIds = (await this.db.select<{ story_id: string }[]>("SELECT story_id FROM story_cards WHERE card_id = $1", [card.id])).map((r) => r.story_id);
      const sourceExists = card.link ? (await this.db.select<{ id: string }[]>("SELECT id FROM characters WHERE id = $1", [card.link.id])).length > 0 : false;
      let characterId: string;
      if (card.link && sourceExists) {
        characterId = card.link.id;
        await this.db.execute("UPDATE characters SET side_description = $2 WHERE id = $1 AND side_description = ''", [characterId, card.content]);
      } else {
        // A plain NPC card, or one whose source is gone: it becomes a character of its own.
        characterId = card.id;
        // In an NPC card {{char}} was the story's main character; in a character's own card it's
        // the character, so it's written out as the main character it meant.
        const [owner] = await this.db.select<{ name: string }[]>(
          `SELECT c.name FROM character_cards cc JOIN characters c ON c.id = cc.character_id WHERE cc.card_id = $1 AND c.id != $2
           UNION ALL
           SELECT c.name FROM story_cards sc JOIN stories s ON s.id = sc.story_id JOIN characters c ON c.id = s.character_id WHERE sc.card_id = $1 AND c.id != $2
           LIMIT 1`,
          [card.id, NARRATOR_ID],
        );
        const content = card.content.replace(/\{\{\s*char\s*\}\}/gi, owner?.name.trim() || "the main character");
        await this.db.execute(
          `INSERT OR IGNORE INTO characters (id, name, description, avatar, expressions, sprite, sprites, sprite_frame, shots, side_description, tags, created_at, updated_at)
           SELECT id, title, $3, avatar, expressions, sprite, sprites, sprite_frame, shots, $3, '["npc"]', created_at, $2 FROM narrative_cards WHERE id = $1`,
          [card.id, t, content],
        );
      }
      const activation = card.activation === "always" || card.activation === "off" ? card.activation : "keyword";
      // Their name brings them in anyway; other keywords are kept as extra ones.
      const extra = card.keywords.filter((k) => !npcKeywords(card.title).some((n) => n.toLowerCase() === k.trim().toLowerCase()));
      for (const storyId of storyIds) {
        await this.db.execute(
          `INSERT OR IGNORE INTO story_cast (story_id, character_id, role, activation, keywords, priority, created_at) VALUES ($1, $2, 'side', $3, $4, $5, $6)`,
          [storyId, characterId, activation, JSON.stringify(extra), card.priority, t],
        );
      }
      if (characterId !== card.id) {
        // Saved moods and Forms are by id; ids are UUIDs, so a quoted id only ever means that card.
        const from = `"${card.id}"`;
        const to = `"${characterId}"`;
        await this.db.execute("UPDATE stories SET moods = REPLACE(moods, $1, $2), forms = REPLACE(forms, $1, $2) WHERE instr(moods, $1) > 0 OR instr(forms, $1) > 0", [from, to]);
        await this.db.execute("UPDATE messages SET meta = REPLACE(meta, $1, $2) WHERE instr(meta, $1) > 0", [from, to]);
      }
      // The backup keeps the columns cards had when it was made; later ones (campaign_details) are left out.
      const cols = (await this.backupColumns()).filter((c) => c !== '"story_ids"');
      await this.db.execute(
        // OR REPLACE: a run cut short and started again backs a card up once (its id is unique since 0029).
        `INSERT OR REPLACE INTO npc_cards_before_characters (${cols.join(", ")}, story_ids) SELECT ${cols.join(", ")}, $2 FROM narrative_cards WHERE id = $1`,
        [card.id, JSON.stringify(storyIds)],
      );
      await this.deleteCard(card.id);
    }
    return { personas: personaRows.length, npcs: npcs.length };
  }

  private backupCols: string[] | null = null;
  /** The columns of npc_cards_before_characters, which match narrative_cards as it was in migration 0017. */
  private async backupColumns(): Promise<string[]> {
    if (!this.backupCols) {
      const rows = await this.db.select<{ name: string }[]>("SELECT name FROM pragma_table_info('npc_cards_before_characters')");
      // Names go into SQL as identifiers: only plain ones, quoted, so none is dropped for having a digit or capital.
      this.backupCols = rows.map((r) => r.name).filter((n) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(n)).map((n) => `"${n}"`);
    }
    return this.backupCols;
  }

  // Narrative cards

  async listCards(): Promise<NarrativeCard[]> {
    const rows = await this.db.select<CardRow[]>("SELECT * FROM narrative_cards ORDER BY type, title COLLATE NOCASE");
    return rows.map(toCard);
  }

  async saveCard(c: NarrativeCard): Promise<void> {
    const t = this.now();
    await this.db.execute(
      `INSERT INTO narrative_cards (id, type, title, content, activation, keywords, priority, is_draft, link, avatar, expressions, created_at, updated_at, sprite, sprites, light, sprite_frame, shots, campaign_details, title_card, sequel_part, beats, targets, track, event)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $10, $11, $12, $9, $9, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)
       ON CONFLICT (id) DO UPDATE SET type = excluded.type, title = excluded.title, content = excluded.content,
         activation = excluded.activation, keywords = excluded.keywords, priority = excluded.priority,
         is_draft = excluded.is_draft, link = excluded.link, avatar = excluded.avatar,
         expressions = excluded.expressions, updated_at = excluded.updated_at, sprite = excluded.sprite, sprites = excluded.sprites,
         light = excluded.light, sprite_frame = excluded.sprite_frame, shots = excluded.shots, campaign_details = excluded.campaign_details,
         title_card = excluded.title_card, sequel_part = excluded.sequel_part,
         beats = excluded.beats, targets = excluded.targets, track = excluded.track, event = excluded.event`,
      [
        c.id,
        c.type,
        c.title,
        c.content,
        c.activation,
        JSON.stringify(c.keywords),
        c.priority,
        c.draft ? 1 : 0,
        t,
        c.link ? JSON.stringify(c.link) : "",
        c.avatar ?? "",
        JSON.stringify(c.expressions ?? []),
        c.sprite ?? "",
        JSON.stringify(c.sprites ?? []),
        parseLighting(c.light) ? JSON.stringify(parseLighting(c.light)) : "",
        frameJson(c.spriteFrame),
        JSON.stringify(c.shots ?? []),
        campaignDetailsJson(c.campaignDetails),
        titleCardJson(c.titleCard),
        c.sequelPart ?? "",
        JSON.stringify(c.type === "arc" ? (c.beats ?? []) : []),
        JSON.stringify(c.type === "trope" ? (c.targets ?? []) : []),
        c.type === "trope" && c.track ? 1 : 0,
        c.type === "event" ? eventSettingsJson(c.event) : "",
      ],
    );
  }

  async deleteCard(id: string): Promise<void> {
    await this.db.transaction([
      `UPDATE stories SET current_location_id = NULL WHERE current_location_id = ${lit(id)}`,
      `UPDATE stories SET current_genre_id = NULL WHERE current_genre_id = ${lit(id)}`,
      `DELETE FROM story_cards WHERE card_id = ${lit(id)}`,
      `DELETE FROM character_cards WHERE card_id = ${lit(id)}`,
      `DELETE FROM narrative_cards WHERE id = ${lit(id)}`,
    ]);
  }

  async storyCardIds(storyId: string): Promise<string[]> {
    const rows = await this.db.select<{ card_id: string }[]>("SELECT card_id FROM story_cards WHERE story_id = $1", [
      storyId,
    ]);
    return rows.map((r) => r.card_id);
  }

  async setStoryCard(storyId: string, cardId: string, attached: boolean): Promise<void> {
    if (attached) {
      await this.db.execute("INSERT OR IGNORE INTO story_cards (story_id, card_id) VALUES ($1, $2)", [storyId, cardId]);
    } else {
      await this.db.execute("DELETE FROM story_cards WHERE story_id = $1 AND card_id = $2", [storyId, cardId]);
    }
  }


  // Chronicle

  async listChronicle(storyId: string): Promise<ChronicleEntry[]> {
    const rows = await this.db.select<ChronicleRow[]>(
      "SELECT * FROM chronicle_entries WHERE story_id = $1 ORDER BY turn, created_at",
      [storyId],
    );
    return rows.map(toEntry);
  }

  async saveChronicleEntry(e: ChronicleEntry): Promise<void> {
    await this.db.execute(
      `INSERT INTO chronicle_entries (id, story_id, turn, summary, kind, card_ids, keywords, importance, pinned, created_at, message_id, swipe, replaces)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (id) DO UPDATE SET summary = excluded.summary, kind = excluded.kind, card_ids = excluded.card_ids,
         keywords = excluded.keywords, importance = excluded.importance, pinned = excluded.pinned, replaces = excluded.replaces`,
      [
        e.id,
        e.storyId,
        e.turn,
        e.summary,
        e.kind,
        JSON.stringify(e.cardIds),
        JSON.stringify(e.keywords),
        e.importance,
        e.pinned ? 1 : 0,
        this.now(),
        e.messageId ?? null,
        e.swipe ?? null,
        e.replaces ?? null,
      ],
    );
  }

  /** The reply versions the chronicle has read, as `messageId:swipe` keys (see readKey). */
  async listChronicleReads(storyId: string): Promise<string[]> {
    const rows = await this.db.select<{ message_id: string; swipe: number }[]>("SELECT message_id, swipe FROM chronicle_reads WHERE story_id = $1", [storyId]);
    return rows.map((r) => readKey(r.message_id, Number(r.swipe)));
  }

  async setChronicleRead(storyId: string, messageId: string, swipe: number, read: boolean): Promise<void> {
    if (read) await this.db.execute("INSERT OR IGNORE INTO chronicle_reads (story_id, message_id, swipe) VALUES ($1, $2, $3)", [storyId, messageId, swipe]);
    else await this.db.execute("DELETE FROM chronicle_reads WHERE message_id = $1 AND swipe = $2", [messageId, swipe]);
  }

  async listRecaps(storyId: string): Promise<Recap[]> {
    const rows = await this.db.select<RecapRow[]>("SELECT * FROM chronicle_recaps WHERE story_id = $1 ORDER BY upto_turn, created_at", [storyId]);
    return rows.map((r) => ({
      id: r.id,
      storyId: r.story_id,
      uptoTurn: Number(r.upto_turn),
      text: r.text,
      ...(r.message_id ? { messageId: r.message_id } : {}),
      ...(r.swipe === null || r.swipe === undefined ? {} : { swipe: Number(r.swipe) }),
    }));
  }

  async saveRecap(r: Recap): Promise<void> {
    await this.db.execute(
      `INSERT INTO chronicle_recaps (id, story_id, message_id, swipe, upto_turn, text, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET text = excluded.text`,
      [r.id, r.storyId, r.messageId ?? null, r.swipe ?? null, r.uptoTurn, r.text, this.now()],
    );
  }

  async deleteRecap(id: string): Promise<void> {
    await this.db.execute("DELETE FROM chronicle_recaps WHERE id = $1", [id]);
  }

  /** A story's "Right now" sheets, oldest first (see core/sceneSheet). */
  async listSheets(storyId: string): Promise<SceneSheet[]> {
    const rows = await this.db.select<SheetRow[]>("SELECT * FROM scene_sheets WHERE story_id = $1 ORDER BY turn, created_at, rowid", [storyId]);
    return rows.map((r) => ({
      id: r.id,
      storyId: r.story_id,
      turn: Number(r.turn),
      lines: parseSheetLines(r.lines),
      changed: parseSheetChanged(r.changed),
      ...(r.message_id ? { messageId: r.message_id } : {}),
      ...(r.swipe === null || r.swipe === undefined ? {} : { swipe: Number(r.swipe) }),
    }));
  }

  async saveSheet(s: SceneSheet): Promise<void> {
    await this.db.execute(
      `INSERT INTO scene_sheets (id, story_id, message_id, swipe, turn, lines, changed, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET lines = excluded.lines, changed = excluded.changed`,
      [s.id, s.storyId, s.messageId ?? null, s.swipe ?? null, s.turn, JSON.stringify(s.lines), JSON.stringify(s.changed), this.now()],
    );
  }

  async deleteChronicleEntry(id: string): Promise<void> {
    await this.db.execute("DELETE FROM chronicle_entries WHERE id = $1", [id]);
  }

  /** Drops entries from a turn on, when the messages they came from are deleted or regenerated. */
  async deleteChronicleFrom(storyId: string, turn: number): Promise<void> {
    await this.db.execute("DELETE FROM chronicle_entries WHERE story_id = $1 AND turn >= $2", [storyId, turn]);
  }
}

interface ProfileRow {
  id: string;
  name: string;
  kind: string;
  base_url: string;
  model: string;
  context_size: number;
  max_tokens: number;
  temperature: number;
  samplers?: string | null;
}

interface StoryRow {
  id: string;
  title: string;
  system_prompt: string;
  character_id: string | null;
  persona_id: string | null;
  player_id?: string | null;
  current_location_id: string | null;
  current_genre_id?: string | null;
  author_note: string;
  tone: string;
  moods: string;
  thoughts_focus?: string;
  forms?: string;
  main_pov?: string;
  campaign_id?: string;
  prequel_id?: string | null;
  plot?: string;
  created_at: number;
  updated_at: number;
}

interface CharacterRow {
  id: string;
  name: string;
  description: string;
  personality: string;
  scenario: string;
  first_message: string;
  alternate_greetings: string;
  example_dialogue: string;
  system_prompt: string;
  post_history_instructions: string;
  creator_notes: string;
  creator: string;
  character_version: string;
  tags: string;
  avatar: string;
  expressions: string;
  source_data: string;
  sprite?: string;
  sprites?: string;
  forms?: string;
  sprite_frame?: string;
  shots?: string;
  core_sprites?: string;
  campaign_details?: string;
  side_description?: string;
  side_basis?: string;
}

interface CardRow {
  id: string;
  type: string;
  title: string;
  content: string;
  activation: string;
  keywords: string;
  priority: number;
  is_draft: number;
  link: string;
  avatar: string;
  expressions: string;
  sprite?: string;
  sprites?: string;
  light?: string;
  sprite_frame?: string;
  shots?: string;
  campaign_details?: string;
  title_card?: string;
  sequel_part?: string;
  beats?: string;
  targets?: string;
  track?: number;
  event?: string;
}

interface ChronicleRow {
  id: string;
  story_id: string;
  turn: number;
  summary: string;
  kind: string;
  card_ids: string;
  keywords: string;
  importance: number;
  pinned: number;
  message_id?: string | null;
  swipe?: number | null;
  replaces?: string | null;
}

interface SheetRow {
  id: string;
  story_id: string;
  message_id: string | null;
  swipe: number | null;
  turn: number;
  lines: string;
  changed: string;
}

function parseSheetLines(raw: string): SheetLines {
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const out: SheetLines = {};
    for (const f of SHEET_FIELDS) if (typeof o[f] === "string" && (o[f] as string).trim()) out[f] = (o[f] as string).trim();
    return out;
  } catch {
    return {};
  }
}

function parseSheetChanged(raw: string): SheetField[] {
  try {
    const a = JSON.parse(raw) as unknown;
    return Array.isArray(a) ? SHEET_FIELDS.filter((f) => a.includes(f)) : [];
  } catch {
    return [];
  }
}

interface RecapRow {
  id: string;
  story_id: string;
  message_id: string | null;
  swipe: number | null;
  upto_turn: number;
  text: string;
}

interface MessageRow {
  id: string;
  story_id: string;
  parent_id: string | null;
  role: string;
  swipes: string;
  active_swipe: number;
  created_at: number;
  meta?: string | null;
}

const toProfile = (r: ProfileRow): ConnectionProfile => ({
  id: r.id,
  name: r.name,
  kind: r.kind as BackendKind,
  baseUrl: r.base_url,
  model: r.model,
  contextSize: Number(r.context_size),
  maxTokens: Number(r.max_tokens),
  temperature: Number(r.temperature),
  // Connections saved before samplers existed start on the defaults.
  ...(() => {
    const saved = parseSamplers(r.samplers);
    return saved ? { samplers: saved.samplers, ...(saved.preset ? { presetId: saved.preset } : {}) } : { samplers: DEFAULT_SAMPLERS, presetId: "balanced" };
  })(),
});

const toStory = (r: StoryRow): Story => ({
  id: r.id,
  title: r.title,
  systemPrompt: r.system_prompt,
  characterId: r.character_id,
  personaId: r.player_id ?? null,
  currentLocationId: r.current_location_id,
  currentGenreId: r.current_genre_id ?? null,
  authorNote: r.author_note,
  tone: r.tone ?? "",
  moods: parseMoods(r.moods),
  thoughtsFocus: r.thoughts_focus ?? "",
  forms: parsePicks(r.forms),
  mainPov: r.main_pov === "first" ? "first" : "third",
  campaignId: r.campaign_id ?? "",
  prequelId: r.prequel_id ?? null,
  plot: parsePlot(r.plot),
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});

function toMessage(r: MessageRow): Message {
  let swipes: string[];
  try {
    const parsed: unknown = JSON.parse(r.swipes);
    swipes = Array.isArray(parsed) ? parsed.map(String) : [String(parsed)];
  } catch {
    swipes = [r.swipes];
  }
  if (swipes.length === 0) swipes = [""];
  const active = Math.min(Math.max(0, Number(r.active_swipe)), swipes.length - 1);
  return {
    id: r.id,
    storyId: r.story_id,
    parentId: r.parent_id,
    role: r.role as Role,
    swipes,
    activeSwipe: active,
    createdAt: Number(r.created_at),
    ...readMoods(r.meta, swipes.length),
    ...readForms(r.meta, swipes.length),
    ...readNote(r.meta),
    ...readImages(r.meta),
  };
}

/** The saved forms from a message's meta column, ignoring anything malformed. */
function readForms(meta: string | null | undefined, length: number): { forms?: FormMap[] } {
  try {
    const v: unknown = JSON.parse(meta || "{}");
    const list = v && typeof v === "object" ? (v as { forms?: unknown }).forms : undefined;
    if (!Array.isArray(list)) return {};
    const forms = padForms(list.map(stringMap), length);
    return forms.some((f) => Object.keys(f).length) ? { forms } : {};
  } catch {
    return {};
  }
}

/** A story's form picks, ignoring anything malformed. */
function parsePicks(json: string | undefined): FormPicks {
  try {
    return stringMap(JSON.parse(json || "{}"));
  } catch {
    return {};
  }
}

function stringMap(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string" && x)) as Record<string, string>;
}

/** The pictures attached to a message of yours, if any. */
function readImages(meta: string | null | undefined): { images?: string[] } {
  try {
    const v: unknown = JSON.parse(meta || "{}");
    const list = v && typeof v === "object" ? (v as { images?: unknown }).images : undefined;
    const images = Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && x.startsWith("data:image/")) : [];
    return images.length ? { images } : {};
  } catch {
    return {};
  }
}

/** The Author's note saved with a message of yours, if any. */
function readNote(meta: string | null | undefined): { note?: string } {
  try {
    const v: unknown = JSON.parse(meta || "{}");
    const note = v && typeof v === "object" ? (v as { note?: unknown }).note : undefined;
    return typeof note === "string" && note ? { note } : {};
  } catch {
    return {};
  }
}

/** The saved moods from a message's meta column, ignoring anything malformed. */
function readMoods(meta: string | null | undefined, length: number): { moods?: string[] } {
  try {
    const v: unknown = JSON.parse(meta || "{}");
    const list = v && typeof v === "object" ? (v as { moods?: unknown }).moods : undefined;
    if (!Array.isArray(list)) return {};
    const moods = padMoods(list.map((x) => (typeof x === "string" ? x : "")), length);
    return moods.some((x) => x) ? { moods } : {};
  } catch {
    return {};
  }
}

const toCharacter = (r: CharacterRow): Character => ({
  id: r.id,
  name: r.name,
  description: r.description,
  personality: r.personality,
  scenario: r.scenario,
  firstMessage: r.first_message,
  alternateGreetings: jsonList(r.alternate_greetings),
  exampleDialogue: r.example_dialogue,
  systemPrompt: r.system_prompt,
  postHistoryInstructions: r.post_history_instructions,
  creatorNotes: r.creator_notes,
  creator: r.creator,
  characterVersion: r.character_version,
  tags: jsonList(r.tags),
  avatar: r.avatar,
  expressions: parseExpressions(r.expressions),
  ...spriteFields(r.sprite, r.sprites, r.sprite_frame),
  ...coreField(parseCoreSprites(r.core_sprites)),
  ...shotFields(r.shots),
  ...parseForms(r.forms),
  ...(r.side_description ? { side: r.side_description } : {}),
  ...(r.side_basis ? { sideBasis: r.side_basis } : {}),
  ...(() => {
    const campaignDetails = parseCampaignDetails(r.campaign_details);
    return campaignDetails.length ? { campaignDetails } : {};
  })(),
  sourceData: jsonObject(r.source_data),
});

const toCard = (r: CardRow): NarrativeCard => {
  const link = parseLink(r.link);
  const expressions = parseExpressions(r.expressions);
  const light = parseLighting(r.light);
  const titleCard = parseTitleCard(r.title_card);
  return {
    id: r.id,
    type: r.type as CardType,
    title: r.title,
    content: r.content,
    activation: r.activation as Activation,
    keywords: jsonList(r.keywords),
    priority: Number(r.priority),
    ...(Number(r.is_draft) ? { draft: true } : {}),
    ...(link ? { link } : {}),
    ...(r.avatar ? { avatar: r.avatar } : {}),
    ...(expressions.length ? { expressions } : {}),
    ...spriteFields(r.sprite, r.sprites, r.sprite_frame),
    ...(light ? { light } : {}),
    ...(titleCard ? { titleCard } : {}),
    ...(r.sequel_part === "recap" || r.sequel_part === "relationships" || r.sequel_part === "threads" ? { sequelPart: r.sequel_part } : {}),
    ...shotFields(r.shots),
    ...(() => {
      const campaignDetails = parseCampaignDetails(r.campaign_details);
      return campaignDetails.length ? { campaignDetails } : {};
    })(),
    ...(r.type === "arc" ? { beats: parseBeats(r.beats) } : {}),
    ...(r.type === "trope" ? { targets: parseTargets(r.targets), ...(Number(r.track) ? { track: true } : {}) } : {}),
    ...(r.type === "event" ? { event: parseEventSettings(r.event) } : {}),
  };
};

const toEntry = (r: ChronicleRow): ChronicleEntry => ({
  id: r.id,
  storyId: r.story_id,
  turn: Number(r.turn),
  summary: r.summary,
  kind: r.kind as ChronicleKind,
  cardIds: jsonList(r.card_ids),
  keywords: jsonList(r.keywords),
  importance: Math.min(3, Math.max(1, Number(r.importance))) as 1 | 2 | 3,
  pinned: Boolean(Number(r.pinned)),
  ...(r.message_id ? { messageId: r.message_id } : {}),
  ...(r.swipe === null || r.swipe === undefined ? {} : { swipe: Number(r.swipe) }),
  ...(r.replaces ? { replaces: r.replaces } : {}),
});

/** Sprite columns as optional fields: left out when empty, so older objects compare the same. */
function spriteFields(sprite: string | undefined, sprites: string | undefined, frame?: string): { sprite?: string; sprites?: Expression[]; spriteFrame?: SpriteFrame } {
  const list = parseExpressions(sprites);
  const spriteFrame = parseFrame(frame);
  return { ...(sprite ? { sprite } : {}), ...(list.length ? { sprites: list } : {}), ...(spriteFrame ? { spriteFrame } : {}) };
}

/** The shots column as an optional field: left out when empty, so older objects compare the same. */
function shotFields(json: string | undefined): { shots?: DynamicShot[] } {
  const shots = parseShots(json);
  return shots.length ? { shots } : {};
}

function jsonList(text: string): string[] {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

function jsonObject(text: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
