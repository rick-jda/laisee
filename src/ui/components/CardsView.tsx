import { useEffect, useRef, useState } from "react";
import { activationLabel, activationsFor, CARD_TYPE_INFO, type CardType, type Character, type NarrativeCard } from "../../core/cards/types";
import { cardsIn, libraryLabel, NEW_CARD_TYPES, type LibraryFilter } from "../../core/library";
import { fillMacros } from "../../core/macros";
import { isNarrator, narratorFirst } from "../../core/narrator";
import { newId } from "../../db/repo";
import { useStore } from "../store";
import { LimitedField } from "./LimitedField";
import { Avatar } from "./Avatar";
import { ListIcon, PlusIcon, TilesIcon } from "./Icons";
import { ShotsField } from "./ShotsView";
import { CampaignDetailsField } from "./CampaignDetails";
import { TitleCard } from "./TravelStage";
import { TITLE_STYLE_INFO, TITLE_STYLES, type LocationTitleCard, type TitleStyle } from "../../core/titleCards";
import { missingStarterGenres, STARTER_GENRES } from "../../core/genres";
import { DEFAULT_BEATS, newBeat } from "../../core/plot";
import { BeatsField, EventFields, TargetsField } from "./PlotFields";
import { DEFAULT_EVENT } from "../../core/randomEvents";

const blank = (type: CardType): NarrativeCard => ({
  id: newId(),
  type,
  title: "",
  content: "",
  activation: CARD_TYPE_INFO[type].defaultActivation,
  keywords: [],
  priority: 0,
  ...(type === "arc" ? { beats: freshBeats() } : {}),
  ...(type === "event" ? { event: { ...DEFAULT_EVENT } } : {}),
});

/** A new arc's beats: two empty ones. */
const freshBeats = () => Array.from({ length: DEFAULT_BEATS }, () => newBeat(newId()));

/** Arcs, tropes and Random Events: no Dynamic Shots, priority or keywords. */
const PLOT_TYPES = new Set<CardType>(["arc", "trope", "event"]);

/** Types that are best sent by keyword; Always is still allowed, with a note about the cost. */
const KEYWORD_FIRST = new Set<CardType>(["lore", "npc", "item", "custom"]);

type Open =
  | { kind: "card"; card: NarrativeCard }
  | { kind: "character"; id: string }
  | null;

/** One entry in the list or tile view. */
type Item = {
  id: string;
  name: string;
  picture: string;
  type: CardType | "character";
  label: string;
  flags: string[];
  draft?: boolean;
  open: Open;
};

/**
 * The Library's cards: characters and narrative cards. Characters live in
 * their own table and keep their fuller editor (Expressions, Sprites, Forms,
 * Side Character Mode), but they're listed here too. Every character can be
 * a story's main character, a side character, or the one the player plays.
 * The sidebar's entries under Narrative cards pick which kind is shown.
 */
export function CardsView({
  initialId,
  attachTo = null,
  filter = "all",
}: {
  initialId: string | null;
  attachTo?: string | null;
  filter?: LibraryFilter;
}) {
  const allCards = useStore((s) => s.cards);
  // A story's side characters show up as cards for the story; here they're characters.
  const cards = allCards.filter((c) => !c.cast);
  const characters = useStore((s) => s.characters);
  const defaultPersonaId = useStore((s) => s.defaultPersonaId);
  const { setLayout, setView, importCharacter, addStarter } = useStore.getState();
  const story = useStore((s) => (attachTo ? s.stories.find((x) => x.id === attachTo) : undefined));
  const [open, setOpen] = useState<Open>(() => {
    if (attachTo) return { kind: "card", card: blank("lore") };
    const card = cards.find((c) => c.id === initialId);
    if (card) return { kind: "card", card };
    return characters.some((c) => c.id === initialId) ? { kind: "character", id: initialId! } : null;
  });
  const openId = open?.kind === "card" ? open.card.id : open?.id;
  // Only the card opened from the story's chat goes back to it. Picking another one leaves that mode.
  const [attachId, setAttachId] = useState<string | null>(() => (attachTo && openId ? openId : null));
  const attaching = story && openId && openId === attachId ? { id: story.id, title: story.title } : null;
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
    flags: isNarrator(c.id) ? ["built in"] : [c.id === defaultPersonaId ? "you, by default" : "", c.side?.trim() ? "side version" : ""].filter(Boolean),
    open: { kind: "character", id: c.id },
  });
  const cardItem = (c: NarrativeCard): Item => ({
    id: c.id,
    name: c.title || "Untitled",
    picture: c.avatar || c.expressions?.[0]?.image || "",
    type: c.type,
    label: CARD_TYPE_INFO[c.type].label,
    flags: [c.activation === "off" ? "off" : ""].filter(Boolean),
    draft: c.draft,
    open: { kind: "card", card: c },
  });
  const items: Item[] = [
    ...(filter === "all" || filter === "character" ? narratorFirst(characters).map(characterItem) : []),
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
          {filter === "genre" && (
            <button onClick={() => setView({ name: "genreChat" })} title="Define a genre's tropes, tone, style and pacing by chatting with Lacy">
              ✦ Create with Lacy
            </button>
          )}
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
            setOpen({ kind: "card", card: blank(v) });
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
              {filter === "all"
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
                <li key={it.id}>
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
              onDone={(c) => {
                setOpen(c ? { kind: "card", card: c } : null);
                if (c?.id !== attachId) setAttachId(null);
              }}
            />
          ) : open?.kind === "character" ? (
            <CharacterPanel key={open.id} id={open.id} />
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
                <p className="muted small">
                  Every character can be a story's main character, a side character, or the one you play. Start a story with one, or drop a character card here to import it.
                </p>
              )}
              {filter !== "character" && (
                <p className="muted small">Cards you attach to a story shape every reply. Attach them from the scene panel in a story.</p>
              )}
              {(filter === "genre" || filter === "all") && <StarterGenres cards={cards} />}
              {filter === "genre" && (
                <div className="starter-genres">
                  <p className="muted small">Make your own: Lacy asks about the tropes, tone, style and pacing you want and writes the card with you.</p>
                  <button onClick={() => setView({ name: "genreChat" })}>✦ Create a genre with Lacy</button>
                </div>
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
function CharacterPanel({ id }: { id: string }) {
  const c = useStore((s) => s.characters.find((x) => x.id === id));
  const defaultPersonaId = useStore((s) => s.defaultPersonaId);
  const { newStory, setView, setDefaultPersona } = useStore.getState();
  if (!c) return <p className="muted">This character no longer exists.</p>;
  const narrator = isNarrator(c.id);
  const extras = [
    c.expressions?.length ? `${c.expressions.length} expression${c.expressions.length === 1 ? "" : "s"}` : "",
    spriteCount(c) ? `${spriteCount(c)} sprite${spriteCount(c) === 1 ? "" : "s"}` : "",
    c.forms?.length ? `${c.forms.length} form${c.forms.length === 1 ? "" : "s"}` : "",
    c.side?.trim() ? "side version" : "",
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
        {!narrator && c.id !== defaultPersonaId && (
          <button onClick={() => void setDefaultPersona(c.id)} title={`New stories are played as ${c.name}, until you pick someone else under Playing as.`}>
            Play as by default
          </button>
        )}
      </div>
      <p className="muted small">Characters open in their own editor, with Expressions, Sprites and Forms.</p>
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
  type: CardType | "character";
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

/** The New card popup: Character first, then the story card types, each with a line on what it's for. */
function NewCardDialog({ onPick, onClose }: { onPick: (v: CardType | "character") => void; onClose: () => void }) {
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
              <span className="small">
                Anyone in a story: its main character, a side character, or who you play. Opens the full editor, with Expressions, Sprites, Forms and Side Character Mode.
              </span>
            </button>
          </div>
          <div className="section-label">Story cards</div>
          <div className="new-card-grid">
            {NEW_CARD_TYPES.map((t) => (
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
  attachTo,
}: {
  card: NarrativeCard;
  onDone: (c: NarrativeCard | null) => void;
  /** The story this new card joins when saved. Saving then returns to that story's chat. */
  attachTo: { id: string; title: string } | null;
}) {
  const exists = useStore((s) => s.cards.some((c) => c.id === card.id));
  const stored = useStore((s) => s.cards.find((x) => x.id === card.id));
  const { saveCard, deleteCard, setNotice, setError, setView, setStoryCard } = useStore.getState();
  const [c, setC] = useState(card);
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

  /** Saves what's typed so far (keeping a draft a draft) and opens the card's Dynamic Shots. */
  const openShots = async () => {
    if (!c.title.trim()) {
      setError("Give the card a title first.");
      return;
    }
    const fresh = useStore.getState().cards.find((x) => x.id === c.id);
    const fields = { ...c, title: c.title.trim(), keywords: keywordText.split(",").map((k) => k.trim()).filter(Boolean), shots: fresh?.shots ?? c.shots };
    await saveCard(fields);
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
    // Campaign IDs are required: details that name no campaign would never be sent.
    const campaignDetails = (c.campaignDetails ?? []).filter((e) => e.text.trim() || e.campaigns.length);
    if (campaignDetails.some((e) => !e.campaigns.length)) {
      setError("Give each Campaign-Specific Details entry at least one campaign ID.");
      return;
    }
    const plotFields = c.type === "trope" ? { targets: (c.targets ?? []).filter((t) => t.id) } : {};
    const saved = { ...c, ...plotFields, campaignDetails, draft: false, title: c.title.trim(), keywords: keywordText.split(",").map((k) => k.trim()).filter(Boolean), shots, ...pictures };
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
            <div className="form two">
        <label>
          Type
          <select
            value={c.type}
            onChange={(e) => {
              const type = e.target.value as CardType;
              update({
                type,
                activation: CARD_TYPE_INFO[type].defaultActivation,
                ...(type === "arc" && !c.beats?.length ? { beats: freshBeats() } : {}),
                ...(type === "event" && !c.event ? { event: { ...DEFAULT_EVENT } } : {}),
              });
            }}
          >
            {(NEW_CARD_TYPES.includes(c.type) ? NEW_CARD_TYPES : [c.type, ...NEW_CARD_TYPES]).map((t) => (
              <option key={t} value={t}>
                {CARD_TYPE_INFO[t].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Title
          <input value={c.title} onChange={(e) => update({ title: e.target.value })} placeholder="The Silver Lantern" />
        </label>
      </div>
      {card.draft && (
        <p className="draft-note small">
          The app drafted this card before the story said much about it. Check it over, then save to keep it.
        </p>
      )}
      <p className="muted small">{CARD_TYPE_INFO[c.type].hint}</p>
      {c.type === "arc" ? (
        <BeatsField beats={c.beats ?? []} onChange={(beats) => update({ beats })} />
      ) : (
        <LimitedField
          label={c.type === "trope" ? "What the trope is" : c.type === "event" ? "What happens" : "Content"}
          limit={c.type}
          rows={c.type === "trope" || c.type === "event" ? 5 : 8}
          value={c.content}
          onChange={(v) => update({ content: v })}
          {...(c.type === "trope" ? { placeholder: "Alice starts cold and cutting toward the hero, and thaws slowly: a joke, a favour, a confession. Never all at once." } : {})}
          {...(c.type === "event" ? { placeholder: "Bandits ambush the party on the road. Their number, how well armed they are and what they're after are up to the scene." } : {})}
        />
      )}
      {c.type === "trope" && <TargetsField card={c} onChange={update} />}
      {c.type === "event" && <EventFields card={c} onChange={update} />}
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
      {c.type === "location" && <TitleCardField card={c} onChange={(titleCard) => update({ titleCard })} />}
      {!PLOT_TYPES.has(c.type) && c.type !== "genre" && <ShotsField shots={stored?.shots ?? c.shots} onOpen={() => void openShots()} />}
      {c.type !== "arc" && c.type !== "event" && <CampaignDetailsField card={c} onChange={(campaignDetails) => update({ campaignDetails })} />}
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
        {c.type !== "genre" && !PLOT_TYPES.has(c.type) && (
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
      {c.type === "genre" && stored && (
        <div className="row">
          <button className="small-btn" title="Open this genre in a chat with Lacy to sharpen its tropes, tone, style and pacing" onClick={() => void useStore.getState().refineGenre(stored.id)}>
            ✦ Refine with Lacy
          </button>
          <span className="muted small">Uses the saved version; save your changes here first.</span>
        </div>
      )}
      {c.activation === "keyword" && (
        <label className="stack">
          Keywords <span className="muted small">(comma separated, whole words, any case)</span>
          <input value={keywordText} onChange={(e) => setKeywordText(e.target.value)} placeholder={c.title.trim() ? `None: uses the title, “${c.title.trim()}”` : "lantern, silver lantern"} />
          {!keywordText.trim() && c.title.trim() && (
            <span className="muted small">With no keywords, the card comes in when its title is mentioned.</span>
          )}
        </label>
      )}
      {c.activation === "always" && KEYWORD_FIRST.has(c.type) && (
        <p className="muted small">Sent with every reply, so it takes room in every prompt. “Sent when a keyword appears” keeps prompts shorter, which helps smaller models.</p>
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


/** Every sprite a card holds: Neutral, the core poses and the mood sprites. */
const spriteCount = (c: { sprite?: string; sprites?: unknown[]; coreSprites?: object }) => (c.sprites?.length ?? 0) + (c.sprite ? 1 : 0) + Object.keys(c.coreSprites ?? {}).length;

/**
 * A location's title card, shown on the Visual Novel and RPG stage when the
 * story travels there: whether its description shows in small print under the
 * name, and its own style (or the app's, from Settings), with a still preview.
 */
function TitleCardField({ card, onChange }: { card: NarrativeCard; onChange: (t: NarrativeCard["titleCard"]) => void }) {
  const appStyle = useStore((s) => s.titleStyle);
  const when = useStore((s) => s.titleCards);
  const t = card.titleCard ?? {};
  const set = (patch: Partial<LocationTitleCard>) => {
    const next = { ...t, ...patch };
    if (!next.style) delete next.style;
    if (!next.description) delete next.description;
    onChange(Object.keys(next).length ? next : undefined);
  };
  const picture = card.avatar || card.expressions?.[0]?.image || "";
  return (
    <div className="title-card-field">
      <div className="form two">
        <label>
          Title card style
          <select value={t.style ?? ""} onChange={(e) => set({ style: (e.target.value || undefined) as TitleStyle | undefined })}>
            <option value="">As in Settings ({TITLE_STYLE_INFO[appStyle].label})</option>
            {TITLE_STYLES.map((s) => (
              <option key={s} value={s}>
                {TITLE_STYLE_INFO[s].label}
              </option>
            ))}
          </select>
        </label>
        <label className="check title-card-check">
          <input type="checkbox" checked={!!t.description} onChange={(e) => set({ description: e.target.checked })} />
          Show its description on the title card
        </label>
      </div>
      <div className="title-preview" aria-label="Title card preview">
        {picture && <img src={picture} alt="" />}
        <TitleCard card={card} style={t.style ?? appStyle} preview />
      </div>
      <p className="muted small">
        {when === "off"
          ? "Title cards are off in Settings > Appearance; turn them on there to see this one when the story travels here in the Visual Novel or RPG view."
          : `Shown ${when === "before" ? "before" : "after"} the travel reply when the story moves here in the Visual Novel or RPG view (change when in Settings > Appearance). The description is the start of the card's text, up to a few sentences.`}
      </p>
    </div>
  );
}
