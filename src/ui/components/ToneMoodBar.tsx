import { useEffect, useState, type ReactNode } from "react";
import {
  TONE_PRESETS,
  isListedMood,
  isTonePreset,
  lastTalkedTo,
  moodTargets,
  moodsFor,
  type MoodTarget,
} from "../../core/mood";
import { storyCharacter } from "../../core/narrator";
import { latestThought, type Thought } from "../../core/thoughts";
import type { Expression } from "../../core/cards/types";
import { actionText, findExpression } from "../../core/expressions";
import { messageText, rawMessageText } from "../../db/repo";
import { useStore } from "../store";
import { usePlayerForms, useStoryForms } from "../forms";
import { DEFAULT_FORM, formById, formDisplayName, formLabel, formPronouns, namedForms, type FormMap, type FormTarget } from "../../core/forms";

const AUTO = "";
const WRITE_IN = "\u0000write-in";

/**
 * The tone and mood switchers under the chat header. Each adds one line to
 * the system prompt, or nothing on Auto; Inspect prompt shows both.
 */
export function ToneMoodBar() {
  const story = useStore((s) =>
    s.stories.find((x) => x.id === s.activeStoryId),
  );
  const characters = useStore((s) => s.characters);
  const allCards = useStore((s) => s.cards);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const messages = useStore((s) => s.messages);
  const thoughtsOn = useStore((s) => s.thoughtsOn);
  // Your character in the Form they're in now, so the mood readout finds that Form's faces.
  const persona = usePlayerForms().player ?? undefined;
  const { setTone, setMood } = useStore.getState();
  // In tête-à-tête mode the staging layer owns the visual state (core/staging):
  // mood and Form switching are the check's decision there, not the player's,
  // so the bar keeps its Tone field and nothing else.
  const relationship = useStore((s) => s.chatMode === "relationship");
  const [pickedId, setPickedId] = useState<string | null>(null);

  // A new story starts again from whoever was talked to last.
  useEffect(() => setPickedId(null), [story?.id]);

  if (!story) return null;
  const cards = allCards.filter((c) => storyCardIds.includes(c.id));
  const targets = moodTargets(
    storyCharacter(story.characterId, characters),
    cards,
  );
  const thought = thoughtsOn
    ? latestThought(
        messages.map((m) => ({ role: m.role, raw: rawMessageText(m) })),
      )
    : null;
  // In a Narrator story the latest thoughts name who spoke last, which beats guessing from names in the text.
  const thinker = thought?.who
    ? targets.find((t) => sameName(t.name, thought.who))
    : undefined;
  const target =
    targets.find((t) => t.id === pickedId) ??
    thinker ??
    lastTalkedTo(
      targets,
      cards,
      messages.map((m) => ({ content: messageText(m) })),
    ) ??
    // Nobody to guess yet: the first in the list, which is what the menu shows.
    targets[0];
  // The player's own persona has a slot of its own: its mood picks their portrait and tells the model.
  const self: MoodTarget | undefined = persona
    ? { id: persona.id, name: persona.name, kind: "persona" }
    : undefined;
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const lastUserText = lastUser ? messageText(lastUser) : "";
  const moodSelect = (t: MoodTarget) => (
    // One grid cell, so a written-in mood's text field stays beside its menu.
    <span className="tm-field">
      <WriteInSelect
        key={`mood:${story.id}:${t.id}`}
        value={story.moods[t.id] ?? ""}
        options={moodsFor(t)}
        isListed={(m) => isListedMood(t, m)}
        ariaLabel={`${t.name}'s mood`}
        placeholder="e.g. quietly furious"
        title={`Adds “${t.name} is currently …” after their description. Auto leaves it to the model.`}
        onChange={(v) => void setMood(t.id, v)}
      />
    </span>
  );
  const readout = (t: MoodTarget) => (
    <MoodReadout
      target={t}
      mood={story.moods[t.id] ?? ""}
      detected={detectedMood(t, thought, persona, lastUserText, lastUser?.note ?? "")}
    />
  );

  return (
    <div className="tone-mood" role="group" aria-label={relationship ? "Tone" : "Tone and mood"}>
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
      {!relationship && (
      <span className="tm-moods">
        <FormSwitcher storyId={story.id} picks={story.forms} />
        <span className="tm-label">Mood</span>
        {targets.length > 1 ? (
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
        ) : target ? (
          <span className="tm-name">{target.name}</span>
        ) : (
          <select
            disabled
            aria-label="Character"
            title="Attach an NPC card to set someone's mood."
          >
            <option>No characters yet</option>
          </select>
        )}
        {target ? moodSelect(target) : <span />}
        {target ? readout(target) : <span />}
        {self && (
          <>
            <span className="tm-name tm-second">{self.name} (you)</span>
            {moodSelect(self)}
            <WithHelp label={`How ${self.name}'s mood switches`}>
              {readout(self)}
              <>
                In Auto, {self.name}'s Mood can be switched in dialogue with an
                asterisk before, after, or around a mood (e.g. *very angry*). The
                Author's note works too and applies on your next send; a mood in
                your message wins over one in the note.
              </>
            </WithHelp>
          </>
        )}
      </span>
      )}
    </div>
  );
}

/**
 * "Mira's mood: Happy". On Auto it shows what is in effect without the
 * header: for a character, the mood the model gave with its latest thoughts;
 * for the player's persona, the expression an action in their latest message
 * picked. Plain "Auto" otherwise.
 */
function MoodReadout({
  target,
  mood,
  detected,
}: {
  target: MoodTarget;
  mood: string;
  detected: string;
}) {
  const title = mood
    ? `Set by you for ${target.name}.`
    : detected
      ? target.kind === "persona"
        ? `From an action in your latest message. Choose a mood to set it yourself.`
        : `Picked by the model with ${target.name}'s latest thoughts. Choose a mood to set it yourself.`
      : `${target.name}'s mood is up to ${target.kind === "persona" ? "your actions" : "the model"}.`;
  return (
    <span
      className={`mood-readout ${mood ? "" : detected ? "from-auto" : "muted"}`}
      aria-live="polite"
      title={title}
    >
      {target.name}'s mood: {mood || detected || "Auto"}
    </span>
  );
}

/** The mood in effect on Auto, if any: see MoodReadout. */
function detectedMood(
  target: MoodTarget,
  thought: Thought | null,
  persona: { id: string; expressions?: Expression[] } | undefined,
  lastUserText: string,
  lastUserNote: string,
): string {
  if (target.kind === "persona") {
    if (!persona || persona.id !== target.id) return "";
    // As typed in the message first, then in the Author's note it was sent with.
    const owner = { id: persona.id, expressions: persona.expressions ?? [] };
    const hit = findExpression(owner, actionText(lastUserText)) ?? findExpression(owner, actionText(lastUserNote));
    return hit ? capitalize(hit.name) : "";
  }
  if (!thought?.mood) return "";
  if (thought.who)
    return sameName(target.name, thought.who) ? thought.mood : "";
  return target.kind === "character" ? thought.mood : "";
}

function capitalize(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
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
  const listed = options.find(
    (o) => o.toLowerCase() === value.trim().toLowerCase(),
  );
  const [writing, setWriting] = useState(
    Boolean(value.trim()) && !isListed(value),
  );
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
        // A green border while a choice is shaping the prompt; plain on Auto.
        className={
          selected === AUTO ? "auto" : value.trim() ? "on in-effect" : "on"
        }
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
          className={`tm-write-in${value.trim() && text.trim() === value.trim() ? " in-effect" : ""}`}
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

/**
 * The Form switcher, beside Tone: whose Form (when more than one character in
 * the story has Forms), then Auto, Default or one of their Forms. On Auto the
 * model may switch it with a hidden tag. Hidden when nobody has Forms.
 * Your own character ("Name (you)") has no Auto: only you change their Form.
 */
function FormSwitcher({ storyId, picks }: { storyId: string; picks: Record<string, string> }) {
  const { targets, now } = useStoryForms();
  const [pickedId, setPickedId] = useState<string | null>(null);
  useEffect(() => setPickedId(null), [storyId]);
  const { setForm } = useStore.getState();
  if (!targets.length) return null;
  const target = targets.find((t) => t.id === pickedId) ?? targets[0]!;
  const pick = picks[target.id] ?? "";
  const valid = pick === DEFAULT_FORM || !!formById(target.character, pick);
  const mine = !!target.player;
  const label = (t: FormTarget) => `${t.name}${t.player ? " (you)" : ""}`;
  // Four cells of the switcher grid, in the row above Mood.
  return (
    <>
      <span className="tm-label">Form</span>
      {targets.length > 1 ? (
        <select aria-label="Whose form" value={target.id} onChange={(e) => setPickedId(e.target.value)} title="Whose form to set">
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {label(t)}
              {t.id !== t.character.id ? " (NPC)" : ""}
            </option>
          ))}
        </select>
      ) : (
        <span className="tm-name">{label(target)}</span>
      )}
      <span className="tm-field">
        <select
          aria-label={`${target.name}'s form`}
          value={valid ? pick : mine ? (now[target.id] ?? DEFAULT_FORM) : ""}
          className={valid && pick ? "on in-effect" : mine ? "" : "auto"}
          title={
            mine
              ? `The form you play ${target.name} in. Adds “Current form: …” to your character's description and changes your portraits and sprites. Only you change it.`
              : `Adds “Current form: …” to ${target.name}'s description. On Auto the model may switch it when the story calls for it.`
          }
          onChange={(e) => void setForm(target.id, e.target.value)}
        >
          {!mine && <option value="">Auto</option>}
          <option value={DEFAULT_FORM}>Default</option>
          {namedForms(target.character).map((f) => (
            <option key={f.id} value={f.id}>
              {f.name.trim()}
            </option>
          ))}
        </select>
      </span>
      <WithHelp label="How [brackets] switch forms">
        <FormReadout target={target} now={now} auto={!mine && (!valid || !pick)} />
        <BracketHelp target={target} />
      </WithHelp>
    </>
  );
}

/** How [brackets] in your message switch this character's Form, with their own names as the example. */
function BracketHelp({ target }: { target: FormTarget }) {
  const form = namedForms(target.character)[0]?.name.trim() || "magician";
  const name = target.name.trim() || target.character.name.trim();
  const who = target.player ? "I put" : `${name} puts`;
  const whose = target.player ? "your character's" : "their";
  return (
    <>
      {`Write a form's name in [square brackets] in your message to switch to it, as in “${who} on the [${form}] outfit”. `}
      {`Write ${whose} name in brackets to go back to the default form, as in “[${name}] takes off the outfit”; only that character changes back. `}
      {`When two characters share a form's name, [${name}: ${form}] says who. `}
      {"Brackets in the Author's note work the same way on your next send; where your message says otherwise, the message wins."}
    </>
  );
}

/**
 * A switcher's readout with a small “?” beside it. The help text, which says
 * how the switcher is used, stays hidden until the “?” is clicked, then shows
 * on its own row under the switcher. children: [readout, help text].
 */
function WithHelp({ label, children }: { label: string; children: [ReactNode, ReactNode] }) {
  const [open, setOpen] = useState(false);
  const [readout, help] = children;
  return (
    <>
      <span className="tm-readout">
        {readout}
        <button
          type="button"
          className={`help-btn${open ? " open" : ""}`}
          aria-label={label}
          aria-expanded={open}
          title={open ? "Hide help" : label}
          onClick={() => setOpen((v) => !v)}
        >
          ?
        </button>
      </span>
      {open && <span className="tm-hint">{help}</span>}
    </>
  );
}

/** "Elinor's form: Disguise, as Sir Ashby (he/him)". Dashed on Auto, where the model picked it. */
function FormReadout({ target, now, auto }: { target: FormTarget; now: FormMap; auto: boolean }) {
  const id = now[target.id];
  const c = target.character;
  const shown = formDisplayName(c, id);
  const pronouns = formPronouns(c, id);
  const as = shown !== c.name.trim() ? `, as ${shown}` : "";
  return (
    <span
      className={`mood-readout ${auto ? "from-auto" : ""}`}
      aria-live="polite"
      title={auto ? `On Auto: the model can switch ${target.name}'s form. This is the one in the latest reply.` : target.player ? "Your character's form. The model never changes it." : `Set by you for ${target.name}.`}
    >
      {target.player ? "Your form" : `${target.name}'s form`}: {formLabel(c, id)}
      {as}
      {pronouns ? ` (${pronouns})` : ""}
    </span>
  );
}
