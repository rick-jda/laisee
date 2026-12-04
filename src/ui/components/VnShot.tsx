import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { FiredShot, ShotShape } from "../../core/dynamicShots";
import { ShotCut } from "./ShotCut";

/**
 * A Dynamic Shot on the Visual Novel stage: the scene behind is darkened a
 * little and the shot cuts in over it, then fades away when `shot` turns null
 * (the player's next prompt, a Continue, another version being written).
 * `onFire` is told when a new shot cuts in; one already showing when the stage
 * opened doesn't count, and doesn't animate.
 */
export function VnShot({ shot, shape, fadeMs, onFire }: { shot: FiredShot | null; shape: ShotShape; fadeMs: number; onFire?: () => void }) {
  const key = shot ? `${shot.messageId}:${shot.shot.id}` : "";
  const [opening] = useState(key);
  const [shown, setShown] = useState<{ key: string; shot: FiredShot; leaving: boolean; enter: boolean } | null>(() => (shot ? { key, shot, leaving: false, enter: false } : null));
  const fire = useRef(onFire);
  fire.current = onFire;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    clearTimeout(timer.current);
    if (shot) {
      setShown((s) => (s && s.key === key && !s.leaving ? s : { key, shot, leaving: false, enter: key !== opening }));
      if (key !== opening) fire.current?.();
      return;
    }
    if (!fadeMs) {
      setShown(null);
      return;
    }
    setShown((s) => (s ? { ...s, leaving: true } : s));
    timer.current = setTimeout(() => setShown(null), fadeMs + 50);
    // Only when the shot itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!shown) return null;
  const motion = shown.leaving ? "leaving" : shown.enter && fadeMs ? "entering" : "";
  return (
    <div className={`vn-shot ${motion}`} style={{ "--vn-fade": `${Math.max(fadeMs, 1)}ms` } as CSSProperties}>
      <div className="vn-shot-dim" />
      <ShotCut key={shown.key} shot={shown.shot.shot} shape={shape} className="vn-shot-cut" label={`${shown.shot.owner}: ${shown.shot.shot.name || "Dynamic Shot"}`} />
    </div>
  );
}
