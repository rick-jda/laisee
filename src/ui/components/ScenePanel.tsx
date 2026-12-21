import { useEffect, useMemo, useState, type ReactNode } from "react";
import { outdatedIds, RECAP_LIMIT, type ChronicleEntry } from "../../core/chronicle";
import { canSendByKeyword, CARD_TYPE_INFO, CARD_TYPES, type NarrativeCard } from "../../core/cards/types";
import { CAST_ACTIVATION_LABELS, CAST_ACTIVATIONS, type CastActivation } from "../../core/storyCast";
import { sideIsStale } from "../../core/side";
import { findExpression, shownImage, usableExpressions } from "../../core/expressions";
import { hasForms, looksInForm } from "../../core/forms";
import { useStoryForms } from "../forms";
import { MAIN_PICK } from "../../core/locationImages";
import { useLocationPicture } from "../locationPicture";
import { isNarrator } from "../../core/narrator";
import { npcLooks } from "../../core/npcLink";
import { hasSprites } from "../../core/sprites";
import { storyCharacter } from "../../core/narrator";
import { effectiveMainPov, MAIN_POV_LABELS, USER_POV_LABELS, userPov, type MainPov } from "../../core/pov";
import { Avatar } from "./Avatar";
import { CampaignIdRow } from "./CampaignDetails";
import { ChevronIcon } from "./Icons";
import { PlotPanel } from "./PlotPanel";
import { arcPosition } from "../../core/plot";
import { LIMITS, limitsProfile, overCaps } from "../../core/limits";
import { useStore } from "../store";
import { effectiveSheet, SHEET_FIELDS, SHEET_HINTS, SHEET_LABELS, sheetFieldLimit, type SheetField } from "../../core/sceneSheet";

/** The story's scene: who's playing, where, which cards shape replies, and how much room they take. */
export function ScenePanel({ onHide }: { onHide: () => void }) {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId))!;
  const chatMode = useStore((s) => s.chatMode);
  const cards = useStore((s) => s.cards);
  const personas = useStore((s) => s.personas);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const lastPrompt = useStore((s) => s.lastPrompt);
  const profile = useStore((s) => s.profiles.find((p) => p.id === s.activeProfileId));
  const messages = useStore((s) => s.messages);
  const characters = useStore((s) => s.characters);
  const chronicle = useStore((s) => s.chronicle);
  const chronicleEvery = useStore((s) => s.chronicleEvery);
  const sheet = useStore((s) => s.sheet);
  const sheetPins = useStore((s) => s.sheetPins);
  const busy = useStore((s) => s.busy);
  const chronicleNote = useStore((s) => s.chronicleNote);
  const outdated = useMemo(() => outdatedIds(chronicle), [chronicle]);
  const cast = useStore((s) => s.cast);
  const streamingId = useStore((s) => s.streamingId);
  const limitsName = useStore((s) => s.limitsProfile);
  const [switching, setSwitching] = useState(false);
  const { updateStory, setStoryCard, setView, previewPrompt, setChronicleEvery, addToCast, saveCastEntry, removeFromCast, addMain, setCastRole, removeMain, setGenre, addStarterGenres, travelTo, sendByKeyword } = useStore.getState();
  const [adding, setAdding] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  // A location picked in the dropdown waits here until the player says Yes or No.
  const [movingIn, setMoving] = useState<{ id: string; title: string; going: boolean; storyId: string } | null>(null);
  const moving = movingIn?.storyId === story.id ? movingIn : null;

  const attached = new Set(storyCardIds);
  const locations = cards.filter((c) => c.type === "location" && attached.has(c.id));
  // Side characters have their own section; here only the story's own cards.
  const attachedCards = cards.filter((c) => attached.has(c.id) && !c.cast);
  const libraryCards = cards.filter((c) => !c.cast && c.type !== "npc");
  const currentLocation = locations.find((c) => c.id === story.currentLocationId);
  // Genres: the story's own first, then the rest of the library's, which join the story when picked.
  const genres = cards.filter((c) => c.type === "genre" && c.activation === "current");
  const storyGenres = genres.filter((c) => attached.has(c.id));
  const otherGenres = genres.filter((c) => !attached.has(c.id));
  const currentGenre = storyGenres.find((c) => c.id === story.currentGenreId);
  const player = characters.find((c) => c.id === story.personaId);
  const firstMain = isNarrator(story.characterId) ? null : characters.find((c) => c.id === story.characterId);
  const mainRows = [...(firstMain ? [firstMain] : []), ...cast.flatMap((e) => (e.role === "main" ? characters.filter((c) => c.id === e.characterId) : []))];
  const sideRows = cast.filter((e) => e.role !== "main");
  // Compact story size: how many of each kind may be attached at once (none on Standard).
  const capCounts = { side: sideRows.length } as Record<string, number>;
  for (const c of attachedCards) if (!c.sequelPart) capCounts[c.type] = (capCounts[c.type] ?? 0) + 1;
  const capsOver = overCaps(capCounts);
  // Who can join as a main character: anyone not a main already (a side character moves up).
  // Point of view: only a story with exactly one Main can pick first person for them.
  const povLocked = mainRows.length !== 1;
  const povLockedWhy = mainRows.length ? "Locked to third person with several Main characters." : "Locked to third person while the Narrator tells the story.";
  const mainAddable = characters.filter((c) => !isNarrator(c.id) && !mainRows.some((m) => m.id === c.id));
  const roleSelect = (c: { id: string; name: string }, role: "main" | "side") => (
    <select
      className="small-select"
      aria-label={`${c.name}'s role`}
      value={role}
      disabled={role === "main" && mainRows.length < 2 && c.id === story.characterId}
      title={role === "main" && mainRows.length < 2 && c.id === story.characterId ? "Add another main character first" : undefined}
      onChange={(ev) => {
        const next = ev.target.value as "main" | "side";
        void run(c.id, () => setCastRole(c.id, next));
      }}
    >
      <option value="main">Main</option>
      <option value="side">Side</option>
    </select>
  );
  const run = async (id: string, fn: () => Promise<void>) => {
    setAdding(id);
    try {
      await fn();
    } finally {
      setAdding(null);
    }
  };
  // Characters who can join as side characters: not the main character, not who you're playing, not already in.
  const addable = characters.filter((c) => !isNarrator(c.id) && c.id !== story.characterId && c.id !== story.personaId && !cast.some((e) => e.characterId === c.id));
  const add = async (id: string) => {
    setAdding(id);
    try {
      await addToCast(id);
    } finally {
      setAdding(null);
    }
  };

  // Everything sent no matter what the chat says: the "always" part of the prompt.
  const meter = useMemo(() => {
    const preview = previewPrompt();
    if (!preview || !profile) return null;
    const always = preview.sections
      .filter((s) => !s.name.startsWith("Chat history") && !s.name.endsWith("(keyword)") && s.name !== "Example dialogue")
      .reduce((n, s) => n + s.tokens, 0);
    // Always-sent Lore, NPC, Item and Custom cards that could go by keyword instead, biggest first.
    const switchable = preview.sections
      .flatMap((s) => {
        const card = s.cardId ? cards.find((c) => c.id === s.cardId) : undefined;
        return card && canSendByKeyword(card) ? [{ card, tokens: s.tokens }] : [];
      })
      .sort((a, b) => b.tokens - a.tokens);
    return { tokens: always, share: always / profile.contextSize, switchable, switchableTokens: switchable.reduce((n, x) => n + x.tokens, 0) };
    // Recompute when anything that feeds the prompt changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story, cards, storyCardIds, personas, characters, profile, messages.length, limitsName]);
  const warnShare = limitsProfile().alwaysOnWarningShare;
  const switchToKeyword = async (ids: string[]) => {
    setSwitching(true);
    try {
      await sendByKeyword(ids);
    } finally {
      setSwitching(false);
    }
  };

  const fired = lastPrompt ? cards.filter((c) => lastPrompt.firedCardIds.includes(c.id)) : [];

  // What a folded category shows beside its name, so the pane still reads at a glance.
  const charactersSummary = [
    mainRows.length ? mainRows.map((c) => c.name).join(", ") : "Narrator",
    player && `as ${player.name}`,
    sideRows.length > 0 && `+${sideRows.length} side`,
  ]
    .filter(Boolean)
    .join(" · ");
  const settingSummary = [currentGenre?.title, currentLocation?.title].filter(Boolean).join(" · ") || "Nothing set";
  // The Plot category folded: each arc's place, and how many tropes.
  const plotArcs = attachedCards.filter((c) => c.type === "arc" && c.activation !== "off");
  const plotTropes = attachedCards.filter((c) => c.type === "trope" && c.activation !== "off").length;
  const plotEvents = attachedCards.filter((c) => c.type === "event" && c.activation !== "off").length;
  const plotSummary =
    [
      ...plotArcs.map((a) => {
        const p = arcPosition(a, story.plot);
        return p.current ? `${a.title} ${p.index + 1}/${p.beats.length}${p.hold ? " (held)" : ""}` : a.title;
      }),
      plotTropes ? `${plotTropes} trope${plotTropes === 1 ? "" : "s"}` : "",
      plotEvents ? `${plotEvents} event${plotEvents === 1 ? "" : "s"}` : "",
    ]
      .filter(Boolean)
      .join(" · ") || "None";
  const cardsSummary = attachedCards.length === 1 ? "1 attached" : `${attachedCards.length} attached`;
  const live = chronicle.filter((e) => !outdated.has(e.id)).length;
  const chronicleSummary = !chronicleEvery ? "Off" : live === 1 ? "1 entry" : `${live} entries`;
  const sheetShown = effectiveSheet(sheet?.lines, sheetPins);
  const sheetCount = SHEET_FIELDS.filter((f) => sheetShown[f]).length;
  const sheetSummary = sheetCount ? [sheetShown.time, sheetShown.here].filter(Boolean).join(" · ") || `${sheetCount} line${sheetCount === 1 ? "" : "s"}` : "Empty";

  return (
    <aside className="scene" aria-label="Scene">
      <div className="scene-head">
        <button className="icon-btn pane-toggle" onClick={onHide} aria-label="Hide the Scene pane" title="Hide the Scene pane">
          <ChevronIcon dir="right" />
        </button>
        <span className="scene-title">Scene</span>
      </div>
      <ViewSwitch />
      <Category id="characters" title="Characters" summary={charactersSummary}>
        <div className="sub">
          <h3>Main characters</h3>
          {mainRows.length === 0 ? (
            <p className="muted small">None: the Narrator tells the story. Main characters are sent in full with every reply.</p>
          ) : (
            <ul className="cast-list">
              {mainRows.map((c) => {
                const card = cards.find((x) => x.id === c.id && x.cast);
                return (
                  <li key={c.id}>
                    {card ? <NpcPortrait card={card} mood={story.moods[c.id] ?? ""} /> : <Avatar src={c.avatar} name={c.name} size={22} />}
                    <button className="link" onClick={() => setView({ name: "character", id: c.id })} title={`Edit ${c.name}`}>
                      {c.name}
                    </button>
                    {roleSelect(c, "main")}
                    {mainRows.length > 1 && (
                      <button className="ghost icon" aria-label={`Take ${c.name} out of this story`} title={`Take ${c.name} out of this story`} onClick={() => void removeMain(c.id)}>
                        ✕
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {mainRows.length > 1 && <p className="muted small">No one leads: the built-in storyteller prompt voices them all, with each card's own prompt in its section.</p>}
          {mainAddable.length > 0 && (
            <select aria-label="Add a main character" value="" disabled={adding !== null} onChange={(ev) => {
                const id = ev.target.value;
                if (id) void run(id, () => addMain(id));
              }}>
              <option value="">{mainRows.length ? "Add a main character…" : "Add a main character (replaces the Narrator)…"}</option>
              {mainAddable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="sub">
          <h3>Playing as</h3>
          <select
            aria-label="Playing as"
            value={story.personaId ?? ""}
            onChange={(e) => void updateStory({ personaId: e.target.value || null })}
          >
            <option value="">No one (just you)</option>
            {personas
              .filter((p) => p.id !== story.characterId && !cast.some((e) => e.characterId === p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
          {player ? (
            <button className="link small" onClick={() => setView({ name: "character", id: player.id })}>
              Edit {player.name}
            </button>
          ) : (
            <button className="link small" onClick={() => setView({ name: "character", id: null })}>
              New character
            </button>
          )}
          {player && <p className="muted small">Sent with every reply as {player.side?.trim() ? "their Side Character Mode text" : "their description cut short (give them a side version on their card)"}.</p>}
          {player && hasForms(player) && <p className="muted small">They have Forms: pick the one you play them in with Form in the Tone and Mood bar. A Form's own side version is sent in its place.</p>}
          {chatMode !== "relationship" && (
          <div className="pov" role="group" aria-label="Point of view">
            <div className="pov-row">
              <span className="pov-label" id="pov-main-label">Refers to Main character as</span>
              {povLocked ? (
                <span className="pov-fixed" aria-labelledby="pov-main-label" title={povLockedWhy}>
                  {MAIN_POV_LABELS.third}
                </span>
              ) : (
                <select
                  className="small-select"
                  aria-labelledby="pov-main-label"
                  value={effectiveMainPov(story.mainPov, false)}
                  onChange={(e) => void updateStory({ mainPov: e.target.value as MainPov })}
                >
                  {(["first", "third"] as const).map((v) => (
                    <option key={v} value={v}>
                      {MAIN_POV_LABELS[v]}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="pov-row">
              <span className="pov-label" id="pov-user-label">Refers to you as</span>
              <span className="pov-fixed" aria-labelledby="pov-user-label">
                {USER_POV_LABELS[userPov(Boolean(player))]}
              </span>
            </div>
            <p className="muted small">
              {povLocked ? `${povLockedWhy} ` : ""}
              {player ? "You're \"you\" while you play someone; playing as no one, you're in third person." : "Playing as no one, the story is told in third person; play someone to be \"you\"."}
            </p>
          </div>
          )}
        </div>

        <div className="sub">
          <h3>Side characters</h3>
          {sideRows.length === 0 ? (
            <p className="muted small">None yet. Side characters are sent with their short Side Character Mode text.</p>
          ) : (
            <ul className="cast-list">
              {sideRows.map((e) => {
                const c = characters.find((x) => x.id === e.characterId);
                const card = cards.find((x) => x.id === e.characterId && x.cast);
                if (!c) return null;
                return (
                  <li key={e.characterId} className="side">
                    {card && <NpcPortrait card={card} mood={story.moods[c.id] ?? ""} />}
                    <button className="link" onClick={() => setView({ name: "character", id: c.id })} title={`Edit ${c.name}`}>
                      {c.name}
                    </button>
                    {!c.side?.trim() ? (
                      <span className="muted small" title="Sent as their description cut short. Write a side version on their card.">
                        no side version
                      </span>
                    ) : sideIsStale(c) ? (
                      <span className="muted small" title="Their card changed since the side version was written.">
                        side version out of date
                      </span>
                    ) : null}
                    <select
                      className="small-select"
                      aria-label={`When ${c.name} is sent`}
                      value={e.activation}
                      onChange={(ev) => void saveCastEntry({ ...e, activation: ev.target.value as CastActivation })}
                    >
                      {CAST_ACTIVATIONS.map((a) => (
                        <option key={a} value={a}>
                          {CAST_ACTIVATION_LABELS[a]}
                        </option>
                      ))}
                    </select>
                    {roleSelect(c, "side")}
                    <button className="ghost icon" aria-label={`Take ${c.name} out of this story`} title={`Take ${c.name} out of this story`} onClick={() => void removeFromCast(c.id)}>
                      ✕
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {addable.length > 0 && (
            <select
              aria-label="Add a side character"
              value=""
              disabled={adding !== null}
              onChange={(ev) => ev.target.value && void add(ev.target.value)}
            >
              <option value="">{adding ? `Adding ${characters.find((c) => c.id === adding)?.name ?? ""}…` : "Add a side character…"}</option>
              {addable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.side?.trim() ? "" : " (writes a side version first)"}
                </option>
              ))}
            </select>
          )}
        </div>
      </Category>

      <Category id="setting" title="Setting" summary={settingSummary}>
        <CampaignIdRow />
        <div className="sub">
          <h3>Genre</h3>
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
        </div>

        <div className="sub">
          <h3>Current location</h3>
          <select
            aria-label="Current location"
            value={moving ? moving.id : (story.currentLocationId ?? "")}
            disabled={!!moving?.going || !!streamingId}
            onChange={(e) => {
              const id = e.target.value || null;
              const card = locations.find((c) => c.id === id);
              // Mid-story, moving somewhere asks first; the reply that takes everyone there comes on Yes.
              if (card && messages.length) setMoving({ id: card.id, title: card.title, going: false, storyId: story.id });
              else {
                setMoving(null);
                void travelTo(id);
              }
            }}
          >
            <option value="">Nowhere in particular</option>
            {locations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          {moving && (
            <div className="move-confirm" role="group" aria-label={`Move to ${moving.title}?`}>
              {moving.going ? (
                <span className="muted small">Heading to {moving.title}…</span>
              ) : (
                <>
                  <span>Move to {moving.title}?</span>
                  <span className="row-tight">
                    <button
                      className="small-btn primary"
                      onClick={() => {
                        setMoving({ ...moving, going: true });
                        void travelTo(moving.id).finally(() => setMoving(null));
                      }}
                    >
                      Yes
                    </button>
                    <button className="small-btn" onClick={() => setMoving(null)}>
                      No
                    </button>
                  </span>
                </>
              )}
            </div>
          )}
          {locations.length === 0 && <p className="muted small">Attach location cards to switch between them here.</p>}
          {currentLocation && <LocationPicture key={currentLocation.id} card={currentLocation} />}
        </div>
      </Category>

      <Category id="rightNow" title="Right now" summary={sheetSummary}>
        <SheetBox />
      </Category>

      <Category id="plot" title="Plot" summary={plotSummary}>
        <PlotPanel />
      </Category>

      <Category
        id="cards"
        title="Cards"
        summary={cardsSummary}
        actions={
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
        }
      >
        <div className="sub">
          <h3>In this story</h3>
          {picking ? (
            <div className="picker">
              {libraryCards.length === 0 && (
                <button className="link small" onClick={() => setView({ name: "cards" })}>
                  No cards yet. Make some in Narrative cards.
                </button>
              )}
              {CARD_TYPES.map((type) => {
                const ofType = libraryCards.filter((c) => c.type === type);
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
            </div>
          ) : attachedCards.length === 0 ? (
            <p className="muted small">None yet. Attach a premise, rules, lore, locations or items.</p>
          ) : (
            <ul className="attached">
              {attachedCards.map((c) => (
                <li key={c.id}>
                  <span className={`type-badge ${c.type}`}>{CARD_TYPE_INFO[c.type].label}</span>
                  {c.type === "npc" && <NpcPortrait card={c} mood={story.moods[c.id] ?? ""} />}
                  <button className="link" onClick={() => setView({ name: "cards", id: c.id })}>
                    {c.title}
                  </button>
                  {c.activation === "off" && <span className="muted small">off</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        {lastPrompt && (
          <div className="sub">
            <h3>Fired last turn</h3>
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
          </div>
        )}
      </Category>

      {meter && profile && (
        <Category
          id="budget"
          title="Always sent"
          summary={[`${Math.round(meter.share * 100)}% of context`, limitsName === "compact" && "Compact", capsOver.length > 0 && "over caps"].filter(Boolean).join(" · ")}
        >
          <div className={`meter ${meter.share > warnShare ? "warn" : ""}`}>
            <div style={{ width: `${Math.min(100, meter.share * 100)}%` }} />
          </div>
          <p className={`small ${meter.share > warnShare ? "warn-text" : "muted"}`}>
            About {meter.tokens.toLocaleString()} of {profile.contextSize.toLocaleString()} tokens (
            {Math.round(meter.share * 100)}%).
            {meter.share > warnShare && " That leaves little room for the chat. Trim or switch off some always-on cards."}
          </p>
          {meter.switchable.length > 0 && (
            <div className="sub budget-cards">
              <h3>Cards set to Always</h3>
              <p className="muted small">
                {meter.switchable.length === 1 ? "This card takes" : `These ${meter.switchable.length} cards take`} about{" "}
                {meter.switchableTokens.toLocaleString()} tokens with every reply. Sent by keyword, a card goes only when its keywords (or its
                title, if it has none) come up in the chat. The change applies in every story the card is in.
              </p>
              <ul className="attached">
                {meter.switchable.map(({ card, tokens }) => (
                  <li key={card.id}>
                    <span className={`type-badge ${card.type}`}>{CARD_TYPE_INFO[card.type].label}</span>
                    <button className="link budget-title" title={card.title} onClick={() => setView({ name: "cards", id: card.id })}>
                      {card.title}
                    </button>
                    <span className="budget-meta">
                      <span className="muted small">{tokens.toLocaleString()} tokens</span>
                      <button className="link small" disabled={switching} onClick={() => void switchToKeyword([card.id])}>
                        Send by keyword
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
              {meter.switchable.length > 1 && (
                <button className="small-btn" disabled={switching} onClick={() => void switchToKeyword(meter.switchable.map((x) => x.card.id))}>
                  Send all {meter.switchable.length} by keyword
                </button>
              )}
            </div>
          )}
          {capsOver.length > 0 && (
            <div className="sub">
              <h3>Over the Compact caps</h3>
              <ul className="small warn-text caps-over">
                {capsOver.map((o) => (
                  <li key={o.kind}>{o.text}</li>
                ))}
              </ul>
              <p className="muted small">Small models do best with fewer cards at once. Detach some in Cards above; they stay in the library.</p>
            </div>
          )}
        </Category>
      )}

      <Category
        id="chronicle"
        title="Chronicle"
        summary={chronicleSummary}
        actions={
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
        }
      >
        {busy && <p className="muted small busy">{busy}</p>}
        {!busy && chronicleNote && <p className="muted small">{chronicleNote}</p>}
        <RecapBox />
        {chronicle.length === 0 ? (
          <p className="muted small">
            {chronicleEvery ? "Key events will be noted here as the story goes, and recalled when they matter again." : "Off. Turn it on to keep a log of key events."}
          </p>
        ) : (
          <ul className="chronicle">
            {[...chronicle].reverse().map((e) => (
              <ChronicleItem key={e.id} entry={e} recalled={!!lastPrompt?.recalledEntryIds?.includes(e.id)} outdated={outdated.has(e.id)} />
            ))}
          </ul>
        )}
      </Category>
    </aside>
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

/**
 * The running recap of older events: written by the model as events scroll out
 * of view, sent only while older messages are out of the window, and editable by the player.
 */
function RecapBox() {
  const recap = useStore((s) => s.recap);
  const lastPrompt = useStore((s) => s.lastPrompt);
  const busy = useStore((s) => s.busy);
  const streaming = useStore((s) => Boolean(s.streamingId));
  const { saveRecapText, refreshRecap } = useStore.getState();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(recap?.text ?? "");
  useEffect(() => {
    if (!editing) setText(recap?.text ?? "");
  }, [recap, editing]);
  return (
    <div className="recap">
      <div className="entry-head">
        <span className="muted small">
          Story so far{recap?.uptoTurn ? ` · up to turn ${recap.uptoTurn}` : ""}
          {recap?.text && lastPrompt && (
            <span
              title={
                lastPrompt.recapSent
                  ? "Older messages no longer fit in the model's window, so the recap went with the last reply"
                  : "Every message still fits in the model's window, so the recap wasn't needed and wasn't sent"
              }
            >
              {lastPrompt.recapSent ? " · sent" : " · not needed yet"}
            </span>
          )}
        </span>
        <span className="entry-tools">
          <button className="ghost" aria-label="Edit recap" title="Edit the recap" onClick={() => setEditing((v) => !v)}>
            ✎
          </button>
          <button
            className="ghost"
            aria-label="Update recap"
            title="Fold events that have scrolled out of view into the recap now"
            disabled={Boolean(busy) || streaming}
            onClick={() => void refreshRecap()}
          >
            ↻
          </button>
        </span>
      </div>
      {editing ? (
        <textarea
          autoFocus
          rows={6}
          value={text}
          maxLength={RECAP_LIMIT}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            setEditing(false);
            void saveRecapText(text);
          }}
        />
      ) : recap?.text ? (
        <p className="small">{recap.text}</p>
      ) : (
        <p className="muted small">Once older events scroll out of the model&apos;s view, they&apos;re condensed into a short recap here. It&apos;s sent only while older messages are out of the model&apos;s view, so it costs nothing until then.</p>
      )}
    </div>
  );
}

/**
 * The "Right now" sheet (core/sceneSheet): short notes on the scene as it
 * stands, rewritten by the chronicle pass and sent with every reply. Each line
 * can be edited, and pinned so the pass keeps it; lines the last pass changed
 * are marked so a wrong one is easy to spot.
 */
function SheetBox() {
  const sheet = useStore((s) => s.sheet);
  const pins = useStore((s) => s.sheetPins);
  const chronicleEvery = useStore((s) => s.chronicleEvery);
  const lastPrompt = useStore((s) => s.lastPrompt);
  const shown = effectiveSheet(sheet?.lines, pins);
  const sent = lastPrompt?.sections.find((x) => x.name === "Right now");
  const empty = SHEET_FIELDS.every((f) => !shown[f]);
  return (
    <div className="sheet">
      <p className="muted small">
        {empty
          ? chronicleEvery
            ? "Notes on the scene as it stands (the time, who's here, who holds what) appear here once the chronicle has read a reply. They go with every reply so the model keeps track. You can write them yourself too."
            : "The chronicle is off, so these notes aren't kept up to date. You can still write them, and they go with every reply."
          : sent
            ? `Sent with the last reply (about ${sent.tokens} tokens). Pin a line to keep it as it is.`
            : "Sent with every reply. Pin a line to keep it as it is."}
      </p>
      <ul className="sheet-lines">
        {SHEET_FIELDS.map((f) => (
          <SheetRow key={f} field={f} value={shown[f] ?? ""} pinned={Boolean(pins[f])} changed={!pins[f] && Boolean(sheet?.changed.includes(f))} />
        ))}
      </ul>
    </div>
  );
}

function SheetRow({ field, value, pinned, changed }: { field: SheetField; value: string; pinned: boolean; changed: boolean }) {
  const { saveSheetLine, toggleSheetPin } = useStore.getState();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  useEffect(() => {
    if (!editing) setText(value);
  }, [value, editing]);
  const label = SHEET_LABELS[field];
  return (
    <li className={[pinned ? "pinned" : "", changed ? "changed" : ""].filter(Boolean).join(" ")}>
      <span className="sheet-label small" title={SHEET_HINTS[field]}>
        {label}
        {changed && (
          <span className="sheet-changed" title="The last chronicle pass changed this line">
            {" "}•
          </span>
        )}
      </span>
      {editing ? (
        <input
          autoFocus
          className="sheet-input"
          aria-label={label}
          value={text}
          maxLength={sheetFieldLimit()}
          placeholder={SHEET_HINTS[field]}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              setText(value);
              setEditing(false);
            }
          }}
          onBlur={() => {
            setEditing(false);
            if (text.trim() !== value) void saveSheetLine(field, text);
          }}
        />
      ) : (
        <button className="ghost sheet-value small" title={`Edit ${label.toLowerCase()}`} onClick={() => setEditing(true)}>
          {value || <span className="muted">{SHEET_HINTS[field]}</span>}
        </button>
      )}
      <button
        className="ghost sheet-pin"
        title={pinned ? "Unpin: let the chronicle update this line again" : value ? "Pin: keep this line as it is" : "Write something to pin it"}
        aria-label={pinned ? `Unpin ${label}` : `Pin ${label}`}
        aria-pressed={pinned}
        disabled={!pinned && !value}
        onClick={() => void toggleSheetPin(field)}
      >
        {pinned ? "★" : "☆"}
      </button>
    </li>
  );
}

function ChronicleItem({ entry, recalled, outdated }: { entry: ChronicleEntry; recalled: boolean; outdated: boolean }) {
  const { saveChronicleEntry, deleteChronicleEntry } = useStore.getState();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(entry.summary);
  return (
    <li className={[entry.pinned ? "pinned" : "", outdated ? "outdated" : ""].filter(Boolean).join(" ")}>
      <div className="entry-head">
        <span className="muted small">
          Turn {entry.turn} · {entry.kind}
          {recalled && " · recalled"}
          {outdated && <span title="A newer entry replaced this one, so it isn't recalled"> · out of date</span>}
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
 * Chat, Visual Novel, RPG or tête-à-tête: how the story is shown. In the Visual
 * Novel and RPG views a switch puts your own sprite on the stage too, and a
 * note points to where sprites are added when the story's character has none.
 */
function ViewSwitch() {
  const mode = useStore((s) => s.chatMode);
  const showMe = useStore((s) => s.vnShowMe);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId))!;
  const character = useStore((s) => storyCharacter(story.characterId, s.characters));
  const persona = useStore((s) => s.personas.find((p) => p.id === story.personaId));
  const { setLayout, setView } = useStore.getState();
  const autoStop = useStore((s) => s.theaterAutoStop);
  const [autoStopDraft, setAutoStopDraft] = useState(autoStop);
  useEffect(() => setAutoStopDraft(autoStop), [autoStop]);
  // RPG mode is the Visual Novel stage with choices, so it has the same options here;
  // the tête-à-tête view has no stage, so it keeps neither option.
  const vn = mode === "vn" || mode === "rpg";
  return (
    <Category id="view" title="View" summary={mode === "chat" ? "Chat" : mode === "vn" ? "Visual novel" : mode === "rpg" ? "RPG" : "tête-à-tête"}>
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
        <button
          role="radio"
          aria-checked={mode === "relationship"}
          className={mode === "relationship" ? "on" : ""}
          onClick={() => void setLayout({ chatMode: "relationship" })}
          title="The intimate two-hander: their lines and the narration in boxes of their own above, your prompt below"
        >
          Tête-à-tête
        </button>
      </div>
      {vn && (
        <>
          <label className="check small" title="The stage shows the last three characters who spoke. With this on, you're one of them whenever you've spoken lately.">
            <input type="checkbox" checked={showMe} disabled={!persona} onChange={(e) => void setLayout({ vnShowMe: e.target.checked })} />
            Show me on stage
          </label>
          {persona && showMe && !hasSprites(persona) && (
            <button className="link small" onClick={() => setView({ name: "sprites", id: persona.id })}>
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
      {mode === "relationship" && (
        <label className="check small" title="End a Theater run cleanly after this many written turns. Empty or 0 leaves it running until you pause.">
          Auto-stop Theater after
          <input
            type="text"
            inputMode="numeric"
            className="auto-stop-input"
            value={autoStopDraft}
            onChange={(e) => setAutoStopDraft(e.target.value)}
            onBlur={() => void setLayout({ theaterAutoStop: autoStopDraft.trim() || "off" })}
            aria-label="Auto-stop Theater after N turns (empty or 0 for off)"
          />
          turns
        </label>
      )}
    </Category>
  );
}

/**
 * A Scene pane category that folds shut under its name. Folded, it shows a one-line
 * summary instead of its contents; which ones are folded is remembered between visits.
 */
function Category({ id, title, summary, actions, children }: { id: string; title: string; summary?: string; actions?: ReactNode; children: ReactNode }) {
  const folded = useStore((s) => s.sceneFolded.includes(id));
  const { toggleSceneFold } = useStore.getState();
  const bodyId = `scene-cat-${id}`;
  return (
    <section className={`scene-cat${folded ? " folded" : ""}`}>
      <div className="cat-head">
        <h2>
          <button className="cat-toggle" aria-expanded={!folded} aria-controls={bodyId} onClick={() => void toggleSceneFold(id)}>
            <ChevronIcon dir="right" size={14} />
            <span className="cat-title">{title}</span>
            {folded && summary && <span className="cat-summary">{summary}</span>}
          </button>
        </h2>
        {!folded && actions}
      </div>
      {!folded && (
        <div className="cat-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}
