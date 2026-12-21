import { useMemo } from "react";
import type { NarrativeCard } from "../../core/cards/types";
import { arcPosition, type TropeMode } from "../../core/plot";
import { DEFAULT_GAP, eventSettings, eventStatus, MAX_GAP, quietReplies, type EventScene, type EventStatus } from "../../core/randomEvents";
import { useStore } from "../store";

/** The Scene pane's Plot section: where each Narrative Arc stands, and how each trope is in play. */
export function PlotPanel() {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId))!;
  const cards = useStore((s) => s.cards);
  const characters = useStore((s) => s.characters);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const { setView, previewPrompt } = useStore.getState();
  const attached = new Set(storyCardIds);
  const arcs = cards.filter((c) => c.type === "arc" && attached.has(c.id) && c.activation !== "off");
  const tropes = cards.filter((c) => c.type === "trope" && attached.has(c.id) && c.activation !== "off");
  const events = cards.filter((c) => c.type === "event" && attached.has(c.id) && c.activation !== "off");

  // How each trope would go with the next reply, from the prompt as it stands.
  const modes = useMemo<Record<string, TropeMode>>(
    () => (tropes.length ? (previewPrompt()?.tropeModes ?? {}) : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [story, cards, storyCardIds, characters, messages.length, streamingId],
  );

  if (!arcs.length && !tropes.length && !events.length) {
    return (
      <p className="muted small">
        Attach a Narrative Arc card to steer the story toward key beats, Trope cards for conventions it should use, or Random Event cards for things that may happen along the way.{" "}
        <button className="link small" onClick={() => setView({ name: "cards", attachTo: story.id })}>
          Create one
        </button>
      </p>
    );
  }
  return (
    <>
      {arcs.map((a) => (
        <ArcBlock key={a.id} arc={a} />
      ))}
      {tropes.length > 0 && (
        <div className="sub">
          <h3>Tropes</h3>
          <ul className="trope-list">
            {tropes.map((t) => (
              <TropeRow key={t.id} trope={t} mode={modes[t.id]} names={targetNames(t, cards, characters)} />
            ))}
          </ul>
        </div>
      )}
      {events.length > 0 && <EventsBlock events={events} />}
    </>
  );
}

const STATUS_LABELS: Record<EventStatus, { text: string; title: string }> = {
  ready: { text: "Ready", title: "Rolled for with each new reply, at its chance" },
  queued: { text: "Next reply", title: "Happens with the next reply (or reroll), whatever its chance" },
  elsewhere: { text: "Not here", title: "Only happens at its locations" },
  done: { text: "Happened", title: "It has happened on this branch and isn't repeatable" },
  resting: { text: "Resting", title: "Another event happened too recently" },
};

/** The Plot section's Random Events: how each stands, "Next reply", the quiet gap, and the newest reply's event. */
function EventsBlock({ events }: { events: NarrativeCard[] }) {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId))!;
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const { queueEvent, setEventGap, rerollWithoutEvent, setView } = useStore.getState();
  const state = story.plot.events ?? {};
  const scene: EventScene = { events: state, branch: messages.map((m) => ({ id: m.id, role: m.role })), locationId: story.currentLocationId };
  const gap = state.gap ?? DEFAULT_GAP;
  const quiet = quietReplies(scene);
  const last = messages.at(-1);
  const lastEvent = last?.role === "assistant" && state.fired?.[last.id] ? events.find((e) => e.id === state.fired![last.id]) : undefined;
  return (
    <div className="sub events-block">
      <h3>Random events</h3>
      {lastEvent && (
        <div className="event-last small" role="group" aria-label="The newest reply's event">
          <span>
            The newest reply was written with <strong>{lastEvent.title}</strong>.
          </span>
          <button className="small-btn" disabled={!!streamingId} title="Write the newest reply again, without this event" onClick={() => void rerollWithoutEvent()}>
            Reroll without it
          </button>
        </div>
      )}
      <ul className="trope-list">
        {events.map((e) => {
          const status = eventStatus(e, scene);
          const label = STATUS_LABELS[status];
          const chance = eventSettings(e).chance;
          return (
            <li key={e.id}>
              <div className="trope-head">
                <button className="link" title={e.title} onClick={() => setView({ name: "cards", id: e.id })}>
                  {e.title}
                </button>
                <span className={`pill event-status ${status}`} title={status === "resting" ? `${label.title}: ${Math.max(0, gap - quiet)} more quiet repl${gap - quiet === 1 ? "y" : "ies"}` : label.title}>
                  {status === "ready" ? `${label.text} · ${chance}%` : label.text}
                </span>
                <button
                  className={`small-btn pin${status === "queued" ? " on" : ""}`}
                  aria-pressed={status === "queued"}
                  title={status === "queued" ? "Cancel: back to chance" : "Make it happen with the next reply (or a reroll of the newest one)"}
                  onClick={() => void queueEvent(status === "queued" ? null : e.id)}
                >
                  {status === "queued" ? "Cancel" : "Next reply"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <label className="event-gap small">
        Quiet replies between events
        <input
          type="number"
          min={0}
          max={MAX_GAP}
          value={gap}
          title="After an event, this many replies pass before another can happen"
          onChange={(ev) => void setEventGap(Number(ev.target.value))}
        />
      </label>
    </div>
  );
}

function ArcBlock({ arc }: { arc: NarrativeCard }) {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId))!;
  const { setArcBeat, setArcHold, dismissBeatSuggestion, setView } = useStore.getState();
  const { beats, index, current, next, hold } = arcPosition(arc, story.plot);
  const suggested = story.plot.suggest?.arc === arc.id && next && story.plot.suggest.beat === next.id;
  const prev = beats[index - 1];
  return (
    <div className="sub arc-block">
      <h3>
        <button className="link" onClick={() => setView({ name: "cards", id: arc.id })} title={`Edit ${arc.title}`}>
          {arc.title}
        </button>
      </h3>
      {!current ? (
        <p className="muted small">No beats written yet.</p>
      ) : (
        <>
          <ArcStrip beats={beats.map((b) => b.text)} index={index} hold={hold} onPick={(i) => void setArcBeat(arc.id, beats[i]!.id)} />
          <p className="small arc-now">
            <span className="muted">
              Beat {index + 1} of {beats.length}:
            </span>{" "}
            {current.text}
          </p>
          {next && !hold && (
            <p className="muted small arc-next" title={next.text}>
              Next: {next.text}
            </p>
          )}
          {suggested && (
            <div className="beat-suggest small" role="group" aria-label="Beat reached?">
              <span>The chronicle thinks the next beat just happened.</span>
              <span className="row-tight">
                <button className="small-btn primary" onClick={() => void setArcBeat(arc.id, next.id)}>
                  Beat reached
                </button>
                <button className="small-btn" onClick={() => void dismissBeatSuggestion()}>
                  Not yet
                </button>
              </span>
            </div>
          )}
          <div className="arc-actions">
            {!suggested && (
              <button
                className="small-btn"
                disabled={!next}
                title={next ? "The story has reached the next beat: steer toward the one after it" : "This is the last beat"}
                onClick={() => next && void setArcBeat(arc.id, next.id)}
              >
                Beat reached
              </button>
            )}
            {prev && (
              <button className="small-btn" title="Go back a beat" onClick={() => void setArcBeat(arc.id, prev.id)}>
                Back
              </button>
            )}
            <label className={`check small hold${hold ? " in-effect" : ""}`} title="Keep the story in this beat: the prompt says to stay here instead of moving on">
              <input type="checkbox" checked={hold} onChange={(e) => void setArcHold(arc.id, e.target.checked)} />
              Hold on current beat
            </label>
          </div>
        </>
      )}
    </div>
  );
}

/** The arc's beats as a row of dots: done ones filled, the current one lit (with a pause mark while held). Clicking a dot jumps there. */
export function ArcStrip({ beats, index, hold, onPick }: { beats: string[]; index: number; hold: boolean; onPick?: (i: number) => void }) {
  return (
    <ol className="arc-strip" aria-label={`Beat ${index + 1} of ${beats.length}${hold ? ", held" : ""}`}>
      {beats.map((text, i) => (
        <li key={i} className={i < index ? "done" : i === index ? `now${hold ? " held" : ""}` : "ahead"}>
          <button
            className="arc-dot"
            title={`Beat ${i + 1}: ${text}${i === index ? (hold ? " (now, held)" : " (now)") : ""}`}
            aria-label={`Beat ${i + 1}${i === index ? ", current" : ""}`}
            aria-current={i === index ? "step" : undefined}
            onClick={() => onPick?.(i)}
            disabled={!onPick || i === index}
          >
            {i === index && hold ? <span className="pause" aria-hidden="true" /> : null}
          </button>
        </li>
      ))}
    </ol>
  );
}

const MODE_LABELS: Record<TropeMode, { text: string; title: string }> = {
  full: { text: "In play", title: "Sent in full with the next reply" },
  light: { text: "Light touch", title: "No target: listed by name with every reply, used when it fits" },
  waiting: { text: "Waiting", title: "Its targets aren't all in play, so it isn't sent" },
};

function TropeRow({ trope, mode, names }: { trope: NarrativeCard; mode: TropeMode | undefined; names: string[] }) {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId))!;
  const { pinTrope, clearTropeProgress, setView } = useStore.getState();
  const state = story.plot.tropes?.[trope.id] ?? {};
  const label = mode ? MODE_LABELS[mode] : null;
  return (
    <li>
      <div className="trope-head">
        <button className="link" onClick={() => setView({ name: "cards", id: trope.id })}>
          {trope.title}
        </button>
        {label && (
          <span className={`pill trope-mode ${mode}`} title={mode === "waiting" && names.length ? `Waiting for: ${names.join(" + ")}` : label.title}>
            {state.pinned ? "Pinned" : label.text}
          </span>
        )}
        <button
          className={`small-btn pin${state.pinned ? " on" : ""}`}
          aria-pressed={!!state.pinned}
          title={state.pinned ? "Unpin: back to its targets" : "Pin: send it in full with every reply, whatever its targets"}
          onClick={() => void pinTrope(trope.id, !state.pinned)}
        >
          {state.pinned ? "Unpin" : "Pin"}
        </button>
      </div>
      {names.length > 0 && <div className="muted small">Aimed at {names.join(" + ")}</div>}
      {trope.track && (
        <div className="muted small trope-progress">
          {state.progress ? (
            <>
              So far: {state.progress}{" "}
              <button className="link small" title="Clear the note so it starts over" onClick={() => void clearTropeProgress(trope.id)}>
                Reset
              </button>
            </>
          ) : (
            "Progress: not started yet. The chronicle notes it as the story goes."
          )}
        </div>
      )}
    </li>
  );
}

/** A trope's targets by name, an arc beat as "Arc, beat 2". */
function targetNames(t: NarrativeCard, cards: NarrativeCard[], characters: { id: string; name: string }[]): string[] {
  return (t.targets ?? []).flatMap((x) => {
    const ch = characters.find((c) => c.id === x.id);
    if (ch) return [ch.name];
    const c = cards.find((c) => c.id === x.id && !c.cast);
    if (!c) return [];
    if (c.type === "arc" && x.beat) {
      const n = (c.beats ?? []).filter((b) => b.text.trim()).findIndex((b) => b.id === x.beat);
      return [n >= 0 ? `${c.title}, beat ${n + 1}` : c.title];
    }
    return [c.title];
  });
}
