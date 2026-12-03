import { useEffect, useState } from "react";
import { portraitFor } from "../../core/expressions";
import { fillMacros } from "../../core/macros";
import { isNarrator, storyCharacter } from "../../core/narrator";
import { isAside, isPlayersThought, splitReply } from "../../core/thoughts";
import { rawMessageText } from "../../db/repo";
import { useStore, type ThoughtsPlace } from "../store";
import { Avatar } from "./Avatar";

const COLLAPSED = "laisee.thoughtsCollapsed";

/**
 * Character's Thoughts: a slim strip, just above the prompt box or under the
 * story header (Settings > Appearance), with the inner thoughts
 * that came with the latest reply. In a Narrator story it shows whoever spoke
 * last, or the Narrator's aside when nobody else is in the scene. Spoiler mode
 * blurs it until the player taps it.
 */
export function ThoughtsStrip({ place }: { place: ThoughtsPlace }) {
  const on = useStore((s) => s.thoughtsOn);
  const spoiler = useStore((s) => s.thoughtsSpoiler);
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const busy = useStore((s) => s.busy);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const characters = useStore((s) => s.characters);
  const persona = useStore((s) => s.personas.find((p) => p.id === story?.personaId));
  const { setThoughts } = useStore.getState();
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
  const aside = thought ? isAside(thought) : false;
  const who = thought?.who && !aside ? thought.who : narrator ? "" : names.char;
  const label = aside ? "Narrator's aside" : who ? `${who}'s thoughts` : "Thoughts";
  const ownCharacter = !narrator && character && (!thought?.who || thought.who.toLowerCase() === character.name.toLowerCase());
  const hidden = spoiler && !revealed && Boolean(thought) && !writing;

  const toggleCollapsed = () => {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(COLLAPSED, collapsed ? "0" : "1");
    } catch {
      // Not remembered; that's fine.
    }
  };

  return (
    <section className={`thoughts ${place === "composer" ? "docked" : ""} ${collapsed ? "collapsed" : ""}`} aria-label="Character's thoughts">
      <div className="thoughts-head">
        <button className="ghost thoughts-toggle" onClick={toggleCollapsed} aria-expanded={!collapsed}>
          <span className="chev" aria-hidden>
            {collapsed ? "▸" : "▾"}
          </span>
          {ownCharacter && character ? <Avatar src={portraitFor(character, last ? rawMessageText(last) : "", story.moods[character.id] ?? "")} name={character.name} size={18} /> : <span className="thoughts-icon" aria-hidden>{aside ? "✦" : "💭"}</span>}
          <span className="tm-label">{label}</span>
        </button>
        {thought?.mood && !collapsed && !hidden && (
          <span className="thoughts-mood">{aside ? "Mood" : `${who || "Their"}'s mood`}: {thought.mood}</span>
        )}
        <span className="thoughts-tools">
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
