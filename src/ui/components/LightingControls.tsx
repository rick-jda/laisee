import type { CSSProperties } from "react";
import { describeLighting, isNeutral, NO_LIGHTING, percent, type Lighting } from "../../core/lighting";
import { NO_IMAGE } from "../../core/expressions";
import forestUrl from "../../assets/test-images/forest.png";
import lacyUrl from "../../assets/test-images/lacy.png";
import { useSpriteLight } from "./SpriteLight";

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
}: {
  value: Lighting;
  onChange: (l: Lighting) => void;
  onCommit: (l: Lighting) => void;
  /** Called when the person starts using these sliders, so the preview can follow them. */
  onFocus?: () => void;
  /** What the sliders are for, for screen readers: "the main image", "greattree". */
  label: string;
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
          <strong>Sprite lighting</strong> <span className="muted">{describeLighting(value)}</span>
        </span>
        {/* Always laid out, so the sliders don't jump when it appears mid-drag. */}
        {(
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

/** A picture the preview can stand Lacy in front of. */
export interface PreviewBackground {
  key: string;
  label: string;
  image: string;
}

/** The test background that ships with the app, so the sliders can be tried before a location has pictures. */
export const TEST_BACKGROUND: PreviewBackground = { key: "test:forest", label: "Test forest", image: forestUrl };

/**
 * A small stage showing the test sprite (Lacy) in front of a background, lit
 * the way the Visual Novel view will light sprites there.
 */
export function LightPreview({
  light,
  target,
  backgrounds,
  background,
  onBackground,
}: {
  light: Lighting;
  /** The picture whose lighting is shown: "Main image" or a variant's keyword. */
  target: string;
  backgrounds: PreviewBackground[];
  background: string;
  onBackground: (key: string) => void;
}) {
  const lit = useSpriteLight(light);
  const bg = backgrounds.find((b) => b.key === background) ?? TEST_BACKGROUND;
  const shown = bg.image && bg.image !== NO_IMAGE ? bg.image : "";
  return (
    <div className="light-preview">
      <div className="light-preview-stage" style={shown ? ({ backgroundImage: `url("${shown}")` } as CSSProperties) : undefined}>
        {lit.filter}
        <img className="light-preview-sprite" src={lacyUrl} alt="Lacy, the test sprite" style={lit.css ? ({ "--sprite-light": lit.css } as CSSProperties) : undefined} />
      </div>
      <div className="light-preview-info">
        <h2>Lighting preview</h2>
        <p className="muted small">
          Lacy stands in for your characters. She shows the lighting of <strong>{target}</strong>
          {isNeutral(light) ? ", which is as drawn" : ` (${describeLighting(light).toLowerCase()})`}. Move any picture's sliders to preview it here; only
          sprites change, never the background.
        </p>
        <label className="stack">
          <span className="small muted">Background</span>
          <select value={bg.key} onChange={(e) => onBackground(e.target.value)}>
            {backgrounds.map((b) => (
              <option key={b.key} value={b.key}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
