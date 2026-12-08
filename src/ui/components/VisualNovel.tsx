import { MessageBranches } from "./BranchControls";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useAuthorNote } from "./AuthorNote";
import { fillMacros } from "../../core/macros";
import { isNarrator, storyCharacter } from "../../core/narrator";
import { npcLooks } from "../../core/npcLink";
import { hasSprites, personaSpriteLook, spriteLookByMood } from "../../core/sprites";
import { stageSpeakers, type StageCast, type StageTurn } from "../../core/stage";
import { messageText, rawMessageText, type Message } from "../../db/repo";
import { useCurrentLocation, useLocationPicture } from "../locationPicture";
import { useStore, VN_FADE_MS, VN_PAUSE_MS } from "../store";
import { formAt, usePlayerForms, useStoryForms } from "../forms";
import { formDisplayName, looksInForm, withForm } from "../../core/forms";
import { DeleteButton } from "./DeleteButton";
import { RichText } from "./RichText";
import { SceneBackdrop } from "./SceneBackdrop";
import { useReducedMotion, VnFigures, type Figure } from "./VnFigures";
import { RelightingNote } from "./LightingControls";
import { locationLighting } from "../../core/lighting";
import { currentShot, storyShots } from "../../core/dynamicShots";
import { VnShot } from "./VnShot";
import { splitReply } from "../../core/thoughts";
import { RpgChoices } from "./RpgChoices";


/**
 * The Visual Novel view of a story: the current location's picture fills the
 * stage, the sprites of whoever is in the scene stand in front of it, and one
 * large see-through text box shows the latest message, a page at a time.
 * A row above it holds Log (every earlier message) and the latest message's
 * actions. The header above and the Thoughts strip and prompt box below stay
 * as they are in the chat view.
 *
 * With `rpg` it's the RPG view instead: no box, the text sits on a soft shade
 * along the bottom of the stage, and the options the model offered for the
 * player's next move stand on the right above it, with a write-in option that
 * takes the place of the prompt box.
 */
export function VisualNovel({ rpg = false }: { rpg?: boolean }) {
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const hiddenPass = useStore((s) => s.hiddenPass);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId))!;
  const characters = useStore((s) => s.characters);
  const personas = useStore((s) => s.personas);
  const cards = useStore((s) => s.cards);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const showMe = useStore((s) => s.vnShowMe);
  const boxOpacity = useStore((s) => s.vnBoxOpacity);
  const fadeSpeed = useStore((s) => s.vnFade);
  const reducedMotion = useReducedMotion();
  const fadeMs = reducedMotion ? 0 : VN_FADE_MS[fadeSpeed];
  const { swipe, regenerate, continueReply, editMessage, deleteMessage, send, stop } = useStore.getState();
  // RPG mode's write-in option, which stands in for the prompt box.
  const [draft, setDraft] = useState("");
  // The Author's note, opened under the write-in; it goes out with the next pick.
  const authorNote = useAuthorNote();
  const thinkingOfChoices = useStore((s) => s.busy?.startsWith("Thinking of choices") ?? false);
  const place = useCurrentLocation();
  const picture = useLocationPicture(place);
  const backdrop = picture?.image ?? "";
  // The location's light on the sprites: the variant in view has its own, else the main image's.
  const light = locationLighting(place, picture?.variant ?? "");
  // Sprites still being relit after the lighting changed, for the "Relighting…" note.
  const [relighting, setRelighting] = useState<Record<string, boolean>>({});
  const onBusy = useCallback((key: string, busy: boolean) => setRelighting((r) => (!!r[key] === busy ? r : { ...r, [key]: busy })), []);
  const [editing, setEditing] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [boxHidden, setBoxHidden] = useState(false);
  const forms = useStoryForms();
  const playerForms = usePlayerForms();

  // When someone changes on the stage (a new mood or Form, or a figure stepping on), the text box
  // steps aside for a moment so the change gets the player's attention, and the prompt box waits.
  // The pause follows the sprite fade speed; Off (or the system's Reduce motion) means none.
  const pauseMs = reducedMotion ? 0 : VN_PAUSE_MS[fadeSpeed];
  const paused = useStore((s) => s.stagePaused);
  const pauseTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const editingNow = useRef(editing);
  editingNow.current = editing;
  const onStageChange = useCallback(() => {
    // A message being edited keeps its box.
    if (!pauseMs || editingNow.current) return;
    const { setStagePaused } = useStore.getState();
    setStagePaused(true);
    clearTimeout(pauseTimer.current);
    pauseTimer.current = setTimeout(() => setStagePaused(false), pauseMs);
  }, [pauseMs]);
  useEffect(
    () => () => {
      clearTimeout(pauseTimer.current);
      useStore.getState().setStagePaused(false);
    },
    [],
  );

  const character = storyCharacter(story.characterId, characters);
  // Your character in the Form they're in now (or as they are, with no Forms).
  const persona = playerForms.player ?? undefined;

  // A Dynamic Shot cuts in over the stage when a reply fires one (see core/dynamicShots), and
  // stays only while that reply is the latest message: the player's next prompt, another version
  // being written, or Continue sends it away.
  const shotShape = useStore((s) => s.shotShape);
  const shots = useMemo(
    () => storyShots({ character, persona, cards: cards.filter((c) => storyCardIds.includes(c.id)), characters, personas, targets: forms.targets }),
    // forms.targets is rebuilt every render but only from what's listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [character, persona, cards, storyCardIds, characters, personas],
  );
  // Someone in a Form with shots of its own fires only those; which Form is the one saved with each reply.
  const firedShot = useMemo(
    () =>
      shots.length
        ? currentShot(
            messages.map((m) => ({ id: m.id, role: m.role, raw: rawMessageText(m) })),
            shots,
            streamingId,
            (i, who) => formAt(messages, i, who),
          )
        : null,
    [messages, shots, streamingId],
  );
  // The reply whose shot Continue sent away; it stays away while that reply is still the latest.
  const [shotDismissed, setShotDismissed] = useState<string | null>(null);
  const shot = firedShot && firedShot.messageId !== shotDismissed ? firedShot : null;
  const narrator = isNarrator(character?.id);
  const charName = character?.name ?? "Character";
  const you = playerForms.target;
  const userName = you ? formDisplayName(you.character, forms.now[you.id]) : (persona?.name ?? "You");
  const names = { char: charName, user: persona?.name ?? "you" };

  const shown = messages[messages.length - 1];
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const busy = !!streamingId;
  const live = !!shown && shown.id === streamingId;
  const index = messages.length - 1;
  const isUser = shown?.role === "user";
  const text = shown ? fillMacros(messageText(shown), names) : "";
  // A reply opens with the line you wrote just before it, as the first words in the box, so
  // the scene reads as one passage. Only the reply that answers you carries it: a Continue that
  // adds a new reply, or a greeting, starts on its own, and Reroll or another version keeps it once.
  const before = !isUser && index > 0 ? messages[index - 1] : undefined;
  const lead = before?.role === "user" ? fillMacros(messageText(before), names).trim() : "";

  // Who stands on the stage: the last three characters who spoke, read off the model's hidden
  // tag (see core/stage). You count too when "Show me on stage" is on. Only someone with a
  // sprite takes a place. Each stands with the mood the tag gave them when they last spoke,
  // unless you set one in the chat header.
  const turnCache = useRef(new WeakMap<Message, StageTurn>());
  const figures = useMemo<Figure[]>(() => {
    const attached = new Set(storyCardIds);
    const lookOf = (c: (typeof cards)[number]) => {
      const src = c.link?.kind === "character" ? (characters.find((x) => x.id === c.link!.id) ?? null) : null;
      return looksInForm(npcLooks(c, characters, personas), src, forms.now[c.id]);
    };
    const formName = (c: (typeof cards)[number]) => {
      const src = c.link?.kind === "character" ? characters.find((x) => x.id === c.link!.id) : undefined;
      return src && forms.now[c.id] ? formDisplayName(src, forms.now[c.id]) : "";
    };
    const first = character && !isNarrator(character.id) ? withForm(character, forms.now[character.id]) : null;
    const others = cards.filter((c) => attached.has(c.id) && c.type === "npc" && c.activation !== "off" && c.id !== character?.id && hasSprites(lookOf(c)));
    const cast: StageCast = {
      ...(showMe && persona && hasSprites(persona) ? { player: { key: `me:${persona.id}`, names: [persona.name, userName] } } : {}),
      ...(first && hasSprites(first) ? { first: { key: `main:${first.id}`, names: [character!.name, formDisplayName(character!, forms.now[character!.id])] } } : {}),
      others: others.map((c) => ({ key: `${c.castMain ? "main" : "npc"}:${c.id}`, names: [c.title, formName(c)], keywords: [c.title, ...c.keywords] })),
    };
    const turns = messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => {
        const live = m.id === streamingId;
        const known = turnCache.current.get(m);
        if (known && !!known.streaming === live) return known;
        const turn: StageTurn = { role: m.role as StageTurn["role"], raw: rawMessageText(m), text: () => fillMacros(messageText(m), names), streaming: live };
        turnCache.current.set(m, turn);
        return turn;
      });
    const out: Figure[] = [];
    for (const s of stageSpeakers(turns, cast)) {
      const id = s.key.slice(s.key.indexOf(":") + 1);
      const mood = story.moods[id] ?? "";
      if (s.key === cast.player?.key && persona) {
        const look = personaSpriteLook(persona, lastUser ? messageText(lastUser) : "", mood);
        if (look.image) out.push({ key: s.key, name: userName, ...look, role: "me" });
      } else if (s.key === cast.first?.key && first) {
        const look = spriteLookByMood(first, s.mood, mood);
        if (look.image) out.push({ key: s.key, name: character!.name, ...look, role: "main" });
      } else {
        const c = others.find((x) => x.id === id);
        const look = c ? spriteLookByMood(lookOf(c), s.mood, mood) : null;
        if (c && look?.image) out.push({ key: s.key, name: c.title, ...look, role: c.castMain ? "main" : "npc" });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, streamingId, lastUser, character, persona, userName, cards, storyCardIds, characters, personas, story.moods, showMe, forms.now]);

  // The box reads like a novel, so no name is shown on it; the speaker is
  // still given to screen readers. A character in a Form is named as that
  // Form shows them ("Sir Ashby").
  const speaker = !shown ? "" : isUser ? userName : narrator ? "" : character && forms.now[character.id] ? formDisplayName(character, forms.now[character.id]) : charName;
  const altLabel = index === 0 && !isUser ? "greetings" : "versions";
  // RPG mode: the options the latest reply offered, once it has finished.
  const options = rpg && shown && !isUser && !live ? (splitReply(rawMessageText(shown)).choices ?? []) : [];

  const words = (
    <PagedText key={shown ? `${shown.id}:${shown.activeSwipe}` : "empty"} live={live}>
      {!shown ? (
        <p className="vn-empty">
          {narrator ? "Set the scene to begin: who you are, where you are, and what you're doing." : rpg ? "Write the opening line on the right to begin." : "Write the opening line below to begin."}
        </p>
      ) : (
        <>
          {(lead || isUser) && <RichText text={lead || text} loose />}
          {lead && (text || live) && "\n\n"}
          {!isUser && text ? <RichText text={text} /> : !text && live ? <span className="typing">{hiddenPass ? "Thinking…" : "…"}</span> : null}
        </>
      )}
      {live && text && <span className="caret" />}
    </PagedText>
  );
  const editBox = shown && editing === shown.id && (
    <EditBox
      initial={messageText(shown)}
      onSave={(t) => {
        void editMessage(shown.id, t);
        setEditing(null);
      }}
      onCancel={() => setEditing(null)}
    />
  );

  return (
    <div className="vn">
      <div className="vn-bar" role="toolbar" aria-label="Story actions">
        <button className={logOpen ? "on" : ""} onClick={() => setLogOpen((v) => !v)} aria-pressed={logOpen} title="Earlier messages">
          Log
        </button>
        {shown && !live && editing !== shown.id && (
          <>
            <MessageBranches id={shown.id} busy={busy} />
            {!isUser && (shown.swipes.length > 1 || index > 0) && (
              <span className="swipes">
                <button className="ghost" disabled={busy || shown.activeSwipe === 0} onClick={() => void swipe(shown.id, -1)} aria-label="Previous version">
                  ‹
                </button>
                <span className="muted small">
                  {shown.activeSwipe + 1} / {shown.swipes.length} {altLabel}
                </span>
                <button
                  className="ghost"
                  disabled={busy || (shown.activeSwipe === shown.swipes.length - 1 && index === 0)}
                  onClick={() => void swipe(shown.id, 1)}
                  aria-label={shown.activeSwipe === shown.swipes.length - 1 ? "Write another version" : "Next version"}
                  title={shown.activeSwipe === shown.swipes.length - 1 ? "Write another version" : undefined}
                >
                  ›
                </button>
              </span>
            )}
            {!isUser && index > 0 && (
              <>
                <button className="ghost" disabled={busy} onClick={() => void regenerate()}>
                  Reroll
                </button>
                <button
                  className="ghost"
                  disabled={busy}
                  onClick={() => {
                    if (shot) setShotDismissed(shot.messageId);
                    void continueReply();
                  }}
                >
                  Continue
                </button>
              </>
            )}
            <button className="ghost" disabled={busy} onClick={() => setEditing(shown.id)}>
              Edit
            </button>
            <DeleteButton disabled={busy} onDelete={() => void deleteMessage(shown.id)} />
          </>
        )}
        <span className="vn-bar-end">
          {place && (
            <button
              className="ghost"
              onClick={() => useStore.getState().setView({ name: "expressions", id: place.id, location: true, focus: picture?.variant || undefined, back: "chat" })}
              title={`Pictures and sprite lighting of ${place.title}${picture?.variant ? `, at ${picture.variant}` : ""}`}
            >
              Location
            </button>
          )}
          <BoxShade opacity={boxOpacity} />
          <button className="ghost" onClick={() => setBoxHidden((v) => !v)} aria-pressed={boxHidden} title={boxHidden ? "Show the text box" : "Hide the text box to see the scene"}>
            {boxHidden ? "Show text" : "Hide text"}
          </button>
        </span>
      </div>

      <div className={`vn-stage ${backdrop ? "" : "no-picture"}`}>
        <SceneBackdrop image={backdrop} strength={1} />
        <VnFigures key={story.id} figures={figures} light={light} fadeMs={fadeMs} onBusy={onBusy} onStageChange={onStageChange} />
        <RelightingNote on={figures.some((f) => relighting[f.key])} />
        <VnShot key={`shot:${story.id}`} shot={shot} shape={shotShape} fadeMs={fadeMs} onFire={onStageChange} />

        {!boxHidden && !logOpen && !rpg && (
          <div className={`vn-box ${paused ? "paused" : ""}`} aria-label={speaker || undefined} aria-hidden={paused || undefined} style={{ "--vn-box": `${Math.round(boxOpacity * 100)}%` } as CSSProperties}>
            {editBox || words}
          </div>
        )}

        {!boxHidden && !logOpen && rpg && (
          // A column, so the choices always stand above the text and never over it.
          <div className={`rpg-overlay ${paused ? "paused" : ""}`} aria-hidden={paused || undefined} style={rpgShade(boxOpacity)}>
            {!editBox && (
              <RpgChoices
                options={options}
                draft={draft}
                onDraft={setDraft}
                streaming={busy}
                waiting={paused}
                thinking={thinkingOfChoices && options.length === 0}
                onPick={(t) => void authorNote.commit().then(() => send(t))}
                note={authorNote}
                onStop={stop}
              />
            )}
            <div className={`rpg-dialogue ${editBox ? "editing" : ""}`} aria-label={speaker || undefined}>
              {editBox || words}
            </div>
          </div>
        )}

        {boxHidden && !logOpen && <button className="vn-reveal" onClick={() => setBoxHidden(false)} aria-label="Show the text box" />}

        {logOpen && <Log messages={messages} names={names} charName={narrator ? "Narrator" : charName} userName={userName} onClose={() => setLogOpen(false)} />}
      </div>
    </div>
  );
}

/**
 * The text of one message, a page at a time: click the box (or press Space or
 * the down arrow while it has focus) for the next page, scroll or press the up
 * arrow to go back. Pages end on a whole line. A new message starts on page one.
 *
 * Above and below the page sits a thin band where the neighbouring line peeks
 * in and fades away, so it's plain when there's more to read. Each band shows
 * only on the side that has more text.
 */
/** Room kept under the text for the page counter, in pixels. */
const PAGER_HEIGHT = 26;
/** How much of the next (or last) line peeks in at each edge, as a share of a line. */
const PEEK = 0.9;

function PagedText({ children, live }: { children: React.ReactNode; live: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const frostTop = useRef<HTMLDivElement>(null);
  const frostBottom = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState({ at: 0, of: 1, above: false, below: false });

  const step = useCallback(() => {
    const el = ref.current;
    if (!el) return 0;
    const line = lineHeightOf(el);
    const peek = peekOf(el, line);
    return Math.max(line, Math.floor((el.clientHeight - 2 * peek) / line) * line);
  }, []);

  const measure = useCallback(() => {
    const el = ref.current;
    const wrap = wrapRef.current;
    if (!el || !wrap) return;
    // The page shows whole lines only, so a page never ends on half a line; the
    // peek bands above and below it are padding the text scrolls through.
    const line = lineHeightOf(el);
    const peek = peekOf(el, line);
    // A negative top margin (the RPG view) lends the text room from the shade above it.
    const lent = Math.max(0, -parseFloat(getComputedStyle(el).marginTop) || 0);
    const room = wrap.clientHeight - PAGER_HEIGHT + lent - 2 * peek;
    const fit = `${Math.max(line, Math.floor(room / line) * line) + 2 * peek}px`;
    if (el.style.height !== fit) el.style.height = fit;
    // The frosted bands sit over the text's own top and bottom padding.
    const ft = frostTop.current;
    const fb = frostBottom.current;
    if (ft) ft.style.top = `${el.offsetTop}px`;
    if (fb) fb.style.top = `${el.offsetTop + el.offsetHeight - peek}px`;
    const s = step();
    const text = el.scrollHeight - 2 * peek;
    const of = Math.max(1, Math.ceil((text - 2) / s));
    const at = Math.min(of - 1, Math.round(el.scrollTop / s));
    const above = el.scrollTop > 1;
    const below = el.scrollTop < el.scrollHeight - el.clientHeight - 1;
    setPages((p) => (p.at === at && p.of === of && p.above === above && p.below === below ? p : { at, of, above, below }));
  }, [step]);

  useLayoutEffect(() => {
    measure();
  });
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [measure]);

  const go = (delta: number) => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({ top: Math.max(0, Math.round(el.scrollTop / step()) + delta) * step(), behavior: "smooth" });
  };
  const more = pages.at < pages.of - 1;

  return (
    <div className="vn-text-wrap" ref={wrapRef}>
      <div
        ref={ref}
        className={`vn-text ${pages.above ? "fade-top" : ""} ${pages.below ? "fade-bottom" : ""}`}
        tabIndex={0}
        onScroll={measure}
        onClick={(e) => {
          // Clicking a link or selecting text isn't a page turn.
          if ((e.target as HTMLElement).closest("a") || window.getSelection()?.toString()) return;
          if (more) go(1);
        }}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "ArrowDown" || e.key === "PageDown") {
            e.preventDefault();
            go(1);
          } else if (e.key === "ArrowUp" || e.key === "PageUp") {
            e.preventDefault();
            go(-1);
          }
        }}
        aria-label="Latest message"
      >
        {children}
      </div>
      {/* Frosted glass over each fading band, so the peeking line is blurred as well as faint. */}
      <div ref={frostTop} className={`vn-frost ${pages.above ? "on" : ""}`} aria-hidden />
      <div ref={frostBottom} className={`vn-frost bottom ${pages.below ? "on" : ""}`} aria-hidden />
      {pages.of > 1 && (
        <div className="vn-pager" style={{ height: PAGER_HEIGHT }}>
          <button className="ghost" disabled={pages.at === 0} onClick={() => go(-1)} aria-label="Previous page">
            ▲
          </button>
          <span>
            {pages.at + 1} / {pages.of}
          </span>
          <button className={`ghost ${more && !live ? "vn-more" : ""}`} disabled={!more} onClick={() => go(1)} aria-label="Next page">
            ▼
          </button>
        </div>
      )}
    </div>
  );
}

function EditBox({ initial, onSave, onCancel }: { initial: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial);
  return (
    <div className="vn-edit">
      <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="Edit message" />
      <div className="row">
        <button className="primary" onClick={() => onSave(text)}>
          Save
        </button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/**
 * The RPG view's shade behind the text: clear at its top, darkening to near
 * black at the bottom edge. The Box setting sets how dark it gets.
 */
function rpgShade(opacity: number): CSSProperties {
  const o = Math.max(0, Math.min(0.9, opacity));
  return {
    "--rpg-mid": `rgb(0 0 0 / ${(o * 0.8).toFixed(2)})`,
    "--rpg-low": `rgb(0 0 0 / ${Math.min(0.96, o + 0.35).toFixed(2)})`,
  } as CSSProperties;
}

/**
 * "Box" in the top row: a small slider for how dark the text box is, so it
 * can be tuned while looking at the scene. App-wide, like the other VN
 * settings.
 */
function BoxShade({ opacity }: { opacity: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const percent = Math.round(opacity * 100);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <span className="menu vn-shade" ref={ref}>
      <button
        className={`ghost ${open ? "on" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={open ? undefined : "How dark the text box is"}
      >
        Box {percent}%
      </button>
      {open && (
        <div className="menu-items vn-shade-pop" role="dialog" aria-label="Text box darkness">
          <label>
            <span className="slider-head">
              Text box <span className="muted small">{percent}% dark</span>
            </span>
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={percent}
              autoFocus
              onChange={(e) => void useStore.getState().setLayout({ vnBoxOpacity: Number(e.target.value) / 100 })}
              aria-label="Text box darkness"
            />
          </label>
        </div>
      )}
    </span>
  );
}

/** Every message so far, in a panel over the stage, opened at the newest. */
function Log(props: { messages: Message[]; names: { char: string; user: string }; charName: string; userName: string; onClose: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const { onClose } = props;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="vn-log" role="dialog" aria-label="Log">
      <div className="vn-log-head">
        <strong>Log</strong>
        <button className="ghost" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="vn-log-list">
        {props.messages.length === 0 && <p className="muted">Nothing yet.</p>}
        {props.messages.map((m) => (
          <article key={m.id} className={`vn-log-entry ${m.role}`}>
            <div className="vn-log-who">{m.role === "user" ? props.userName : props.charName}</div>
            <RichText text={fillMacros(messageText(m), props.names)} loose={m.role === "user"} />
          </article>
        ))}
        <div ref={end} />
      </div>
    </div>
  );
}

/**
 * The text's line height in whole pixels, set on the element so every line is
 * exactly that tall and a page of N lines is exactly N times it.
 */
function lineHeightOf(el: HTMLElement): number {
  const line = Math.round((parseFloat(getComputedStyle(el).fontSize) || 16) * 1.75);
  if (el.style.lineHeight !== `${line}px`) el.style.lineHeight = `${line}px`;
  return line;
}

/**
 * The height of each fading band above and below the page, in whole pixels,
 * set as padding (so the text scrolls through it) and as --vn-peek (for the fade).
 */
function peekOf(el: HTMLElement, line: number): number {
  const peek = Math.round(line * PEEK);
  const px = `${peek}px`;
  if (el.style.paddingTop !== px) {
    el.style.paddingTop = px;
    el.style.paddingBottom = px;
    // On the wrap, so the frosted bands beside the text can read it too.
    el.parentElement?.style.setProperty("--vn-peek", px);
  }
  return peek;
}
