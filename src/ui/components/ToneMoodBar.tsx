import { useEffect, useState } from "react";
import { TONE_PRESETS, isListedMood, isTonePreset, lastTalkedTo, moodTargets, moodsFor, type MoodTarget } from "../../core/mood";
import { storyCharacter } from "../../core/narrator";
import { messageText } from "../../db/repo";
import { useStore } from "../store";

const AUTO = "";
const WRITE_IN = "\u0000write-in";

/**
 * The tone and mood switchers under the chat header. Each adds one line to
 * the system prompt, or nothing on Auto; Inspect prompt shows both.
 */
export function ToneMoodBar() {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const characters = useStore((s) => s.characters);
  const allCards = useStore((s) => s.cards);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const messages = useStore((s) => s.messages);
  const { setTone, setMood } = useStore.getState();
  const [pickedId, setPickedId] = useState<string | null>(null);

  // A new story starts again from whoever was talked to last.
  useEffect(() => setPickedId(null), [story?.id]);

  if (!story) return null;
  const cards = allCards.filter((c) => storyCardIds.includes(c.id));
  const targets = moodTargets(storyCharacter(story.characterId, characters), cards);
  const target =
    targets.find((t) => t.id === pickedId) ??
    lastTalkedTo(
      targets,
      cards,
      messages.map((m) => ({ content: messageText(m) })),
    );
  const mood = target ? (story.moods[target.id] ?? "") : "";

  return (
    <div className="tone-mood" role="group" aria-label="Tone and mood">
      <label className="tm-field">
        <span className="tm-label">Tone</span>
        <WriteInSelect
          key={`tone:${story.id}`}
          value={story.tone}
          options={TONE_PRESETS.map((p) => p.label)}
          isListed={isTonePreset}
          ariaLabel="Tone"
          placeholder="e.g. slightly intimate but tense"
          title="Adds “The current scene is …” to the prompt. Auto leaves the tone to the model."
          onChange={(v) => void setTone(v)}
        />
      </label>
      <span className="tm-field">
        <span className="tm-label">Mood</span>
        {targets.length ? (
          <>
            <select
              aria-label="Character"
              value={target?.id ?? ""}
              onChange={(e) => setPickedId(e.target.value)}
              title="Whose mood to set"
            >
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.kind === "npc" ? " (NPC)" : ""}
                </option>
              ))}
            </select>
            {target && (
              <WriteInSelect
                key={`mood:${story.id}:${target.id}`}
                value={mood}
                options={moodsFor(target)}
                isListed={(m) => isListedMood(target, m)}
                ariaLabel={`${target.name}'s mood`}
                placeholder="e.g. quietly furious"
                title={`Adds “${target.name} is currently …” after their description. Auto leaves it to the model.`}
                onChange={(v) => void setMood(target.id, v)}
              />
            )}
          </>
        ) : (
          <select disabled aria-label="Character" title="Attach an NPC card to set someone's mood.">
            <option>No characters yet</option>
          </select>
        )}
      </span>
      {target && <MoodReadout target={target} mood={mood} />}
    </div>
  );
}

/** "Mood: Happy". On Auto there is no detected mood yet, so it says so plainly. */
function MoodReadout({ target, mood }: { target: MoodTarget; mood: string }) {
  return (
    <span
      className={`mood-readout ${mood ? "" : "muted"}`}
      aria-live="polite"
      title={mood ? `Set by you for ${target.name}.` : `${target.name}'s mood is up to the model.`}
    >
      Mood: {mood || "Auto"}
    </span>
  );
}

/** A menu of Auto, the listed options and "Write in…", which opens a text field. */
function WriteInSelect(props: {
  value: string;
  options: string[];
  isListed: (v: string) => boolean;
  ariaLabel: string;
  placeholder: string;
  title: string;
  onChange: (v: string) => void;
}) {
  const { value, options, isListed, onChange } = props;
  const listed = options.find((o) => o.toLowerCase() === value.trim().toLowerCase());
  const [writing, setWriting] = useState(Boolean(value.trim()) && !isListed(value));
  const [text, setText] = useState(listed ? "" : value);
  const selected = writing ? WRITE_IN : (listed ?? AUTO);

  const commit = () => {
    const t = text.trim();
    // Leaving the field empty goes back to what was set; Auto is on the menu.
    if (!t) setWriting(false);
    else if (t !== value) onChange(t);
  };

  return (
    <>
      <select
        aria-label={props.ariaLabel}
        title={props.title}
        value={selected}
        className={selected === AUTO ? "auto" : "on"}
        onChange={(e) => {
          const v = e.target.value;
          if (v === WRITE_IN) {
            setWriting(true);
            if (text.trim()) onChange(text.trim());
            return;
          }
          setWriting(false);
          onChange(v);
        }}
      >
        <option value={AUTO}>Auto</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        <option value={WRITE_IN}>Write in…</option>
      </select>
      {writing && (
        <input
          className="tm-write-in"
          autoFocus={!text}
          value={text}
          placeholder={props.placeholder}
          aria-label={`${props.ariaLabel}, written in`}
          maxLength={120}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
        />
      )}
    </>
  );
}
