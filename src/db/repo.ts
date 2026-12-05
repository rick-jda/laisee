import type { ImportedCharacter } from "../core/cards/characterCard";
import type { Activation, CardType, Character, DynamicShot, Expression, NarrativeCard, Persona } from "../core/cards/types";
import type { ChronicleEntry, ChronicleKind } from "../core/chronicle";
import { parseExpressions } from "../core/expressions";
import { parseShots } from "../core/dynamicShots";
import { parseLighting } from "../core/lighting";
import { frameJson, parseFrame, type SpriteFrame } from "../core/framing";
import { formsJson, parseForms, type FormMap, type FormPicks } from "../core/forms";
import { parseLink } from "../core/npcLink";
import { parseMoods, type MoodMap } from "../core/mood";
import { NARRATOR_ID, NARRATOR_SYSTEM_PROMPT, narratorCharacter, PREVIOUS_NARRATOR_SYSTEM_PROMPTS } from "../core/narrator";
import type { BackendKind, ConnectionProfile, Role } from "../core/types";
import { visibleText } from "../core/thoughts";
import type { Db } from "./types";

export interface Story {
  id: string;
  title: string;
  systemPrompt: string;
  characterId: string | null;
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
  createdAt: number;
  updatedAt: number;
}

export interface NewStoryOptions {
  characterId?: string | null;
  personaId?: string | null;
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
function metaJson(moods: string[] | undefined, forms?: FormMap[]): string {
  const meta: { moods?: string[]; forms?: FormMap[] } = {};
  if (moods?.some((x) => x)) meta.moods = moods;
  if (forms?.some((f) => f && Object.keys(f).length)) meta.forms = forms;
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
      `INSERT INTO connection_profiles (id, name, kind, base_url, model, context_size, max_tokens, temperature, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, base_url = excluded.base_url,
         model = excluded.model, context_size = excluded.context_size, max_tokens = excluded.max_tokens,
         temperature = excluded.temperature`,
      [p.id, p.name, p.kind, p.baseUrl, p.model, p.contextSize, p.maxTokens, p.temperature, this.now()],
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
      createdAt: t,
      updatedAt: t,
    };
    await this.db.execute(
      `INSERT INTO stories (id, title, system_prompt, character_id, persona_id, created_at, updated_at)
       VALUES ($1, $2, '', $3, $4, $5, $5)`,
      [story.id, story.title, story.characterId, story.personaId, t],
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
      const character = await this.getCharacter(story.characterId);
      const greetings = character ? [character.firstMessage, ...character.alternateGreetings].filter((g) => g.trim()) : [];
      if (greetings.length) {
        const first = await this.addMessage(story.id, "assistant", greetings[0]!, null);
        if (greetings.length > 1) {
          await this.db.execute("UPDATE messages SET swipes = $2 WHERE id = $1", [first.id, JSON.stringify(greetings)]);
        }
      }
    }
    return story;
  }

  async updateStory(
    id: string,
    fields: Partial<Pick<Story, "title" | "systemPrompt" | "authorNote" | "personaId" | "currentLocationId" | "currentGenreId" | "tone" | "moods" | "thoughtsFocus" | "forms">>,
  ): Promise<void> {
    const columns: Record<string, string> = {
      title: "title",
      systemPrompt: "system_prompt",
      authorNote: "author_note",
      personaId: "persona_id",
      currentLocationId: "current_location_id",
      currentGenreId: "current_genre_id",
      tone: "tone",
      moods: "moods",
      thoughtsFocus: "thoughts_focus",
      forms: "forms",
    };
    const sets: string[] = [];
    const params: unknown[] = [id];
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || !(key in columns)) continue;
      params.push(key === "moods" || key === "forms" ? JSON.stringify(value) : value);
      sets.push(`${columns[key]} = $${params.length}`);
    }
    params.push(this.now());
    sets.push(`updated_at = $${params.length}`);
    await this.db.execute(`UPDATE stories SET ${sets.join(", ")} WHERE id = $1`, params);
  }

  async deleteStory(id: string): Promise<void> {
    await this.db.execute("DELETE FROM chronicle_entries WHERE story_id = $1", [id]);
    await this.db.execute("DELETE FROM messages WHERE story_id = $1", [id]);
    await this.db.execute("DELETE FROM story_cards WHERE story_id = $1", [id]);
    await this.db.execute("DELETE FROM stories WHERE id = $1", [id]);
  }

  // Messages

  async listMessages(storyId: string): Promise<Message[]> {
    const rows = await this.db.select<MessageRow[]>(
      "SELECT * FROM messages WHERE story_id = $1 ORDER BY created_at, rowid",
      [storyId],
    );
    return rows.map(toMessage);
  }

  async addMessage(storyId: string, role: Role, text: string, parentId: string | null, mood = "", forms?: FormMap): Promise<Message> {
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
    };
    await this.db.execute(
      `INSERT INTO messages (id, story_id, parent_id, role, swipes, active_swipe, created_at, meta)
       VALUES ($1, $2, $3, $4, $5, 0, $6, $7)`,
      [message.id, storyId, parentId, role, JSON.stringify(message.swipes), message.createdAt, metaJson(message.moods, message.forms)],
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
    await this.db.execute("UPDATE messages SET swipes = $2, meta = $3 WHERE id = $1", [message.id, JSON.stringify(swipes), metaJson(moods, savedForms)]);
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
      metaJson(moods, savedForms),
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
    await this.db.execute("UPDATE messages SET swipes = $2, active_swipe = $3, meta = $4 WHERE id = $1", [
      message.id,
      JSON.stringify(swipes),
      activeSwipe,
      metaJson(moods, forms),
    ]);
    return { ...message, swipes, activeSwipe, ...(moods ? { moods } : {}), ...(forms ? { forms } : {}) };
  }

  async deleteMessage(id: string): Promise<void> {
    await this.db.execute("DELETE FROM messages WHERE id = $1", [id]);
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
         side_description, side_basis)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $18, $19, $20, $21, $22, $23, $24, $25)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, description = excluded.description,
         personality = excluded.personality, scenario = excluded.scenario, first_message = excluded.first_message,
         alternate_greetings = excluded.alternate_greetings, example_dialogue = excluded.example_dialogue,
         system_prompt = excluded.system_prompt, post_history_instructions = excluded.post_history_instructions,
         creator_notes = excluded.creator_notes, creator = excluded.creator,
         character_version = excluded.character_version, tags = excluded.tags, avatar = excluded.avatar,
         expressions = excluded.expressions, source_data = excluded.source_data, updated_at = excluded.updated_at,
         sprite = excluded.sprite, sprites = excluded.sprites, forms = excluded.forms,
         sprite_frame = excluded.sprite_frame, shots = excluded.shots,
         side_description = excluded.side_description, side_basis = excluded.side_basis`,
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
    await this.db.execute("UPDATE stories SET character_id = NULL WHERE character_id = $1", [id]);
    await this.db.execute("DELETE FROM character_cards WHERE character_id = $1", [id]);
    await this.db.execute("DELETE FROM characters WHERE id = $1", [id]);
  }

  async characterCardIds(characterId: string): Promise<string[]> {
    const rows = await this.db.select<{ card_id: string }[]>(
      "SELECT card_id FROM character_cards WHERE character_id = $1",
      [characterId],
    );
    return rows.map((r) => r.card_id);
  }

  // Personas

  async listPersonas(): Promise<Persona[]> {
    const rows = await this.db.select<{ id: string; name: string; description: string; avatar: string; expressions: string; sprite: string; sprites: string; sprite_frame?: string; shots?: string }[]>(
      "SELECT id, name, description, avatar, expressions, sprite, sprites, sprite_frame, shots FROM personas ORDER BY created_at",
    );
    return rows.map(({ sprite, sprites, sprite_frame, shots, ...r }) => ({ ...r, avatar: r.avatar ?? "", expressions: parseExpressions(r.expressions), ...spriteFields(sprite, sprites, sprite_frame), ...shotFields(shots) }));
  }

  async savePersona(p: Persona): Promise<void> {
    await this.db.execute(
      `INSERT INTO personas (id, name, description, avatar, expressions, created_at, sprite, sprites, sprite_frame, shots) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, description = excluded.description,
         avatar = excluded.avatar, expressions = excluded.expressions, sprite = excluded.sprite, sprites = excluded.sprites,
         sprite_frame = excluded.sprite_frame, shots = excluded.shots`,
      [p.id, p.name, p.description, p.avatar ?? "", JSON.stringify(p.expressions ?? []), this.now(), p.sprite ?? "", JSON.stringify(p.sprites ?? []), frameJson(p.spriteFrame), JSON.stringify(p.shots ?? [])],
    );
  }

  async deletePersona(id: string): Promise<void> {
    await this.db.execute("UPDATE stories SET persona_id = NULL WHERE persona_id = $1", [id]);
    await this.db.execute("DELETE FROM personas WHERE id = $1", [id]);
  }

  // Narrative cards

  async listCards(): Promise<NarrativeCard[]> {
    const rows = await this.db.select<CardRow[]>("SELECT * FROM narrative_cards ORDER BY type, title COLLATE NOCASE");
    return rows.map(toCard);
  }

  async saveCard(c: NarrativeCard): Promise<void> {
    const t = this.now();
    await this.db.execute(
      `INSERT INTO narrative_cards (id, type, title, content, activation, keywords, priority, is_draft, link, avatar, expressions, created_at, updated_at, sprite, sprites, light, sprite_frame, shots)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $10, $11, $12, $9, $9, $13, $14, $15, $16, $17)
       ON CONFLICT (id) DO UPDATE SET type = excluded.type, title = excluded.title, content = excluded.content,
         activation = excluded.activation, keywords = excluded.keywords, priority = excluded.priority,
         is_draft = excluded.is_draft, link = excluded.link, avatar = excluded.avatar,
         expressions = excluded.expressions, updated_at = excluded.updated_at, sprite = excluded.sprite, sprites = excluded.sprites,
         light = excluded.light, sprite_frame = excluded.sprite_frame, shots = excluded.shots`,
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
      ],
    );
  }

  async deleteCard(id: string): Promise<void> {
    await this.db.execute("UPDATE stories SET current_location_id = NULL WHERE current_location_id = $1", [id]);
    await this.db.execute("UPDATE stories SET current_genre_id = NULL WHERE current_genre_id = $1", [id]);
    await this.db.execute("DELETE FROM story_cards WHERE card_id = $1", [id]);
    await this.db.execute("DELETE FROM character_cards WHERE card_id = $1", [id]);
    await this.db.execute("DELETE FROM narrative_cards WHERE id = $1", [id]);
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
      `INSERT INTO chronicle_entries (id, story_id, turn, summary, kind, card_ids, keywords, importance, pinned, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET summary = excluded.summary, kind = excluded.kind, card_ids = excluded.card_ids,
         keywords = excluded.keywords, importance = excluded.importance, pinned = excluded.pinned`,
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
      ],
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
}

interface StoryRow {
  id: string;
  title: string;
  system_prompt: string;
  character_id: string | null;
  persona_id: string | null;
  current_location_id: string | null;
  current_genre_id?: string | null;
  author_note: string;
  tone: string;
  moods: string;
  thoughts_focus?: string;
  forms?: string;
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
});

const toStory = (r: StoryRow): Story => ({
  id: r.id,
  title: r.title,
  systemPrompt: r.system_prompt,
  characterId: r.character_id,
  personaId: r.persona_id,
  currentLocationId: r.current_location_id,
  currentGenreId: r.current_genre_id ?? null,
  authorNote: r.author_note,
  tone: r.tone ?? "",
  moods: parseMoods(r.moods),
  thoughtsFocus: r.thoughts_focus ?? "",
  forms: parsePicks(r.forms),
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
  ...shotFields(r.shots),
  ...parseForms(r.forms),
  ...(r.side_description ? { side: r.side_description } : {}),
  ...(r.side_basis ? { sideBasis: r.side_basis } : {}),
  sourceData: jsonObject(r.source_data),
});

const toCard = (r: CardRow): NarrativeCard => {
  const link = parseLink(r.link);
  const expressions = parseExpressions(r.expressions);
  const light = parseLighting(r.light);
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
    ...shotFields(r.shots),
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
