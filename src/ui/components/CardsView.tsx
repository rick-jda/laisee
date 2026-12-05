import { useEffect, useRef, useState } from "react";
import { activationLabel, activationsFor, CARD_TYPE_INFO, CARD_TYPES, type CardType, type Character, type Expression, type NarrativeCard, type Persona } from "../../core/cards/types";
import { cardsIn, characterRows, libraryLabel, type LibraryFilter } from "../../core/library";
import { fillMacros } from "../../core/macros";
import { isNarrator, narratorFirst } from "../../core/narrator";
import { newId } from "../../db/repo";
import { useStore } from "../store";
import { LimitedField } from "./LimitedField";
import { linkedSource, npcLooks } from "../../core/npcLink";
import { Avatar } from "./Avatar";
import { PersonaEditor } from "./PersonaEditor";
import { ListIcon, PlusIcon, TilesIcon } from "./Icons";
import { ShotsField } from "./ShotsView";
import { shownImage } from "../../core/expressions";
import { missingStarterGenres, STARTER_GENRES } from "../../core/genres";

const blank = (type: CardType): NarrativeCard => ({
  id: newId(),
  type,
  title: "",
  content: "",
  activation: CARD_TYPE_INFO[type].defaultActivation,
  keywords: [],
  priority: 0,
});

/** A persona with nothing in it yet. */
const blankPersona = (): Persona => ({ id: newId(), name: "", description: "" });

type Open =
  | { kind: "card"; card: NarrativeCard }
  | { kind: "persona"; persona: Persona }
  | { kind: "character"; id: string }
  | null;

/** One entry in the list or tile view. */
type Item = {
  id: string;
  name: string;
  picture: string;
  type: CardType | "persona" | "character";
  label: string;
  flags: string[];
  draft?: boolean;
  /** Listed under the character it follows (an NPC linked to a character, in Characters). */
  nested?: boolean;
  open: Open;
};

/**
 * The Library's cards: characters, the player's own personas, and narrative
 * cards. Characters and personas live in their own tables, and characters keep
 * their fuller editor (Expressions, Sprites, Forms), but all of them are listed
 * here. The sidebar's entries under Narrative cards pick which kind is shown.
 */
export function CardsView({
  initialId,
  create,
  from,
  attachTo = null,
  filter = "all",
}: {
  initialId: string | null;
  create?: "persona";
  /** A character to fill a new persona in from ("Turn into persona"). */
  from?: string;
  attachTo?: string | null;
  filter?: LibraryFilter;
}) {
  const cards = useStore((s) => s.cards);
  const personas = useStore((s) => s.personas);
  const characters = useStore((s) => s.characters);
  const defaultPersonaId = useStore((s) => s.defaultPersonaId);
  const { setLayout, setView, importCharacter, addStarter } = useStore.getState();
  const story = useStore((s) => (attachTo ? s.stories.find((x) => x.id === attachTo) : undefined));
  const [open, setOpen] = useState<Open>(() => {
    if (create === "persona") return { kind: "persona", persona: blankPersona() };
    if (attachTo) return { kind: "card", card: blank("lore") };
    const card = cards.find((c) => c.id === initialId);
    if (card) return { kind: "card", card };
    const persona = personas.find((p) => p.id === initialId);
    if (persona) return { kind: "persona", persona };
    return characters.some((c) => c.id === initialId) ? { kind: "character", id: initialId! } : null;
  });
  const openId = open?.kind === "card" ? open.card.id : open?.kind === "persona" ? open.persona.id : open?.id;
  // The persona this view was opened to create, which "Turn into persona" fills in.
  const firstPersonaId = useRef(open?.kind === "persona" ? open.persona.id : null);
  // Only the card (or persona) opened from the story's chat goes back to it. Picking another one leaves that mode.
  const [attachId, setAttachId] = useState<string | null>(() => (attachTo && openId ? openId : null));
  const attaching = story && openId && openId === attachId ? { id: story.id, title: story.title } : null;
  /** A new card switched to Persona in its Type menu: opens a new persona in its place, still going back to the story. */
  const toPersona = (cardId: string) => {
    const p = blankPersona();
    setOpen({ kind: "persona", persona: p });
    if (attachId === cardId) setAttachId(p.id);
  };
  const layout = useStore((s) => s.cardsLayout);
  const [picking, setPicking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const tiles = layout === "tiles";
  const hasOwnCharacter = characters.some((c) => !isNarrator(c.id));

  const characterItem = (c: Character): Item => ({
    id: c.id,
    name: c.name || "Unnamed",
    picture: c.avatar || c.expressions?.[0]?.image || "",
    type: "character",
    label: "Character",
    flags: isNarrator(c.id) ? ["built in"] : [],
    open: { kind: "character", id: c.id },
  });
  const cardItem = (c: NarrativeCard, nested = false): Item => {
    const looks = c.type === "npc" ? npcLooks(c, characters, personas) : c;
    return {
      id: c.id,
      name: c.title || "Untitled",
      picture: looks.avatar || looks.expressions?.[0]?.image || "",
      type: c.type,
      label: CARD_TYPE_INFO[c.type].label,
      flags: [c.link ? "linked" : "", c.activation === "off" ? "off" : ""].filter(Boolean),
      draft: c.draft,
      nested,
      open: { kind: "card", card: c },
    };
  };
  const personaItem = (p: Persona): Item => ({
    id: p.id,
    name: p.name || "Unnamed",
    picture: p.avatar || p.expressions?.[0]?.image || "",
    type: "persona",
    label: "Persona",
    flags: p.id === defaultPersonaId ? ["default"] : [],
    open: { kind: "persona", persona: p },
  });
  const items: Item[] =
    filter === "character"
      ? characterRows(characters, cards).map((r) => (r.kind === "character" ? characterItem(r.character) : cardItem(r.card, !!r.of)))
      : [
          ...(filter === "all" ? narratorFirst(characters).map(characterItem) : []),
          ...(filter === "all" || filter === "persona" ? personas.map(personaItem) : []),
          ...cardsIn(filter, cards).map((c) => cardItem(c)),
        ];
  const count = items.length;
  const canImport = filter === "all" || filter === "character";

  const importFiles = async (files: FileList | null) => {
    let last: Character | null = null;
    for (const file of Array.from(files ?? [])) last = (await importCharacter(file)) ?? last;
    if (last) setOpen({ kind: "character", id: last.id });
  };

  return (
    <section
      className="page"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        void importFiles(e.dataTransfer.files);
      }}
    >
      <header className="page-header">
        <h1>{filter === "all" ? "Narrative cards" : libraryLabel(filter)}</h1>
        <div className="actions">
          {canImport && (
            <button onClick={() => fileInput.current?.click()} title="Import a character card (PNG, JSON or CHARX) made in another roleplay app">
              Import character
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept=".png,.json,.charx,image/png,application/json"
            multiple
            hidden
            onChange={(e) => {
              void importFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <button className="primary with-icon" onClick={() => setPicking(true)} aria-haspopup="dialog">
            <PlusIcon size={14} />
            New card
          </button>
        </div>
      </header>
      {picking && (
        <NewCardDialog
          onClose={() => setPicking(false)}
          onPick={(v) => {
            setPicking(false);
            if (v === "character") return setView({ name: "character", id: null });
            setOpen(v === "persona" ? { kind: "persona", persona: blankPersona() } : { kind: "card", card: blank(v) });
          }}
        />
      )}
      <div className={tiles ? "split tiles-layout" : "split"}>
        <div className="list-pane">
          <div className="list-bar">
            <span className="muted small">
              {count} {count === 1 ? "card" : "cards"}
            </span>
            <div className="segmented icon-seg" role="radiogroup" aria-label="Show cards as">
              <button role="radio" aria-checked={!tiles} className={tiles ? "" : "on"} title="List" aria-label="List" onClick={() => void setLayout({ cardsLayout: "list" })}>
                <ListIcon size={14} />
              </button>
              <button role="radio" aria-checked={tiles} className={tiles ? "on" : ""} title="Cards" aria-label="Cards" onClick={() => void setLayout({ cardsLayout: "tiles" })}>
                <TilesIcon size={14} />
              </button>
            </div>
          </div>
          {count === 0 && (
            <p className="muted small pad">
              {filter === "persona"
                ? "No personas yet. Use New card, then Persona, to make the character you play."
                : filter === "all"
                  ? "No cards here yet. Use New card to add one."
                  : `No ${libraryLabel(filter).toLowerCase()} yet. Use New card to add one.`}
            </p>
          )}
          {tiles ? (
            <ul className="card-tiles">
              {items.map((it) => (
                <li key={it.id}>
                  <CardTile
                    on={openId === it.id}
                    picture={it.picture}
                    name={it.name}
                    type={it.type}
                    label={it.label}
                    flags={it.flags}
                    draft={it.draft}
                    onClick={() => setOpen(it.open)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <ul className="card-list">
              {items.map((it) => (
                <li key={it.id} className={it.nested ? "nested" : undefined}>
                  <button className={openId === it.id ? "on" : ""} onClick={() => setOpen(it.open)}>
                    <span className={`type-badge ${it.type}`}>{it.label}</span>
                    <span className="card-title">{it.name}</span>
                    {it.flags.map((f) => (
                      <span key={f} className="muted small">
                        {f}
                      </span>
                    ))}
                    {it.draft && <span className="draft-badge">draft</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="edit-pane">
          {open?.kind === "card" ? (
            <CardEditor
              key={open.card.id}
              card={open.card}
              attachTo={attaching}
              onPersona={() => toPersona(open.card.id)}
              onDone={(c) => {
                setOpen(c ? { kind: "card", card: c } : null);
                if (c?.id !== attachId) setAttachId(null);
              }}
            />
          ) : open?.kind === "persona" ? (
            <PersonaEditor
              key={open.persona.id}
              persona={open.persona}
              attachTo={attaching}
              fromCharacter={create === "persona" && open.persona.id === firstPersonaId.current ? from : undefined}
              onDone={(p) => {
                setOpen(p ? { kind: "persona", persona: p } : null);
                if (p?.id !== attachId) setAttachId(null);
              }}
            />
          ) : open?.kind === "character" ? (
            <CharacterPanel key={open.id} id={open.id} onOpenCard={(c) => setOpen({ kind: "card", card: c })} />
          ) : filter === "character" && !hasOwnCharacter ? (
            <div className="empty drop">
              <p>
                <strong>Drop a character card here</strong>, or use Import character.
              </p>
              <p className="muted small">PNG and JSON cards in the Character Card V1, V2 and V3 formats work.</p>
              <p className="muted small">New here? The starter story shows every kind of narrative card at work.</p>
              <div className="row">
                <button onClick={() => void addStarter()}>Play the starter story</button>
                <button onClick={() => setView({ name: "campaign" })}>Build your own with Quick start</button>
              </div>
            </div>
          ) : (
            <div className="empty">
              <p>Pick a card to edit, or make a new one.</p>
              {(filter === "all" || filter === "character") && (
                <p className="muted small">A character is who a story is about. Start a story with one, or drop a character card here to import it.</p>
              )}
              {filter !== "character" && filter !== "persona" && (
                <p className="muted small">Cards you attach to a story shape every reply. Attach them from the scene panel in a story.</p>
              )}
              {(filter === "genre" || filter === "all") && <StarterGenres cards={cards} />}
              {(filter === "all" || filter === "persona") && (
                <p className="muted small">A persona is the character you play. Pick one for each story under Playing as, in the scene panel.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Offers the starter genres the library doesn't have yet. */
function StarterGenres({ cards }: { cards: NarrativeCard[] }) {
  const missing = missingStarterGenres(cards);
  if (!missing.length) return null;
  const some = missing.length < STARTER_GENRES.length;
  return (
    <div className="starter-genres">
      <p className="muted small">
        A genre card sets the story's tropes, style and pacing. {some ? "Add the starter genres you don't have yet" : "Start with a few ready-made ones"}: {missing.map((g) => g.title).join(", ")}.
      </p>
      <button onClick={() => void useStore.getState().addStarterGenres()}>Add starter genres</button>
    </div>
  );
}

/** A character picked in the list: who they are, and the way into their own editor. */
function CharacterPanel({ id, onOpenCard }: { id: string; onOpenCard: (c: NarrativeCard) => void }) {
  const c = useStore((s) => s.characters.find((x) => x.id === id));
  const allCards = useStore((s) => s.cards);
  const { newStory, setView } = useStore.getState();
  if (!c) return <p className="muted">This character no longer exists.</p>;
  const npcs = allCards.filter((x) => x.type === "npc" && x.link?.kind === "character" && x.link.id === c.id);
  const narrator = isNarrator(c.id);
  const extras = [
    c.expressions?.length ? `${c.expressions.length} expression${c.expressions.length === 1 ? "" : "s"}` : "",
    c.sprites?.length || c.sprite ? `${(c.sprites?.length ?? 0) + (c.sprite ? 1 : 0)} sprite${(c.sprites?.length ?? 0) + (c.sprite ? 1 : 0) === 1 ? "" : "s"}` : "",
    c.forms?.length ? `${c.forms.length} form${c.forms.length === 1 ? "" : "s"}` : "",
  ].filter(Boolean);

  return (
    <div className="character-panel">
      <div className="character-panel-top">
        <Avatar src={c.avatar} name={c.name} size={96} />
        <div className="char-info">
          <span className="type-badge character">Character</span>
          <h2>{c.name}</h2>
          {narrator && <span className="pill builtin">Built in</span>}
          <p className="muted small">{extras.length ? extras.join(" · ") : "No expressions, sprites or forms yet."}</p>
        </div>
      </div>
      <p className="small character-panel-text">{fillMacros(c.description, { char: c.name, user: "you" }) || "No description yet."}</p>
      {c.tags.length > 0 && (
        <div className="tags">
          {c.tags.slice(0, 8).map((t) => (
            <span key={t} className="pill">
              {t}
            </span>
          ))}
        </div>
      )}
      <div className="actions">
        <button className="primary" onClick={() => void newStory(c.id)}>
          Start story
        </button>
        <button onClick={() => setView({ name: "character", id: c.id })}>Edit character</button>
        {!narrator && (
          <button
            onClick={() => setView({ name: "cards", create: "persona", from: c.id })}
            title={`Make a persona from ${c.name}, so you can play as them. The model shortens the card; the card stays as it is.`}
          >
            Turn into persona
          </button>
        )}
      </div>
      <p className="muted small">Characters open in their own editor, with Expressions, Sprites and Forms.</p>
      {npcs.length > 0 && (
        <div className="linked-npcs small">
          <span className="muted">Attached to stories as an NPC:</span>
          {npcs.map((n) => (
            <button key={n.id} className="small-btn" onClick={() => onOpenCard(n)}>
              <span className="type-badge npc">NPC</span> {n.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** One card in the tile view: its picture (or a tinted letter), name and type. */
function CardTile({
  on,
  picture,
  name,
  type,
  label,
  flags,
  draft,
  onClick,
}: {
  on: boolean;
  picture: string;
  name: string;
  type: CardType | "persona" | "character";
  label: string;
  flags: string[];
  draft?: boolean;
  onClick: () => void;
}) {
  return (
    <button className={on ? "card-tile on" : "card-tile"} onClick={onClick} aria-pressed={on}>
      <span className={`tile-pic t-${type}`}>
        {picture ? <img src={picture} alt="" /> : <span aria-hidden="true">{name.trim().charAt(0).toUpperCase() || "?"}</span>}
        {draft && <span className="draft-badge">draft</span>}
      </span>
      <span className="tile-text">
        <span className="tile-name">{name}</span>
        <span className="tile-meta">
          <span className={`type-badge ${type}`}>{label}</span>
          {flags.map((f) => (
            <span key={f} className="muted small">
              {f}
            </span>
          ))}
        </span>
      </span>
    </button>
  );
}

/** The New card popup: Character and Persona first, then the story card types, each with a line on what it's for. */
function NewCardDialog({ onPick, onClose }: { onPick: (v: CardType | "persona" | "character") => void; onClose: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog new-card-dialog" role="dialog" aria-modal="true" aria-label="New card" onClick={(e) => e.stopPropagation()}>
        <header className="dialog-head">
          <h2>New card</h2>
          <button className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="dialog-body">
          <div className="new-card-grid">
            <button ref={first} className="new-card-option character-option" onClick={() => onPick("character")}>
              <span className="type-badge character">Character</span>
              <span className="small">Who the story is about. Opens the full editor, with Expressions, Sprites and Forms.</span>
            </button>
            <button className="new-card-option persona-option" onClick={() => onPick("persona")}>
              <span className="type-badge persona">Persona</span>
              <span className="small">Who you play. Pick one for each story under Playing as.</span>
            </button>
          </div>
          <div className="section-label">Story cards</div>
          <div className="new-card-grid">
            {CARD_TYPES.map((t) => (
              <button key={t} className="new-card-option" onClick={() => onPick(t)}>
                <span className={`type-badge ${t}`}>{CARD_TYPE_INFO[t].label}</span>
                <span className="muted small">{CARD_TYPE_INFO[t].hint}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function CardEditor({
  card,
  onDone,
  onPersona,
  attachTo,
}: {
  card: NarrativeCard;
  onDone: (c: NarrativeCard | null) => void;
  /** Turns this new card into a new persona instead. */
  onPersona: () => void;
  /** The story this new card joins when saved. Saving then returns to that story's chat. */
  attachTo: { id: string; title: string } | null;
}) {
  const exists = useStore((s) => s.cards.some((c) => c.id === card.id));
  // A linked NPC's text follows its source, so the stored version (refreshed after a source edit) is shown.
  const stored = useStore((s) => s.cards.find((x) => x.id === card.id));
  const characters = useStore((s) => s.characters);
  const personas = useStore((s) => s.personas);
  const inStory = useStore((s) => s.activeStoryId !== null && s.storyCardIds.includes(card.id));
  const storyTitle = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId)?.title);
  const { saveCard, deleteCard, setNotice, setError, setView, setStoryCard, copyLinkedNpc } = useStore.getState();
  const [c, setC] = useState(card);
  const linked = stored?.link ? stored : null;
  const source = linked ? linkedSource(linked, characters, personas) : null;
  const looks = c.type === "npc" ? npcLooks(linked ?? c, characters, personas) : null;
  const [keywordText, setKeywordText] = useState(card.keywords.join(", "));
  const [armed, setArmed] = useState(false);
  const update = (patch: Partial<NarrativeCard>) => setC((x) => ({ ...x, ...patch }));
  const allowed = activationsFor(c.type);

  /** Saves what's typed so far (keeping a draft a draft) and opens the location's pictures. */
  const openPictures = async () => {
    if (!c.title.trim()) {
      setError("Give the location a title first.");
      return;
    }
    await saveCard({ ...c, title: c.title.trim(), keywords: keywordText.split(",").map((k) => k.trim()).filter(Boolean) });
    if (attachTo && useStore.getState().activeStoryId === attachTo.id) await setStoryCard(c.id, true);
    setView({ name: "expressions", id: c.id, location: true });
  };

  /**
   * Opens an NPC's sprites: a linked NPC's are its source card's, so that card's Sprites page opens;
   * otherwise saves what's typed so far (keeping a draft a draft) and opens the card's own.
   */
  const openSprites = async () => {
    if (linked && source) {
      setView(source.kind === "character" ? { name: "sprites", id: source.id } : { name: "sprites", id: source.id, persona: true });
      return;
    }
    if (!c.title.trim()) {
      setError("Give the NPC a name first.");
      return;
    }
    // Pictures are edited on their own page, so keep whatever is saved there.
    const fresh = useStore.getState().cards.find((x) => x.id === c.id);
    await saveCard({
      ...c,
      title: c.title.trim(),
      keywords: keywordText.split(",").map((k) => k.trim()).filter(Boolean),
      shots: fresh?.shots ?? c.shots,
      sprite: fresh ? fresh.sprite : c.sprite,
      sprites: fresh ? fresh.sprites : c.sprites,
      spriteFrame: fresh ? fresh.spriteFrame : c.spriteFrame,
    });
    if (attachTo && useStore.getState().activeStoryId === attachTo.id) await setStoryCard(c.id, true);
    setView({ name: "sprites", id: c.id, card: true });
  };

  /** Saves what's typed so far (keeping a draft a draft) and opens the card's Dynamic Shots. */
  const openShots = async () => {
    if (!c.title.trim()) {
      setError("Give the card a title first.");
      return;
    }
    const fresh = useStore.getState().cards.find((x) => x.id === c.id);
    const fields = { ...c, title: c.title.trim(), keywords: keywordText.split(",").map((k) => k.trim()).filter(Boolean), shots: fresh?.shots ?? c.shots };
    await saveCard(linked ? { ...fields, title: linked.title, content: linked.content, link: linked.link } : fields);
    if (attachTo && useStore.getState().activeStoryId === attachTo.id) await setStoryCard(c.id, true);
    setView({ name: "shots", id: c.id, kind: "card" });
  };

  const save = async () => {
    if (!c.title.trim()) {
      setError("Give the card a title first.");
      return;
    }
    // Saving by hand means the player has checked it, so it's no longer a draft.
    // Dynamic Shots are edited on their own page, so keep whatever is saved there.
    // So are sprites.
    const fresh = useStore.getState().cards.find((x) => x.id === c.id);
    const shots = fresh?.shots ?? c.shots;
    const pictures = fresh ? { sprite: fresh.sprite, sprites: fresh.sprites, spriteFrame: fresh.spriteFrame } : {};
    const fields = { ...c, draft: false, title: c.title.trim(), keywords: keywordText.split(",").map((k) => k.trim()).filter(Boolean), shots, ...pictures };
    // A linked NPC keeps the name, text and link it has now; only its settings are the player's.
    const saved = linked ? { ...fields, title: linked.title, content: linked.content, link: linked.link } : fields;
    await saveCard(saved);
    if (attachTo && useStore.getState().activeStoryId === attachTo.id) {
      await setStoryCard(saved.id, true);
      setNotice(`Saved ${saved.title} and added it to this story.`);
      setView({ name: "chat" });
      return;
    }
    setNotice(`Saved ${saved.title}.`);
    onDone(saved);
  };

  return (
    <div className="card-editor">
      {attachTo && (
        <div className="attach-note small">
          <span>
            This card will be added to <strong>{attachTo.title || "your story"}</strong> when you save it.
          </span>
          <button className="small-btn" onClick={() => setView({ name: "chat" })}>
            Back to story
          </button>
        </div>
      )}
      {linked && (
        <div className="attach-note small linked-note">
          {looks && (looks.avatar || looks.expressions[0]) && <Avatar src={looks.avatar || looks.expressions[0]!.image} name={linked.title} size={40} />}
          <span>
            {source ? (
              <>
                Linked to {source.name}'s {source.kind === "character" ? "character card" : "persona"}. Its name, text, portrait and expressions follow that card, trimmed to fit an NPC. Make a separate copy to change it here.
              </>
            ) : (
              <>Linked to a card that no longer exists.</>
            )}
          </span>
          <span className="row-tight">
            {source && (
              <button
                className="small-btn"
                onClick={() => setView(source.kind === "character" ? { name: "character", id: source.id } : { name: "cards", id: source.id })}
              >
                Edit {source.name}
              </button>
            )}
            <button
              className="small-btn"
              title={inStory ? `Swap this NPC for a copy that belongs to ${storyTitle || "this story"} alone` : "Make an unlinked copy you can change freely"}
              onClick={async () => {
                const copy = await copyLinkedNpc(linked.id);
                if (!copy) return;
                setNotice(
                  inStory
                    ? `Made a separate copy of ${copy.title} for ${storyTitle || "this story"}. Change it freely; edits to the original no longer carry over.`
                    : `Made a separate copy of ${copy.title}. Change it freely; the linked card stays as it was.`,
                );
                onDone(copy);
              }}
            >
              Make a separate copy
            </button>
          </span>
        </div>
      )}
      {!linked && looks && (looks.avatar || looks.expressions.length > 0) && (
        <div className="row-tight npc-looks">
          <Avatar src={looks.avatar || looks.expressions[0]!.image} name={c.title} size={40} />
          <span className="muted small">
            Portrait{looks.expressions.length ? ` and ${looks.expressions.length} expression${looks.expressions.length === 1 ? "" : "s"}` : ""} kept from the card it was copied from.
          </span>
          <button className="small-btn" onClick={() => update({ avatar: undefined, expressions: undefined })}>
            Remove
          </button>
        </div>
      )}
      <div className="form two">
        <label>
          Type
          <select
            disabled={!!linked}
            value={c.type}
            onChange={(e) => {
              if (e.target.value === "persona") return onPersona();
              const type = e.target.value as CardType;
              update({ type, activation: CARD_TYPE_INFO[type].defaultActivation });
            }}
          >
            {CARD_TYPES.map((t) => (
              <option key={t} value={t}>
                {CARD_TYPE_INFO[t].label}
              </option>
            ))}
            {!exists && <option value="persona">Persona (who you play)</option>}
          </select>
        </label>
        <label>
          Title
          <input value={linked ? linked.title : c.title} readOnly={!!linked} onChange={(e) => update({ title: e.target.value })} placeholder="The Silver Lantern" />
        </label>
      </div>
      {card.draft && (
        <p className="draft-note small">
          The app drafted this card before the story said much about it. Check it over, then save to keep it.
        </p>
      )}
      <p className="muted small">{CARD_TYPE_INFO[c.type].hint}</p>
      {linked ? (
        <label className="stack">
          Content <span className="muted small">(follows {linked.title}'s card)</span>
          <textarea rows={8} value={linked.content} readOnly />
        </label>
      ) : (
        <LimitedField label="Content" limit={c.type} rows={8} value={c.content} onChange={(v) => update({ content: v })} />
      )}
      {c.type === "location" && (
        <div className="location-pictures">
          {c.avatar || c.expressions?.[0] ? (
            <img src={c.avatar || c.expressions![0]!.image} alt="" />
          ) : (
            <span className="location-pictures-empty" aria-hidden="true" />
          )}
          <span className="small">
            <strong>Pictures</strong>
            <br />
            <span className="muted">
              {c.avatar || c.expressions?.length
                ? [c.avatar ? "Main image" : "No main image", c.expressions?.length ? `${c.expressions.length} variant${c.expressions.length === 1 ? "" : "s"}` : ""]
                    .filter(Boolean)
                    .join(" and ") + (c.light || c.expressions?.some((e) => e.light) ? ", with sprite lighting" : "")
                : "None yet. Add a main image, and variants for landmarks that show when they're mentioned. Each can also set how its light falls on sprites."}
            </span>
          </span>
          <button className="small-btn" onClick={() => void openPictures()}>
            {c.avatar || c.expressions?.length ? "Edit pictures" : "Add pictures"}
          </button>
        </div>
      )}
      {c.type === "npc" && (
        <NpcSpritesField
          name={linked ? linked.title : c.title}
          sprite={linked ? looks?.sprite : (stored?.sprite ?? c.sprite)}
          sprites={linked ? looks?.sprites : (stored?.sprites ?? c.sprites)}
          source={source ? { name: source.name } : null}
          onOpen={() => void openSprites()}
        />
      )}
      {c.type !== "genre" && <ShotsField shots={stored?.shots ?? c.shots} onOpen={() => void openShots()} />}
      <div className="form two">
        <label>
          When it's sent
          <select value={c.activation} onChange={(e) => update({ activation: e.target.value as NarrativeCard["activation"] })}>
            {allowed.map((a) => (
              <option key={a} value={a}>
                {activationLabel(c.type, a)}
              </option>
            ))}
          </select>
        </label>
        {c.type !== "genre" && (
          <label>
            Priority
            <input title="When keyword cards compete for space, higher priority goes first." type="number" value={c.priority} onChange={(e) => update({ priority: Number(e.target.value) })} />
          </label>
        )}
      </div>
      {c.type === "genre" && (
        <p className="muted small">
          A story can have several genres attached; pick the one in effect under Genre in the Scene pane, and swap it at any point. It goes near the top of the prompt, after the Rules and before the Premise, and the Tone switcher fine-tunes it for each scene.
        </p>
      )}
      {c.activation === "keyword" && (
        <label className="stack">
          Keywords <span className="muted small">(comma separated, whole words, any case)</span>
          <input value={keywordText} onChange={(e) => setKeywordText(e.target.value)} placeholder="lantern, silver lantern" />
        </label>
      )}
      <div className="actions">
        <button className="primary" onClick={() => void save()}>
          Save
        </button>
        {exists &&
          (armed ? (
            <button
              className="danger"
              onClick={async () => {
                await deleteCard(c.id);
                onDone(null);
              }}
            >
              Delete for good
            </button>
          ) : (
            <button className="danger" onClick={() => setArmed(true)}>
              Delete
            </button>
          ))}
      </div>
    </div>
  );
}

/** An NPC card's Sprites row: its own sprites, or (linked) its source card's, with a button to their page. */
function NpcSpritesField({
  name,
  sprite,
  sprites,
  source,
  onOpen,
}: {
  name: string;
  sprite: string | undefined;
  sprites: Expression[] | undefined;
  /** The card a linked NPC takes its sprites from. */
  source: { name: string } | null;
  onOpen: () => void;
}) {
  const list = [...(shownImage(sprite) ? [{ name: "main", image: sprite! }] : []), ...(sprites ?? []).filter((e) => shownImage(e.image))];
  const any = list.length > 0;
  return (
    <div className="field expressions-summary npc-sprites">
      <div className="field-head">
        <span>Sprites</span>
        <button className="small-btn" onClick={onOpen}>
          {source ? `${any ? "Edit" : "Add"} ${source.name}'s sprites` : any ? "Edit sprites" : "Add sprites"}
        </button>
      </div>
      {any && (
        <div className="expressions-strip sprites-strip">
          {list.slice(0, 12).map((e, i) => (
            <span key={i} className="expressions-chip" title={e.name}>
              <img src={e.image} alt="" />
              <code>{e.name}</code>
            </span>
          ))}
          {list.length > 12 && <span className="muted small">+{list.length - 12} more</span>}
        </div>
      )}
      <p className="field-note">
        {source
          ? `Linked, so ${name} stands on the Visual Novel and RPG stage with ${source.name}'s sprites, framing included.`
          : any
            ? `${name} steps onto the Visual Novel and RPG stage when a reply names them while this card is attached. The mood you set for ${name} in the chat header picks a variant.`
            : `Full-body pictures of ${name || "this NPC"} for the Visual Novel and RPG views. They step onto the stage when a reply names them while this card is attached.`}
      </p>
    </div>
  );
}
