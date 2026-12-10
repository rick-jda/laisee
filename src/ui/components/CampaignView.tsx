import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CAMPAIGN_KINDS, CHARACTER_ROLES, KIND_INFO, ROLE_LABELS, SEEDS, SINGLE, campaignPlan, draftCampaignId, cardLabel, roleOf, switchRole, type CharacterRole, missingParts, sameCard, splitCampaignReply, type CampaignCard, type CampaignKind } from "../../core/campaign";
import { joinNames } from "../../core/storyCast";
import { campaignIdProblem, normalizeCampaignId } from "../../core/campaignDetails";
import { isNarrator } from "../../core/narrator";
import { newId } from "../../db/repo";
import { useStore } from "../store";
import { LimitedField } from "./LimitedField";
import { RichText } from "./RichText";
import { SEQUEL_PART_INFO, type SequelPart } from "../../core/sequel";

/** Kinds whose cards come into the story by keyword, so their keywords are worth editing. */
const HAS_KEYWORDS: CampaignKind[] = ["location", "npc", "lore", "item", "custom"];

/**
 * Quick Campaign Creator: a chat that helps the player write a main character,
 * narrative cards and an opening scene, with every card in a side pane, and a
 * button that turns them into a story.
 */
export function CampaignView() {
  const messages = useStore((s) => s.campaign.messages);
  const streaming = useStore((s) => s.campaignStreaming);
  const filling = useStore((s) => s.campaignFilling);
  const sequel = useStore((s) => s.campaign.sequel);
  const hasModel = useStore((s) => !!s.profiles.find((p) => p.id === s.activeProfileId)?.model);
  const { campaignSend, campaignStop, campaignReroll, resetCampaign, setView } = useStore.getState();
  const [draft, setDraft] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const lastText = messages.at(-1)?.content ?? "";
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastText]);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  const submit = () => {
    const text = draft.trim();
    if (!text || streaming || filling) return;
    setDraft("");
    void campaignSend(text);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onlyGreeting = messages.length <= 1 && !sequel;
  const hasChat = sequel ? true : !onlyGreeting;

  return (
    <div className="story with-scene campaign-view">
      <section className="chat">
        <header className="chat-header">
          <div className="title-wrap">
            <div>
              <h1 className="page-title">{sequel ? "Plan a sequel" : "Quick start"}</h1>
              <p className="page-subtitle muted">
                {sequel
                  ? `Lacy carries "${sequel.originalTitle}" into its sequel. Talk over the recap, relationships, open threads and what changed for everyone, then create the sequel from the right. "${sequel.originalTitle}" itself never changes.`
                  : "Let Lacy walk you through creating a new deck of narrative cards and immediately start a campaign with them."}
              </p>
            </div>
          </div>
          <div className="actions">
            {hasChat &&
              (armed ? (
                <button
                  className="danger"
                  onClick={() => {
                    setArmed(false);
                    setOpenId(null);
                    void resetCampaign();
                  }}
                >
                  {sequel ? "Drop this sequel plan?" : "Clear chat and cards?"}
                </button>
              ) : (
                <button onClick={() => setArmed(true)}>{sequel ? "Cancel sequel" : "Start over"}</button>
              ))}
          </div>
        </header>

        <div className="messages">
          {messages.map((m, i) => {
            const isUser = m.role === "user";
            const live = streaming && i === messages.length - 1;
            const { text, cards, writing } = isUser ? { text: m.content, cards: [], writing: false } : splitCampaignReply(m.content);
            const isLast = i === messages.length - 1;
            return (
              <article key={i} className={`msg ${m.role}`}>
                <div className="who">{isUser ? "You" : "Lacy"}</div>
                <div className="bubble">
                  {text ? <BuilderText text={text} /> : live && !writing ? <span className="typing">…</span> : null}
                  {live && text && !writing && <span className="caret" />}
                  {(cards.length > 0 || (live && writing)) && (
                    <div className="written">
                      {cards.map((c, k) => (
                        <CardChip key={k} kind={c.kind} title={c.title} sequelPart={c.sequelPart} onOpen={(id) => setOpenId(id)} />
                      ))}
                      {live && writing && <span className="muted small busy">Writing a card…</span>}
                    </div>
                  )}
                </div>
                {!isUser && isLast && messages[i - 1]?.role === "user" && !streaming && (
                  <div className="msg-tools">
                    <button className="ghost" onClick={() => void campaignReroll()}>
                      Reroll
                    </button>
                  </div>
                )}
              </article>
            );
          })}
          {onlyGreeting && (
            <div className="seeds" aria-label="Story ideas">
              {SEEDS.map((s) => (
                <button
                  key={s}
                  className="chip"
                  onClick={() => {
                    setDraft(s);
                    inputRef.current?.focus();
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {filling && (
            <p className="muted small center busy" aria-live="polite">
              Lacy: {filling}
            </p>
          )}
          {!hasModel && (
            <p className="muted small center">
              The builder needs a model to talk to.{" "}
              <button className="link" onClick={() => setView({ name: "settings" })}>
                Connect one in Settings
              </button>
              .
            </p>
          )}
          <div ref={endRef} />
        </div>

        <footer className="composer">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            placeholder={
              filling
                ? "Lacy is reading back through the story…"
                : sequel
                  ? "Say what to change for the sequel, or ask Lacy to write an opening (Enter to send)"
                  : "Describe your idea, answer a question, or say yes to a card (Enter to send)"
            }
            rows={3}
            aria-label="Your message"
          />
          {streaming || filling ? (
            <button onClick={campaignStop} title={filling ? "Stop reading; Lacy shows what's written so far" : undefined}>
              Stop
            </button>
          ) : (
            <button className="primary" onClick={submit} disabled={!draft.trim()}>
              Send
            </button>
          )}
        </footer>
      </section>
      <CampaignPane openId={openId} setOpenId={setOpenId} />
    </div>
  );
}

/** The builder's words, with any Markdown code block shown as a block rather than as backticks. */
export function BuilderText({ text }: { text: string }) {
  const parts = text.split(/```[^\n`]*\n?([\s\S]*?)(?:```|$)/);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 ? (
          <pre key={i} className="builder-block">
            {part.replace(/\n$/, "")}
          </pre>
        ) : (
          part && <RichText key={i} text={part.replace(/^\n+|\n+$/g, "")} />
        ),
      )}
    </>
  );
}

/** A card the builder wrote; opens it in the side pane if it's still in the campaign. */
function CardChip({ kind, title, sequelPart, onOpen }: { kind: CampaignKind; title: string; sequelPart?: SequelPart; onOpen: (id: string) => void }) {
  // A character is found by name, whatever their role now.
  const card = useStore((s) => s.campaign.cards.find((c) => sameCard(c, { kind, title, sequelPart })));
  const shown = card ?? { kind, role: undefined };
  const label = (
    <>
      <span className={`type-badge ${roleOf(shown) === "side" ? "npc" : shown.kind}`}>{sequelPart ? "Sequel card" : cardLabel(shown)}</span>
      {(sequelPart || title !== cardLabel(shown)) && title}
    </>
  );
  return card ? (
    <button className="card-chip" title="Open in the side pane" onClick={() => onOpen(card.id)}>
      {label}
    </button>
  ) : (
    <span className="card-chip removed" title="Deleted from the campaign">
      {label}
    </span>
  );
}

/** Every card written so far, editable in place, and the button that makes the story. */
function CampaignPane({ openId, setOpenId }: { openId: string | null; setOpenId: (id: string | null) => void }) {
  const cards = useStore((s) => s.campaign.cards);
  const typedId = useStore((s) => s.campaign.campaignId ?? "");
  const stories = useStore((s) => s.stories);
  const characters = useStore((s) => s.characters);
  const streaming = useStore((s) => s.campaignStreaming);
  const sequel = useStore((s) => s.campaign.sequel);
  const filling = useStore((s) => !!s.campaignFilling);
  const { createCampaign, saveCampaignCard, setError, campaignAddCharacter, setCampaignDraftId, setCampaignSequelTitle } = useStore.getState();
  const autoId = draftCampaignId({ cards, sequel }, stories.map((s) => s.campaignId));
  const idProblem = typedId.trim() ? campaignIdProblem(typedId, null, stories) : null;
  // Library characters not in the campaign yet.
  const fromLibrary = characters.filter((c) => !isNarrator(c.id) && !cards.some((x) => x.libraryId === c.id));
  const [creating, setCreating] = useState(false);
  const plan = campaignPlan(cards);
  // Everyone the model plays: "Wren", or "Wren and Ash" with several main characters.
  const mainNames = plan.character ? joinNames([plan.character.name, ...plan.mains.map((m) => m.name)]) : "";
  const ready = sequel ? true : plan.cards.length > 0 || !!plan.character || !!plan.opening || !!plan.player || plan.sides.length > 0;
  // A sequel's own cards first, then the rest by kind.
  const ordered = [...cards.filter((c) => c.sequelPart), ...CAMPAIGN_KINDS.flatMap((k) => cards.filter((c) => c.kind === k && !c.sequelPart))];
  const carriedCount = cards.filter((c) => c.libraryId).length;
  const newCount = cards.filter((c) => !c.libraryId && !c.sequelPart).length;

  const create = async () => {
    setCreating(true);
    try {
      await createCampaign();
    } catch (err) {
      setError(`Couldn't create the campaign: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCreating(false);
    }
  };

  const add = (kind: CampaignKind) => {
    const card: CampaignCard = { id: newId(), kind, title: kind === "opening" ? "Opening scene" : "", content: "", personality: "", keywords: [] };
    void saveCampaignCard(card);
    setOpenId(card.id);
  };

  return (
    <aside className="scene campaign-pane" aria-label="Campaign cards">
      <div>
        <button className="primary wide-btn" disabled={!ready || creating || streaming || filling || !!idProblem} onClick={() => void create()}>
          {creating ? "Creating…" : sequel ? "Create sequel" : plan.character ? `Start talking to ${mainNames}` : "Create campaign"}
        </button>
        <p className="muted small">
          {sequel
            ? filling
              ? "Lacy is still reading back through the story."
              : `Starts "${sequel.title.trim() || `${sequel.originalTitle} II`}", a sequel to "${sequel.originalTitle}", with ${carriedCount} carried character${carriedCount === 1 ? "" : "s"} and card${carriedCount === 1 ? "" : "s"}${newCount ? ` and ${newCount} new` : ""}. Deleting a carried one leaves it out of the sequel; the original keeps everything.`
            : ready
            ? `Starts "${plan.title}", ${plan.character ? `with ${mainNames} played by the model` : "told by the Narrator"}${plan.cards.length ? `, with ${plan.cards.length} card${plan.cards.length === 1 ? "" : "s"}` : ""}${plan.player ? `, and you play ${plan.player.name}` : ""}. To play one of the characters yourself, set their role to "${ROLE_LABELS.player}".`
            : "Cards you agree on in the chat appear here."}
        </p>
      </div>

      <div className="campaign-draft-id">
        {sequel && (
          <label className="stack">
            Sequel title
            <input value={sequel.title} placeholder={`${sequel.originalTitle} II`} onChange={(e) => void setCampaignSequelTitle(e.target.value)} />
          </label>
        )}
        <label className="stack">
          Campaign ID
          <input
            value={typedId}
            placeholder={autoId}
            className={idProblem ? "invalid" : undefined}
            onChange={(e) => void setCampaignDraftId(e.target.value)}
          />
        </label>
        <p className={`field-note${idProblem ? " warn-text" : ""}`}>
          {idProblem ??
            (typedId.trim()
              ? `Saved as ${normalizeCampaignId(typedId)}. Characters' Campaign-Specific Details that name it are sent in this story.`
              : `Left empty, it's ${autoId}. Characters' Campaign-Specific Details that name it are sent in this story.`)}
        </p>
      </div>

      <div>
        <div className="section-head">
          <h2>Cards</h2>
          <select className="small-select" aria-label="Add a card" value="" onChange={(e) => e.target.value && add(e.target.value as CampaignKind)}>
            <option value="">Add…</option>
            {CAMPAIGN_KINDS.filter((k) => !SINGLE.includes(k) || !cards.some((c) => c.kind === k)).map((k) => (
              <option key={k} value={k}>
                {KIND_INFO[k].label}
              </option>
            ))}
          </select>
        </div>
          {fromLibrary.length > 0 && (
            <select
              className="small-select library-pick"
              aria-label="Add one of your characters"
              value=""
              disabled={streaming}
              onChange={(e) => e.target.value && void campaignAddCharacter(e.target.value)}
            >
              <option value="">From your characters…</option>
              {fromLibrary.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        {ordered.length === 0 ? (
          <p className="muted small">None yet.</p>
        ) : (
          <ul className="campaign-cards">
            {ordered.map((c) => (
              <li key={c.id} className={openId === c.id ? "open" : ""}>
                <div className="card-row">
                  <span className={`type-badge ${roleOf(c) === "side" ? "npc" : c.kind}`}>{c.sequelPart ? "Sequel card" : cardLabel(c)}</span>
                  <span className="card-title" title={c.sequelPart ? SEQUEL_PART_INFO[c.sequelPart].hint : c.title}>
                    {c.sequelPart || c.title !== cardLabel(c) ? c.title || "Untitled" : ""}
                  </span>
                  <button className="small-btn" aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                    {openId === c.id ? "Close" : "Edit"}
                  </button>
                  <DeleteCardButton id={c.id} title={c.title} />
                </div>
                {openId === c.id ? (
                  <CampaignCardEditor key={c.id} card={c} onClose={() => setOpenId(null)} />
                ) : (
                  <>
                    <p className="muted small clamp preview">{c.libraryId && sequel ? c.details?.trim() || "Carried over as it is." : c.content || (filling && c.sequelPart ? "Writing…" : "Empty")}</p>
                    {(roleOf(c) || (c.libraryId && sequel)) && <DetailsSummary card={c} sequel={sequel?.originalTitle} />}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {!sequel && cards.length > 0 && missingParts(cards).length > 0 && (
        <div>
          <h2>Still open</h2>
          <ul className="missing">
            {missingParts(cards).map((m) => (
              <li key={m} className="muted small">
                {m}
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}

/** Edits one card in place. Changes are kept when a field loses focus, so the builder sees them on the next message. */
function CampaignCardEditor({ card, onClose }: { card: CampaignCard; onClose: () => void }) {
  const { saveCampaignCard, writeSideVersion } = useStore.getState();
  const [c, setC] = useState(card);
  const [writing, setWriting] = useState(false);
  const [cutNote, setCutNote] = useState(false);
  const role = roleOf(c);
  const writeSide = async () => {
    setWriting(true);
    try {
      const made = await writeSideVersion({ name: c.title, description: c.content, personality: c.personality });
      const next = { ...c, side: made.text };
      setC(next);
      setCutNote(made.how === "cut");
      void saveCampaignCard({ ...next, keywords: keywords.split(",").map((k) => k.trim()).filter(Boolean) });
    } finally {
      setWriting(false);
    }
  };
  const [keywords, setKeywords] = useState(card.keywords.join(", "));
  // A newer version from the builder replaces what's open.
  useEffect(() => {
    setC(card);
    setKeywords(card.keywords.join(", "));
  }, [card]);
  const commit = (patch: Partial<CampaignCard> = {}) => {
    const next = { ...c, ...patch, keywords: keywords.split(",").map((k) => k.trim()).filter(Boolean) };
    if (JSON.stringify(next) !== JSON.stringify(card)) void saveCampaignCard(next);
  };
  const info = KIND_INFO[c.kind];
  const lib = !!c.libraryId;
  const sequelOf = useStore((s) => s.campaign.sequel?.originalTitle);
  if (c.sequelPart) {
    const part = SEQUEL_PART_INFO[c.sequelPart];
    return (
      <div className="campaign-editor" onBlur={() => commit()}>
        <label className="stack">
          {part.label}
          <textarea rows={8} maxLength={part.limit} value={c.content} placeholder={part.hint} onChange={(e) => setC({ ...c, content: e.target.value })} />
          <span className="muted small">
            {part.hint} Saved as "{part.title(sequelOf ?? "")}", for the sequel only. Left empty, no card is made.
          </span>
        </label>
        <div className="row">
          <button className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="campaign-editor" onBlur={() => commit()}>
      {role && (
        <label className="stack">
          Role
          <select
            value={role}
            onChange={(e) => {
              const next = switchRole(c, e.target.value as CharacterRole);
              setC(next);
              setKeywords(next.keywords.join(", "));
              void saveCampaignCard(next);
            }}
          >
            {CHARACTER_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <span className="muted small">
            {role === "main"
              ? "Sent in full with every reply."
              : role === "side"
                ? "Sent as their Side Character Mode text when their name comes up."
                : "You play them. Sent as their Side Character Mode text with every reply."}
          </span>
        </label>
      )}
      {lib && (
        <p className="field-note">
          {sequelOf
            ? `From "${sequelOf}": ${role ? "their" : "its"} own text stays as it is, there and in the sequel. What's different in the sequel goes in the sequel details below.`
            : "From your characters: their card is used as it is. Anything different about them in this campaign goes in their Campaign-Specific Details below."}
        </p>
      )}
      {lib && !role && <p className="muted small clamp preview">{c.content}</p>}
      {c.kind !== "opening" && (
        <label className="stack">
          {role ? "Name" : "Title"}
          <input value={c.title} readOnly={lib} onChange={(e) => setC({ ...c, title: e.target.value })} />
        </label>
      )}
      {c.kind === "character" && !lib && (
        <LimitedField label="Personality" limit="character.personality" rows={3} value={c.personality} onChange={(v) => setC({ ...c, personality: v })} />
      )}
      {!lib && <LimitedField
        label={role ? "Description" : c.kind === "opening" ? "First message" : "Content"}
        limit={info.limit}
        rows={c.kind === "opening" ? 9 : 6}
        value={c.content}
        hint={info.hint}
        onChange={(v) => setC({ ...c, content: v })}
      />}
      {role && !lib && (
        <LimitedField
          label="Side Character Mode (optional)"
          limit="character.side"
          rows={4}
          value={c.side ?? ""}
          placeholder="A short version of the character, sent when they're a side character or the one you play."
          onChange={(v) => setC({ ...c, side: v })}
          hint={role === "main" ? "Not sent while they're a main character; kept for when they're a side character in another story." : "Write it with the button first, then edit it if needed: the model keeps it shorter and simpler. Left empty, it's written when the story is created."}
          action={
            <button className="small-btn" disabled={writing || !c.title.trim() || !c.content.trim()} onClick={() => void writeSide()}>
              {writing ? "Writing…" : c.side?.trim() ? "Rewrite side version" : "Write side version"}
            </button>
          }
          note={cutNote ? <p className="field-note warn-text">No model answered, so this is the description cut at a sentence. Edit it, or rewrite it once a model is connected.</p> : null}
        />
      )}
      {(role || lib) && <CardDetailsEditor c={c} setC={setC} save={(next) => void saveCampaignCard(next)} sequel={!!sequelOf} />}
      {((HAS_KEYWORDS.includes(c.kind) && !lib) || role === "side") && (
        <label className="stack">
          Keywords <span className="muted small">(comma separated)</span>
          <input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder={c.title} />
        </label>
      )}
      <div className="row">
        <button className="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

/** A character's Campaign-Specific Details for the new campaign, under their card in the list. */
function DetailsSummary({ card, sequel }: { card: CampaignCard; sequel?: string }) {
  const reused = card.reuse?.length ?? 0;
  const parts = [card.libraryId && (sequel ? `From "${sequel}"` : "From your characters"), !sequel && card.details?.trim() && "campaign details written", reused > 0 && `${reused} existing detail${reused === 1 ? "" : "s"} reused`].filter(Boolean);
  return parts.length ? <p className="muted small">{parts.join(" · ")}</p> : null;
}

/**
 * Campaign-Specific Details in a campaign card: the library character's
 * existing entries to reuse for this campaign, and new details for it alone.
 */
function CardDetailsEditor({ c, setC, save, sequel = false }: { c: CampaignCard; setC: (c: CampaignCard) => void; save: (c: CampaignCard) => void; sequel?: boolean }) {
  // Select the stored list itself (a fresh [] each time would re-render forever).
  const stored = useStore((s) => (c.libraryId ? (s.characters.find((x) => x.id === c.libraryId)?.campaignDetails ?? s.cards.find((x) => x.id === c.libraryId)?.campaignDetails) : undefined));
  const entries = stored ?? [];
  return (
    <div className="field campaign-details">
      <div className="field-head">
        <span>Campaign-Specific Details</span>
      </div>
      {entries.length > 0 && (
        <>
          <p className="field-note">Their details from other campaigns. Tick any that should also apply here; this campaign's ID is added to them.</p>
          {entries.map((e) => (
            <label key={e.id} className="check detail-reuse">
              <input
                type="checkbox"
                checked={!!c.reuse?.includes(e.id)}
                onChange={(ev) => {
                  const reuse = ev.target.checked ? [...(c.reuse ?? []), e.id] : (c.reuse ?? []).filter((x) => x !== e.id);
                  const { reuse: _r, ...rest } = c;
                  const next = reuse.length ? { ...rest, reuse } : rest;
                  setC(next);
                  save(next);
                }}
              />
              <span>
                <code>{e.campaigns.join(", ") || "no campaign"}</code> <span className="muted small clamp">{e.text}</span>
              </span>
            </label>
          ))}
        </>
      )}
      <LimitedField
        label={sequel ? "Sequel details" : "New details for this campaign"}
        limit="character.campaignDetails"
        rows={sequel ? 5 : 3}
        value={c.details ?? ""}
        placeholder={sequel ? "What is true in the sequel because of the original…" : "In this campaign, {{char}} is…"}
        onChange={(v) => setC({ ...c, details: v })}
        hint={sequel ? "Written from how the original ended. Saved with the sequel's campaign ID and sent after the text above in the sequel only. Left empty, it carries over as it is." : "Saved on the character with this campaign's ID, and sent after their own text in this story only."}
      />
    </div>
  );
}

/** Deletes on the second click, so a stray click can't lose a card. */
function DeleteCardButton({ id, title }: { id: string; title: string }) {
  const { deleteCampaignCard } = useStore.getState();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed ? (
    <button className="small-btn danger" onClick={() => void deleteCampaignCard(id)} onBlur={() => setArmed(false)} autoFocus>
      Delete?
    </button>
  ) : (
    <button className="small-btn danger" aria-label={`Delete ${title || "card"}`} onClick={() => setArmed(true)}>
      Delete
    </button>
  );
}
