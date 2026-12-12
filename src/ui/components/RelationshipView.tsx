import { useMemo, useState, type KeyboardEvent } from "react";
import { fillMacros } from "../../core/macros";
import { isNarrator, storyCharacter } from "../../core/narrator";
import { RELATIONSHIP_HEATS, type RelationshipHeat } from "../../core/relationship";
import { splitReply, visibleText, type Thought } from "../../core/thoughts";
import { splitVoices, type VoiceSegment } from "../../core/voices";
import { messageText } from "../../db/repo";
import { lastOfRole } from "../forms";
import { useStore } from "../store";
import { SendIcon, StopIcon } from "./Icons";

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
 * sits with the lover's lines. The Log button opens the branch's full history.
 */
export function RelationshipView() {
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const characters = useStore((s) => s.characters);
  const persona = useStore((s) => s.personas.find((p) => p.id === story?.personaId));
  const thoughtsOn = useStore((s) => s.thoughtsOn);
  const thoughtsSpoiler = useStore((s) => s.thoughtsSpoiler);
  const relationshipHeat = useStore((s) => s.relationshipHeat);
  const { send, stop, setLayout } = useStore.getState();

  const [draft, setDraft] = useState("");
  const [logOpen, setLogOpen] = useState(false);

  const character = story ? storyCharacter(story.characterId, characters) : null;
  const charName = character?.name ?? "Character";
  const lastReply = useMemo(() => lastOfRole(messages, "assistant"), [messages]);

  // The newest reply, split into the two voices it is written in. While it
  // streams, the message's identity changes with every repaint and this
  // recomputes with it — the boxes fill as the words arrive.
  const stage = useMemo(() => {
    const empty = { lover: [] as VoiceSegment[], narrator: [] as VoiceSegment[], thought: null as Thought | null };
    if (!lastReply) return empty;
    const raw = fillMacros(messageText(lastReply), { char: charName, user: persona?.name ?? "you" });
    const parsed = splitReply(raw);
    const segs = splitVoices(parsed.text);
    return {
      lover: segs.filter((s) => s.voice === "lover"),
      narrator: segs.filter((s) => s.voice === "narrator"),
      thought: parsed.thought,
    };
  }, [lastReply, charName, persona?.name]);

  const submit = () => {
    const t = draft.trim();
    if (!t || streamingId || !story) return;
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
        <button className="ghost" onClick={() => setLogOpen((v) => !v)} aria-pressed={logOpen} title="The whole history of this branch">
          Log
        </button>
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
      <div className="relationship-stage">
        {messages.length === 0 ? (
          <div className="relationship-empty">
            <p>Write the opening line below to begin.</p>
          </div>
        ) : (
          <>
            <section className="relationship-lover" aria-label={`${charName}'s lines`}>
              {stage.lover.map((seg, i) => (
                <p className="lover-line" key={i}>
                  {seg.text}
                </p>
              ))}
              {thoughtsOn && stage.thought && (thoughtsSpoiler ? (
                <details className="lover-thought">
                  <summary>Thoughts{stage.thought.mood ? ` — ${stage.thought.mood}` : ""}</summary>
                  <p>{stage.thought.text}</p>
                </details>
              ) : (
                <p className="lover-thought">{stage.thought.text}</p>
              ))}
            </section>
            {stage.narrator.length > 0 && (
              <section className="relationship-narrator" aria-label="Narration">
                {stage.narrator.map((seg, i) => (
                  <p key={i}>{seg.text}</p>
                ))}
              </section>
            )}
          </>
        )}
      </div>
      <footer className="composer">
        <div className="composer-box">
          <div className="composer-message-wrap">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              className="composer-message"
              placeholder="What do you say or do? (Enter to send, Shift+Enter for a new line)"
              rows={3}
              aria-label="Your message"
            />
            <div className="composer-corner">
              {streamingId ? (
                <button className="icon-btn composer-icon composer-send" onClick={stop} title="Stop" aria-label="Stop">
                  <StopIcon />
                </button>
              ) : (
                <button
                  className="icon-btn composer-icon composer-send"
                  onClick={submit}
                  disabled={!draft.trim()}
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
            <button className="ghost" onClick={() => setLogOpen(false)}>
              Close
            </button>
          </div>
          {messages.map((m) => (
            <div className="relationship-log-entry" key={m.id}>
              <span className="relationship-log-who">
                {m.role === "user" ? persona?.name ?? "You" : character && isNarrator(character.id) ? "Narrator" : charName}
              </span>
              <p>{visibleText(messageText(m))}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}