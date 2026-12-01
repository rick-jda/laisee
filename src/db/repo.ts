import type { BackendKind, ConnectionProfile, Role } from "../core/types";
import type { Db } from "./types";

export interface Story {
  id: string;
  title: string;
  systemPrompt: string;
  createdAt: number;
  updatedAt: number;
}

export interface Message {
  id: string;
  storyId: string;
  parentId: string | null;
  role: Role;
  swipes: string[];
  activeSwipe: number;
  createdAt: number;
}

/** The text currently shown for a message. */
export function messageText(m: Message): string {
  return m.swipes[m.activeSwipe] ?? "";
}

export const newId = (): string => crypto.randomUUID();

/** Data access for LMRP. Every method is one or two small queries. */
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

  async createStory(title: string, systemPrompt = ""): Promise<Story> {
    const t = this.now();
    const story: Story = { id: newId(), title, systemPrompt, createdAt: t, updatedAt: t };
    await this.db.execute(
      "INSERT INTO stories (id, title, system_prompt, created_at, updated_at) VALUES ($1, $2, $3, $4, $5)",
      [story.id, story.title, story.systemPrompt, t, t],
    );
    return story;
  }

  async updateStory(id: string, fields: { title?: string; systemPrompt?: string }): Promise<void> {
    await this.db.execute(
      `UPDATE stories SET title = COALESCE($2, title), system_prompt = COALESCE($3, system_prompt), updated_at = $4
       WHERE id = $1`,
      [id, fields.title ?? null, fields.systemPrompt ?? null, this.now()],
    );
  }

  async deleteStory(id: string): Promise<void> {
    await this.db.execute("DELETE FROM messages WHERE story_id = $1", [id]);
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

  async addMessage(storyId: string, role: Role, text: string, parentId: string | null): Promise<Message> {
    const message: Message = {
      id: newId(),
      storyId,
      parentId,
      role,
      swipes: [text],
      activeSwipe: 0,
      createdAt: this.now(),
    };
    await this.db.execute(
      `INSERT INTO messages (id, story_id, parent_id, role, swipes, active_swipe, created_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6)`,
      [message.id, storyId, parentId, role, JSON.stringify(message.swipes), message.createdAt],
    );
    await this.db.execute("UPDATE stories SET updated_at = $2 WHERE id = $1", [storyId, message.createdAt]);
    return message;
  }

  /** Replaces the text of the message's active swipe. */
  async setMessageText(message: Message, text: string): Promise<Message> {
    const swipes = message.swipes.slice();
    swipes[message.activeSwipe] = text;
    await this.db.execute("UPDATE messages SET swipes = $2 WHERE id = $1", [message.id, JSON.stringify(swipes)]);
    return { ...message, swipes };
  }

  async deleteMessage(id: string): Promise<void> {
    await this.db.execute("DELETE FROM messages WHERE id = $1", [id]);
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
  created_at: number;
  updated_at: number;
}

interface MessageRow {
  id: string;
  story_id: string;
  parent_id: string | null;
  role: string;
  swipes: string;
  active_swipe: number;
  created_at: number;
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
  };
}
