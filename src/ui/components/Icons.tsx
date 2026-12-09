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

/** Rows: the Narrative cards list as a plain list. */
export function ListIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M5.5 4h8M5.5 8h8M5.5 12h8" />
      <path d="M2.5 4h.01M2.5 8h.01M2.5 12h.01" strokeWidth="2.2" />
    </Svg>
  );
}

/** Tiles: the Narrative cards list as a grid of pictures. */
export function TilesIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
    </Svg>
  );
}

/** A plus, for making something new. */
export function PlusIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M8 3v10M3 8h10" />
    </Svg>
  );
}

/** A framed picture with a hill and a sun: "attach a picture". */
export function PictureIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <circle cx="5.75" cy="6.5" r="1" />
      <path d="m2.5 12 3.8-3.6 2.4 2.2 2-1.8 2.8 2.7" />
    </Svg>
  );
}

/** A pen writing a line: "write my turn for me" (Impersonate). */
export function QuillIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M10.5 2.5 13.5 5.5 6 13H3v-3z" />
      <path d="M9 4l3 3" />
    </Svg>
  );
}

/** An arrow pointing up: send. */
export function SendIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M8 13V3.5M3.75 7.5 8 3.25l4.25 4.25" strokeWidth="1.9" />
    </Svg>
  );
}

/** A filled square: stop. */
export function StopIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="4.5" y="4.5" width="7" height="7" rx="1.2" fill="currentColor" stroke="none" />
    </Svg>
  );
}
