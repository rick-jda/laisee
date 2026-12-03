import type { ReactNode } from "react";

/** Small line icons drawn in the current text colour. */

type IconProps = { size?: number };

function Svg({ size = 16, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** A chevron pointing right (hide a pane to the right) or left (bring it back). */
export function ChevronIcon({ dir, size }: IconProps & { dir: "left" | "right" }) {
  return <Svg size={size}>{dir === "right" ? <path d="M6 3.5 10.5 8 6 12.5" /> : <path d="M10 3.5 5.5 8 10 12.5" />}</Svg>;
}

/** Three stacked dots: "more actions". */
export function MoreIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="3.5" r="0.6" fill="currentColor" />
      <circle cx="8" cy="8" r="0.6" fill="currentColor" />
      <circle cx="8" cy="12.5" r="0.6" fill="currentColor" />
    </Svg>
  );
}

/** Two sliders: the tone and mood switchers. */
export function SlidersIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M2.5 5h11M2.5 11h11" />
      <circle cx="6" cy="5" r="1.7" fill="var(--panel)" />
      <circle cx="10.5" cy="11" r="1.7" fill="var(--panel)" />
    </Svg>
  );
}
