import { useEffect, useState } from "react";
import { TONE_PRESETS, isListedMood, isTonePreset, lastTalkedTo, moodTargets, moodsFor, type MoodTarget } from "../../core/mood";
import { storyCharacter } from "../../core/narrator";
import { latestThought, type Thought } from "../../core/thoughts";
import { messageText, rawMessageText } from "../../db/repo";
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
  const thoughtsOn = useStore((s) => s.thoughtsOn);
  const { setTone, setMood } = useStore.getState();
  const [pickedId, setPickedId] = useState<string | null>(null);

  // A new story starts again from whoever was talked to last.
  useEffect(() => setPickedId(null), [story?.id]);

  if (!story) return null;
  const cards = allCards.filter((c) => storyCardIds.includes(c.id));
  const targets = moodTargets(storyCharacter(story.characterId, characters), cards);
  const thought = thoughtsOn ? latestThought(messages.map((m) => ({ role: m.role, raw: rawMessageText(m) }))) : null;
  // In a Narrator story the latest thoughts name who spoke last, which beats guessing from names in the text.
  const thinker = thought?.who ? targets.find((t) => sameName(t.name, thought.who)) : undefined;
  const target =
    targets.find((t) => t.id === pickedId) ??
    thinker ??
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
      {target && <MoodReadout target={target} mood={mood} detected={detectedMood(target, thought)} />}
    </div>
  );
}

/**
 * "Mira's mood: Happy". On Auto it shows the mood the model gave with its latest
 * thoughts, when it gave one for this character, and plain "Auto" otherwise.
 */
function MoodReadout({ target, mood, detected }: { target: MoodTarget; mood: string; detected: string }) {
  const title = mood
    ? `Set by you for ${target.name}.`
    : detected
      ? `Picked by the model with ${target.name}'s latest thoughts. Choose a mood to set it yourself.`
      : `${target.name}'s mood is up to the model.`;
  return (
    <span className={`mood-readout ${mood ? "" : detected ? "detected" : "muted"}`} aria-live="polite" title={title}>
      {target.name}'s mood: {mood || detected || "Auto"}
    </span>
  );
}

/** The mood the model gave this character with its latest thoughts, if any. */
function detectedMood(target: MoodTarget, thought: Thought | null): string {
  if (!thought?.mood) return "";
  if (thought.who) return sameName(target.name, thought.who) ? thought.mood : "";
  return target.kind === "character" ? thought.mood : "";
}

/** "Mira" matches "Mira" and "Captain Mira Vell" matches "Mira". */
function sameName(name: string, who: string): boolean {
  const a = name.trim().toLowerCase();
  const b = who.trim().toLowerCase();
  if (!a || !b) return false;
  return a === b || a.split(/\s+/).includes(b) || b.split(/\s+/).includes(a);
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
