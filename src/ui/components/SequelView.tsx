import { CARD_TYPE_INFO } from "../../core/cards/types";
import { campaignIdProblem, normalizeCampaignId } from "../../core/campaignDetails";
import { SEQUEL_DETAIL_LIMIT, SEQUEL_PART_INFO } from "../../core/sequel";
import { partKey, useStore, type SequelItem } from "../store";

const ROLE_LABEL = { main: "Main character", player: "Played by you", side: "Side character" } as const;

function kindLabel(i: SequelItem): string {
  if (i.kind === "character") return i.role ? ROLE_LABEL[i.role] : "Character";
  return CARD_TYPE_INFO[i.kind].label;
}

/**
 * Create sequel: the sequel's title, campaign ID and opening, and the details
 * written for each character and card it carries over, to check and edit
 * before the sequel is made. The original story is never changed.
 */
export function SequelView() {
  const sq = useStore((s) => s.sequel);
  const stories = useStore((s) => s.stories);
  const { setSequel, setSequelItem, rewriteSequelItem, setSequelPart, rewriteSequelPart, stopSequel, cancelSequel, createSequel, sequelToChat } = useStore.getState();
  if (!sq) {
    return (
      <section className="page">
        <div className="page-body narrow">
          <p className="muted">No sequel is being prepared. Open a story and pick Create sequel from its ⋮ menu.</p>
        </div>
      </section>
    );
  }
  const idProblem = campaignIdProblem(sq.campaignId, null, stories);
  const total = sq.items.length + sq.parts.length;
  const waiting = sq.items.filter((i) => !i.written).length + sq.parts.filter((p) => !p.written).length;
  const kept = sq.items.filter((i) => i.keep && i.text.trim()).length;
  const keptParts = sq.parts.filter((p) => p.keep && p.text.trim()).length;
  const busy = sq.writing !== null || waiting > 0;

  return (
    <section className="page sequel-view">
      <header className="page-header">
        <div>
          <h1 className="page-title">Create sequel</h1>
          <p className="page-subtitle muted">
            Continues "{sq.originalTitle}" with the same cast and cards. The story so far, relationships and open threads become new cards for the sequel, and what happened to each character and card goes into a new Campaign-Specific Details entry for the sequel only; the original story and the cards' own text stay as they are.
          </p>
        </div>
        <div className="actions">
          <button onClick={cancelSequel}>Cancel</button>
          {busy && (
            <button onClick={stopSequel} title="Stop writing; what's written so far stays">
              Stop
            </button>
          )}
          <button disabled={busy} title={busy ? "Wait for the details to be written, or press Stop" : "Talk these over with Lacy and let her write the changes"} onClick={() => void sequelToChat()}>
            Discuss with Lacy
          </button>
          <button className="primary" disabled={!!idProblem || busy} title={busy ? "Wait for the details to be written, or press Stop" : undefined} onClick={() => void createSequel()}>
            Create sequel
          </button>
        </div>
      </header>
      <div className="page-body narrow">
        <div className="form two">
          <label className="stack">
            Title
            <input value={sq.title} onChange={(e) => setSequel({ title: e.target.value })} />
          </label>
          <label className="stack">
            Campaign ID
            <input
              value={sq.campaignId}
              className={idProblem ? "invalid" : undefined}
              onChange={(e) => setSequel({ campaignId: e.target.value })}
              onBlur={() => setSequel({ campaignId: normalizeCampaignId(sq.campaignId) || sq.campaignId })}
            />
          </label>
        </div>
        {idProblem && <p className="field-note warn-text">{idProblem}</p>}
        <label className="stack">
          Opening message <span className="muted small">(optional)</span>
          <textarea rows={3} value={sq.opening} placeholder="Leave empty to start the sequel with your own first message." onChange={(e) => setSequel({ opening: e.target.value })} />
        </label>

        <div className="sequel-progress small muted" aria-live="polite">
          {busy
            ? `Writing the sequel's cards and what changed for each character and card from the original's chronicle, recap and ending… ${total - waiting} of ${total} done.`
            : `${keptParts} of ${sq.parts.length} sequel cards and ${kept} of ${sq.items.length} sequel entries will be added. Untick one to leave it out, or edit any text below.`}
        </div>

        <h2 className="sequel-section">Carried into the sequel</h2>
        <p className="small muted sequel-section-note">New cards attached to the sequel only, sent with every reply. The recap is also shown at the top of the sequel.</p>
        <ul className="sequel-items sequel-parts">
          {sq.parts.map((p) => {
            const info = SEQUEL_PART_INFO[p.part];
            return (
              <li key={p.part} className={`sequel-item ${p.keep ? "" : "dropped"}`}>
                <div className="sequel-item-head">
                  <label className="sequel-keep">
                    <input type="checkbox" checked={p.keep} onChange={(e) => setSequelPart(p.part, { keep: e.target.checked })} />
                    <strong>{info.label}</strong>
                  </label>
                  <span className="muted small" title={info.hint}>
                    Card: {info.title(sq.originalTitle)}
                  </span>
                  <button className="small-btn" disabled={sq.writing !== null} onClick={() => void rewriteSequelPart(p.part)} title="Write this again from the original story">
                    {p.text.trim() ? "Rewrite" : "Write"}
                  </button>
                </div>
                {sq.writing === partKey(p.part) ? (
                  <p className="field-note">Writing…</p>
                ) : !p.written ? (
                  <p className="field-note">Waiting…</p>
                ) : (
                  <>
                    {p.error && <p className="field-note warn-text">{p.error}</p>}
                    {p.unchanged && !p.text.trim() && !p.error && <p className="field-note">The original left nothing of the kind, so no card will be made. Write something to add one anyway.</p>}
                    {p.keep && (
                      <textarea
                        rows={p.text.trim() ? (p.part === "recap" ? 7 : 5) : 2}
                        maxLength={info.limit}
                        aria-label={`${info.label} for the sequel`}
                        value={p.text}
                        placeholder={info.hint}
                        onChange={(e) => setSequelPart(p.part, { text: e.target.value })}
                      />
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>

        <h2 className="sequel-section">Characters and cards</h2>

        <ul className="sequel-items">
          {sq.items.map((i) => (
            <li key={i.subjectId} className={`sequel-item ${i.keep ? "" : "dropped"}`}>
              <div className="sequel-item-head">
                <label className="sequel-keep">
                  <input type="checkbox" checked={i.keep} onChange={(e) => setSequelItem(i.subjectId, { keep: e.target.checked })} />
                  <strong>{i.name || "Untitled"}</strong>
                </label>
                <span className="muted small">{kindLabel(i)}</span>
                <button className="small-btn" disabled={sq.writing !== null} onClick={() => void rewriteSequelItem(i.subjectId)} title="Write this entry again from the original story">
                  {i.text.trim() ? "Rewrite" : "Write"}
                </button>
              </div>
              {sq.writing === i.subjectId ? (
                <p className="field-note">Writing…</p>
              ) : !i.written ? (
                <p className="field-note">Waiting…</p>
              ) : (
                <>
                  {i.error && <p className="field-note warn-text">{i.error}</p>}
                  {i.unchanged && !i.text.trim() && !i.error && <p className="field-note">Nothing in the original changed it, so it carries over as it is. Write something to add an entry anyway.</p>}
                  {i.keep && (
                    <textarea
                      rows={i.text.trim() ? 4 : 2}
                      maxLength={SEQUEL_DETAIL_LIMIT}
                      aria-label={`Sequel details for ${i.name}`}
                      value={i.text}
                      placeholder={`What is true of ${i.name || "it"} in the sequel because of the original…`}
                      onChange={(e) => setSequelItem(i.subjectId, { text: e.target.value })}
                    />
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
        {!sq.items.length && <p className="muted">This story has no characters or cards to carry over.</p>}
      </div>
    </section>
  );
}
