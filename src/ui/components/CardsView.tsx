import { useEffect, useRef, useState } from "react";
import { ACTIVATION_INFO, ACTIVATIONS, CARD_TYPE_INFO, CARD_TYPES, type CardType, type NarrativeCard, type Persona } from "../../core/cards/types";
import { newId } from "../../db/repo";
import { useStore } from "../store";
import { LimitedField } from "./LimitedField";
import { linkedSource, npcLooks } from "../../core/npcLink";
import { Avatar } from "./Avatar";
import { PersonaEditor } from "./PersonaEditor";
import { ListIcon, PlusIcon, TilesIcon } from "./Icons";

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

type Filter = CardType | "all" | "persona";
type Open = { kind: "card"; card: NarrativeCard } | { kind: "persona"; persona: Persona } | null;

/**
 * The Library's cards: narrative cards and the player's own personas. Personas
 * live in their own table, but they're made and edited here like any other card.
 */
export function CardsView({
  initialId,
  create,
  from,
  attachTo = null,
}: {
  initialId: string | null;
  create?: "persona";
  /** A character to fill a new persona in from ("Turn into persona"). */
  from?: string;
  attachTo?: string | null;
}) {
  const cards = useStore((s) => s.cards);
  const personas = useStore((s) => s.personas);
  const defaultPersonaId = useStore((s) => s.defaultPersonaId);
  const { setLayout } = useStore.getState();
  const story = useStore((s) => (attachTo ? s.stories.find((x) => x.id === attachTo) : undefined));
  const [filter, setFilter] = useState<Filter>(() => (create === "persona" || personas.some((p) => p.id === initialId) ? "persona" : "all"));
  const [open, setOpen] = useState<Open>(() => {
    if (create === "persona") return { kind: "persona", persona: blankPersona() };
    if (attachTo) return { kind: "card", card: blank("lore") };
    const card = cards.find((c) => c.id === initialId);
    if (card) return { kind: "card", card };
    const persona = personas.find((p) => p.id === initialId);
    return persona ? { kind: "persona", persona } : null;
  });
  const openId = open?.kind === "card" ? open.card.id : open?.persona.id;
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
  const shown = filter === "all" ? cards : filter === "persona" ? [] : cards.filter((c) => c.type === filter);
  const shownPersonas = filter === "all" || filter === "persona" ? personas : [];
  const layout = useStore((s) => s.cardsLayout);
  const characters = useStore((s) => s.characters);
  const [picking, setPicking] = useState(false);
  const tiles = layout === "tiles";
  const count = shown.length + shownPersonas.length;

  return (
    <section className="page">
      <header className="page-header">
        <h1>Narrative cards</h1>
        <div className="actions">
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
            setOpen(v === "persona" ? { kind: "persona", persona: blankPersona() } : { kind: "card", card: blank(v) });
          }}
        />
      )}
      <div className={tiles ? "split tiles-layout" : "split"}>
        <div className="list-pane">
          <div className="chips" role="tablist" aria-label="Filter by type">
            {(["all", "persona", ...CARD_TYPES] as const).map((t) => (
              <button key={t} role="tab" aria-selected={filter === t} className={filter === t ? "chip on" : "chip"} onClick={() => setFilter(t)}>
                {t === "all" ? "All" : t === "persona" ? "Personas" : CARD_TYPE_INFO[t].label}
              </button>
            ))}
          </div>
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
              {filter === "persona" ? "No personas yet. Use New card, then Persona, to make the character you play." : "No cards here yet. Use New card to add one."}
            </p>
          )}
          {tiles ? (
            <ul className="card-tiles">
              {shownPersonas.map((p) => (
                <li key={p.id}>
                  <CardTile
                    on={openId === p.id}
                    picture={p.avatar || p.expressions?.[0]?.image || ""}
                    name={p.name || "Unnamed"}
                    type="persona"
                    label="Persona"
                    flags={p.id === defaultPersonaId ? ["default"] : []}
                    onClick={() => setOpen({ kind: "persona", persona: p })}
                  />
                </li>
              ))}
              {shown.map((c) => {
                const looks = c.type === "npc" ? npcLooks(c, characters, personas) : c;
                return (
                  <li key={c.id}>
                    <CardTile
                      on={openId === c.id}
                      picture={looks.avatar || looks.expressions?.[0]?.image || ""}
                      name={c.title || "Untitled"}
                      type={c.type}
                      label={CARD_TYPE_INFO[c.type].label}
                      flags={[c.link ? "linked" : "", c.activation === "off" ? "off" : ""].filter(Boolean)}
                      draft={c.draft}
                      onClick={() => setOpen({ kind: "card", card: c })}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="card-list">
              {shownPersonas.map((p) => (
                <li key={p.id}>
                  <button className={openId === p.id ? "on" : ""} onClick={() => setOpen({ kind: "persona", persona: p })}>
                    <span className="type-badge persona">Persona</span>
                    <span className="card-title">{p.name || "Unnamed"}</span>
                    {p.id === defaultPersonaId && <span className="muted small">default</span>}
                  </button>
                </li>
              ))}
              {shown.map((c) => (
                <li key={c.id}>
                  <button className={openId === c.id ? "on" : ""} onClick={() => setOpen({ kind: "card", card: c })}>
                    <span className={`type-badge ${c.type}`}>{CARD_TYPE_INFO[c.type].label}</span>
                    <span className="card-title">{c.title || "Untitled"}</span>
                    {c.link && <span className="muted small">linked</span>}
                    {c.activation === "off" && <span className="muted small">off</span>}
                    {c.draft && <span className="draft-badge">draft</span>}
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
          ) : (
            <div className="empty">
              <p>Pick a card to edit, or make a new one.</p>
              <p className="muted small">Cards you attach to a story shape every reply. Attach them from the scene panel in a story.</p>
              <p className="muted small">A persona is the character you play. Pick one for each story under Playing as, in the scene panel.</p>
            </div>
          )}
        </div>
      </div>
    </section>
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
  type: CardType | "persona";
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

/** The New card popup: the same choices the old menu had, each with a line on what it's for. */
function NewCardDialog({ onPick, onClose }: { onPick: (v: CardType | "persona") => void; onClose: () => void }) {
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
          <button ref={first} className="new-card-option persona-option" onClick={() => onPick("persona")}>
            <span className="type-badge persona">Persona</span>
            <span className="small">Who you play. Pick one for each story under Playing as.</span>
          </button>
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
  const allowed = ACTIVATIONS.filter((a) => a !== "current" || c.type === "location");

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

  const save = async () => {
    if (!c.title.trim()) {
      setError("Give the card a title first.");
      return;
    }
    // Saving by hand means the player has checked it, so it's no longer a draft.
    const fields = { ...c, draft: false, title: c.title.trim(), keywords: keywordText.split(",").map((k) => k.trim()).filter(Boolean) };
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
                    .join(" and ")
                : "None yet. Add a main image, and variants for landmarks that show when they're mentioned."}
            </span>
          </span>
          <button className="small-btn" onClick={() => void openPictures()}>
            {c.avatar || c.expressions?.length ? "Edit pictures" : "Add pictures"}
          </button>
        </div>
      )}
      <div className="form two">
        <label>
          When it's sent
          <select value={c.activation} onChange={(e) => update({ activation: e.target.value as NarrativeCard["activation"] })}>
            {allowed.map((a) => (
              <option key={a} value={a}>
                {ACTIVATION_INFO[a]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <input title="When keyword cards compete for space, higher priority goes first." type="number" value={c.priority} onChange={(e) => update({ priority: Number(e.target.value) })} />
        </label>
      </div>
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
