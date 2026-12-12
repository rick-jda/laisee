import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { beatLight } from "../../core/beats";
import { currentShot, storyShots } from "../../core/dynamicShots";
import { withForm } from "../../core/forms";
import { locationLighting } from "../../core/lighting";
import { fillMacros } from "../../core/macros";
import { isNarrator, storyCharacter } from "../../core/narrator";
import { RELATIONSHIP_HEATS, type RelationshipHeat } from "../../core/relationship";
import { hasSprites, personaSpriteLook, spriteLookByMood } from "../../core/sprites";
import { isPlayersThought, splitReply } from "../../core/thoughts";
import { stageText, type StageText } from "../../core/voices";
import { messageMood, messageText, rawMessageText } from "../../db/repo";
import { formAt, lastOfRole, usePlayerForms, useStoryForms } from "../forms";
import { useCurrentLocation, useLocationPicture } from "../locationPicture";
import { VN_FADE_MS, useStore } from "../store";
import { DeleteButton } from "./DeleteButton";
import { SendIcon, StopIcon } from "./Icons";
import { RelightingNote } from "./LightingControls";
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
  const stage = useMemo((): StageText => (lastReply ? stageText(filled) : { lover: [], narrator: [], thought: null }), [lastReply, filled]);

  // The player's own thoughts aren't the model's to write, as in the Thoughts strip.
  const thought = stage.thought && persona && isPlayersThought(stage.thought, persona.name) ? null : stage.thought;
  const writing = !!lastReply && lastReply.id === streamingId;
  // Each new thought starts hidden again in spoiler mode.
  const thoughtKey = `${lastReply?.id}:${lastReply?.activeSwipe}:${thought?.text ?? ""}`;
  useEffect(() => setRevealed(false), [thoughtKey]);
  const veiled = thoughtsSpoiler && !revealed && !writing;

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
    <div className="relationship">
      <div className="relationship-bar">
        <button className="ghost" onClick={() => {
            setEditing(null);
            setLogOpen((v) => !v);
          }} aria-pressed={logOpen} title="The whole history of this branch">
          Log
        </button>
        <button
          className={`small-btn ${theater ? "on" : ""}`}
          aria-pressed={theater}
          disabled={!theater && (!!streamingId || impersonating)}
          onClick={() => toggleTheater()}
          title={theater ? "Pause: take the keyboard back" : "Auto-play: the model writes the story's turn and yours, one call at a time, until you pause"}
        >
          Theater
        </button>
        {thoughtsOn && (
          <button
            className={`small-btn ${thoughtsSpoiler ? "on" : ""}`}
            aria-pressed={thoughtsSpoiler}
            onClick={() => void setThoughts({ spoiler: !thoughtsSpoiler })}
            title="Spoiler mode: blur the thoughts until you tap them"
          >
            Blur
          </button>
        )}
        <div className="segmented" role="radiogroup" aria-label="Heat">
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
        </div>
      </div>
      {(picture?.image || figures.length > 0) && (
      <div className={`relationship-visual ${picture?.image ? "" : "no-picture"}`} aria-hidden>
        <SceneBackdrop image={picture?.image ?? ""} strength={1} />
        <VnFigures key={story?.id ?? "none"} figures={figures} light={light} fadeMs={VN_FADE_MS[vnFade]} onBusy={onBusy} />
        <VnShot key={`shot:${story?.id ?? "none"}`} shot={firedShot} shape={shotShape} fadeMs={VN_FADE_MS[vnFade]} />
        <RelightingNote on={figures.some((f) => relighting[f.key])} />
      </div>
      )}
      <div className="relationship-stage">
        {messages.length === 0 ? (
          <div className="relationship-empty">
            <p>{theater ? "Theater will write the opening." : "Write the opening line below to begin."}</p>
          </div>
        ) : editing && !logOpen ? (
          editBox
        ) : (
          <>
            {(stage.lover.length > 0 || (thoughtsOn && thought)) && (
            <section className="relationship-lover" aria-label={`${charName}'s lines`}>
              <span className="box-name">{charName}</span>
              {stage.lover.map((seg, i) => (
                <p className="lover-line" key={i}>
                  {seg.text}
                </p>
              ))}
              {thoughtsOn && thought && (veiled ? (
                <button className="thoughts-veil lover-thought-box" onClick={() => setRevealed(true)} aria-label="Show thoughts">
                  <span className="blurred" aria-hidden>
                    {thought.text}
                  </span>
                  <span className="veil-hint">Tap to reveal</span>
                </button>
              ) : (
                <div
                  className="lover-thought-box"
                  onClick={thoughtsSpoiler ? () => setRevealed(false) : undefined}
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
            {stage.narrator.length > 0 && (
              <section className="relationship-narrator" aria-label="Narration">
                <span className="box-name">Narrator</span>
                {stage.narrator.map((seg, i) => (
                  <p key={i}>{seg.text}</p>
                ))}
              </section>
            )}
            {writing && !stage.lover.length && !stage.narrator.length && <p className="typing">…</p>}
            {lastReply && !writing && (
              <div className="msg-tools relationship-tools">
                {(lastReply.swipes.length > 1 || replyIsLast) && (
                  <span className="swipes">
                    <button className="ghost" disabled={busy || lastReply.activeSwipe === 0} onClick={() => void swipe(lastReply.id, -1)} aria-label="Previous version">
                      ‹
                    </button>
                    <span className="muted small">
                      {lastReply.activeSwipe + 1} / {lastReply.swipes.length}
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
              </div>
            )}
          </>
        )}
      </div>
      {theaterNudge && theater && (
        <div className="theater-nudge" role="status">
          <span>Theater's been running a while — pause?</span>
          <button className="ghost" onClick={() => toggleTheater()}>Pause</button>
          <button className="ghost" onClick={() => dismissTheaterNudge()}>Dismiss</button>
        </div>
      )}
      <footer className="composer">
        <div className="composer-box">
          <div className="composer-message-wrap">
            <textarea
              value={theater ? theaterUserDraft : draft}
              onChange={(e) => !theater && setDraft(e.target.value)}
              onKeyDown={theater ? undefined : onKey}
              disabled={theater}
              className="composer-message"
              placeholder={theater ? "Theater is writing — press Theater to take over" : "What do you say or do? (Enter to send, Shift+Enter for a new line)"}
              rows={3}
              aria-label="Your message"
            />
            <div className="composer-corner">
              {streamingId || impersonating ? (
                <button className="icon-btn composer-icon composer-send" onClick={stop} title="Stop" aria-label="Stop">
                  <StopIcon />
                </button>
              ) : (
                <button
                  className="icon-btn composer-icon composer-send"
                  onClick={submit}
                  disabled={!draft.trim() || theater}
                  title="Send (Enter)"
                  aria-label="Send"
                >
                  <SendIcon />
                </button>
              )}
            </div>
          </div>
        </div>
      </footer>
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
  );
}