import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import {
  autoFrame,
  autoHead,
  CROP_MAX,
  DISTANCE_MAX,
  DISTANCE_MIN,
  frameLayout,
  HEAD_MAX,
  HEAD_MIN,
  headCrop,
  HORIZON,
  NO_FRAME,
  SIZE_MAX,
  SIZE_MIN,
  tidyFrame,
  tidyHead,
  type HeadCrop,
  type SpriteFrame,
} from "../../core/framing";
import { framedPicture } from "./VnFigures";
import { headPictureStyle } from "./HeadIcon";
import { findFigure } from "../figureBox";
import forestUrl from "../../assets/test-images/forest.png";

/** Another sprite to stand beside the one being framed, to match heights against. */
export interface FrameCompare {
  key: string;
  label: string;
  image: string;
  frame: SpriteFrame | null;
}

/** Where the sprite to compare with stands: to the left, in frame heights. */
const BESIDE = -0.55;
/** The share of the stage height a sprite's slot takes (as on the Visual Novel stage). */
const SLOT = 0.94;

type Edge = "top" | "right" | "bottom" | "left";

/**
 * The framing preview for one sprite picture (see core/framing): a black
 * stage with white composition lines, the same shape as a sprite's place on
 * the Visual Novel stage, where the picture can be moved, zoomed and cropped,
 * and set back to the distance it should stand from the camera. Another
 * sprite can stand beside it, framed its own way, to match heights against.
 *
 * Nothing is saved until Save; Cancel or Escape leaves the framing as it was.
 */
export function SpriteFraming({
  name,
  label,
  image,
  value,
  follows,
  compares,
  onSave,
  onSaveAll,
  onClose,
}: {
  /** Whose sprite: "Lacy". */
  name: string;
  /** Which picture: "main sprite", "angry". */
  label: string;
  image: string;
  /** The framing it stands with now: its own, or for a variant following the main sprite, the main sprite's. */
  value: SpriteFrame | null;
  /** For a variant: whether it follows the main sprite's framing (it has none of its own). Undefined for the main sprite. */
  follows?: boolean;
  compares: FrameCompare[];
  /** Saves the framing; null removes it (a variant then follows the main sprite again). */
  onSave: (frame: SpriteFrame | null) => void;
  /** Gives this framing to every sprite of the owner (main and variants), when there's more than one. */
  onSaveAll?: (frame: SpriteFrame) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<SpriteFrame>(() => tidyFrame(value ?? NO_FRAME));
  // Whether the draft is (still) the main sprite's, for a variant that follows it.
  const [following, setFollowing] = useState(!!follows);
  const [cropping, setCropping] = useState(false);
  // The head icon's square, shown on the picture while it's being set.
  const [heading, setHeading] = useState(false);
  // Whether the head was set here; a variant saved without touching it keeps following the main sprite's.
  const [headTouched, setHeadTouched] = useState(false);
  const [beside, setBeside] = useState(() => compares[0]?.key ?? "");
  // What stands behind the stage: black, as the spec asks, or the test forest to see the sprite in a scene.
  const [behind, setBehind] = useState<"black" | "forest">("black");
  const [autoNote, setAutoNote] = useState("");
  const [autoBusy, setAutoBusy] = useState(false);
  const runAuto = async () => {
    setAutoBusy(true);
    const found = await findFigure(image);
    setAutoBusy(false);
    if (!found) {
      setAutoNote(`Auto needs a see-through background to find ${name}'s edges. Frame this one by hand.`);
      return;
    }
    setAutoNote("");
    change({ ...autoFrame(found.box, found.aspect), head: draft.head });
  };
  const runAutoHead = async () => {
    setAutoBusy(true);
    const found = await findFigure(image);
    setAutoBusy(false);
    if (!found) {
      setAutoNote(`Auto head needs a see-through background to find ${name}'s edges. Move the square by hand.`);
      return;
    }
    setAutoNote("");
    changeHead(autoHead(found.box));
  };
  const [aspect, setAspect] = useState(0);
  const slot = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const isVariant = follows !== undefined;

  const change = (next: SpriteFrame) => {
    setDraft(tidyFrame(next));
    setFollowing(false);
  };
  /** Sets the head icon's square; null goes back to the default, the top third. */
  const changeHead = (head: HeadCrop | null) => {
    const { head: _old, ...rest } = latest.current;
    change(head ? { ...rest, head: tidyHead(head) } : rest);
    setHeadTouched(true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Scrolling over the stage zooms. Added by hand so it can stop the page scrolling too.
  const latest = useRef(draft);
  latest.current = draft;
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const f = latest.current;
      change({ ...f, size: f.size * Math.exp(-e.deltaY * 0.0015) });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Follows a drag from a pointer press, calling `move` with how far it has gone in pixels. */
  const drag = (e: ReactPointerEvent, move: (dx: number, dy: number, slotHeight: number) => void) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const h = slot.current?.clientHeight ?? 0;
    if (!h) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => move(ev.clientX - x0, ev.clientY - y0, h);
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  const startMove = (e: ReactPointerEvent) => {
    const f0 = draft;
    const tall = frameLayout(f0).height;
    // Sideways in frame heights (undoing the shrink of distance); up as a share of the picture.
    drag(e, (dx, dy, h) => change({ ...f0, x: f0.x + (dx / h) * f0.distance, y: f0.y - dy / (h * tall) }));
  };

  const startCrop = (edge: Edge) => (e: ReactPointerEvent) => {
    const f0 = draft;
    const tall = frameLayout(f0).height;
    drag(e, (dx, dy, h) => {
      const picH = h * tall;
      const picW = picH * (aspect || 0.5);
      const c = { ...f0.crop };
      if (edge === "top") c.top = clampCrop(f0.crop.top + dy / picH);
      if (edge === "bottom") c.bottom = clampCrop(f0.crop.bottom - dy / picH);
      if (edge === "left") c.left = clampCrop(f0.crop.left + dx / picW);
      if (edge === "right") c.right = clampCrop(f0.crop.right - dx / picW);
      change({ ...f0, crop: c });
    });
  };

  const startHeadMove = (e: ReactPointerEvent) => {
    const h0 = headCrop(draft);
    const tall = frameLayout(draft).height;
    drag(e, (dx, dy, h) => {
      const picH = h * tall;
      const picW = picH * (aspect || 0.5);
      changeHead({ ...h0, x: h0.x + dx / picW, y: h0.y + dy / picH });
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const f = draft;
    const moves: Record<string, () => SpriteFrame> = {
      ArrowLeft: () => ({ ...f, x: f.x - step }),
      ArrowRight: () => ({ ...f, x: f.x + step }),
      ArrowUp: () => ({ ...f, y: f.y + step }),
      ArrowDown: () => ({ ...f, y: f.y - step }),
      "+": () => ({ ...f, size: f.size * (1 + step * 2) }),
      "=": () => ({ ...f, size: f.size * (1 + step * 2) }),
      "-": () => ({ ...f, size: f.size / (1 + step * 2) }),
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    change(m());
  };

  const own = framedPicture(draft);
  // While cropping, the whole picture shows, the cut parts dimmed by the crop window.
  const pictureStyle: CSSProperties = cropping ? { ...own.style, clipPath: undefined } : own.style;
  const other = compares.find((c) => c.key === beside);
  const otherPicture = other ? framedPicture(other.frame ?? NO_FRAME) : null;
  const c = draft.crop;
  const pct = (n: number) => `${n * 100}%`;
  const head = headCrop(draft);
  // The head square's width as a share of the picture's width (it's square in pixels).
  const headWide = aspect > 0 ? head.size / aspect : head.size;

  // Composition lines, as shares of the stage: the frame's top, its thirds (the upper one is the horizon), the floor.
  const top = (1 - SLOT) * 100;
  const third = (k: number) => top + (SLOT * 100 * k) / 3;
  const horizon = 100 - SLOT * HORIZON * 100;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog framing-dialog" role="dialog" aria-modal="true" aria-label={`Frame ${name}'s ${label}`} onClick={(e) => e.stopPropagation()}>
        <header className="dialog-head">
          <h2>
            Frame {name}'s {label}
          </h2>
          <button className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="dialog-body">
          <p className="muted small framing-intro">
            This is how {name} stands on the Visual Novel stage. Drag the sprite to move it, scroll or use Size to zoom, and Crop to cut away its edges. Set
            Distance to where {name} stands from the camera: further back is smaller, with the feet nearer the horizon. Give characters of the same height the
            same size, and stand someone beside {name} to check.
          </p>
          <div
            ref={stage}
            className={`framing-stage ${cropping ? "cropping" : ""} behind-${behind}`}
            style={behind === "forest" ? ({ backgroundImage: `url("${forestUrl}")` } as CSSProperties) : undefined}
            tabIndex={0}
            onKeyDown={onKeyDown}
            aria-label={`Framing stage. Arrow keys move ${name}; plus and minus change the size.`}
          >
            <div className="framing-slot" ref={slot}>
              {other && otherPicture && (
                <img
                  className={`vn-sprite framing-beside ${otherPicture.className}`}
                  style={{ ...otherPicture.style, "--fx": BESIDE } as CSSProperties}
                  src={other.image}
                  alt={other.label}
                  title={other.label}
                  draggable={false}
                />
              )}
              <img
                className={`vn-sprite framing-picture ${own.className || "framed"}`}
                style={pictureStyle}
                src={image}
                alt={`${name}, ${label}`}
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalHeight) setAspect(img.naturalWidth / img.naturalHeight);
                }}
                onPointerDown={cropping ? undefined : startMove}
              />
              {heading && !cropping && aspect > 0 && (
                <div className="vn-sprite framed framing-cropbox" style={{ ...own.style, clipPath: undefined, aspectRatio: String(aspect) }}>
                  <div
                    className="framing-cropwin framing-headwin"
                    style={{ top: pct(head.y), height: pct(head.size), left: pct(head.x - headWide / 2), width: pct(headWide) }}
                    onPointerDown={startHeadMove}
                    title="Drag to move the head icon's square"
                  />
                </div>
              )}
              {cropping && aspect > 0 && (
                <div className="vn-sprite framed framing-cropbox" style={{ ...own.style, clipPath: undefined, aspectRatio: String(aspect) }}>
                  <div className="framing-cropwin" style={{ top: pct(c.top), right: pct(c.right), bottom: pct(c.bottom), left: pct(c.left) }} onPointerDown={startMove}>
                    {(["top", "right", "bottom", "left"] as Edge[]).map((edge) => (
                      <span key={edge} className={`framing-handle ${edge}`} onPointerDown={startCrop(edge)} title={`Drag to crop the ${edge}`} />
                    ))}
                  </div>
                </div>
              )}
            </div>
            <svg className="framing-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              {[100 / 3, 200 / 3].map((x) => (
                <line key={x} x1={x} x2={x} y1={0} y2={100} />
              ))}
              <line className="centre" x1={50} x2={50} y1={0} y2={100} />
              <line className="frame-top" x1={0} x2={100} y1={top} y2={top} />
              <line className="horizon" x1={0} x2={100} y1={horizon} y2={horizon} />
              <line x1={0} x2={100} y1={third(2)} y2={third(2)} />
              <line className="floor" x1={0} x2={100} y1={99.7} y2={99.7} />
              {Array.from({ length: 9 }, (_, i) => {
                const y = 100 - (SLOT * 100 * (i + 1)) / 10;
                return <line key={i} className="tick" x1={0} x2={i === 4 ? 2.4 : 1.4} y1={y} y2={y} />;
              })}
            </svg>
            <span className="framing-label" style={{ top: `${top}%` }}>
              Full height
            </span>
            <span className="framing-label" style={{ top: `${horizon}%` }}>
              Horizon
            </span>
            <span className="framing-label floor" style={{ bottom: 0 }}>
              Floor
            </span>
          </div>

          <div className="framing-controls">
            <ScaleSlider
              label="Size"
              readout={`${Math.round(draft.size * 100)}% of the stage`}
              position={sizeToPos(draft.size)}
              onPosition={(p) => change({ ...draft, size: posToSize(p) })}
              home={sizeToPos(1)}
              // Size is typed as itself, a percent of the stage's height, so 38 means 38% tall.
              field={{
                value: Math.round(draft.size * 1000) / 10,
                min: SIZE_MIN * 100,
                max: SIZE_MAX * 100,
                set: (n) => change({ ...draft, size: n / 100 }),
                label: "Size in percent of the stage's height",
              }}
            />
            <ScaleSlider
              label="Distance"
              readout={draft.distance === 1 ? "Front of the stage" : `${draft.distance.toFixed(2).replace(/0$/, "")}× as far`}
              position={(draft.distance - DISTANCE_MIN) / (DISTANCE_MAX - DISTANCE_MIN)}
              onPosition={(p) => change({ ...draft, distance: DISTANCE_MIN + p * (DISTANCE_MAX - DISTANCE_MIN) })}
              home={0}
            />
            {autoNote && <p className="field-note warn framing-auto-note">{autoNote}</p>}
            {heading && (
              <div className="framing-head" role="group" aria-label="Head icon">
                <div className="head-icon framing-head-preview" role="img" aria-label={`${name}'s head icon`}>
                  <img className="head-picture" src={image} alt="" draggable={false} style={headPictureStyle(head)} />
                </div>
                <div className="framing-head-sliders">
                  <ScaleSlider
                    label="Size"
                    readout={draft.head ? `${Math.round(head.size * 100)}% tall` : "Top third"}
                    position={(head.size - HEAD_MIN) / (HEAD_MAX - HEAD_MIN)}
                    onPosition={(p) => changeHead({ ...head, size: HEAD_MIN + p * (HEAD_MAX - HEAD_MIN) })}
                    home={(1 / 3 - HEAD_MIN) / (HEAD_MAX - HEAD_MIN)}
                    // Typed as itself, a percent of the picture's height.
                    field={{
                      value: Math.round(head.size * 1000) / 10,
                      min: HEAD_MIN * 100,
                      max: HEAD_MAX * 100,
                      set: (n) => changeHead({ ...head, size: n / 100 }),
                      label: "Head size in percent of the picture's height",
                      unit: "of the picture's height",
                    }}
                  />
                  <ScaleSlider
                    label="Up/down"
                    readout={`Top ${Math.round(head.y * 100)}% down`}
                    position={head.y}
                    onPosition={(p) => changeHead({ ...head, y: p })}
                    home={0}
                  />
                  <ScaleSlider
                    label="Left/right"
                    readout={`Middle ${Math.round(head.x * 100)}% across`}
                    position={head.x}
                    onPosition={(p) => changeHead({ ...head, x: p })}
                    home={0.5}
                  />
                </div>
              </div>
            )}
            {cropping && (
              <div className="framing-crops" role="group" aria-label="Crop">
                {(["top", "bottom", "left", "right"] as Edge[]).map((edge) => (
                  <ScaleSlider
                    key={edge}
                    label={edge[0]!.toUpperCase() + edge.slice(1)}
                    readout={`${Math.round(c[edge] * 1000) / 10}% cut`}
                    position={c[edge] / CROP_MAX}
                    onPosition={(p) => change({ ...draft, crop: { ...c, [edge]: p * CROP_MAX } })}
                    home={0}
                  />
                ))}
              </div>
            )}
            <div className="framing-buttons">
              <button
                className="primary"
                disabled={autoBusy}
                onClick={() => void runAuto()}
                title={`Centre ${name}, head at the same height as every other auto-framed sprite, feet on the floor`}
              >
                {autoBusy ? "Finding…" : "Auto"}
              </button>
              <button
                className={cropping ? "on" : ""}
                aria-pressed={cropping}
                onClick={() => {
                  setCropping((v) => !v);
                  setHeading(false);
                }} title="Drag the edges of the picture to cut them away">
                {cropping ? "Done cropping" : "Crop"}
              </button>
              <button className="ghost" onClick={() => change({ ...draft, crop: NO_FRAME.crop })} disabled={!c.top && !c.right && !c.bottom && !c.left}>
                Uncrop
              </button>
              <button className="ghost" onClick={() => change({ ...draft, x: 0 })} disabled={draft.x === 0} title="Back to the middle of its place">
                Centre
              </button>
              <button className="ghost" onClick={() => change({ ...draft, y: 0 })} disabled={draft.y === 0} title="The bottom of the picture back on the floor">
                Picture on floor
              </button>
              <button className="ghost" onClick={() => change({ ...NO_FRAME, head: draft.head })} title="Fitted to the stage, as an unframed sprite (the head icon stays as set)">
                Reset
              </button>
              <button
                className={heading ? "on" : ""}
                aria-pressed={heading}
                onClick={() => {
                  setHeading((v) => !v);
                  setCropping(false);
                }}
                title={`The square of ${name}'s sprite shown as a small portrait in the text box when they speak`}
              >
                {heading ? "Done with head icon" : "Head icon"}
              </button>
              {heading && (
                <>
                  <button className="ghost" disabled={autoBusy} onClick={() => void runAutoHead()} title={`The top third of ${name}'s figure, found by the see-through background`}>
                    Auto head
                  </button>
                  <button className="ghost" disabled={!draft.head} onClick={() => changeHead(null)} title="Back to the default: the top third of the picture">
                    Top third
                  </button>
                </>
              )}
            </div>
            <div className="framing-row">
              <label className="framing-beside-pick">
                <span className="small muted">Stand beside</span>
                <select value={beside} onChange={(e) => setBeside(e.target.value)}>
                  <option value="">Nobody</option>
                  {compares.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <span className="framing-behind" role="group" aria-label="Behind the stage">
                <span className="small muted">Behind</span>
                <span className="segmented">
                  <button className={behind === "black" ? "on" : ""} aria-pressed={behind === "black"} onClick={() => setBehind("black")}>
                    Black
                  </button>
                  <button className={behind === "forest" ? "on" : ""} aria-pressed={behind === "forest"} onClick={() => setBehind("forest")} title="The test forest, to see the sprite in a scene">
                    Forest
                  </button>
                </span>
              </span>
              <span className="muted small framing-readout">
                {isVariant && following ? "Framed like the main sprite until you change it. " : ""}Sliders snap to every 10%; hold Shift to drag freely. Type an exact value in the boxes: Size in percent of the stage's height (20–400), the others 0–100% along their scale. Arrow keys move, + and − resize.
              </span>
            </div>
          </div>
        </div>
        <footer className="framing-foot">
          {isVariant && (
            <button
              className="ghost"
              disabled={follows && following}
              onClick={() => {
                onSave(null);
                onClose();
              }}
              title="Drop this sprite's own framing and stand like the main sprite"
            >
              Match main sprite
            </button>
          )}
          <span className="spacer" />
          {onSaveAll && (
            <button
              className="ghost"
              onClick={() => {
                onSaveAll(draft);
                onClose();
              }}
              title={`Save this framing for every one of ${name}'s sprites, so they all match`}
            >
              Save for all {name}'s sprites
            </button>
          )}
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary"
            onClick={() => {
              // A variant left following the main sprite keeps following it, and one whose head
              // wasn't set here keeps the main sprite's head (the head is set once per character).
              if (!(isVariant && following)) {
                if (isVariant && !headTouched) {
                  const { head: _h, ...rest } = draft;
                  onSave(rest);
                } else onSave(draft);
              }
              onClose();
            }}
          >
            Save
          </button>
        </footer>
      </div>
    </div>
  );
}

const clampCrop = (n: number) => Math.max(0, Math.min(CROP_MAX, n));

/** Size on a log scale, so halving and doubling take the same slider travel. */
const LOG_MIN = Math.log(SIZE_MIN);
const LOG_SPAN = Math.log(SIZE_MAX) - LOG_MIN;
const sizeToPos = (size: number) => (Math.log(size) - LOG_MIN) / LOG_SPAN;
const posToSize = (p: number) => Math.exp(LOG_MIN + p * LOG_SPAN);

/** Snap ticks every this much of a scale. */
const TICK = 0.1;
/** How close the handle must come to a tick to snap onto it. */
const SNAP = 0.015;

/** A position snapped onto the nearest tick (or the scale's home) when it's close enough. */
export function snapPosition(p: number, home: number): number {
  const tick = Math.round(p / TICK) * TICK;
  if (Math.abs(p - home) <= SNAP) return home;
  if (Math.abs(p - tick) <= SNAP) return Math.round(tick * 1000) / 1000;
  return p;
}

const toPct = (p: number) => Math.round(Math.max(0, Math.min(1, p)) * 1000) / 10;

/**
 * One of the framing scales: a slider with tick marks every 10% that the
 * handle snaps onto (hold Shift for a free drag), plus a field to type an
 * exact place on the scale, 0 to 100%, so the same value can be given to
 * every comparable sprite. Double-click the slider to send it home.
 */
function ScaleSlider({
  label,
  readout,
  position,
  onPosition,
  home,
  field,
}: {
  label: string;
  /** The setting in its own terms: "145% of the stage". */
  readout: string;
  /** Where the setting sits on the scale, 0 to 1. */
  position: number;
  onPosition: (p: number) => void;
  /** Where double-click returns to (and a tick it also snaps onto): size 100%, the front of the stage, no crop. */
  home: number;
  /** The typed value in the setting's own percent, in place of a place on the scale (Size). */
  field?: { value: number; min: number; max: number; set: (n: number) => void; label: string; unit?: string };
}) {
  const free = useRef(false);
  const [typed, setTyped] = useState<string | null>(null);
  const shown = field ? field.value : toPct(position);
  const commit = () => {
    if (typed === null) return;
    const n = Number(typed.replace(/[%\s]/g, "").replace(",", "."));
    if (typed.trim() && Number.isFinite(n)) {
      if (field) field.set(Math.max(field.min, Math.min(field.max, n)));
      else onPosition(Math.max(0, Math.min(100, n)) / 100);
    }
    setTyped(null);
  };
  const ticks = Array.from({ length: Math.round(1 / TICK) + 1 }, (_, i) => i * TICK);
  return (
    <div className="framing-slider">
      <span className="slider-head">
        <span>{label}</span>
        <span className="muted small">{readout}</span>
      </span>
      <div className="scale-row">
        <div className="scale-track">
          <input
            type="range"
            min={0}
            max={1}
            step={0.001}
            value={position}
            onPointerDown={(e) => (free.current = e.shiftKey)}
            onPointerMove={(e) => (free.current = e.shiftKey)}
            onKeyDown={() => (free.current = true)}
            onChange={(e) => {
              const p = Number(e.target.value);
              onPosition(free.current ? p : snapPosition(p, home));
            }}
            onDoubleClick={() => onPosition(home)}
            aria-label={label}
            aria-valuetext={readout}
            title="Snaps to every 10%. Hold Shift to drag freely; double-click to reset."
          />
          <span className="scale-ticks" aria-hidden>
            {ticks.map((t) => (
              <span key={t} className={`scale-tick${t === 0.5 ? " mid" : ""}`} style={{ left: `${t * 100}%` }} />
            ))}
            {!ticks.some((t) => Math.abs(t - home) < 0.001) && <span className="scale-tick home" style={{ left: `${home * 100}%` }} title="Default" />}
          </span>
        </div>
        <label className="scale-field">
          <input
            type="text"
            inputMode="decimal"
            value={typed ?? String(shown)}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={String(shown)}
            // Focusing clears the field for a fresh number; leaving it empty keeps the value.
            onFocus={() => setTyped("")}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") {
                e.stopPropagation();
                setTyped(null);
              }
            }}
            aria-label={field ? field.label : `${label}, place on the scale in percent`}
            title={field ? `${field.min}–${field.max}% ${field.unit ?? "of the stage's height"}` : "0–100% along the scale"}
          />
          <span className="muted small">%</span>
        </label>
      </div>
    </div>
  );
}
