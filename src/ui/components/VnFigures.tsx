import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Lighting } from "../../core/lighting";
import { frameLayout, isCropped, isStagePlain, tidyFrame, type SpriteFrame } from "../../core/framing";
import { useRelit } from "../relight";

/** One figure on the Visual Novel stage. */
export interface Figure {
  key: string;
  name: string;
  image: string;
  /** "me" stands first, on the left; the story's own character in the middle. */
  role: "me" | "npc" | "main";
  /** How the picture stands in its slot (see core/framing); null fits it to the slot. */
  frame?: SpriteFrame | null;
}

/**
 * The class and style that stand a picture in its slot as framed: its height,
 * how high its bottom edge sits and how far it's shifted (all in slot heights),
 * and its crop. With no frame the picture is simply fitted into the slot.
 */
export function framedPicture(frame: SpriteFrame | null | undefined): { className: string; style: CSSProperties } {
  // A frame that only sets the head icon changes nothing on the stage.
  if (!frame || isStagePlain(frame)) return { className: "", style: {} };
  const f = tidyFrame(frame);
  const at = frameLayout(f);
  const c = f.crop;
  return {
    className: "framed",
    style: {
      "--fh": at.height,
      "--fb": at.bottom,
      "--fx": at.shift,
      ...(isCropped(f) ? { clipPath: `inset(${pc(c.top)} ${pc(c.right)} ${pc(c.bottom)} ${pc(c.left)})` } : {}),
    } as CSSProperties,
  };
}

const pc = (n: number) => `${Math.round(n * 1000) / 10}%`;

/** A sprite that has just been replaced or has left the stage, fading out where it stood. */
interface Ghost {
  id: number;
  src: string;
  alt: string;
  /** Where it stood in the figures row, and how visible it was when it began to go. */
  box: { left: number; top: number; width: number; height: number };
  from: number;
  /** The crop it had, if any. */
  clip: string;
}

let ghostIds = 0;

/** Whether the system asks for less motion; sprites then swap at once whatever the setting. */
export function useReducedMotion(): boolean {
  const query = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const [reduced, setReduced] = useState(() => !!query?.matches);
  useEffect(() => {
    if (!query) return;
    const on = () => setReduced(query.matches);
    on();
    query.addEventListener("change", on);
    return () => query.removeEventListener("change", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return reduced;
}

/**
 * The sprites standing on the Visual Novel stage, relit for the location. With
 * a fade (`fadeMs` above 0) a new figure rises in, a sprite that changes picture
 * fades into the new one, and a figure that leaves fades out where it stood.
 * `onStageChange` is told the moment a sprite changes picture or a new figure
 * steps on; the figures already there when the stage first showed don't count.
 * With `away` (a move under way) every sprite fades off the stage over
 * `awayMs`, staying in place (and being relit) until it fades back in.
 */
export function VnFigures({
  figures,
  light,
  fadeMs,
  away = false,
  awayMs = 700,
  onBusy,
  onStageChange,
}: {
  figures: Figure[];
  light: Lighting | null;
  fadeMs: number;
  away?: boolean;
  awayMs?: number;
  onBusy: (key: string, busy: boolean) => void;
  onStageChange?: () => void;
}) {
  // Whoever stood on the stage when it opened was already there, not stepping on.
  const [opening] = useState(() => new Set(figures.map((f) => f.key)));
  const changed = useRef(onStageChange);
  changed.current = onStageChange;
  const onShow = useCallback((key: string, swap: boolean) => {
    if (swap || !opening.has(key)) changed.current?.();
  }, [opening]);
  // Once one of them leaves, coming back later is stepping on like anyone else.
  useEffect(() => {
    const now = new Set(figures.map((f) => f.key));
    for (const key of opening) if (!now.has(key)) opening.delete(key);
  }, [figures, opening]);
  // Sprites fading out: the picture a sprite just changed from, or a figure that left the stage.
  const row = useRef<HTMLDivElement>(null);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const onLeave = useCallback(
    (node: HTMLImageElement, unmounting: boolean) => {
      const box = row.current;
      if (!fadeMs || !box || !node.currentSrc) return;
      const r = node.getBoundingClientRect();
      const c = box.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const ghost: Ghost = {
        id: ++ghostIds,
        src: node.currentSrc,
        alt: node.alt,
        box: { left: r.left - c.left, top: r.top - c.top, width: r.width, height: r.height },
        from: Number(getComputedStyle(node).opacity) || 1,
        clip: node.style.clipPath,
      };
      const add = () => {
        setGhosts((g) => [...g, ghost]);
        setTimeout(() => setGhosts((g) => g.filter((x) => x.id !== ghost.id)), fadeMs + 50);
      };
      // A figure leaving the stage is measured now, while it still stands there, and shown once it
      // is really gone (React's development check unmounts and remounts sprites that never left).
      if (unmounting) queueMicrotask(() => !node.isConnected && add());
      else add();
    },
    [fadeMs],
  );

  return (
    <div
      className={`vn-figures${away ? " away" : ""}`}
      ref={row}
      aria-hidden={!figures.length || away}
      style={{ "--vn-fade": `${fadeMs}ms`, "--vn-away": `${awayMs}ms` } as CSSProperties}
    >
      {figures.map((f) => (
        <Sprite key={f.key} figure={f} count={figures.length} light={light} onBusy={onBusy} fade={fadeMs > 0} onLeave={onLeave} onShow={onShow} />
      ))}
      {ghosts.map((g) => (
        <div key={g.id} className="vn-ghost" aria-hidden style={{ ...g.box, "--from": g.from } as CSSProperties}>
          <img src={g.src} alt="" style={g.clip ? { clipPath: g.clip } : undefined} />
        </div>
      ))}
    </div>
  );
}

/**
 * One sprite on the stage, relit for the location (see core/lighting). When the
 * figure's picture changes (a new mood or Form) the new one is readied first,
 * then fades in while the old one fades out in its place; a relight of the same
 * picture swaps at once, so the lighting sliders stay quick.
 */
function Sprite({
  figure: f,
  count,
  light,
  onBusy,
  fade,
  onLeave,
  onShow,
}: {
  figure: Figure;
  count: number;
  light: Lighting | null;
  onBusy: (key: string, busy: boolean) => void;
  fade: boolean;
  onLeave: (node: HTMLImageElement, unmounting: boolean) => void;
  /** Told when this sprite first shows (`swap` false) and each time it changes picture (`swap` true). */
  onShow: (key: string, swap: boolean) => void;
}) {
  const lit = useRelit(f.image, light);
  useEffect(() => {
    onBusy(f.key, lit.busy);
    return () => onBusy(f.key, false);
  }, [f.key, lit.busy, onBusy]);

  // What's showing: the finished picture, which figure picture it came from, and how many swaps so far.
  const ready = lit.busy ? "" : lit.src;
  const [shown, setShown] = useState<{ src: string; image: string; swaps: number; frame?: SpriteFrame | null } | null>(() =>
    ready ? { src: ready, image: f.image, swaps: 0, frame: f.frame } : null,
  );
  const el = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (!ready || ready === shown?.src) return;
    if (shown && shown.image === f.image) {
      setShown({ ...shown, src: ready });
      return;
    }
    let live = true;
    const image = f.image;
    const frame = f.frame;
    const next = new Image();
    next.src = ready;
    // Wait until the new picture can be drawn, so the fade never shows an empty frame.
    void next
      .decode()
      .catch(() => undefined)
      .then(() => {
        if (!live) return;
        if (shown && el.current) onLeave(el.current, false);
        setShown((s) => ({ src: ready, image, frame, swaps: (s?.swaps ?? -1) + 1 }));
      });
    return () => {
      live = false;
    };
  }, [ready, f.image, shown, onLeave]);

  // Tell the stage when this sprite first appears and each time it changes to another picture.
  const swaps = shown ? shown.swaps : -1;
  useEffect(() => {
    if (swaps >= 0) onShow(f.key, swaps > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swaps]);

  // Leaving the stage: fade out where it stood. The picture element is replaced on each swap,
  // so the latest one is kept here rather than read from the ref, which is cleared on the way out.
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const last = useRef<HTMLImageElement | null>(null);
  useLayoutEffect(
    () => () => {
      if (last.current) leave.current(last.current, true);
    },
    [],
  );

  if (!shown) return null;
  const motion = !fade ? "" : shown.swaps > 0 ? "swap" : "enter";
  // The frame goes with the picture showing, so a variant framed its own way swaps in framed.
  const framed = framedPicture(shown.image === f.image ? f.frame : shown.frame);
  return (
    <div className={`vn-slot ${f.role}`} style={{ "--n": count } as CSSProperties}>
      <img
        ref={(node) => {
          el.current = node;
          if (node) last.current = node;
        }}
        key={shown.swaps}
        className={`vn-sprite ${framed.className} ${motion}`}
        src={shown.src}
        alt={f.name}
        title={f.name}
        style={framed.style}
      />
    </div>
  );
}
