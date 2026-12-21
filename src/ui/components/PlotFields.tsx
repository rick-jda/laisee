import type { NarrativeCard } from "../../core/cards/types";
import { isNarrator } from "../../core/narrator";
import { BEAT_LIMIT, newBeat, type ArcBeat, type TropeTarget } from "../../core/plot";
import { newId } from "../../db/repo";
import { clampChance, eventSettings, type EventSettings } from "../../core/randomEvents";
import { useStore } from "../store";

const PLACEHOLDERS = [
  "Beginning: e.g. Wren takes the job from a stranger she doesn't trust.",
  "e.g. Wren realizes she's in love with Alice.",
  "e.g. Wren is betrayed by her closest ally.",
];

/**
 * A Narrative Arc's beats, in order, each one box: an event that must happen,
 * a change in a character, or both. New beats go before or after any beat.
 */
export function BeatsField({ beats, onChange }: { beats: ArcBeat[]; onChange: (b: ArcBeat[]) => void }) {
  const insert = (at: number) => onChange([...beats.slice(0, at), newBeat(newId()), ...beats.slice(at)]);
  return (
    <div className="beats-field">
      <div className="section-label">Beats</div>
      <ol className="beats">
        {beats.map((b, i) => (
          <li key={b.id} className="beat">
            <div className="beat-head">
              <span className="beat-num">Beat {i + 1}</span>
              <span className="row-tight">
                <button className="small-btn" title="Add a beat before this one" onClick={() => insert(i)}>
                  + Before
                </button>
                <button className="small-btn" title="Add a beat after this one" onClick={() => insert(i + 1)}>
                  + After
                </button>
                {beats.length > 1 && (
                  <button className="ghost icon" aria-label={`Remove beat ${i + 1}`} title="Remove this beat" onClick={() => onChange(beats.filter((x) => x.id !== b.id))}>
                    ✕
                  </button>
                )}
              </span>
            </div>
            <textarea
              aria-label={`Beat ${i + 1}`}
              rows={2}
              maxLength={BEAT_LIMIT}
              value={b.text}
              placeholder={i === beats.length - 1 && i > 0 ? "End: e.g. Wren chooses Alice over the crown." : PLACEHOLDERS[Math.min(i, PLACEHOLDERS.length - 1)]}
              onChange={(e) => onChange(beats.map((x) => (x.id === b.id ? { ...x, text: e.target.value } : x)))}
            />
          </li>
        ))}
      </ol>
      <p className="muted small">
        Each beat is something that must happen, a change in a character, or both. The prompt names the beat the story is at and the next one, and the story is steered there gently: detours and side scenes play out first. Mark a beat reached, or hold on one, under Plot in the Scene pane. Empty beats are skipped.
      </p>
    </div>
  );
}

/**
 * A trope's targets: None by default (the model uses it by its own judgment),
 * or characters, locations, arcs (or one of an arc's beats) and genres. With
 * several, the trope comes in only while all of them match.
 */
export function TargetsField({ card, onChange }: { card: NarrativeCard; onChange: (patch: Partial<NarrativeCard>) => void }) {
  const characters = useStore((s) => s.characters);
  const cards = useStore((s) => s.cards);
  const targets = card.targets ?? [];
  const people = characters.filter((c) => !isNarrator(c.id));
  const ofType = (t: string) => cards.filter((c) => c.type === t && !c.cast);
  const groups: { label: string; items: { id: string; name: string }[] }[] = [
    { label: "Characters", items: people.map((c) => ({ id: c.id, name: c.name || "Unnamed" })) },
    { label: "Locations", items: ofType("location").map((c) => ({ id: c.id, name: c.title })) },
    { label: "Narrative Arcs", items: ofType("arc").map((c) => ({ id: c.id, name: c.title })) },
    { label: "Genres", items: ofType("genre").map((c) => ({ id: c.id, name: c.title })) },
  ];
  const set = (next: TropeTarget[]) => onChange({ targets: next });
  const row = (t: TropeTarget | null, i: number) => {
    const arc = t ? cards.find((c) => c.id === t.id && c.type === "arc") : undefined;
    const known = !t || groups.some((g) => g.items.some((x) => x.id === t.id));
    return (
      <div className="target-row" key={t ? `${t.id}-${i}` : "none"}>
        <select
          aria-label={i === 0 ? "Target card" : `Target ${i + 1}`}
          value={t?.id ?? ""}
          onChange={(e) => {
            const id = e.target.value;
            if (!id && i === 0) set(targets.slice(1));
            else if (t) set(targets.map((x, n) => (n === i ? { id } : x)));
            else set([{ id }]);
          }}
        >
          {i === 0 && <option value="">None: the model uses it by its own judgment</option>}
          {i > 0 && <option value="">Pick a target…</option>}
          {!known && t?.id && <option value={t.id}>(deleted card)</option>}
          {groups.map(
            (g) =>
              g.items.length > 0 && (
                <optgroup key={g.label} label={g.label}>
                  {g.items.map((x) => (
                    <option key={x.id} value={x.id} disabled={x.id !== t?.id && targets.some((y) => y.id === x.id)}>
                      {x.name}
                    </option>
                  ))}
                </optgroup>
              ),
          )}
        </select>
        {arc && t && (
          <select aria-label="Beat" value={t.beat ?? ""} onChange={(e) => set(targets.map((x, n) => (n === i ? { id: x.id, ...(e.target.value ? { beat: e.target.value } : {}) } : x)))}>
            <option value="">Any beat</option>
            {(arc.beats ?? [])
              .filter((b) => b.text.trim())
              .map((b, n) => (
                <option key={b.id} value={b.id}>
                  Beat {n + 1}: {b.text.trim().slice(0, 40)}
                  {b.text.trim().length > 40 ? "…" : ""}
                </option>
              ))}
          </select>
        )}
        {i > 0 && (
          <button className="ghost icon" aria-label="Remove this target" title="Remove this target" onClick={() => set(targets.filter((_, n) => n !== i))}>
            ✕
          </button>
        )}
      </div>
    );
  };
  return (
    <div className="targets-field">
      <div className="section-label">Target card</div>
      {targets.length ? targets.map((t, i) => row(t, i)) : row(null, 0)}
      {targets.length > 0 && (
        <button className="small-btn" onClick={() => set([...targets.filter((t) => t.id), { id: "" }])}>
          + Add another target
        </button>
      )}
      <p className="muted small">
        {targets.length === 0
          ? "With no target, the trope goes in a short list sent with every reply (its name and a few words), and the model brings it in when the scene invites it."
          : targets.length === 1
            ? "Sent in full only while its target is in play: the character is in the scene or mentioned, the story is at the location, the arc is at that beat, or the genre is the story's."
            : "Sent in full only while all of its targets are in play at once."}{" "}
        You can also pin it from the Scene pane to send it in full for a while.
      </p>
      <label className="check">
        <input type="checkbox" checked={!!card.track} onChange={(e) => onChange({ track: e.target.checked })} />
        Track its progress
      </label>
      <p className="muted small">
        For a trope that unfolds over time, such as a cold character warming up. The chronicle keeps one short note on where it stands, sent with the trope, with no extra model call.
      </p>
    </div>
  );
}

/**
 * A Random Event's settings: its chance with each reply, where it can happen
 * (anywhere by default), who it involves, and whether it can happen again.
 */
export function EventFields({ card, onChange }: { card: NarrativeCard; onChange: (patch: Partial<NarrativeCard>) => void }) {
  const characters = useStore((s) => s.characters);
  const cards = useStore((s) => s.cards);
  const e = eventSettings(card);
  const set = (patch: Partial<EventSettings>) => onChange({ event: { ...e, ...patch } });
  const locations = cards.filter((c) => c.type === "location" && !c.cast).map((c) => ({ id: c.id, name: c.title || "Untitled" }));
  const people = characters.filter((c) => !isNarrator(c.id)).map((c) => ({ id: c.id, name: c.name || "Unnamed" }));
  return (
    <div className="event-fields">
      <div className="event-chance">
        <label>
          Chance of happening
          <span className="row-tight">
            <input
              type="number"
              min={0}
              max={100}
              aria-label="Chance of happening, in percent"
              value={e.chance}
              onChange={(ev) => set({ chance: clampChance(Number(ev.target.value)) })}
            />
            <span className="muted">% each reply</span>
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked={e.repeatable} onChange={(ev) => set({ repeatable: ev.target.checked })} />
          Repeatable
        </label>
      </div>
      <p className="muted small">
        Rolled once for each new reply, not for rerolls. After any event, a few quiet replies pass before the next can happen (set under Plot in the Scene pane).{" "}
        {e.repeatable
          ? "It can happen again later; describe it loosely so a repeat plays out differently."
          : "It happens at most once in a story (per branch)."}
      </p>
      <PickList label="Where it can happen" empty="Anywhere" addLabel="Add a location" options={locations} picked={e.locations} onChange={(locations) => set({ locations })} />
      <PickList label="Characters involved" empty="No one in particular" addLabel="Add a character" options={people} picked={e.involved} onChange={(involved) => set({ involved })} />
      <p className="muted small">
        Side characters it involves are sent with the reply it happens in. Someone the story hasn't met yet is introduced with a few words from their card.
      </p>
    </div>
  );
}

/** Picked cards or characters, each removable, and a menu to add another. */
function PickList({
  label,
  empty,
  addLabel,
  options,
  picked,
  onChange,
}: {
  label: string;
  empty: string;
  addLabel: string;
  options: { id: string; name: string }[];
  picked: string[];
  onChange: (ids: string[]) => void;
}) {
  const left = options.filter((o) => !picked.includes(o.id));
  return (
    <div className="pick-list">
      <div className="section-label">{label}</div>
      {picked.length ? (
        <ul className="pick-chips">
          {picked.map((id) => (
            <li key={id} className="pick-chip">
              <span>{options.find((o) => o.id === id)?.name ?? "(deleted)"}</span>
              <button className="ghost icon" aria-label={`Remove ${options.find((o) => o.id === id)?.name ?? "this"}`} title="Remove" onClick={() => onChange(picked.filter((x) => x !== id))}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="muted small">{empty}</div>
      )}
      {left.length > 0 && (
        <select aria-label={addLabel} value="" onChange={(ev) => ev.target.value && onChange([...picked, ev.target.value])}>
          <option value="">+ {addLabel}…</option>
          {left.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
