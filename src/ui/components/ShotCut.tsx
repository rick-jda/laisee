import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { DynamicShot } from "../../core/cards/types";
import { focusOf, type ShotShape } from "../../core/dynamicShots";

/**
 * The slice each shape cuts from a shot's picture, in shares of the slice's box.
 * The picture always covers the whole box (see .shot-cut), so whatever the shape,
 * it only ever shows the picture itself, never anything past its edges.
 * The triangle is a fixed, slanted wedge, the same shape and angle every time.
 */
const TRIANGLE = [
  [0, 0.04],
  [1, 0],
  [0.36, 1],
] as const;

/** The outline drawn round each shape, in a 100 × 100 box stretched over the slice. */
function outline(shape: ShotShape) {
  if (shape === "circle") return <circle cx="50" cy="50" r="49.4" />;
  if (shape === "square") return <rect x="0.6" y="0.6" width="98.8" height="98.8" />;
  return <polygon points={TRIANGLE.map(([x, y]) => `${x * 100},${y * 100}`).join(" ")} />;
}

const CLIP: Record<ShotShape, string> = {
  triangle: `polygon(${TRIANGLE.map(([x, y]) => `${x * 100}% ${y * 100}%`).join(", ")})`,
  circle: "circle(50% at 50% 50%)",
  square: "none",
};

/**
 * One Dynamic Shot cut to its shape: the picture fills the slice's box (cropped,
 * never shrunk to leave a gap), centred on the shot's focus point, and the box is
 * cut to a triangle, circle or square with a thin light outline.
 */
export function ShotCut({ shot, shape, className = "", label, style }: { shot: Pick<DynamicShot, "image" | "focus">; shape: ShotShape; className?: string; label?: string; style?: CSSProperties }) {
  const f = focusOf(shot);
  return (
    <div className={`shot-cut ${shape} ${className}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} style={style}>
      <div
        className="shot-picture"
        style={{ backgroundImage: `url("${shot.image}")`, backgroundPosition: `${f.x * 100}% ${f.y * 100}%`, clipPath: CLIP[shape] === "none" ? undefined : CLIP[shape] }}
      />
      <svg className="shot-outline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {outline(shape)}
      </svg>
    </div>
  );
}

/**
 * The editor's preview of a shot: drag the picture to choose what the slice
 * shows. Calls onFocus with the new focus point when the drag ends.
 */
export function ShotFocusPreview({ shot, shape, onFocus }: { shot: Pick<DynamicShot, "image" | "focus">; shape: ShotShape; onFocus: (focus: { x: number; y: number }) => void }) {
  const [live, setLive] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number }; w: number; h: number } | null>(null);
  const at = live ?? focusOf(shot);
  useEffect(() => setLive(null), [shot.focus?.x, shot.focus?.y]);

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, from: at, w: r.width, h: r.height };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // Dragging the picture right shows more of its left side, so the focus moves the other way.
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    setLive({ x: clamp(d.from.x - (e.clientX - d.x) / d.w), y: clamp(d.from.y - (e.clientY - d.y) / d.h) });
  }, []);
  const up = () => {
    if (drag.current && live) onFocus({ x: Math.round(live.x * 1000) / 1000, y: Math.round(live.y * 1000) / 1000 });
    drag.current = null;
  };
  const nudge = (dx: number, dy: number) => {
    const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
    onFocus({ x: clamp(at.x + dx), y: clamp(at.y + dy) });
  };

  return (
    <div
      className="shot-preview"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      tabIndex={0}
      role="group"
      aria-label="What the slice shows. Drag the picture, or use the arrow keys."
      title="Drag to choose what the slice shows"
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.02;
        const keys: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
        const k = keys[e.key];
        if (!k) return;
        e.preventDefault();
        nudge(k[0], k[1]);
      }}
    >
      <ShotCut shot={{ ...shot, focus: at }} shape={shape} />
    </div>
  );
}
