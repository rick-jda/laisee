import { useEffect, useId, useState } from "react";
import type { Character, NarrativeCard } from "../../core/cards/types";
import { campaignIdProblem, normalizeCampaignId, parseCampaignList, type CampaignDetail } from "../../core/campaignDetails";
import { newId } from "../../db/repo";
import { useStore } from "../store";
import { LimitedField } from "./LimitedField";

/**
 * Campaign-Specific Details in the character and card editors: any number of
 * entries, each a text box and the campaign IDs (required, comma-separated)
 * it applies to. A character's follow its text in those campaigns, whatever
 * their role; a card's follow the card's text whenever the card is sent.
 */
export function CampaignDetailsField({ character, card, onChange }: { character?: Character; card?: NarrativeCard; onChange: (entries: CampaignDetail[]) => void }) {
  const stories = useStore((s) => s.stories);
  const entries = (character ?? card)?.campaignDetails ?? [];
  const name = (character?.name ?? card?.title ?? "").trim();
  const listId = useId();
  const known = new Map(stories.map((s) => [s.campaignId, s.title]));
  const set = (id: string, patch: Partial<CampaignDetail>) => onChange(entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  return (
    <div className="field campaign-details">
      <div className="field-head">
        <span>Campaign-Specific Details</span>
        <button className="small-btn" onClick={() => onChange([...entries, { id: newId(), campaigns: [], text: "" }])}>
          Add
        </button>
      </div>
      {entries.length === 0 && (
        <p className="field-note">
          {character
            ? `Rules and descriptions that apply only in the campaigns you name, so ${name || "this character"} can have a different history or incarnation in each one.`
            : `What is true of ${name || "this card"} only in the campaigns you name: a place ruined, an item lost, a faction fallen. The card itself stays as it is for every other story.`}{" "}
          Every story has a campaign ID in its Scene pane.
        </p>
      )}
      <datalist id={listId}>
        {stories.map((s) => (
          <option key={s.id} value={s.campaignId}>
            {s.title}
          </option>
        ))}
      </datalist>
      {entries.map((e, i) => (
        <DetailEntry key={e.id} entry={e} n={i + 1} listId={listId} known={known} forCard={!character} onChange={(patch) => set(e.id, patch)} onRemove={() => onChange(entries.filter((x) => x.id !== e.id))} />
      ))}
    </div>
  );
}

function DetailEntry({
  entry,
  n,
  listId,
  known,
  forCard,
  onChange,
  onRemove,
}: {
  entry: CampaignDetail;
  n: number;
  listId: string;
  known: Map<string, string>;
  forCard: boolean;
  onChange: (patch: Partial<CampaignDetail>) => void;
  onRemove: () => void;
}) {
  // The IDs as typed; they're saved in their one spelling as they're typed.
  const [typed, setTyped] = useState(entry.campaigns.join(", "));
  const inputId = useId();
  useEffect(() => {
    if (parseCampaignList(typed).join(",") !== entry.campaigns.join(",")) setTyped(entry.campaigns.join(", "));
    // Only when the saved list changes from elsewhere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.campaigns.join(",")]);
  const unknown = entry.campaigns.filter((c) => !known.has(c));
  return (
    <div className="detail-entry">
      <div className="detail-ids">
        <label htmlFor={inputId}>
          Campaign IDs <span className="muted small">(required, comma-separated)</span>
        </label>
        <input
          id={inputId}
          list={listId}
          value={typed}
          placeholder="drowned-bell, salvage-run"
          className={entry.campaigns.length ? undefined : "invalid"}
          onChange={(ev) => {
            setTyped(ev.target.value);
            onChange({ campaigns: parseCampaignList(ev.target.value) });
          }}
        />
        <button className="ghost icon" aria-label={`Remove campaign details ${n}`} title="Remove these details" onClick={onRemove}>
          ✕
        </button>
      </div>
      {!entry.campaigns.length ? (
        <p className="field-note warn-text">Name at least one campaign ID, or these details are never sent.</p>
      ) : (
        <p className="field-note">
          {entry.campaigns.map((c, i) => (
            <span key={c}>
              {i > 0 && ", "}
              <code>{c}</code> {known.has(c) ? `(${known.get(c)})` : "(no story has this ID yet)"}
            </span>
          ))}
        </p>
      )}
      <LimitedField
        label={`Details ${n}`}
        limit="character.campaignDetails"
        rows={4}
        value={entry.text}
        placeholder={forCard ? "In this campaign, the…" : "In this campaign, {{char}} is…"}
        onChange={(text) => onChange({ text })}
        hint={
          unknown.length === entry.campaigns.length && entry.campaigns.length
            ? "Sent once a story with one of these IDs is played."
            : forCard
              ? "Sent after the card's own text whenever the card is sent in these campaigns; where the two differ, these win."
              : "Sent after the character's own text in these campaigns only, whatever their role; where the two differ, these win."
        }
      />
    </div>
  );
}

/** The open story's campaign ID in the Scene pane: shown, copyable, and editable as long as it stays unique. */
export function CampaignIdRow() {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const stories = useStore((s) => s.stories);
  const characters = useStore((s) => s.characters);
  const { setCampaignId, setNotice } = useStore.getState();
  const [editing, setEditing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!story) return null;
  const id = story.campaignId;
  const cards = useStore((s) => s.cards);
  const has = (x: { campaignDetails?: CampaignDetail[] }) => x.campaignDetails?.some((e) => e.campaigns.includes(id) && e.text.trim());
  const using = [...characters.filter(has).map((c) => c.name), ...cards.filter((c) => !c.cast && has(c)).map((c) => c.title)];
  const save = async () => {
    if (editing === null) return;
    const err = await setCampaignId(editing);
    if (err) setProblem(err);
    else {
      setEditing(null);
      setProblem(null);
    }
  };
  const live = editing !== null ? campaignIdProblem(editing, story.id, stories) : null;
  return (
    <div className="sub campaign-id">
      <h3>Campaign ID</h3>
      {editing === null ? (
        <div className="row campaign-id-row">
          <code className="campaign-id-value">{id || "none"}</code>
          <button
            className="small-btn"
            disabled={!id}
            onClick={() => {
              void navigator.clipboard?.writeText(id).then(
                () => setNotice(`Copied "${id}".`),
                () => setNotice(`Couldn't copy; the campaign ID is "${id}".`),
              );
            }}
          >
            Copy
          </button>
          <button className="small-btn" onClick={() => setEditing(id)}>
            Edit
          </button>
        </div>
      ) : (
        <div className="row campaign-id-row">
          <input
            aria-label="Campaign ID"
            value={editing}
            autoFocus
            className={live ? "invalid" : undefined}
            onChange={(e) => {
              setEditing(e.target.value);
              setProblem(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
              if (e.key === "Escape") setEditing(null);
            }}
          />
          <button className="small-btn" disabled={!!live} onClick={() => void save()}>
            Save
          </button>
          <button className="small-btn" onClick={() => (setEditing(null), setProblem(null))}>
            Cancel
          </button>
        </div>
      )}
      <SagaLinks storyId={story.id} prequelId={story.prequelId} />
      {editing !== null && (live || problem) ? (
        <p className="field-note warn-text">{live || problem}</p>
      ) : editing !== null && normalizeCampaignId(editing) !== editing.trim() && normalizeCampaignId(editing) ? (
        <p className="field-note">Saved as {normalizeCampaignId(editing)}. Details that name the old ID follow the change.</p>
      ) : (
        <p className="field-note">
          {using.length
            ? `Campaign-Specific Details sent here: ${using.join(", ")}.`
            : "Name this ID in a character's or card's Campaign-Specific Details to give them details for this story only."}
        </p>
      )}
    </div>
  );
}

/** "Sequel to …" and "Continued in …" under the campaign ID, each opening that story. */
function SagaLinks({ storyId, prequelId }: { storyId: string; prequelId: string | null }) {
  const stories = useStore((s) => s.stories);
  const prequel = prequelId ? stories.find((s) => s.id === prequelId) : undefined;
  const sequels = stories.filter((s) => s.prequelId === storyId).sort((a, b) => a.createdAt - b.createdAt);
  if (!prequel && !sequels.length) return null;
  const open = (id: string) => void useStore.getState().openStory(id);
  return (
    <>
      {prequel && (
        <div className="campaign-saga">
          <span className="muted">Sequel to</span>
          <button className="small-btn" title={`Open "${prequel.title}" (${prequel.campaignId})`} onClick={() => open(prequel.id)}>
            {prequel.title || "Untitled"}
          </button>
        </div>
      )}
      {sequels.length > 0 && (
        <div className="campaign-saga">
          <span className="muted">Continued in</span>
          {sequels.map((s) => (
            <button key={s.id} className="small-btn" title={`Open "${s.title}" (${s.campaignId})`} onClick={() => open(s.id)}>
              {s.title || "Untitled"}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
