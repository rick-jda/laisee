import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { beatLight } from "../../core/beats";
import { currentShot, storyShots } from "../../core/dynamicShots";
import { withForm } from "../../core/forms";
import { locationLighting } from "../../core/lighting";
import { fillMacros } from "../../core/macros";
import { isNarrator, storyCharacter } from "../../core/narrator";
import { RELATIONSHIP_HEATS, type RelationshipHeat } from "../../core/relationship";
import { hasSprites, personaSpriteLook, spriteLookByMood } from "../../core/sprites";
import { isPlayersThought, splitReply } from "../../core/thoughts";
import { boxesAt, stageText, type StageText, type VoiceNames } from "../../core/voices";
import { messageMood, messageText, rawMessageText } from "../../db/repo";
import { formAt, lastOfRole, usePlayerForms, useStoryForms } from "../forms";
import { useCurrentLocation, useLocationPicture } from "../locationPicture";
import { VN_AUTO_WAIT_MS, VN_FADE_MS, useStore } from "../store";
import { formDisplayName } from "../../core/forms";
import { DeleteButton } from "./DeleteButton";
import { SendIcon, StopIcon } from "./Icons";
import { RelightingNote } from "./LightingControls";
import { RichText } from "./RichText";
import { BoxShade } from "./VisualNovel";
import { SceneBackdrop } from "./SceneBackdrop";
import { VnFigures, type Figure } from "./VnFigures";
import { VnShot } from "./VnShot";

const HEAT_LABELS: Record<RelationshipHeat, string> = {
  subtle: "Subtle",
  steady: "Steady",
  intense: "Intense",
};

const HEAT_TITLES: Record<RelationshipHeat, string> = {
  subtle: "Slow burn: tension implied more than shown, explicit only once the player's own words are.",
  steady: "Openly romantic and physical, at a natural escalating pace.",
  intense: "Openly erotic; matches or slightly exceeds the player's explicitness.",
};

/**
 * Tête-à-tête mode's stage: the lover's lines on top, the narration under them
 * (only when there is any), the player's prompt box at the bottom. The reply
 * is split into the two voices by core/voices — quoted spans are dialogue, the
 * prose around them is narration — and the thoughts block, when turned on,
 * sits with the lover's lines (blurred until tapped in spoiler mode). Under
 * the newest reply sit its versions, Reroll, Continue, Edit and Delete; the
 * Log button opens the branch's full history, where any message can be
 * edited or deleted.
 */
export function RelationshipView() {
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const characters = useStore((s) => s.characters);
  const playerForms = usePlayerForms();
  // The persona as the sprite system sees it: the player themselves, or the
  // Form they're in (usePlayerForms degrades to the raw persona when there is
  // none) — the same object VN mode draws "me" from.
  const persona = playerForms.player ?? undefined;
  const forms = useStoryForms();
  const cards = useStore((s) => s.cards);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const personas = useStore((s) => s.personas);
  const showMe = useStore((s) => s.vnShowMe);
  const shotShape = useStore((s) => s.shotShape);
  const thoughtsOn = useStore((s) => s.thoughtsOn);
  const thoughtsSpoiler = useStore((s) => s.thoughtsSpoiler);
  const relationshipHeat = useStore((s) => s.relationshipHeat);
  const theater = useStore((s) => s.theater);
  const theaterUserDraft = useStore((s) => s.theaterUserDraft);
  const theaterNudge = useStore((s) => s.theaterNudge);
  const impersonating = useStore((s) => s.impersonating);
  const { send, stop, setLayout, setThoughts, swipe, regenerate, continueReply, editMessage, deleteMessage, toggleTheater, dismissTheaterNudge } = useStore.getState();

  const [draft, setDraft] = useState("");
  const [logOpen, setLogOpen] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [revealed, setRevealed] = useState(false);
  const busy = !!streamingId || theater || impersonating;

  const character = story ? storyCharacter(story.characterId, characters) : null;
  const charName = character?.name ?? "Character";
  const lastReply = useMemo(() => lastOfRole(messages, "assistant"), [messages]);

  // The newest reply's text with macros filled — the boxes and the stage read
  // the same fill, computed once. The raw text: messageText would already
  // have dropped the thoughts block.
  const filled = useMemo(
    () => (lastReply ? fillMacros(rawMessageText(lastReply), { char: charName, user: persona?.name ?? "you" }) : ""),
    [lastReply, charName, persona?.name],
  );

  // The newest reply, split into the two voices it is written in. While it
  // streams, the message's identity changes with every repaint and this
  // recomputes with it — the boxes fill as the words arrive.
  // Who might be speaking, so each quote lands in the right box: the lover (and the Form they
  // go by now), the player, and the story's side characters.
  const voiceNames = useMemo((): VoiceNames => {
    const formName = character && story?.forms[character.id] ? formDisplayName(character, story.forms[character.id]!) : "";
    const others = cards.filter((c) => storyCardIds.includes(c.id) && c.type === "npc" && c.id !== character?.id).map((c) => c.title);
    return { lover: [charName, formName].filter(Boolean), user: persona ? [persona.name] : [], others };
  }, [character, story?.forms, charName, persona, cards, storyCardIds]);
  const stage = useMemo((): StageText => (lastReply ? stageText(filled, voiceNames) : { segments: [], thought: null }), [lastReply, filled, voiceNames]);
  const segments = stage.segments;

  // The player's own thoughts aren't the model's to write, as in the Thoughts strip.
  const thought = stage.thought && persona && isPlayersThought(stage.thought, persona.name) ? null : stage.thought;
  const writing = !!lastReply && lastReply.id === streamingId;
  // Each new thought starts hidden again in spoiler mode.
  const thoughtKey = `${lastReply?.id}:${lastReply?.activeSwipe}:${thought?.text ?? ""}`;
  useEffect(() => setRevealed(false), [thoughtKey]);
  const veiled = thoughtsSpoiler && !revealed && !writing;

  // The reply plays in the order it was written, one segment at a time: each box holds its
  // newest segment up to the current step. A reply that arrives while the stage is open starts
  // at its first segment and moves on with a click, Space, or by itself with Auto (always in
  // Theater, which nobody is there to click through); one that was already there when the
  // stage opened shows its end.
  const auto = useStore((s) => s.vnAuto);
  const autoWait = VN_AUTO_WAIT_MS[useStore((s) => s.vnAutoWait)];
  const boxOpacity = useStore((s) => s.vnBoxOpacity);
  const [boxHidden, setBoxHidden] = useState(false);
  const replyKey = lastReply ? `${lastReply.id}:${lastReply.activeSwipe}` : "";
  const seenAtOpen = useRef<string | null>(writing ? null : replyKey);
  const [stepState, setStepState] = useState<{ key: string; step: number }>({ key: replyKey, step: seenAtOpen.current === replyKey ? Infinity : 0 });
  const rawStep = stepState.key === replyKey ? stepState.step : seenAtOpen.current === replyKey ? Infinity : 0;
  const shownStep = Math.max(0, Math.min(rawStep, segments.length - 1));
  const setStep = useCallback((n: number) => setStepState({ key: replyKey, step: n }), [replyKey]);
  const atEnd = shownStep >= segments.length - 1;
  const boxes = boxesAt(segments, shownStep);
  const current = segments[shownStep];
  const showThought = thoughtsOn && !!thought && atEnd && !writing;
  const advance = useCallback(() => {
    if (!atEnd) setStep(shownStep + 1);
  }, [atEnd, shownStep, setStep]);
  const onStageClick = () => advance();
  useEffect(() => {
    if (!(auto || theater) || atEnd || !current) return;
    const t = setTimeout(advance, autoWait + current.text.length * 35);
    return () => clearTimeout(t);
  }, [auto, theater, atEnd, current, advance, autoWait]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable)) return;
      if (e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        advance();
      } else if (e.key === "ArrowUp" && shownStep > 0) setStep(shownStep - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance, shownStep, setStep]);

  // The player's own line that the shown reply answers, at the top of their box.
  const userName = persona?.name ?? "You";
  const lead = useMemo(() => {
    // Just sent, with the reply still to come: the line itself. Otherwise the one the reply answers.
    const last = messages.at(-1);
    const i = last?.role === "user" ? messages.length - 1 : lastReply ? messages.findIndex((m) => m.id === lastReply.id) - 1 : -1;
    const line = i >= 0 ? messages[i] : undefined;
    return line?.role === "user" ? fillMacros(messageText(line), { char: charName, user: persona?.name ?? "you" }).trim() : "";
  }, [messages, lastReply, charName, persona?.name]);

  // The stage's visuals: the location's picture and light, the character standing
  // in them wearing the face the newest reply tagged, and any light a beat asks
  // for. All of it degrades to nothing — no band, no figures — when there is no
  // location picture and no sprites, so the boxes carry the scene on their own
  // exactly as they did before staging (the spec's neutral fallback).
  const here = useCurrentLocation();
  const picture = useLocationPicture(here);
  const vnFade = useStore((s) => s.vnFade);
  const [relighting, setRelighting] = useState<Record<string, boolean>>({});
  const onBusy = useCallback((key: string, busy: boolean) => setRelighting((r) => ({ ...r, [key]: busy })), []);
  const parsed = useMemo(() => (lastReply ? splitReply(filled) : null), [lastReply, filled]);
  const light = beatLight(parsed?.beats?.light) ?? locationLighting(here, picture?.variant ?? "");

  // The player's sprite look: their persona's mood channel is off in this
  // mode, so the keyword pass reads their latest message (and the note sent
  // with it), exactly as VN mode picks it.
  const meLook = useMemo(() => {
    if (!showMe || !persona || !hasSprites(persona)) return null;
    const lastUser = lastOfRole(messages, "user");
    return personaSpriteLook(persona, lastUser ? messageText(lastUser) : "", "", lastUser?.note);
  }, [showMe, persona, messages]);

  const figures = useMemo<Figure[]>(() => {
    // The player's own sprite stands in the scene when they have one and
    // haven't asked VN to hide "me": a tête-à-tête is a two-hander, drawn by
    // the same sprite system the rest of the app uses.
    const me: Figure[] = meLook?.image && persona ? [{ key: `me:${persona.id}`, name: persona.name, ...meLook, role: "me" }] : [];
    if (!story || !character || isNarrator(character.id)) return me;
    const first = withForm(character, story.forms[character.id] ?? "");
    if (!hasSprites(first)) return me;
    // The staging layer's verdict, stamped on the reply it judged: the mood
    // field carries the expression sprite and the story's forms the state.
    // The player's mood channel is off in this mode, so nothing outranks it;
    // an unstamped reply stands neutral, which is the fallback by design.
    const look = spriteLookByMood(first, (lastReply ? messageMood(lastReply) : "") ?? "", "");
    const main: Figure[] = look.image ? [{ key: `main:${character.id}`, name: charName, ...look, role: "main" }] : [];
    return [...me, ...main];
  }, [story, character, lastReply, charName, persona, meLook]);

  // Dynamic Shots cut in over the stage exactly as in VN mode: a card-defined
  // shot fires on the reply that triggers it and stays only while that reply
  // is the latest — the player's next prompt, a reroll or Continue sends it
  // away (currentShot enforces that; this stage has no dismiss control).
  const shots = useMemo(
    () => storyShots({ character, persona, cards: cards.filter((c) => storyCardIds.includes(c.id)), characters, personas, targets: forms.targets }),
    // forms.targets is rebuilt every render but only from what's listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [character, persona, cards, storyCardIds, characters, personas],
  );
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

  // Escape closes the log (or the edit box open in it).
  useEffect(() => {
    if (!logOpen) return;
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (editing) setEditing(null);
      else setLogOpen(false);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [logOpen, editing]);

  // A takeover mid-typewriter lands whatever had been typed as an editable
  // draft: you interrupted a sentence, you get to finish or delete it.
  useEffect(() => {
    if (!theater && theaterUserDraft) {
      setDraft((d) => (d.trim() ? d : theaterUserDraft));
      useStore.getState().clearTheaterUserDraft();
    }
  }, [theater, theaterUserDraft]);

  const lastIndex = messages.length - 1;
  const replyIsLast = !!lastReply && messages[lastIndex]?.id === lastReply.id;

  const saveEdit = () => {
    // Theater drives the stage: an edit box opened before the toggle must not
    // save underneath a running loop. The disabled buttons are the UI half of
    // this; the guard is the other.
    if (!editing || busy) return;
    void editMessage(editing.id, editing.text);
    setEditing(null);
  };

  const editBox = (
    <div className="edit-box">
      <textarea
        autoFocus
        value={editing?.text ?? ""}
        onChange={(e) => editing && setEditing({ id: editing.id, text: e.target.value })}
        rows={Math.min(12, Math.max(3, (editing?.text ?? "").split("\n").length + 1))}
        aria-label="Edit message"
      />
      <div className="row">
        <button className="primary" disabled={busy} onClick={saveEdit}>
          Save
        </button>
        <button onClick={() => setEditing(null)}>Cancel</button>
      </div>
    </div>
  );

  const submit = () => {
    const t = draft.trim();
    if (!t || theater || streamingId || !story) return;
    setDraft("");
    void send(t);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="vn relationship">
      <div className="vn-bar" role="toolbar" aria-label="Story actions">
        <button
          className={logOpen ? "on" : ""}
          onClick={() => {
            setEditing(null);
            setLogOpen((v) => !v);
          }}
          aria-pressed={logOpen}
          title="The whole history of this branch"
        >
          Log
        </button>
        {lastReply && !writing && !editing && (
          <>
            {(lastReply.swipes.length > 1 || replyIsLast) && (
              <span className="swipes">
                <button className="ghost" disabled={busy || lastReply.activeSwipe === 0} onClick={() => void swipe(lastReply.id, -1)} aria-label="Previous version">
                  ‹
                </button>
                <span className="muted small">
                  {lastReply.activeSwipe + 1} / {lastReply.swipes.length} versions
                </span>
                <button
                  className="ghost"
                  disabled={busy || (lastReply.activeSwipe === lastReply.swipes.length - 1 && !(replyIsLast && lastIndex > 0))}
                  onClick={() => void swipe(lastReply.id, 1)}
                  aria-label={lastReply.activeSwipe === lastReply.swipes.length - 1 ? "Write another version" : "Next version"}
                >
                  ›
                </button>
              </span>
            )}
            {replyIsLast && lastIndex > 0 && (
              <>
                <button className="ghost" disabled={busy} onClick={() => void regenerate()}>
                  Reroll
                </button>
                <button className="ghost" disabled={busy} onClick={() => void continueReply()}>
                  Continue
                </button>
              </>
            )}
            <button className="ghost" disabled={busy} onClick={() => setEditing({ id: lastReply.id, text: messageText(lastReply) })}>
              Edit
            </button>
            <DeleteButton disabled={busy} onDelete={() => void deleteMessage(lastReply.id)} />
          </>
        )}
        <span className="vn-bar-end">
          <button
            className={`ghost ${theater ? "on" : ""}`}
            aria-pressed={theater}
            disabled={!theater && (!!streamingId || impersonating)}
            onClick={() => toggleTheater()}
            title={theater ? "Pause: take the keyboard back" : "Auto-play: the model writes the story's turn and yours, one call at a time, until you pause"}
          >
            Theater
          </button>
          {thoughtsOn && (
            <button
              className={`ghost ${thoughtsSpoiler ? "on" : ""}`}
              aria-pressed={thoughtsSpoiler}
              onClick={() => void setThoughts({ spoiler: !thoughtsSpoiler })}
              title="Spoiler mode: blur the thoughts until you tap them"
            >
              Blur
            </button>
          )}
          <span className="segmented tete-heat" role="radiogroup" aria-label="Heat">
            {RELATIONSHIP_HEATS.map((h) => (
              <button
                key={h}
                role="radio"
                aria-checked={relationshipHeat === h}
                className={relationshipHeat === h ? "on" : ""}
                onClick={() => void setLayout({ relationshipHeat: h })}
                title={HEAT_TITLES[h]}
              >
                {HEAT_LABELS[h]}
              </button>
            ))}
          </span>
          <button
            className={`ghost ${auto ? "on" : ""}`}
            onClick={() => void setLayout({ vnAuto: !auto })}
            aria-pressed={auto}
            title={auto ? "Auto is on: the reply moves on to its next line by itself. Click to turn it off." : "Move on to the reply's next line by itself after a pause"}
          >
            Auto
          </button>
          <BoxShade opacity={boxOpacity} />
          <button className="ghost" onClick={() => setBoxHidden((v) => !v)} aria-pressed={boxHidden} title={boxHidden ? "Show the text boxes" : "Hide the text boxes to see the scene"}>
            {boxHidden ? "Show text" : "Hide text"}
          </button>
        </span>
      </div>

      <div className={`vn-stage ${picture?.image ? "" : "no-picture"}`}>
        <SceneBackdrop image={picture?.image ?? ""} strength={1} />
        <VnFigures key={story?.id ?? "none"} figures={figures} light={light} fadeMs={VN_FADE_MS[vnFade]} onBusy={onBusy} />
        <RelightingNote on={figures.some((f) => relighting[f.key])} />
        <VnShot key={`shot:${story?.id ?? "none"}`} shot={firedShot} shape={shotShape} fadeMs={VN_FADE_MS[vnFade]} />

        {!boxHidden && !logOpen && (
          <div className="tete-boxes" style={{ "--vn-box": `${Math.round(boxOpacity * 100)}%` } as CSSProperties} onClick={onStageClick}>
            {editing ? (
              <div className="tete-box tete-edit" onClick={(e) => e.stopPropagation()}>
                {editBox}
              </div>
            ) : (
              <>
                <div className="tete-top">
                  {(boxes.lover || showThought) && (
                    <section className={`tete-box tete-lover ${current?.voice === "lover" ? "current" : ""}`} aria-label={`${charName}'s lines`}>
                      <span className="tete-plate">{charName}</span>
                      {boxes.lover && (
                        <p className="tete-line">
                          <RichText text={boxes.lover.text} />
                          {writing && current === boxes.lover && <span className="caret" />}
                        </p>
                      )}
                      {showThought && thought && (veiled ? (
                        <button className="thoughts-veil lover-thought-box" onClick={(e) => { e.stopPropagation(); setRevealed(true); }} aria-label="Show thoughts">
                          <span className="blurred" aria-hidden>
                            {thought.text}
                          </span>
                          <span className="veil-hint">Tap to reveal</span>
                        </button>
                      ) : (
                        <div
                          className="lover-thought-box"
                          onClick={thoughtsSpoiler ? (e) => { e.stopPropagation(); setRevealed(false); } : undefined}
                          title={thoughtsSpoiler ? "Tap to hide again" : undefined}
                        >
                          {thought.mood && <span className="lover-thought-mood">{thought.mood}</span>}
                          <p className="lover-thought-text">
                            {thought.text}
                            {thought.cut && "…"}
                          </p>
                        </div>
                      ))}
                    </section>
                  )}
                  {messages.length === 0 && (
                    <section className="tete-box tete-lover tete-empty">
                      <p>{theater ? "Theater will write the opening." : "Write the opening line below to begin."}</p>
                    </section>
                  )}
                  {writing && segments.length === 0 && (
                    <section className="tete-box tete-lover">
                      <span className="tete-plate">{charName}</span>
                      <p className="typing">…</p>
                    </section>
                  )}
                </div>
                <div className="tete-middle">
                  {boxes.narrator && (
                    <section className={`tete-box tete-narrator ${current === boxes.narrator ? "current" : ""}`} aria-label={boxes.narrator.voice === "other" ? `${boxes.narrator.speaker ?? "Someone"}'s line` : "Narration"}>
                      {boxes.narrator.voice === "other" && <span className="tete-plate">{boxes.narrator.speaker ?? "Someone"}</span>}
                      <p className={boxes.narrator.voice === "other" ? "tete-line" : "tete-prose"}>
                        <RichText text={boxes.narrator.text} />
                        {writing && current === boxes.narrator && <span className="caret" />}
                      </p>
                    </section>
                  )}
                  {segments.length > 1 && (
                    <div className="tete-stepper" onClick={(e) => e.stopPropagation()}>
                      <button className="ghost" disabled={shownStep === 0} onClick={() => setStep(shownStep - 1)} aria-label="Previous line">
                        ‹
                      </button>
                      <span>
                        {shownStep + 1} / {segments.length}
                      </span>
                      <button className="ghost" disabled={shownStep >= segments.length - 1} onClick={() => setStep(shownStep + 1)} aria-label="Next line">
                        ›
                      </button>
                      {shownStep < segments.length - 1 && <span className="vn-more" aria-hidden>▼</span>}
                    </div>
                  )}
                </div>
                <div className={`tete-box tete-user ${current?.voice === "user" ? "current" : ""}`} onClick={(e) => e.stopPropagation()}>
                  <span className="tete-plate">{userName}</span>
                  {boxes.user ? (
                    <p className="tete-said">
                      <RichText text={boxes.user.text} loose />
                    </p>
                  ) : (
                    lead && !theater && (
                      <p className="tete-said">
                        <RichText text={lead} loose />
                      </p>
                    )
                  )}
                  <div className="tete-compose">
                    <textarea
                      value={theater ? theaterUserDraft : draft}
                      onChange={(e) => !theater && setDraft(e.target.value)}
                      onKeyDown={theater ? undefined : onKey}
                      readOnly={theater}
                      className="tete-input"
                      placeholder={theater ? "Theater is writing — press Theater to take over" : "What do you say or do? (Enter to send, Shift+Enter for a new line)"}
                      rows={2}
                      aria-label="Your message"
                    />
                    {streamingId || impersonating ? (
                      <button className="icon-btn composer-icon composer-send" onClick={stop} title="Stop" aria-label="Stop">
                        <StopIcon />
                      </button>
                    ) : (
                      <button className="icon-btn composer-icon composer-send" onClick={submit} disabled={!draft.trim() || theater} title="Send (Enter)" aria-label="Send">
                        <SendIcon />
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
        {boxHidden && !logOpen && <button className="vn-reveal" onClick={() => setBoxHidden(false)} aria-label="Show the text boxes" />}
        {theaterNudge && theater && (
          <div className="theater-nudge" role="status">
            <span>Theater's been running a while — pause?</span>
            <button className="ghost" onClick={() => toggleTheater()}>Pause</button>
            <button className="ghost" onClick={() => dismissTheaterNudge()}>Dismiss</button>
          </div>
        )}
      {logOpen && (
        <div className="relationship-log" role="dialog" aria-label="Story log">
          <div className="relationship-log-head">
            <strong>Story log</strong>
            <button className="ghost" onClick={() => setLogOpen(false)} title="Close (Esc)">
              Close
            </button>
          </div>
          {messages.map((m) => (
            <div className="relationship-log-entry" key={m.id}>
              <span className="relationship-log-who">
                {m.role === "user" ? persona?.name ?? "You" : character && isNarrator(character.id) ? "Narrator" : charName}
              </span>
              {editing?.id === m.id ? (
                editBox
              ) : (
                <>
                  <p>{fillMacros(messageText(m), { char: charName, user: persona?.name ?? "you" })}</p>
                  {m.id !== streamingId && (
                    <div className="msg-tools">
                      <button className="ghost" disabled={busy} onClick={() => setEditing({ id: m.id, text: messageText(m) })}>
                        Edit
                      </button>
                      <DeleteButton disabled={busy} onDelete={() => void deleteMessage(m.id)} />
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}
      </div>
    </div>
  );
}
