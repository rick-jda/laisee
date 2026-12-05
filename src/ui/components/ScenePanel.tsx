import { useMemo, useState } from "react";
import type { ChronicleEntry } from "../../core/chronicle";
import { CARD_TYPE_INFO, CARD_TYPES, type NarrativeCard } from "../../core/cards/types";
import { findExpression, shownImage, usableExpressions } from "../../core/expressions";
import { looksInForm } from "../../core/forms";
import { useStoryForms } from "../forms";
import { MAIN_PICK } from "../../core/locationImages";
import { useLocationPicture } from "../locationPicture";
import { isNarrator } from "../../core/narrator";
import { npcLooks } from "../../core/npcLink";
import { hasSprites } from "../../core/sprites";
import { storyCharacter } from "../../core/narrator";
import { Avatar } from "./Avatar";
import { ChevronIcon } from "./Icons";
import { ALWAYS_ON_WARNING_SHARE, LIMITS } from "../../core/limits";
import { useStore } from "../store";

/** The story's scene: who's playing, where, which cards shape replies, and how much room they take. */
export function ScenePanel({ onHide }: { onHide: () => void }) {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId))!;
  const cards = useStore((s) => s.cards);
  const personas = useStore((s) => s.personas);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const lastPrompt = useStore((s) => s.lastPrompt);
  const profile = useStore((s) => s.profiles.find((p) => p.id === s.activeProfileId));
  const messages = useStore((s) => s.messages);
  const characters = useStore((s) => s.characters);
  const chronicle = useStore((s) => s.chronicle);
  const chronicleEvery = useStore((s) => s.chronicleEvery);
  const busy = useStore((s) => s.busy);
  const chronicleNote = useStore((s) => s.chronicleNote);
  const { updateStory, setStoryCard, setView, previewPrompt, setChronicleEvery, attachAsNpc, setGenre, addStarterGenres } = useStore.getState();
  const [linking, setLinking] = useState<string | null>(null);
  const [note, setNote] = useState(story.authorNote);
  const [picking, setPicking] = useState(false);

  const attached = new Set(storyCardIds);
  const locations = cards.filter((c) => c.type === "location" && attached.has(c.id));
  const attachedCards = cards.filter((c) => attached.has(c.id));
  const currentLocation = locations.find((c) => c.id === story.currentLocationId);
  // Genres: the story's own first, then the rest of the library's, which join the story when picked.
  const genres = cards.filter((c) => c.type === "genre" && c.activation === "current");
  const storyGenres = genres.filter((c) => attached.has(c.id));
  const otherGenres = genres.filter((c) => !attached.has(c.id));
  const currentGenre = storyGenres.find((c) => c.id === story.currentGenreId);
  // Characters and personas that can join as NPCs: not the story's own character, not who you're playing.
  const castCharacters = characters.filter((c) => !isNarrator(c.id) && c.id !== story.characterId);
  const castPersonas = personas.filter((p) => p.id !== story.personaId);
  const linkedCard = (kind: "character" | "persona", id: string) => cards.find((c) => c.link?.kind === kind && c.link.id === id);
  const toggleCast = async (kind: "character" | "persona", id: string, on: boolean) => {
    const card = linkedCard(kind, id);
    if (!on) {
      if (card) await setStoryCard(card.id, false);
      return;
    }
    setLinking(id);
    try {
      await attachAsNpc(kind, id);
    } finally {
      setLinking(null);
    }
  };

  // Everything sent no matter what the chat says: the "always" part of the prompt.
  const meter = useMemo(() => {
    const preview = previewPrompt();
    if (!preview || !profile) return null;
    const always = preview.sections
      .filter((s) => !s.name.startsWith("Chat history") && !s.name.endsWith("(keyword)") && s.name !== "Example dialogue")
      .reduce((n, s) => n + s.tokens, 0);
    return { tokens: always, share: always / profile.contextSize };
    // Recompute when anything that feeds the prompt changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story, cards, storyCardIds, personas, characters, profile, messages.length]);

  const fired = lastPrompt ? cards.filter((c) => lastPrompt.firedCardIds.includes(c.id)) : [];

  return (
    <aside className="scene" aria-label="Scene">
      <div className="scene-head">
        <button className="icon-btn pane-toggle" onClick={onHide} aria-label="Hide the Scene pane" title="Hide the Scene pane">
          <ChevronIcon dir="right" />
        </button>
        <span className="scene-title">Scene</span>
      </div>
      <ViewSwitch />
      <section>
        <h2>Playing as</h2>
        <select
          aria-label="Persona"
          value={story.personaId ?? ""}
          onChange={(e) => void updateStory({ personaId: e.target.value || null })}
        >
          <option value="">No persona</option>
          {personas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button className="link small" onClick={() => setView({ name: "cards", create: "persona", attachTo: story.id })}>
          New persona
        </button>
      </section>

      <section>
        <h2>Genre</h2>
        <select
          aria-label="Genre"
          className={currentGenre ? "in-effect" : undefined}
          title={currentGenre ? `In effect: ${currentGenre.title} is sent with every reply` : undefined}
          value={currentGenre?.id ?? ""}
          onChange={(e) => void setGenre(e.target.value || null)}
        >
          <option value="">None</option>
          {storyGenres.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
          {otherGenres.length > 0 && (
            <optgroup label="Add from your library">
              {otherGenres.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {currentGenre ? (
          <button className="link small" onClick={() => setView({ name: "cards", id: currentGenre.id })}>
            Edit {currentGenre.title}
          </button>
        ) : genres.length === 0 ? (
          <p className="muted small">
            A genre sets the story's tropes, style and pacing.{" "}
            <button className="link small" onClick={() => void addStarterGenres()}>
              Add starter genres
            </button>
          </p>
        ) : null}
      </section>

      <section>
        <h2>Current location</h2>
        <select
          aria-label="Current location"
          value={story.currentLocationId ?? ""}
          onChange={(e) => void updateStory({ currentLocationId: e.target.value || null })}
        >
          <option value="">Nowhere in particular</option>
          {locations.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        {locations.length === 0 && <p className="muted small">Attach location cards to switch between them here.</p>}
        {currentLocation && <LocationPicture key={currentLocation.id} card={currentLocation} />}
      </section>

      <section>
        <div className="section-head">
          <h2>Cards in this story</h2>
          <span className="row-tight">
            <button className="small-btn" onClick={() => setPicking((v) => !v)}>
              {picking ? "Done" : "Attach"}
            </button>
            <button
              className="small-btn"
              title="Make a new card and add it to this story"
              onClick={() => setView({ name: "cards", attachTo: story.id })}
            >
              Create new
            </button>
          </span>
        </div>
        {picking ? (
          <div className="picker">
            {cards.length === 0 && castCharacters.length === 0 && castPersonas.length === 0 && (
              <button className="link small" onClick={() => setView({ name: "cards" })}>
                No cards yet. Make some in Narrative cards.
              </button>
            )}
            {CARD_TYPES.map((type) => {
              // Linked NPCs are listed under the character or persona they come from.
              const ofType = cards.filter((c) => c.type === type && !c.link);
              if (!ofType.length) return null;
              return (
                <fieldset key={type}>
                  <legend>{CARD_TYPE_INFO[type].label}</legend>
                  {ofType.map((c) => (
                    <label key={c.id} className="check">
                      <input type="checkbox" checked={attached.has(c.id)} onChange={(e) => void setStoryCard(c.id, e.target.checked)} />
                      {c.title}
                    </label>
                  ))}
                </fieldset>
              );
            })}
            {castCharacters.length > 0 && (
              <CastFieldset
                legend="Characters, as NPCs"
                people={castCharacters.map((c) => ({ id: c.id, name: c.name }))}
                isOn={(id) => attached.has(linkedCard("character", id)?.id ?? "")}
                linking={linking}
                onToggle={(id, on) => void toggleCast("character", id, on)}
              />
            )}
            {castPersonas.length > 0 && (
              <CastFieldset
                legend="Personas, as NPCs"
                people={castPersonas.map((p) => ({ id: p.id, name: p.name || "Unnamed" }))}
                isOn={(id) => attached.has(linkedCard("persona", id)?.id ?? "")}
                linking={linking}
                onToggle={(id, on) => void toggleCast("persona", id, on)}
              />
            )}
          </div>
        ) : attachedCards.length === 0 ? (
          <p className="muted small">None yet. Attach a premise, rules, lore, locations, or characters from other stories as NPCs.</p>
        ) : (
          <ul className="attached">
            {attachedCards.map((c) => (
              <li key={c.id}>
                <span className={`type-badge ${c.type}`}>{CARD_TYPE_INFO[c.type].label}</span>
                {c.type === "npc" && <NpcPortrait card={c} mood={story.moods[c.id] ?? ""} />}
                <button className="link" onClick={() => setView({ name: "cards", id: c.id })}>
                  {c.title}
                </button>
                {c.link && <span className="muted small" title={`Follows ${c.title}'s ${c.link.kind === "character" ? "character card" : "persona"}`}>linked</span>}
                {c.activation === "off" && <span className="muted small">off</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Author's note</h2>
        <textarea
          rows={3}
          // A green border while a saved note goes into the prompt; plain when empty.
          className={story.authorNote.trim() ? "in-effect" : undefined}
          title={story.authorNote.trim() ? "In effect: sent with every reply" : undefined}
          value={note}
          maxLength={LIMITS.authorNote}
          placeholder="A nudge for the next replies, e.g. &quot;The storm is getting worse.&quot;"
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== story.authorNote && void updateStory({ authorNote: note })}
        />
      </section>

      {meter && profile && (
        <section>
          <h2>Always sent</h2>
          <div className={`meter ${meter.share > ALWAYS_ON_WARNING_SHARE ? "warn" : ""}`}>
            <div style={{ width: `${Math.min(100, meter.share * 100)}%` }} />
          </div>
          <p className={`small ${meter.share > ALWAYS_ON_WARNING_SHARE ? "warn-text" : "muted"}`}>
            About {meter.tokens.toLocaleString()} of {profile.contextSize.toLocaleString()} tokens (
            {Math.round(meter.share * 100)}%).
            {meter.share > ALWAYS_ON_WARNING_SHARE && " That leaves little room for the chat. Trim or switch off some always-on cards."}
          </p>
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>Chronicle</h2>
          <select
            className="small-select"
            aria-label="How often to update the chronicle"
            value={chronicleEvery}
            onChange={(e) => void setChronicleEvery(Number(e.target.value))}
          >
            <option value={1}>Every reply</option>
            <option value={2}>Every 2 replies</option>
            <option value={5}>Every 5 replies</option>
            <option value={0}>Off</option>
          </select>
        </div>
        {busy && <p className="muted small busy">{busy}</p>}
        {!busy && chronicleNote && <p className="muted small">{chronicleNote}</p>}
        {chronicle.length === 0 ? (
          <p className="muted small">
            {chronicleEvery ? "Key events will be noted here as the story goes, and recalled when they matter again." : "Off. Turn it on to keep a log of key events."}
          </p>
        ) : (
          <ul className="chronicle">
            {[...chronicle].reverse().map((e) => (
              <ChronicleItem key={e.id} entry={e} recalled={!!lastPrompt?.recalledEntryIds?.includes(e.id)} />
            ))}
          </ul>
        )}
      </section>

      {lastPrompt && (
        <section>
          <h2>Fired last turn</h2>
          {fired.length === 0 ? (
            <p className="muted small">No keyword cards matched.</p>
          ) : (
            <ul className="attached">
              {fired.map((c) => (
                <li key={c.id}>
                  {c.title}
                  {lastPrompt.skippedCardIds.includes(c.id) && <span className="muted small"> (no room)</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </aside>
  );
}

/** A list of characters or personas to tick on and off as NPCs in the story. */
function CastFieldset(props: {
  legend: string;
  people: { id: string; name: string }[];
  isOn: (id: string) => boolean;
  linking: string | null;
  onToggle: (id: string, on: boolean) => void;
}) {
  return (
    <fieldset>
      <legend>{props.legend}</legend>
      {props.people.map((p) => (
        <label key={p.id} className="check">
          <input type="checkbox" checked={props.isOn(p.id)} disabled={props.linking !== null} onChange={(e) => props.onToggle(p.id, e.target.checked)} />
          {p.name}
          {props.linking === p.id && <span className="muted small busy"> trimming…</span>}
        </label>
      ))}
    </fieldset>
  );
}

/** An NPC's portrait, from its linked card or its own, showing the expression its mood picks. */
function NpcPortrait({ card, mood }: { card: NarrativeCard; mood: string }) {
  const characters = useStore((s) => s.characters);
  const personas = useStore((s) => s.personas);
  const forms = useStoryForms();
  const src0 = card.link?.kind === "character" ? (characters.find((x) => x.id === card.link!.id) ?? null) : null;
  const looks = looksInForm(npcLooks(card, characters, personas), src0, forms.now[card.id]);
  if (!looks.avatar && !looks.expressions.length) return null;
  const hit = findExpression(looks, mood);
  const src = hit ? shownImage(hit.image) : shownImage(looks.avatar) || shownImage(looks.expressions[0]?.image);
  return <Avatar src={src} name={card.title} size={20} />;
}

function ChronicleItem({ entry, recalled }: { entry: ChronicleEntry; recalled: boolean }) {
  const { saveChronicleEntry, deleteChronicleEntry } = useStore.getState();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(entry.summary);
  return (
    <li className={entry.pinned ? "pinned" : ""}>
      <div className="entry-head">
        <span className="muted small">
          Turn {entry.turn} · {entry.kind}
          {recalled && " · recalled"}
        </span>
        <span className="entry-tools">
          <button
            className="ghost"
            title={entry.pinned ? "Unpin" : "Pin: always recall this"}
            aria-label={entry.pinned ? "Unpin" : "Pin"}
            aria-pressed={entry.pinned}
            onClick={() => void saveChronicleEntry({ ...entry, pinned: !entry.pinned })}
          >
            {entry.pinned ? "★" : "☆"}
          </button>
          <button className="ghost" aria-label="Edit entry" onClick={() => setEditing((v) => !v)}>
            ✎
          </button>
          <button className="ghost" aria-label="Delete entry" onClick={() => void deleteChronicleEntry(entry.id)}>
            ✕
          </button>
        </span>
      </div>
      {editing ? (
        <textarea
          autoFocus
          rows={3}
          value={text}
          maxLength={LIMITS.chronicle}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            setEditing(false);
            if (text.trim() && text !== entry.summary) void saveChronicleEntry({ ...entry, summary: text.trim() });
          }}
        />
      ) : (
        <p className="small">{entry.summary}</p>
      )}
    </li>
  );
}

/**
 * The current location's picture: a variant when one was mentioned since the
 * scene arrived, or the one the player picked, or the main image (see
 * core/locationImages). The menu under it picks one by hand.
 */
function LocationPicture({ card }: { card: NarrativeCard }) {
  const { pickLocationPicture, setView } = useStore.getState();
  const variants = usableExpressions(card);
  const pic = useLocationPicture(card)!;
  const edit = () => setView({ name: "expressions", id: card.id, location: true });
  if (!card.avatar && !variants.length) {
    return (
      <button className="link small" onClick={edit}>
        Add pictures of {card.title}
      </button>
    );
  }
  return (
    <div className="location-picture">
      <button className="location-picture-img" title={`Change the pictures of ${card.title}`} onClick={edit}>
        {pic.image ? <img src={pic.image} alt={pic.variant ? `${card.title}: ${pic.variant}` : card.title} /> : <span className="muted small">No main image</span>}
      </button>
      {variants.length > 0 && (
        <>
          <select aria-label="Picture shown" value={pic.variant || MAIN_PICK} onChange={(e) => void pickLocationPicture(e.target.value)}>
            <option value={MAIN_PICK}>Main image</option>
            {variants.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
              </option>
            ))}
          </select>
          <span className="muted why">
            {pic.why === "mention"
              ? "Mentioned in the story. Stays until another variant comes up or the scene moves."
              : pic.why === "picked"
                ? "Your pick. Stays until a variant is mentioned or the scene moves."
                : `Shows a variant when the story mentions it.`}
          </span>
        </>
      )}
    </div>
  );
}

/**
 * Chat, Visual Novel or RPG: how the story is shown. In the Visual Novel and RPG views a
 * switch puts your own sprite on the stage too, and a note points to where
 * sprites are added when the story's character has none.
 */
function ViewSwitch() {
  const mode = useStore((s) => s.chatMode);
  const showMe = useStore((s) => s.vnShowMe);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId))!;
  const character = useStore((s) => storyCharacter(story.characterId, s.characters));
  const persona = useStore((s) => s.personas.find((p) => p.id === story.personaId));
  const { setLayout, setView } = useStore.getState();
  // RPG mode is the Visual Novel stage with choices, so it has the same options here.
  const vn = mode !== "chat";
  return (
    <section>
      <h2>View</h2>
      <div className="segmented" role="radiogroup" aria-label="How the story is shown">
        <button role="radio" aria-checked={mode === "chat"} className={mode === "chat" ? "on" : ""} onClick={() => void setLayout({ chatMode: "chat" })}>
          Chat
        </button>
        <button role="radio" aria-checked={mode === "vn"} className={mode === "vn" ? "on" : ""} onClick={() => void setLayout({ chatMode: "vn" })}>
          Visual novel
        </button>
        <button
          role="radio"
          aria-checked={mode === "rpg"}
          className={mode === "rpg" ? "on" : ""}
          onClick={() => void setLayout({ chatMode: "rpg" })}
          title="The scene with up to three choices for your next move, offered by the model each turn, and your own move written in beside them"
        >
          RPG
        </button>
      </div>
      {vn && (
        <>
          <label className="check small">
            <input type="checkbox" checked={showMe} disabled={!persona} onChange={(e) => void setLayout({ vnShowMe: e.target.checked })} />
            Show me on stage
          </label>
          {persona && showMe && !hasSprites(persona) && (
            <button className="link small" onClick={() => setView({ name: "sprites", id: persona.id, persona: true })}>
              Add sprites for {persona.name}
            </button>
          )}
          {character && !isNarrator(character.id) && !hasSprites(character) && (
            <button className="link small" onClick={() => setView({ name: "sprites", id: character.id })}>
              Add sprites for {character.name}
            </button>
          )}
        </>
      )}
    </section>
  );
}
