import { useEffect, useRef, useState } from "react";
import { portraitFor } from "../../core/expressions";
import { fillMacros } from "../../core/macros";
import { isNarrator, storyCharacter } from "../../core/narrator";
import { moodTargets } from "../../core/mood";
import { effectiveFocus, isAside, isPlayersThought, namesMatch, splitReply, thoughtsCandidates } from "../../core/thoughts";
import { rawMessageText } from "../../db/repo";
import { useStore, type ThoughtsPlace } from "../store";
import { useStoryForms } from "../forms";
import { withForm } from "../../core/forms";
import { Avatar } from "./Avatar";

const COLLAPSED = "laisee.thoughtsCollapsed";

/**
 * Character's Thoughts: a slim strip, just above the prompt box or under the
 * story header (Settings > Appearance), with the inner thoughts
 * that came with the latest reply. In a Narrator story it shows whoever spoke
 * last, or the Narrator's aside when nobody else is in the scene. Change
 * character switches it to someone else in the scene for this story: the
 * model is asked for that character's thoughts from then on. Spoiler mode
 * blurs it until the player taps it.
 */
/** atBottom: nothing sits under the docked strip (the RPG view has no prompt box), so it keeps a margin of its own. */
export function ThoughtsStrip({ place, atBottom }: { place: ThoughtsPlace; atBottom?: boolean }) {
  const on = useStore((s) => s.thoughtsOn);
  const spoiler = useStore((s) => s.thoughtsSpoiler);
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const busy = useStore((s) => s.busy);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const forms = useStoryForms();
  const characters = useStore((s) => s.characters);
  const persona = useStore((s) => s.personas.find((p) => p.id === story?.personaId));
  const allCards = useStore((s) => s.cards);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const { setThoughts, setThoughtsFocus } = useStore.getState();
  const [collapsed, setCollapsed] = useState(() => readCollapsed());
  const [revealed, setRevealed] = useState(false);

  const last = [...messages].reverse().find((m) => m.role === "assistant");
  const parsed = last ? splitReply(rawMessageText(last)).thought : null;
  // The player's own thoughts aren't the model's to write; they're asked for again after the reply.
  const thought = parsed && persona && isPlayersThought(parsed, persona.name) ? null : parsed;
  const key = `${last?.id}:${last?.activeSwipe}:${thought?.text ?? ""}`;
  // Each new thought starts hidden again in spoiler mode.
  useEffect(() => setRevealed(false), [key]);

  if (!on || !story) return null;
  const character = storyCharacter(story.characterId, characters);
  const narrator = isNarrator(character?.id);
  const names = { char: character?.name ?? "Character", user: persona?.name ?? "you" };
  const writing = Boolean(last && last.id === streamingId) || Boolean(busy?.endsWith("thoughts…"));
  const focus = effectiveFocus(story.thoughtsFocus, character?.name ?? "", narrator);
  // Picked someone else, and the latest reply's thoughts are still another's: theirs come with the next reply.
  const pending = Boolean(focus) && !writing && !namesMatch(thought?.who || (narrator ? "" : names.char), focus);
  const aside = thought && !pending ? isAside(thought) : false;
  const who = pending ? focus : thought?.who && !aside ? thought.who : narrator ? "" : names.char;
  const label = aside ? "Narrator's aside" : who ? `${who}'s thoughts` : "Thoughts";
  const ownCharacter = !pending && !narrator && character && (!thought?.who || thought.who.toLowerCase() === character.name.toLowerCase());
  const candidates = thoughtsCandidates({
    character: narrator ? "" : (character?.name ?? ""),
    npcs: moodTargets(character, allCards.filter((c) => storyCardIds.includes(c.id)))
      .filter((t) => t.kind === "npc")
      .map((t) => t.name),
    messages: messages.map((m) => ({ role: m.role, raw: rawMessageText(m) })),
    playerName: persona?.name ?? "",
  });
  const hidden = spoiler && !revealed && Boolean(thought) && !writing && !pending;

  const toggleCollapsed = () => {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(COLLAPSED, collapsed ? "0" : "1");
    } catch {
      // Not remembered; that's fine.
    }
  };

  return (
    <section className={`thoughts ${place === "composer" ? "docked" : ""} ${atBottom ? "at-bottom" : ""} ${collapsed ? "collapsed" : ""}`} aria-label="Character's thoughts">
      <div className="thoughts-head">
        <button className="ghost thoughts-toggle" onClick={toggleCollapsed} aria-expanded={!collapsed}>
          <span className="chev" aria-hidden>
            {collapsed ? "▸" : "▾"}
          </span>
          {ownCharacter && character ? <Avatar src={portraitFor(withForm(character, forms.now[character.id]), last ? rawMessageText(last) : "", story.moods[character.id] ?? "")} name={character.name} size={18} /> : <span className="thoughts-icon" aria-hidden>{aside ? "✦" : "💭"}</span>}
          <span className="tm-label">{label}</span>
        </button>
        {thought?.mood && !pending && !collapsed && !hidden && (
          <span className="thoughts-mood">{aside ? "Mood" : `${who || "Their"}'s mood`}: {thought.mood}</span>
        )}
        <span className="thoughts-tools">
          <ChangeCharacter
            focus={focus}
            autoLabel={narrator ? "Whoever acted last" : names.char}
            candidates={candidates}
            playerName={persona?.name ?? ""}
            up={place === "composer"}
            onPick={(name) => void setThoughtsFocus(name)}
          />
          <button
            className={`small-btn ${spoiler ? "on" : ""}`}
            aria-pressed={spoiler}
            onClick={() => void setThoughts({ spoiler: !spoiler })}
            title="Spoiler mode: blur the thoughts until you tap them"
          >
            Blur
          </button>
        </span>
      </div>
      {!collapsed && (
        <div className="thoughts-body">
          {writing ? (
            <p className="muted small">…</p>
          ) : pending ? (
            <p className="muted small">{focus}'s thoughts show up here after the next reply.</p>
          ) : thought ? (
            hidden ? (
              <button className="thoughts-veil" onClick={() => setRevealed(true)} aria-label={`Show ${label.toLowerCase()}`}>
                <span className="blurred" aria-hidden>
                  {fillMacros(thought.text, names)}
                </span>
                <span className="veil-hint">Tap to reveal</span>
              </button>
            ) : (
              <p className="thoughts-text" onClick={spoiler ? () => setRevealed(false) : undefined} title={spoiler ? "Tap to hide again" : undefined}>
                {fillMacros(thought.text, names)}
                {thought.cut && "…"}
              </p>
            )
          ) : (
            <p className="muted small">Thoughts show up here after the next reply.</p>
          )}
        </div>
      )}
    </section>
  );
}

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED) === "1";
  } catch {
    return false;
  }
}

/**
 * "Change character": switches whose thoughts the box follows in this story.
 * Lists the story's character, its NPCs and anyone the model has written
 * thoughts for, plus a field for someone not listed yet. Never the player.
 */
function ChangeCharacter({
  focus,
  autoLabel,
  candidates,
  playerName,
  up,
  onPick,
}: {
  focus: string;
  autoLabel: string;
  candidates: string[];
  playerName: string;
  up: boolean;
  onPick: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [other, setOther] = useState("");
  const ref = useRef<HTMLDivElement>(null);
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
  useEffect(() => {
    if (!open) {
      setTyping(false);
      setOther("");
    }
  }, [open]);
  const pick = (name: string) => {
    setOpen(false);
    onPick(name);
  };
  // The story's own character is the Auto choice, so it isn't listed twice.
  const others = candidates.filter((c) => !namesMatch(c, autoLabel));
  const typed = other.trim();
  const isPlayer = Boolean(typed && playerName && namesMatch(typed, playerName));
  return (
    <div className="menu" ref={ref}>
      <button
        className={`small-btn ${open ? "on" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={open ? undefined : "Switch whose thoughts this box follows"}
      >
        Change character
      </button>
      {open && (
        <div className={`menu-items thoughts-pick ${up ? "up" : ""}`} role="menu" aria-label="Whose thoughts">
          <button role="menuitemradio" aria-checked={!focus} onClick={() => pick("")}>
            <span className="tick" aria-hidden>{!focus ? "✓" : ""}</span>
            {autoLabel}
            <span className="muted">Default</span>
          </button>
          {others.map((name) => {
            const on = namesMatch(name, focus);
            return (
              <button key={name} role="menuitemradio" aria-checked={on} onClick={() => pick(name)}>
                <span className="tick" aria-hidden>{on ? "✓" : ""}</span>
                {name}
              </button>
            );
          })}
          {focus && !others.some((n) => namesMatch(n, focus)) && (
            <button role="menuitemradio" aria-checked onClick={() => pick(focus)}>
              <span className="tick" aria-hidden>✓</span>
              {focus}
            </button>
          )}
          <div className="menu-sep" role="separator" />
          {typing ? (
            <form
              className="thoughts-other"
              onSubmit={(e) => {
                e.preventDefault();
                if (typed && !isPlayer) pick(typed);
              }}
            >
              <input autoFocus value={other} onChange={(e) => setOther(e.target.value)} placeholder="Their name, as the story uses it" aria-label="Someone else's name" />
              <button type="submit" className="small-btn" disabled={!typed || isPlayer}>
                Switch
              </button>
              {isPlayer && <span className="muted small">Your own thoughts are yours to write.</span>}
            </form>
          ) : (
            <button role="menuitem" onClick={() => setTyping(true)}>
              <span className="tick" aria-hidden />
              Someone else…
              <span className="muted">Anyone in the scene who isn't listed yet</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
