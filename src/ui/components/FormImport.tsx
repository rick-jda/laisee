import { useEffect, useRef, useState } from "react";

/** One picture (or shot) that can be copied from another form. */
export interface ImportItem {
  key: string;
  label: string;
  image: string;
  /** A short note beside it, such as "replaces this form's". */
  note?: string;
}

/** A form to copy from: the default form or another Form, with what it has. */
export interface ImportSource {
  id: string;
  label: string;
  items: ImportItem[];
}

/**
 * The "Import from another form" popup on a Form's (or the default form's)
 * Expressions, Sprites and Dynamic Shots pages: pick a form, tick what to
 * copy, and Import. Copies are the target's own from then on; editing one
 * doesn't change the other.
 */
export function FormImportDialog({
  title,
  sources,
  onImport,
  onClose,
}: {
  title: string;
  sources: ImportSource[];
  onImport: (sourceId: string, keys: string[]) => Promise<void> | void;
  onClose: () => void;
}) {
  const [from, setFrom] = useState(() => (sources.find((s) => s.items.length) ?? sources[0])?.id ?? "");
  const source = sources.find((s) => s.id === from);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const items = source?.items ?? [];
  const toggle = (k: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const all = items.length > 0 && items.every((i) => picked.has(i.key));
  const chosen = items.filter((i) => picked.has(i.key)).map((i) => i.key);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog form-import-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header className="dialog-head">
          <h2>{title}</h2>
          <button ref={closeBtn} className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="dialog-body">
          <label className="stack">
            From
            <select
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPicked(new Set());
              }}
            >
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} ({s.items.length})
                </option>
              ))}
            </select>
          </label>
          {items.length === 0 ? (
            <p className="muted">Nothing to import from {source?.label ?? "that form"}.</p>
          ) : (
            <>
              <div className="row">
                <button className="small-btn" onClick={() => setPicked(all ? new Set() : new Set(items.map((i) => i.key)))}>
                  {all ? "Clear all" : "Select all"}
                </button>
                <span className="muted small">Copies become this form's own: changing one later doesn't change the other.</span>
              </div>
              <ul className="form-import-list">
                {items.map((i) => (
                  <li key={i.key}>
                    <label className={`form-import-item ${picked.has(i.key) ? "on" : ""}`}>
                      <input type="checkbox" checked={picked.has(i.key)} onChange={() => toggle(i.key)} />
                      {i.image ? <img src={i.image} alt="" /> : <span className="form-import-none">No image</span>}
                      <span className="form-import-label">
                        <code>{i.label}</code>
                        {i.note && <span className="muted small">{i.note}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="row form-import-actions">
            <button onClick={onClose}>Cancel</button>
            <button
              className="primary"
              disabled={!chosen.length || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onImport(from, chosen);
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Importing…" : chosen.length ? `Import ${chosen.length}` : "Import"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
