import type { CSSProperties } from "react";
import { describeLighting, isNeutral, NO_LIGHTING, percent, type Lighting } from "../../core/lighting";
import { NO_IMAGE } from "../../core/expressions";
import lacyUrl from "../../assets/test-images/lacy.png";
import forestUrl from "../../assets/test-images/forest.png";
import { useRelit } from "../relight";

/**
 * The two sprite-lighting sliders for one location picture (see core/lighting).
 * `onChange` fires while dragging, for the live preview; `onCommit` when the
 * slider is let go, which is when the setting is saved.
 */
export function LightSliders({
  value,
  onChange,
  onCommit,
  onFocus,
  label,
  follows = false,
  onFollow,
}: {
  value: Lighting;
  onChange: (l: Lighting) => void;
  onCommit: (l: Lighting) => void;
  /** Called when the person starts using these sliders, so the preview can follow them. */
  onFocus?: () => void;
  /** What the sliders are for, for screen readers: "the main image", "greattree". */
  label: string;
  /** A variant still following the main image's lighting (it has none of its own yet). */
  follows?: boolean;
  /** For a variant: drop its own lighting and follow the main image's again. Replaces Reset. */
  onFollow?: () => void;
}) {
  const row = (key: keyof Lighting, title: string, low: string, high: string) => (
    <label className={`light-slider ${key}`}>
      <span className="slider-head">
        <span>{title}</span>
        <span className="muted small">{percent(value[key])}</span>
      </span>
      <input
        type="range"
        min={-100}
        max={100}
        step={5}
        value={value[key]}
        onFocus={onFocus}
        onPointerDown={onFocus}
        onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
        onPointerUp={(e) => onCommit({ ...value, [key]: Number((e.target as HTMLInputElement).value) })}
        onKeyUp={(e) => onCommit({ ...value, [key]: Number((e.target as HTMLInputElement).value) })}
        onDoubleClick={() => {
          onChange({ ...value, [key]: 0 });
          onCommit({ ...value, [key]: 0 });
        }}
        aria-label={`${title} of sprites at ${label}`}
        aria-valuetext={`${percent(value[key])}, ${value[key] < 0 ? low : value[key] > 0 ? high : "as drawn"}`}
        title="Double-click to set it back to 0"
      />
      <span className="light-ends muted small" aria-hidden="true">
        <span>{low}</span>
        <span>{high}</span>
      </span>
    </label>
  );
  return (
    <div className="light-sliders" role="group" aria-label={`Sprite lighting at ${label}`}>
      <div className="light-sliders-head">
        <span className="small">
          <strong>Sprite lighting</strong> <span className="muted">{follows ? "Same as the main image" : describeLighting(value)}</span>
        </span>
        {/* Always laid out, so the sliders don't jump when it appears mid-drag. */}
        {onFollow ? (
          <button
            className={`ghost small-btn${follows ? " hidden" : ""}`}
            tabIndex={follows ? -1 : undefined}
            aria-hidden={follows || undefined}
            onClick={onFollow}
            title="Drop this variant's own lighting and use the main image's again"
          >
            Match main
          </button>
        ) : (
          <button
            className={`ghost small-btn${isNeutral(value) ? " hidden" : ""}`}
            tabIndex={isNeutral(value) ? -1 : undefined}
            aria-hidden={isNeutral(value) || undefined}
            onClick={() => {
              onChange(NO_LIGHTING);
              onCommit(NO_LIGHTING);
            }}
          >
            Reset
          </button>
        )}
      </div>
      {row("brightness", "Brightness", "Darker", "Brighter")}
      {row("warmth", "Warmth", "Cooler", "Warmer")}
    </div>
  );
}

/** Lacy is shown about 240px tall, so a picture twice that is sharp on any screen. */
const PREVIEW_SIDE = 640;

/** "Relighting…" over a stage while new lighting is being worked out or saved. */
export function RelightingNote({ on }: { on: boolean }) {
  return (
    <span className={`relighting${on ? " on" : ""}`} role="status" aria-hidden={!on}>
      Relighting…
    </span>
  );
}

/**
 * A small stage showing the test sprite (Lacy) in front of the picture being
 * edited, lit the way the Visual Novel view will light sprites there. With no
 * picture yet, she stands in the test forest.
 */
export function LightPreview({
  light,
  target,
  image,
  saving = false,
}: {
  light: Lighting;
  /** The picture whose lighting is shown: "the main image" or a variant's keyword. */
  target: string;
  /** That picture, or "" when it has none yet. */
  image: string;
  /** The sliders are being moved, or the change is being saved. */
  saving?: boolean;
}) {
  const lit = useRelit(lacyUrl, light, PREVIEW_SIDE);
  const shown = image && image !== NO_IMAGE ? image : "";
  const working = lit.busy || saving;
  return (
    <div className="light-preview">
      <div className="light-preview-stage" style={{ backgroundImage: `url("${shown || forestUrl}")` } as CSSProperties}>
        <img className="light-preview-sprite" src={lit.src} alt="Lacy, the test sprite" />
        <RelightingNote on={working} />
      </div>
      <div className="light-preview-info">
        <h2>Lighting preview</h2>
        <p className="muted small">
          Lacy stands in for your characters, in front of <strong>{target}</strong>
          {isNeutral(light) ? ", lit as drawn" : ` (${describeLighting(light).toLowerCase()})`}. Move a picture's sliders until she looks like she belongs
          there; only sprites change, never the background.
        </p>
        {!shown && <p className="muted small">This picture has no image yet, so she stands in the test forest.</p>}
      </div>
    </div>
  );
}
