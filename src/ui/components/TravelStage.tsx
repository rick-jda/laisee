import { useEffect, useRef, useState } from "react";
import type { NarrativeCard } from "../../core/cards/types";
import { fillMacros } from "../../core/macros";
import { readTitleStyle, titleDescription, TRAVEL_MS, TRAVEL_MS_REDUCED, type TitleStyle } from "../../core/titleCards";
import { useStore } from "../store";

/**
 * The steps of a move on the Visual Novel and RPG stage, around the travel
 * reply that "Move to X?" writes:
 *
 * - out: every sprite and the old picture fade away; the text waits.
 * - title-before: the title card, when it shows before the reply.
 * - arrive: the new picture fades in slowly and drifts (Ken Burns) while the reply types out.
 * - title-after: the title card, when it shows after the reply.
 * - back: the sprites come back, already relit for the new place.
 */
export type TravelPhase = "out" | "title-before" | "arrive" | "title-after" | "back";

export interface TravelStage {
  /** The step under way, or null with no move playing. */
  phase: TravelPhase | null;
  /** Where the story is going, while a move plays. */
  dest: NarrativeCard | null;
  /** Sprites stay off the stage (faded out). */
  spritesAway: boolean;
  /** The text box steps aside and the typewriter waits. */
  holdText: boolean;
  /** The picture the stage shows instead of the current location's, while a move plays: "" for none yet. */
  backdrop: string | null;
  /** The title card to show now, if any. */
  title: { card: NarrativeCard; style: TitleStyle } | null;
  /** Ends the title card early (a click on it). */
  skipTitle(): void;
}

/** A location's main picture: what a move arrives on, before any landmark is mentioned. */
export function mainPicture(card: NarrativeCard | null): string {
  return card?.avatar || card?.expressions?.[0]?.image || "";
}

/**
 * Plays a move on the stage. `shownId` is the message in the box, `live` whether
 * it's still being written, `settled` whether its words have all arrived and
 * typed out as far as they can without the player, and `relighting` whether a
 * sprite is still being relit for the new place (they come back only once lit).
 */
export function useTravelStage(opts: { storyId: string; shownId: string | undefined; live: boolean; settled: boolean; relighting: boolean; reducedMotion: boolean }): TravelStage {
  const { storyId, shownId, live, settled, relighting, reducedMotion } = opts;
  const travel = useStore((s) => s.travel);
  const active = travel && travel.storyId === storyId && travel.messageId === shownId ? travel : null;
  const dest = useStore((s) => (active ? (s.cards.find((c) => c.id === active.toId) ?? null) : null));
  const when = useStore((s) => s.titleCards);
  const appStyle = useStore((s) => s.titleStyle);
  const ms = reducedMotion ? TRAVEL_MS_REDUCED : TRAVEL_MS;
  const [step, setStep] = useState<{ id: string; phase: TravelPhase; since: number } | null>(null);
  const phase = active && step?.id === active.messageId ? step.phase : null;
  const go = (id: string, next: TravelPhase) => setStep({ id, phase: next, since: Date.now() });

  // A move starts while its reply is being written (or just about to be). One found already
  // written (the stage opened after the fact) has nothing left to play, so it just ends.
  const id = active?.messageId ?? null;
  useEffect(() => {
    if (!id || step?.id === id) return;
    if (live || Date.now() - (active?.at ?? 0) < 10_000) go(id, "out");
    else useStore.getState().endTravel(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Timed steps move on by themselves.
  const titleMs = ms.titleIn + ms.titleHold + ms.titleOut;
  useEffect(() => {
    if (!id || !phase) return;
    let wait: number | null = null;
    let next: TravelPhase | null = null;
    if (phase === "out") [wait, next] = [ms.out, when === "before" ? "title-before" : "arrive"];
    else if (phase === "title-before") [wait, next] = [titleMs, "arrive"];
    else if (phase === "title-after") [wait, next] = [titleMs, "back"];
    if (wait === null || !next) return;
    const target = next;
    const t = setTimeout(() => go(id, target), wait);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, phase, when, titleMs, ms.out]);

  // Arriving ends once the new picture has faded in and the reply has typed out.
  const since = step?.since ?? 0;
  useEffect(() => {
    if (!id || phase !== "arrive" || !settled) return;
    const left = Math.max(0, since + ms.pictureIn - Date.now());
    const t = setTimeout(() => go(id, when === "after" ? "title-after" : "back"), left);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, phase, settled, since, when, ms.pictureIn]);

  // Coming back: the sprites fade in once they're lit for the new place, then the move is over.
  useEffect(() => {
    if (!id || phase !== "back" || relighting) return;
    const t = setTimeout(() => useStore.getState().endTravel(id), ms.back + 50);
    return () => clearTimeout(t);
  }, [id, phase, relighting, ms.back]);

  // The title card holds the prompt box too, so the player reads it before writing on.
  const titling = phase === "title-before" || phase === "title-after";
  useEffect(() => {
    if (!titling) return;
    useStore.getState().setStagePaused(true);
    return () => useStore.getState().setStagePaused(false);
  }, [titling]);

  const skipTitle = () => {
    if (!id) return;
    if (phase === "title-before") go(id, "arrive");
    else if (phase === "title-after") go(id, "back");
  };

  if (!phase || !dest) return { phase: null, dest: null, spritesAway: false, holdText: false, backdrop: null, title: null, skipTitle };
  return {
    phase,
    dest,
    spritesAway: phase !== "back" || relighting,
    holdText: phase === "out" || titling,
    backdrop: phase === "out" || phase === "title-before" ? "" : mainPicture(dest),
    title: titling ? { card: dest, style: dest.titleCard?.style ?? readTitleStyle(appStyle) } : null,
    skipTitle,
  };
}

/**
 * A location's title card over the stage: its name, in the chosen style, and
 * with "Show description" on its card, the start of its description in small
 * print. `msIn`, `msHold` and `msOut` time its fade; 0 for all shows it still.
 */
export function TitleCard({
  card,
  style,
  names,
  onSkip,
  timing,
  preview = false,
}: {
  card: Pick<NarrativeCard, "title" | "content" | "titleCard">;
  style: TitleStyle;
  names?: { char: string; user: string };
  onSkip?: () => void;
  timing?: { in: number; hold: number; out: number };
  /** Shown still in a small preview (the location card editor, Settings), not on the stage. */
  preview?: boolean;
}) {
  // Fades out on its own just before its time is up.
  const [leaving, setLeaving] = useState(false);
  const t = useRef(timing);
  useEffect(() => {
    const tm = t.current;
    if (!tm || !tm.out) return;
    const timer = setTimeout(() => setLeaving(true), tm.in + tm.hold);
    return () => clearTimeout(timer);
  }, []);
  const description = card.titleCard?.description ? titleDescription(names ? fillMacros(card.content, names) : card.content) : "";
  const vars = timing ? ({ "--tc-in": `${timing.in}ms`, "--tc-out": `${timing.out}ms` } as React.CSSProperties) : undefined;
  return (
    <div
      className={`title-card ${style}${leaving ? " leaving" : ""}${preview ? " preview" : ""}`}
      style={vars}
      role={preview ? undefined : "status"}
      aria-label={preview ? undefined : `Arriving at ${card.title}`}
      onClick={onSkip}
      title={onSkip ? "Click to continue" : undefined}
    >
      {style === "cinematic" && (
        <>
          <span className="tc-bar top" aria-hidden />
          <span className="tc-bar bottom" aria-hidden />
        </>
      )}
      <div className="tc-inner">
        {style === "fantasy" && (
          <span className="tc-ornament" aria-hidden>
            ❦
          </span>
        )}
        <h2 className="tc-name">{card.title || "Untitled place"}</h2>
        {style === "modern" && <span className="tc-rule" aria-hidden />}
        {style === "fantasy" && (
          <span className="tc-flourish" aria-hidden>
            <span />✦<span />
          </span>
        )}
        {description && <p className="tc-description">{description}</p>}
      </div>
    </div>
  );
}
