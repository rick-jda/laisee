import { useId } from "react";
import { lightingMatrix, type Lighting } from "../../core/lighting";

/**
 * The SVG filter that relights sprites for a location (see core/lighting),
 * and the CSS `filter` that uses it. Render `filter` once inside the stage and
 * give each sprite `style={{ filter: css }}` (or join it with other filters).
 * Only the sprite's own pixels change: see-through parts stay see-through and
 * the background is never touched.
 */
export function useSpriteLight(light: Lighting | null | undefined): { filter: React.ReactNode; css: string } {
  const id = `sprite-light-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const values = lightingMatrix(light);
  if (!values) return { filter: null, css: "" };
  return {
    filter: (
      <svg className="sprite-light-defs" width="0" height="0" aria-hidden="true" focusable="false">
        <filter id={id} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={values} />
        </filter>
      </svg>
    ),
    css: `url(#${id})`,
  };
}
