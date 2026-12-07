import { useMemo } from "react";
import { branchSpot } from "../../core/branches";
import { useStore } from "../store";

/** A small fork mark for branches. */
export function BranchIcon() {
  return (
    <svg className="branch-icon" width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M5 3v6.5a3 3 0 0 0 3 3h3M5 9.5V13M11 12.5a1.5 1.5 0 1 0 0-.01M5 3a1.5 1.5 0 1 0 0-.01" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** "‹ 2 / 3 branches ›" on a message where the story forks; nothing where it doesn't. */
export function BranchSwitcher({ siblings, id, busy, onSwitch }: { siblings: string[]; id: string; busy: boolean; onSwitch: (direction: -1 | 1) => void }) {
  if (siblings.length < 2) return null;
  const i = Math.max(0, siblings.indexOf(id));
  return (
    <span className="swipes branches" title="The story forks here. Each branch keeps its own messages, scene and chronicle.">
      <button className="ghost" disabled={busy || i === 0} onClick={() => onSwitch(-1)} aria-label="Previous branch">
        ‹
      </button>
      <span className="muted small">
        <BranchIcon /> {i + 1} / {siblings.length} branches
      </span>
      <button className="ghost" disabled={busy || i === siblings.length - 1} onClick={() => onSwitch(1)} aria-label="Next branch">
        ›
      </button>
    </span>
  );
}

/** The switcher for a message, worked out from the open story's messages. */
export function MessageBranches({ id, busy }: { id: string; busy: boolean }) {
  const allMessages = useStore((s) => s.allMessages);
  const spot = useMemo(() => branchSpot(id, allMessages), [id, allMessages]);
  return <BranchSwitcher siblings={spot.siblings} id={id} busy={busy} onSwitch={(d) => void useStore.getState().switchBranch(id, d)} />;
}
