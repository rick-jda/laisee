import { useEffect } from "react";
import { useStore } from "../store";

/** Shows exactly what was sent for the latest reply, or what would be sent now. */
export function PromptInspector({ onClose }: { onClose: () => void }) {
  const lastPrompt = useStore((s) => s.lastPrompt);
  const prompt = lastPrompt ?? useStore.getState().previewPrompt();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Prompt inspector" onClick={(e) => e.stopPropagation()}>
        <header className="dialog-head">
          <h2>{lastPrompt ? "Prompt sent for the latest reply" : "Prompt that would be sent now"}</h2>
          <button className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        {!prompt ? (
          <p className="pad">Connect a model to see the prompt.</p>
        ) : (
          <div className="dialog-body">
            <p className="muted small">
              Tone and mood:{" "}
              {prompt.overrides.length ? (
                prompt.overrides.map((o, i) => (
                  <span key={i} className="override">
                    {o}
                  </span>
                ))
              ) : (
                "Auto, nothing added."
              )}
            </p>
            <table className="sections">
              <thead>
                <tr>
                  <th>Section</th>
                  <th className="num">Tokens (approx.)</th>
                </tr>
              </thead>
              <tbody>
                {prompt.sections.map((s, i) => (
                  <tr key={i}>
                    <td>{s.name}</td>
                    <td className="num">{s.tokens.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total, of {prompt.budget.toLocaleString()} available</td>
                  <td className="num">{prompt.totalTokens.toLocaleString()}</td>
                </tr>
              </tfoot>
            </table>
            {prompt.turns.map((t, i) => (
              <div key={i} className="turn">
                <div className="turn-role">{t.role}</div>
                <pre>{t.content}</pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
