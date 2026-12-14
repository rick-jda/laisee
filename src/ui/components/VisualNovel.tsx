import { MessageBranches } from "./BranchControls";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useAuthorNote } from "./AuthorNote";
import { useImpersonate } from "./Impersonate";
import { MessagePictures, usePictures } from "./Pictures";
import { fillMacros } from "../../core/macros";
import { isNarrator, storyCharacter } from "../../core/narrator";
import { npcLooks } from "../../core/npcLink";
import { hasSprites, personaSpriteLook, spriteLookByMood } from "../../core/sprites";
import { replySpeakers, stageSpeakers, type StageCast, type StageTurn } from "../../core/stage";
import { messageText, rawMessageText, type Message } from "../../db/repo";
import { useCurrentLocation, useLocationPicture } from "../locationPicture";
import { useStore, VN_AUTO_WAIT_MS, VN_FADE_MS, VN_PAUSE_MS, VN_TEXT_CPS } from "../store";
import { formAt, usePlayerForms, useStoryForms } from "../forms";
import { formDisplayName, looksInForm, withForm } from "../../core/forms";
import { DeleteButton } from "./DeleteButton";
import { RichText } from "./RichText";
import { SceneBackdrop } from "./SceneBackdrop";
import { useReducedMotion, VnFigures, type Figure } from "./VnFigures";
import { HeadIcon } from "./HeadIcon";
import { RelightingNote } from "./LightingControls";
import { locationLighting } from "../../core/lighting";
import { currentShot, storyShots } from "../../core/dynamicShots";
import { VnShot } from "./VnShot";
import { splitReply } from "../../core/thoughts";
import { RpgChoices } from "./RpgChoices";
import { TitleCard, useTravelStage } from "./TravelStage";
import { TRAVEL_MS, TRAVEL_MS_REDUCED } from "../../core/titleCards";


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
  const headIconWhen = useStore((s) => s.vnHeadIcon);
  const boxOpacity = useStore((s) => s.vnBoxOpacity);
  const fadeSpeed = useStore((s) => s.vnFade);
  const reducedMotion = useReducedMotion();
  const fadeMs = reducedMotion ? 0 : VN_FADE_MS[fadeSpeed];
  // New words appear at the text speed (none with Reduce motion), and with Auto on a finished page turns by itself.
  const textSpeed = useStore((s) => s.vnTextSpeed);
  const cps = reducedMotion ? 0 : VN_TEXT_CPS[textSpeed];
  const auto = useStore((s) => s.vnAuto);
  const autoWaitSetting = useStore((s) => s.vnAutoWait);
  const autoWait = VN_AUTO_WAIT_MS[autoWaitSetting];
  const { swipe, regenerate, continueReply, editMessage, deleteMessage, send, stop } = useStore.getState();
  // RPG mode's write-in option, which stands in for the prompt box.
  const [draft, setDraft] = useState("");
  // The Author's note, opened under the write-in; it goes out with the next pick.
  const authorNote = useAuthorNote();
  const impersonate = useImpersonate(draft, setDraft);
  const pictures = usePictures();
  const thinkingOfChoices = useStore((s) => s.busy?.startsWith("Thinking of choices") ?? false);
  const here = useCurrentLocation();
  const picture = useLocationPicture(here);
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
  // A move plays its own pauses (see TravelStage), so the stage changes during it don't add one.
  const travelingNow = useRef(false);
  const onStageChange = useCallback(() => {
    // A message being edited keeps its box.
    if (!pauseMs || editingNow.current || travelingNow.current) return;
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
  // Someone in a Form fires only that Form's own shots (none if it has none); which Form is the one saved with each reply.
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

  // A move from "Move to X?" plays on the stage around its travel reply (see TravelStage): the
  // sprites step away, a title card may show, the new place fades in drifting while the reply
  // types out, and the sprites come back lit for it once the player can write on.
  const [settled, setSettled] = useState(false);
  const anyRelighting = Object.values(relighting).some(Boolean);
  const travel = useTravelStage({ storyId: story.id, shownId: shown?.id, live, settled, relighting: anyRelighting, reducedMotion });
  travelingNow.current = !!travel.phase;
  const travelMs = reducedMotion ? TRAVEL_MS_REDUCED : TRAVEL_MS;
  const place = travel.dest ?? here;
  const backdrop = travel.backdrop ?? picture?.image ?? "";
  // The location's light on the sprites: the variant in view has its own, else the main image's.
  // During a move it's the new place's already, while the sprites are away.
  const light = travel.dest ? locationLighting(travel.dest, "") : locationLighting(here, picture?.variant ?? "");
  const held = paused || travel.holdText;
  // A reply opens with the line you wrote just before it, as the first words in the box, so
  // the scene reads as one passage. Only the reply that answers you carries it: a Continue that
  // adds a new reply, or a greeting, starts on its own, and Reroll or another version keeps it once.
  const before = !isUser && index > 0 ? messages[index - 1] : undefined;
  const lead = before?.role === "user" ? fillMacros(messageText(before), names).trim() : "";

  // Who stands on the stage: up to three characters, read off the model's hidden tag (see
  // core/stage): the latest speakers first, then silent characters it says are present; anyone
  // it says has left steps off. You count too when "Show me on stage" is on. Only someone with a
  // sprite takes a place. Each stands with the mood the tag gave them when they last spoke,
  // unless you set one in the chat header.
  //
  // The speaker head icon goes with it: the first character the shown reply's tag names (see
  // core/stage replySpeakers, which never names the player), standing as they do on the stage,
  // or, if they aren't on it, as the tag's mood shows them.
  const turnCache = useRef(new WeakMap<Message, StageTurn>());
  const { figures, talking, talkingOnStage } = useMemo<{ figures: Figure[]; talking: Figure | null; talkingOnStage: boolean }>(() => {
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
    const figureOf = (s: { key: string; mood: string }): Figure | null => {
      const id = s.key.slice(s.key.indexOf(":") + 1);
      const mood = story.moods[id] ?? "";
      if (s.key === cast.player?.key && persona) {
        const look = personaSpriteLook(persona, lastUser ? messageText(lastUser) : "", mood, lastUser?.note);
        return look.image ? { key: s.key, name: userName, ...look, role: "me" } : null;
      } else if (s.key === cast.first?.key && first) {
        const look = spriteLookByMood(first, s.mood, mood);
        return look.image ? { key: s.key, name: character!.name, ...look, role: "main" } : null;
      }
      const c = others.find((x) => x.id === id);
      const look = c ? spriteLookByMood(lookOf(c), s.mood, mood) : null;
      return c && look?.image ? { key: s.key, name: c.title, ...look, role: c.castMain ? "main" : "npc" } : null;
    };
    const out: Figure[] = [];
    for (const s of stageSpeakers(turns, cast)) {
      const f = figureOf(s);
      if (f) out.push(f);
    }
    // Whoever the shown reply has speaking first. A player's own line shows no icon: it's you.
    const last = turns[turns.length - 1];
    const opener = last?.role === "assistant" ? replySpeakers(last, cast)[0] : undefined;
    const onStage = opener ? out.find((f) => f.key === opener.key) : undefined;
    const speaking = onStage ?? (opener ? figureOf(opener) : null);
    return { figures: out, talking: speaking && speaking.role !== "me" ? speaking : null, talkingOnStage: !!onStage };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, streamingId, lastUser, character, persona, userName, cards, storyCardIds, characters, personas, story.moods, showMe, forms.now]);

  // The speaker head icon at the right of the RPG text (RPG mode only; the Visual Novel box has
  // none): off, always, or only for a speaker the stage has no figure for. Not while editing, so
  // the edit box keeps its width.
  const head = rpg && talking && !editing && (headIconWhen === "always" || (headIconWhen === "offstage" && !talkingOnStage)) ? talking : null;
  const headIcon = head && <HeadIcon key={story.id} name={head.name} image={head.image} frame={head.frame} light={light} fadeMs={fadeMs} />;

  // The box reads like a novel, so no name is shown on it; the speaker is
  // still given to screen readers. A character in a Form is named as that
  // Form shows them ("Sir Ashby").
  const speaker = !shown ? "" : isUser ? userName : narrator ? "" : character && forms.now[character.id] ? formDisplayName(character, forms.now[character.id]) : charName;
  const altLabel = index === 0 && !isUser ? "greetings" : "versions";
  // RPG mode: the options the latest reply offered, once it has finished.
  const options = rpg && shown && !isUser && !live ? (splitReply(rawMessageText(shown)).choices ?? []) : [];

  const words = (
    <PagedText
      key={shown ? `${shown.id}:${shown.activeSwipe}` : "empty"}
      contentKey={JSON.stringify([!!shown, isUser, narrator, rpg, lead, text, live, hiddenPass])}
      live={live}
      fresh={!isUser && !text}
      cps={cps}
      held={held}
      onSettled={setSettled}
      auto={auto && !editing}
      autoWait={autoWait}
      reducedMotion={reducedMotion}
    >
      {!shown ? (
        <p className="vn-empty">
          {narrator ? "Set the scene to begin: who you are, where you are, and what you're doing." : rpg ? "Write the opening line on the right to begin." : "Write the opening line below to begin."}
        </p>
      ) : (
        <>
          {/* Your own line, which you've already read, shows at once; only the reply types out. */}
          {lead ? (
            <span data-tw-instant>
              <RichText text={lead} loose />
              {(text || live) && "\n\n"}
            </span>
          ) : (
            isUser && <RichText text={text} loose />
          )}
          {!isUser && text ? (
            <RichText text={text} />
          ) : !text && live ? (
            <span className="typing" data-tw-instant>
              {hiddenPass ? "Thinking…" : "…"}
            </span>
          ) : null}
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
        {/* The picture you showed, small in the bar while the reply to it (or your own message) is on. */}
        <MessagePictures images={isUser ? shown?.images : before?.role === "user" ? before.images : undefined} className="vn-shown-pictures" />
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
          <button
            className={`ghost ${auto ? "on" : ""}`}
            onClick={() => void useStore.getState().setLayout({ vnAuto: !auto })}
            aria-pressed={auto}
            title={auto ? "Auto is on: finished pages turn by themselves. Click to turn it off." : "Turn finished pages by themselves after a pause"}
          >
            Auto
          </button>
          <BoxShade opacity={boxOpacity} />
          <button className="ghost" onClick={() => setBoxHidden((v) => !v)} aria-pressed={boxHidden} title={boxHidden ? "Show the text box" : "Hide the text box to see the scene"}>
            {boxHidden ? "Show text" : "Hide text"}
          </button>
        </span>
      </div>

      <div className={`vn-stage ${backdrop ? "" : "no-picture"}`}>
        <SceneBackdrop image={backdrop} strength={1} arrive={!!travel.phase} arriveMs={travelMs.pictureIn} />
        <VnFigures
          key={story.id}
          figures={figures}
          light={light}
          fadeMs={fadeMs}
          away={travel.spritesAway}
          awayMs={travel.phase === "back" ? travelMs.back : travelMs.out}
          onBusy={onBusy}
          onStageChange={onStageChange}
        />
        <RelightingNote on={!travel.spritesAway && figures.some((f) => relighting[f.key])} />
        <VnShot key={`shot:${story.id}`} shot={shot} shape={shotShape} fadeMs={fadeMs} onFire={onStageChange} />

        {travel.title && (
          <TitleCard
            key={`${travel.phase}:${travel.title.card.id}`}
            card={travel.title.card}
            style={travel.title.style}
            names={names}
            onSkip={travel.skipTitle}
            timing={{ in: travelMs.titleIn, hold: travelMs.titleHold, out: travelMs.titleOut }}
          />
        )}

        {!boxHidden && !logOpen && !rpg && (
          <div
            className={`vn-box ${held ? "paused" : ""}`}
            aria-label={speaker || undefined}
            aria-hidden={held || undefined}
            style={{ "--vn-box": `${Math.round(boxOpacity * 100)}%` } as CSSProperties}
          >
            {editBox || words}
          </div>
        )}

        {!boxHidden && !logOpen && rpg && (
          // A column, so the choices always stand above the text and never over it.
          <div className={`rpg-overlay ${held ? "paused" : ""}`} aria-hidden={held || undefined} style={rpgShade(boxOpacity)}>
            {!editBox && (
              <RpgChoices
                options={options}
                draft={draft}
                onDraft={setDraft}
                streaming={busy}
                waiting={held}
                thinking={thinkingOfChoices && options.length === 0}
                onPick={(t, images) => void authorNote.commit().then(() => send(t, images))}
                note={authorNote}
                impersonate={impersonate}
                pictures={pictures}
                onStop={stop}
              />
            )}
            <div className={`rpg-dialogue ${editBox ? "editing" : ""} ${headIcon ? "with-head" : ""}`} aria-label={speaker || undefined}>
              {editBox || words}
              {headIcon}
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
 *
 * Typewriter: a reply that arrives while this is open appears a letter at a
 * time at `cps` characters a second, and stops at the bottom of the page until
 * the page turns. A click (or Space) while it's typing shows the rest of the
 * page at once. The stage-change pause (`held`) holds it. With `cps` 0, or for
 * a message that was already there, the words show at once.
 *
 * Auto-advance: with `auto`, a finished page turns by itself after `autoWait`
 * (plus reading time when the words weren't typed out). It stops on the last page.
 */
/** Room kept under the text for the page counter, in pixels. */
const PAGER_HEIGHT = 26;
/** How much of the next (or last) line peeks in at each edge, as a share of a line. */
const PEEK = 0.9;
/** Reading time auto-advance adds per character on a page whose words weren't typed out. */
const READ_MS_PER_CHAR = 35;

type PagedTextProps = {
  children: React.ReactNode;
  /** Changes whenever the words in children do: the typewriter copies them in again only then. */
  contentKey: string;
  live: boolean;
  /** An empty reply about to be written: it types out like one that's being written. */
  fresh?: boolean;
  /** Told whether the words have all arrived and typed out as far as they go without the player. */
  onSettled?: (settled: boolean) => void;
  cps?: number;
  held?: boolean;
  auto?: boolean;
  autoWait?: number;
  reducedMotion?: boolean;
};

function PagedText({ children, contentKey, live, fresh = false, onSettled, cps = 0, held = false, auto = false, autoWait = 3000, reducedMotion = false }: PagedTextProps) {
  const ref = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const frostTop = useRef<HTMLDivElement>(null);
  const frostBottom = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState({ at: 0, of: 1, above: false, below: false });
  // Only a reply that arrives while the box is open types out; one already there shows whole.
  // The choice is made once, when the box opens on this message, so the speed setting changing
  // mid-reply (or Reduce motion) can still turn it off.
  const [typeFromStart] = useState(live || fresh);
  const typing = cps > 0;
  const tw = useTypewriter({ textRef: ref, contentKey, typing, typeFromStart, cps, live, held });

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

  const go = useCallback(
    (delta: number) => {
      const el = ref.current;
      if (!el) return;
      el.scrollTo({ top: Math.max(0, Math.round(el.scrollTop / step()) + delta) * step(), behavior: reducedMotion ? "auto" : "smooth" });
    },
    [step, reducedMotion],
  );
  const more = pages.at < pages.of - 1;
  // Forward: a page still typing shows the rest of itself first; a finished page turns.
  const forward = () => {
    if (tw.finishPage()) return;
    if (more) go(1);
  };

  // Settled: nothing more is coming, and the typing has gone as far as it can on its own.
  const settledNow = !live && !fresh && tw.pageDone;
  useEffect(() => {
    onSettled?.(settledNow);
  }, [settledNow, onSettled]);

  // Auto-advance: once the page in view is finished, wait, then turn it. Any change (another
  // page, more text, the stage pausing) starts the wait again.
  const pageDone = tw.pageDone;
  useEffect(() => {
    if (!auto || !more || !pageDone || held) return;
    const el = ref.current;
    const perPage = el ? (el.textContent?.length ?? 0) / Math.max(1, pages.of) : 0;
    const wait = autoWait + (tw.typedOut ? 0 : Math.round(perPage * READ_MS_PER_CHAR));
    const timer = setTimeout(() => go(1), wait);
    return () => clearTimeout(timer);
  }, [auto, more, pageDone, held, pages.at, pages.of, autoWait, go, tw.typedOut]);

  return (
    <div className="vn-text-wrap" ref={wrapRef}>
      <div
        ref={ref}
        className={`vn-text ${pages.above ? "fade-top" : ""} ${pages.below ? "fade-bottom" : ""}`}
        tabIndex={0}
        onScroll={() => {
          measure();
          tw.kick();
        }}
        onClick={(e) => {
          // Clicking a link or selecting text isn't a page turn.
          if ((e.target as HTMLElement).closest("a") || window.getSelection()?.toString()) return;
          forward();
        }}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "ArrowDown" || e.key === "PageDown") {
            e.preventDefault();
            forward();
          } else if (e.key === "ArrowUp" || e.key === "PageUp") {
            e.preventDefault();
            go(-1);
          }
        }}
        aria-label="Latest message"
      >
        {typing ? <div ref={tw.outRef} className="vn-typed" /> : children}
      </div>
      {/* The words as React draws them, copied into the box a letter at a time while typing. */}
      {typing && (
        <div ref={tw.srcRef} hidden>
          {children}
        </div>
      )}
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
          <button className={`ghost ${more && pageDone && (!live || typing) ? "vn-more" : ""}`} disabled={!more} onClick={forward} aria-label="Next page">
            ▼
          </button>
        </div>
      )}
    </div>
  );
}

/** One run of text in the typed copy: what's shown so far, and the rest, laid out but invisible. */
type TypedRun = { full: string; shown: Text; rest: Text; instant: boolean };

/**
 * The typewriter behind PagedText. React draws the words into a hidden source;
 * they're copied into the box with every run of text split in two: the part
 * typed so far, and the rest inside an invisible span. The rest still takes
 * its place, so lines and pages never shift as letters appear.
 */
function useTypewriter(opts: { textRef: React.RefObject<HTMLDivElement | null>; contentKey: string; typing: boolean; typeFromStart: boolean; cps: number; live: boolean; held: boolean }) {
  const { textRef, contentKey, typing, typeFromStart } = opts;
  const srcRef = useRef<HTMLDivElement>(null);
  const outRef = useRef<HTMLDivElement>(null);
  const runs = useRef<TypedRun[]>([]);
  // Letters typed so far (runs marked instant don't count); null until the first copy.
  const typed = useRef<number | null>(typeFromStart ? 0 : null);
  const total = useRef(0);
  const frame = useRef(0);
  const last = useRef(0);
  const budget = useRef(0);
  const now = useRef(opts);
  now.current = opts;
  const [pageDone, setPageDone] = useState(true);
  const [typedOut, setTypedOut] = useState(typeFromStart);

  const show = useCallback((n: number) => {
    typed.current = n;
    let left = n;
    for (const r of runs.current) {
      const k = r.instant ? r.full.length : Math.max(0, Math.min(r.full.length, left));
      if (!r.instant) left -= r.full.length;
      const a = r.full.slice(0, k);
      const b = r.full.slice(k);
      if (r.shown.data !== a) r.shown.data = a;
      if (r.rest.data !== b) r.rest.data = b;
    }
    outRef.current?.classList.toggle("tw-behind", n < total.current);
  }, []);

  /** Where letter `i` (counting typed letters only) sits against the page in view: -1 above it, 0 on it, 1 below, null unknown. */
  const placeOf = useCallback(
    (i: number): number | null => {
      const el = textRef.current;
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const peek = parseFloat(el.style.paddingTop) || 0;
      const top = box.top + peek;
      const bottom = box.top + el.clientHeight - peek;
      // Spaces and line breaks can have no box of their own; look a few letters on.
      for (let j = i; j < Math.min(total.current, i + 4); j++) {
        const spot = locate(j);
        if (!spot) return null;
        const range = document.createRange();
        range.setStart(spot.node, spot.at);
        range.setEnd(spot.node, spot.at + 1);
        // A letter that starts a wrapped line can also report an empty box at the end of the line
        // before it; the one with width is where it's drawn.
        const rect = Array.from(range.getClientRects()).find((r) => r.width > 0);
        if (!rect) continue;
        const mid = (rect.top + rect.bottom) / 2;
        return mid < top ? -1 : mid > bottom ? 1 : 0;
      }
      return null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [textRef],
  );
  function locate(i: number): { node: Text; at: number } | null {
    let left = i;
    for (const r of runs.current) {
      if (r.instant) continue;
      if (left < r.full.length) {
        const k = r.shown.data.length;
        return left < k ? { node: r.shown, at: left } : { node: r.rest, at: left - k };
      }
      left -= r.full.length;
    }
    return null;
  }
  /** The first letter from `from` on that sits below the page in view (or the end). */
  const pageEnd = useCallback(
    (from: number) => {
      let lo = from;
      let hi = total.current;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((placeOf(mid) ?? 0) > 0) hi = mid;
        else lo = mid + 1;
      }
      return lo;
    },
    [placeOf],
  );
  /** The first letter that sits on or below the page in view. */
  const pageStart = useCallback(
    (from: number) => {
      let lo = from;
      let hi = total.current;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((placeOf(mid) ?? 0) >= 0) hi = mid;
        else lo = mid + 1;
      }
      return lo;
    },
    [placeOf],
  );

  const tick = useCallback(() => {
    frame.current = 0;
    const n = typed.current ?? total.current;
    const t = performance.now();
    const { cps, held, live } = now.current;
    if (held || n >= total.current) {
      // Nothing to type yet (or the stage is pausing): don't save up letters to burst out later.
      budget.current = 0;
    } else budget.current += ((t - last.current) / 1000) * cps;
    last.current = t;
    let k = n;
    let full = false;
    if (k < total.current && placeOf(k) === -1) k = pageStart(k); // read ahead past the typing: catch up to this page
    while (k < total.current && !held) {
      if (placeOf(k) === 1) {
        full = true;
        break;
      }
      if (budget.current < 1) break;
      budget.current -= 1;
      k++;
    }
    if (k !== n) show(k);
    setPageDone(full || k >= total.current);
    // Keep going while there's more to type on this page, or more words may still arrive.
    if ((k < total.current && !full) || held || live) frame.current = requestAnimationFrame(tick);
  }, [placeOf, pageStart, show]);

  const kick = useCallback(() => {
    if (!typing || frame.current) return;
    last.current = performance.now();
    frame.current = requestAnimationFrame(tick);
  }, [typing, tick]);

  // Copy the words in whenever they change (a streaming reply grows), keeping what's typed.
  // Keyed on the content rather than on every render, so other redraws leave the copy alone.
  useLayoutEffect(() => {
    if (!typing) return;
    const src = srcRef.current;
    const out = outRef.current;
    if (!src || !out) return;
    const copy = src.cloneNode(true) as HTMLElement;
    const list: TypedRun[] = [];
    const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    let count = 0;
    for (const t of texts) {
      const instant = !!t.parentElement?.closest("[data-tw-instant]");
      const shown = document.createTextNode("");
      const hide = document.createElement("span");
      hide.className = "tw-rest";
      const rest = document.createTextNode(t.data);
      hide.appendChild(rest);
      t.replaceWith(shown, hide);
      list.push({ full: t.data, shown, rest, instant });
      if (!instant) count += t.data.length;
    }
    out.replaceChildren(...Array.from(copy.childNodes));
    runs.current = list;
    total.current = count;
    if (typed.current === null) typed.current = count; // already there when the box opened: show it whole
    show(Math.min(typed.current, count));
    kick();
  }, [contentKey, typing, show, kick]);
  // The stage pause ending, or a new speed, picks the typing back up.
  useEffect(() => {
    if (!opts.held) kick();
  }, [opts.held, opts.cps, kick]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    if (typeFromStart && typing) setTypedOut(true);
  }, [typeFromStart, typing]);

  /** Shows the rest of the page in view at once. False when it was already finished. */
  const finishPage = useCallback(() => {
    if (!typing || typed.current === null || typed.current >= total.current) return false;
    if (placeOf(typed.current) === 1) return false;
    show(pageEnd(typed.current));
    budget.current = 0;
    setPageDone(true);
    kick();
    return true;
  }, [typing, placeOf, pageEnd, show, kick]);

  return { srcRef, outRef, pageDone: typing ? pageDone : true, typedOut: typing && typedOut, finishPage, kick };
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
export function BoxShade({ opacity }: { opacity: number }) {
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
            <MessagePictures images={m.images} />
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
