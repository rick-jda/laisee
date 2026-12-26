import { addCampaignTo, campaignDetailsJson, campaignIdFrom, detailsFor, normalizeCampaignId, parseCampaignDetails, renameCampaign, uniqueCampaignId } from "./campaignDetails";
import { isNarrator } from "./narrator";

/**
 * Full story backups: writing one, reading one back, and working out what an
 * import adds to the library.
 *
 * A backup holds the story's own database rows, so everything saved with a
 * story (branches, reply versions, Forms, plot, sheets) comes along, and so
 * does anything a later migration adds a column for. A new table that belongs
 * to a story has to be added to BACKUP_TABLES and Repo.storyBackupRows.
 *
 * Nothing in the library is overwritten by an import. Backups come from
 * outside the app, so every row is checked against the database's own columns
 * before any of it is used.
 */

export const STORY_BACKUP_FORMAT = "laisee-story";
export const STORY_BACKUP_VERSION = 2;

/** In the order they're inserted, so foreign keys always point at rows already there. */
export const BACKUP_TABLES = [
  "characters",
  "narrative_cards",
  "character_cards",
  "stories",
  "story_cards",
  "story_cast",
  "messages",
  "chronicle_entries",
  "chronicle_reads",
  "chronicle_recaps",
  "scene_sheets",
  "settings",
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

export type Row = Record<string, string | number | null>;
export type BackupRows = Record<BackupTable, Row[]>;

export interface StoryBackup {
  rows: BackupRows;
  /** Made before backups were complete: one branch, and characters by name only. */
  partial: boolean;
}

/** A column as SQLite's table_info describes it. */
export interface Column {
  name: string;
  type: string;
}

/** What's in the database an import goes into. */
export interface BackupLibrary {
  stories: { id: string; campaign_id: string }[];
  characters: Row[];
  cards: Row[];
  columns: Record<BackupTable, Column[]>;
}

/** What to do with a card or character that has changed in the library since the backup. */
export type Differing = "library" | "copies";

export interface BackupItem {
  name: string;
  /** "character", or the card's type. */
  kind: string;
}

export interface BackupSummary {
  title: string;
  messages: number;
  branches: number;
  chronicle: number;
  partial: boolean;
  /** The story is already here, so the import becomes a second copy of it. */
  storyExists: boolean;
  /** Not in the library yet. */
  added: BackupItem[];
  /** In the library, and different there. */
  differing: BackupItem[];
  /** In the library already, unchanged. */
  same: number;
}

export interface BackupPlan {
  storyId: string;
  summary: BackupSummary;
  inserts: { table: BackupTable; row: Row }[];
  /** Cards already in the library whose Campaign-Specific Details also name the imported story. */
  details: { table: "characters" | "narrative_cards"; id: string; json: string }[];
}

const emptyRows = (): BackupRows => Object.fromEntries(BACKUP_TABLES.map((t) => [t, []])) as unknown as BackupRows;

const DAMAGED = "The backup is damaged";
const NEWER = "This backup was made by a newer version of LAISEE. Update LAISEE, then import it again.";

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function backupToJson(rows: BackupRows, now: number): string {
  return JSON.stringify(
    { format: STORY_BACKUP_FORMAT, version: STORY_BACKUP_VERSION, title: rows.stories[0]?.title ?? "", exportedAt: new Date(now).toISOString(), tables: rows },
    null,
    2,
  );
}

function readJson(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
}

/** Whether a file is a story backup, whatever its version. */
export const isStoryBackup = (text: string): boolean => text.includes(STORY_BACKUP_FORMAT) && readJson(text)?.format === STORY_BACKUP_FORMAT;

/** Reads a backup file. Throws with a message for the player when it can't be used. */
export function parseStoryBackup(text: string, newId: () => string): StoryBackup {
  const file = readJson(text);
  if (file?.format !== STORY_BACKUP_FORMAT) throw new Error("This isn't a LAISEE story backup. Pick a file made with Export full backup (JSON).");
  if (typeof file.version !== "number") throw new Error(`${DAMAGED}: it doesn't say which version it is.`);
  if (file.version > STORY_BACKUP_VERSION) throw new Error(NEWER);
  if (file.version < 2) return { rows: fromVersion1(file, newId), partial: true };

  if (!isObject(file.tables)) throw new Error(`${DAMAGED}: the story is missing.`);
  const rows = emptyRows();
  for (const [table, list] of Object.entries(file.tables)) {
    if (!(BACKUP_TABLES as readonly string[]).includes(table)) throw new Error(NEWER);
    if (!Array.isArray(list) || !list.every(isObject)) throw new Error(`${DAMAGED}: ${table} can't be read.`);
    rows[table as BackupTable] = list as Row[];
  }
  if (rows.stories.length !== 1) throw new Error(`${DAMAGED}: the story is missing.`);
  return { rows, partial: false };
}

/** Every value fits its column, so nothing unexpected reaches the database or the screens that read it. */
function checkRows(rows: BackupRows, columns: BackupLibrary["columns"]): void {
  for (const table of BACKUP_TABLES) {
    const types = new Map(columns[table].map((c) => [c.name, c.type.toUpperCase()]));
    for (const row of rows[table]) {
      for (const [name, value] of Object.entries(row)) {
        const type = types.get(name);
        if (type === undefined) throw new Error(NEWER);
        if (value !== null && typeof value !== (type === "TEXT" ? "string" : "number")) throw new Error(`${DAMAGED}: ${table} has a wrong ${name}.`);
      }
      if (types.has("id") && !row.id) throw new Error(`${DAMAGED}: ${table} has a row with no id.`);
    }
  }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/**
 * Points a row at the new ids. Ids are UUIDs, so one found inside a JSON
 * column (moods, plot, targets, branch scenes) only ever means that row.
 */
function remap(row: Row, ids: Map<string, string>): Row {
  if (!ids.size) return row;
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => {
      if (typeof v !== "string" || v.startsWith("data:")) return [k, v];
      return [k, ids.get(v) ?? v.replace(UUID, (id) => ids.get(id) ?? id)];
    }),
  );
}

/** Dates change with every save, and details are compared for this story only. */
const NOT_COMPARED = new Set(["id", "created_at", "updated_at", "campaign_details"]);

/** Whether the library's row says the same as the backup's. Columns the backup doesn't know are left out. */
function sameRow(ours: Row, theirs: Row, campaignId: string): boolean {
  for (const [k, v] of Object.entries(theirs)) if (!NOT_COMPARED.has(k) && String(ours[k] ?? "") !== String(v ?? "")) return false;
  const texts = (r: Row) => detailsFor(parseCampaignDetails(r.campaign_details as string | null), campaignId);
  const mine = texts(ours);
  return texts(theirs).every((t) => mine.includes(t));
}

/** Messages with each one after the message it follows, otherwise in the order they came. */
function parentsFirst(messages: Row[]): Row[] {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const placed = new Set<Row>();
  for (const m of messages) {
    const chain: Row[] = [];
    const climbing = new Set<Row>();
    for (let at: Row | undefined = m; at && !placed.has(at); at = byId.get(at.parent_id ?? null)) {
      if (climbing.has(at)) throw new Error(`${DAMAGED}: its messages go round in a circle.`);
      climbing.add(at);
      chain.push(at);
    }
    for (const x of chain.reverse()) placed.add(x);
  }
  return [...placed].map((m) => (byId.has(m.parent_id ?? null) ? m : { ...m, parent_id: null }));
}

/**
 * Works out an import: which rows to add, under which ids. The story keeps
 * its id when it's free, so going back and forth between two computers
 * doesn't pile up copies of its cards; a story that's still here is never
 * touched, and the import becomes a second one.
 */
export function planImport(backup: StoryBackup, library: BackupLibrary, differing: Differing, newId: () => string, now: number): BackupPlan {
  const { rows } = backup;
  checkRows(rows, library.columns);
  const story = rows.stories[0]!;
  const oldStoryId = story.id as string;
  const ids = new Map<string, string>();

  // The campaign ID is unique across stories, so the import may need another.
  const oldCampaign = normalizeCampaignId(String(story.campaign_id ?? ""));
  const campaign = uniqueCampaignId(oldCampaign || campaignIdFrom(String(story.title ?? "")), library.stories.map((s) => s.campaign_id).filter(Boolean));

  const summary: BackupSummary = {
    title: String(story.title ?? ""),
    messages: rows.messages.length,
    branches: 0,
    chronicle: rows.chronicle_entries.length,
    partial: backup.partial,
    storyExists: library.stories.some((s) => s.id === oldStoryId),
    added: [],
    differing: [],
    same: 0,
  };
  const details: BackupPlan["details"] = [];
  /** Rows to add to the library, by the id they have in the backup. */
  const adding = new Map<string, Row>();
  /** Backup ids that will exist after the import. */
  const known = new Set<string>();
  /** Library rows that already stand for a row in the backup, so two alike never become one. */
  const spoken = new Set([...rows.characters, ...rows.narrative_cards].map((r) => r.id));

  const place = (table: "characters" | "narrative_cards", theirs: Row) => {
    const id = theirs.id as string;
    if (known.has(id)) return;
    known.add(id);
    const ours = table === "characters" ? library.characters : library.cards;
    const title = table === "characters" ? "name" : "title";
    const item: BackupItem = { name: String(theirs[title] ?? ""), kind: table === "characters" ? "character" : String(theirs.type ?? "") };
    const byId = ours.find((r) => r.id === id);
    const sameName = (r: Row) => String(r[title]).trim().toLowerCase() === item.name.trim().toLowerCase();
    let use: Row | undefined;
    if (isNarrator(id)) use = byId;
    else if (backup.partial && table === "characters") use = ours.find(sameName);
    else use = byId && sameRow(byId, theirs, oldCampaign) ? byId : ours.find((r) => !spoken.has(r.id!) && r[title] === theirs[title] && sameRow(r, theirs, oldCampaign));
    if (use) summary.same += 1;
    else if (byId) {
      summary.differing.push(item);
      if (differing === "library") use = byId;
    } else summary.added.push(item);

    if (!use) {
      if (byId) ids.set(id, newId());
      adding.set(id, theirs);
      return;
    }
    spoken.add(use.id!);
    if (use.id !== id) ids.set(id, use.id as string);
    if (campaign === oldCampaign) return;
    // Under another campaign ID the card's details for this story need to name that one too.
    const wanted = parseCampaignDetails(theirs.campaign_details as string | null).filter((d) => d.campaigns.includes(oldCampaign)).map((d) => d.id);
    const mine = parseCampaignDetails(use.campaign_details as string | null);
    if (mine.some((d) => wanted.includes(d.id) && !d.campaigns.includes(campaign))) {
      details.push({ table, id: use.id as string, json: campaignDetailsJson(addCampaignTo(mine, campaign, wanted, "", newId)) });
    }
  };

  for (const c of rows.characters) place("characters", c);
  // Cards the story uses, and the ones that come with a character that's new here.
  const characterCards = rows.character_cards.filter((l) => adding.has(l.character_id as string));
  const needed = new Set([...rows.story_cards, ...characterCards].map((l) => l.card_id));
  needed.add(story.current_location_id ?? null).add(story.current_genre_id ?? null);
  for (const c of rows.narrative_cards) if (needed.has(c.id!)) place("narrative_cards", c);

  if (summary.storyExists) {
    ids.set(oldStoryId, newId());
    for (const t of ["messages", "chronicle_entries", "chronicle_recaps", "scene_sheets"] as const) for (const r of rows[t]) ids.set(r.id as string, newId());
  }

  const ref = (id: string | number | null | undefined) => (typeof id === "string" && known.has(id) ? id : null);
  const inserts: BackupPlan["inserts"] = [];
  const add = (table: BackupTable, list: Row[]) => {
    for (const r of list) inserts.push({ table, row: remap(r, ids) });
  };
  const messages = parentsFirst(rows.messages);
  const followed = new Set(messages.map((m) => m.parent_id));
  summary.branches = messages.filter((m) => !followed.has(m.id!)).length;

  const forCampaign = (r: Row): Row => {
    const renamed = renameCampaign(parseCampaignDetails(r.campaign_details as string | null), oldCampaign, campaign);
    return renamed ? { ...r, campaign_details: campaignDetailsJson(renamed) } : r;
  };
  const added = (list: Row[]) => list.filter((r) => adding.has(r.id as string)).map(forCampaign);
  const ofStory = (list: Row[]) => list.map((r) => ({ ...r, story_id: oldStoryId }));

  add("characters", added(rows.characters));
  add("narrative_cards", added(rows.narrative_cards));
  add("character_cards", characterCards.filter((l) => ref(l.card_id)));
  add("stories", [
    {
      ...story,
      title: summary.storyExists ? `${summary.title} (restored)` : summary.title,
      campaign_id: campaign,
      character_id: ref(story.character_id),
      player_id: ref(story.player_id),
      current_location_id: ref(story.current_location_id),
      current_genre_id: ref(story.current_genre_id),
      // The link to a prequel holds only where that story is.
      prequel_id: library.stories.some((s) => s.id === story.prequel_id) ? story.prequel_id! : null,
      persona_id: null,
      updated_at: now,
    },
  ]);
  add("story_cards", ofStory(rows.story_cards.filter((l) => ref(l.card_id))));
  add("story_cast", ofStory(rows.story_cast.filter((l) => ref(l.character_id))));
  add("messages", ofStory(messages));
  for (const t of ["chronicle_entries", "chronicle_reads", "chronicle_recaps", "scene_sheets"] as const) add(t, ofStory(rows[t]));
  // Only settings named after something this import adds: never the app's own.
  add(
    "settings",
    rows.settings.filter((s) => {
      const id = /^[A-Za-z]+:(.+)$/.exec(String(s.key))?.[1];
      return id !== undefined && (id === oldStoryId || adding.has(id));
    }),
  );
  return { storyId: ids.get(oldStoryId) ?? oldStoryId, summary, inserts, details };
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const number = (v: unknown, or: number): number => (typeof v === "number" && Number.isFinite(v) ? v : or);

/**
 * Backups made before version 2 name things instead of giving ids, and hold
 * one branch and no character cards. This turns one into rows, with the
 * characters as bare names for planImport to match with the library.
 */
function fromVersion1(file: Record<string, unknown>, newId: () => string): BackupRows {
  if (!Array.isArray(file.messages)) throw new Error(`${DAMAGED}: the messages are missing.`);
  const rows = emptyRows();
  const storyId = newId();
  const time = (v: unknown, or: number) => Date.parse(text(v)) || or;
  const started = time(file.createdAt, Date.now());
  const stamps = { created_at: started, updated_at: started };
  const byName = new Map<string, string>();

  const character = (name: string, description: string): string | null => {
    if (!name.trim()) return null;
    const row: Row = { id: newId(), name, description, ...stamps };
    rows.characters.push(row);
    byName.set(name, row.id as string);
    return row.id as string;
  };
  const main = character(text(file.character), "");
  const persona = isObject(file.persona) ? file.persona : {};
  const player = character(text(persona.name), text(persona.description));

  const cards = list(file.cards);
  const cardIds = cards.map((c) => {
    const id = newId();
    byName.set(text(c.title), id);
    return id;
  });
  const named = (v: unknown) => strings(v).flatMap((n) => byName.get(n) ?? []);
  cards.forEach((c, i) => {
    const row: Row = {
      id: cardIds[i]!,
      type: text(c.type),
      title: text(c.title),
      content: text(c.content),
      activation: text(c.activation),
      keywords: JSON.stringify(strings(c.keywords)),
      priority: number(c.priority, 0),
      ...stamps,
    };
    if (c.type === "arc") row.beats = JSON.stringify(strings(c.beats).map((t) => ({ id: newId(), text: t })));
    if (c.type === "trope") {
      row.targets = JSON.stringify(named(c.targets).map((id) => ({ id })));
      row.track = c.track === true ? 1 : 0;
    }
    if (c.type === "event" && isObject(c.event)) {
      row.event = JSON.stringify({ chance: number(c.event.chance, 0), locations: named(c.event.locations), involved: named(c.event.involved), repeatable: c.event.repeatable === true });
    }
    rows.narrative_cards.push(row);
    rows.story_cards.push({ story_id: storyId, card_id: cardIds[i]! });
  });

  let parent: string | null = null;
  list(file.messages).forEach((m, i) => {
    const id = newId();
    const swipes = strings(m.versions).length ? strings(m.versions) : [text(m.text)];
    const images = strings(m.pictures);
    rows.messages.push({
      id,
      story_id: storyId,
      parent_id: parent,
      role: text(m.role),
      swipes: JSON.stringify(swipes),
      active_swipe: number(m.shown, 0),
      meta: JSON.stringify(images.length ? { images } : {}),
      created_at: time(m.at, started + i),
    });
    // They were read when they were written; without this the chronicle would read the whole story again.
    if (m.role === "assistant") swipes.forEach((_, swipe) => rows.chronicle_reads.push({ story_id: storyId, message_id: id, swipe }));
    parent = id;
  });
  const messageAt = (turn: number) => (rows.messages[turn - 1]?.id as string | undefined) ?? null;
  const lastReply = rows.messages.filter((m) => m.role === "assistant").at(-1)?.id ?? null;

  for (const e of list(file.chronicle)) {
    const turn = number(e.turn, 1);
    rows.chronicle_entries.push({
      id: newId(),
      story_id: storyId,
      turn,
      summary: text(e.summary),
      kind: text(e.kind) || "event",
      card_ids: JSON.stringify(named(e.involves)),
      keywords: JSON.stringify(strings(e.keywords)),
      importance: number(e.importance, 1),
      pinned: e.pinned === true ? 1 : 0,
      created_at: started,
      message_id: messageAt(turn),
    });
  }
  // Which entries the recap covers wasn't saved: none, so the next one takes them all in again and loses nothing.
  if (text(file.recap)) rows.chronicle_recaps.push({ id: newId(), story_id: storyId, message_id: lastReply, upto_turn: 0, text: text(file.recap), created_at: started });
  if (isObject(file.rightNow)) {
    rows.scene_sheets.push({ id: newId(), story_id: storyId, message_id: lastReply, turn: rows.messages.length, lines: JSON.stringify(file.rightNow), created_at: started });
  }

  const byTitle = (type: string, title: unknown) => cardIds[cards.findIndex((c) => c.type === type && c.title === title)] ?? null;
  const moods = isObject(file.moods) ? file.moods : {};
  rows.stories.push({
    id: storyId,
    title: text(file.title) || "Imported story",
    author_note: text(file.authorNote),
    tone: text(file.tone),
    moods: JSON.stringify(Object.fromEntries(Object.entries(moods).flatMap(([name, mood]) => (byName.has(name) && typeof mood === "string" ? [[byName.get(name)!, mood]] : [])))),
    character_id: main,
    player_id: player,
    current_location_id: byTitle("location", file.currentLocation),
    current_genre_id: byTitle("genre", file.genre),
    ...stamps,
  });
  return rows;
}
