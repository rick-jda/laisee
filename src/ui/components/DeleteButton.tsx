import { useEffect, useState } from "react";

/** Deletes on the second click, so a stray click can't lose a message. */
export function DeleteButton({ onDelete, disabled }: { onDelete: () => void; disabled: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={`ghost ${armed ? "danger" : ""}`} disabled={disabled} onClick={() => (armed ? onDelete() : setArmed(true))}>
      {armed ? "Really delete?" : "Delete"}
    </button>
  );
}
