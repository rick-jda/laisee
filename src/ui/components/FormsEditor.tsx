import { hasCoreSprites, parseCoreSprites } from "../../core/coreSprites";
import { SideField } from "./SideField";
import { useLayoutEffect, useRef, useState } from "react";
import type { Character, CharacterForm, Expression } from "../../core/cards/types";
import { NO_IMAGE, shownImage } from "../../core/expressions";
import { MAX_FORMS, USER_KNOWS, newForm } from "../../core/forms";
import { newId } from "../../db/repo";
import { useStore } from "../store";

/** Which of a Form's picture pages to open. */
export type FormPictures = "expressions" | "sprites" | "shots";

/**
 * The Forms section of the character editor: other looks or selves of the
 * character (a disguise, a transformation). Each Form's fields are optional;
 * empty ones are the card's. Pictures open on the Expressions and Sprites
 * screens for that Form.
 */
export function FormsEditor({
  c,
  update,
  openPictures,
}: {
  c: Character;
  update: (patch: Partial<Character>) => void;
  openPictures: (formId: string, which: FormPictures) => void;
}) {
  const forms = c.forms ?? [];
  const [open, setOpen] = useState<string | null>(null);
  // Where the clicked Form's header sat on screen, so it stays put while the
  // Form above it closes and this one opens.
  const anchor = useRef<{ el: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    if (!a || !a.el.isConnected) return;
    const shift = a.el.getBoundingClientRect().top - a.top;
    if (Math.abs(shift) >= 1) scrollParent(a.el).scrollBy({ top: shift, behavior: "instant" as ScrollBehavior });
  }, [open]);
  const toggle = (id: string, v: boolean, el: HTMLElement) => {
    anchor.current = { el, top: el.getBoundingClientRect().top };
    setOpen(v ? id : null);
  };
  const setForm = (id: string, patch: Partial<CharacterForm>) => update({ forms: forms.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const name = c.name.trim() || "this character";

  return (
    <div className="field forms-editor">
      <div className="field-head">
        <span>Forms</span>
        <button
          className="small-btn"
          disabled={forms.length >= MAX_FORMS}
          onClick={() => {
            const f = newForm(newId());
            update({ forms: [...forms, f] });
            setOpen(f.id);
          }}
        >
          Add a form
        </button>
      </div>
      {forms.length === 0 ? (
        <p className="field-note">
          Other forms of {name}, such as a disguise or a werewolf. Each can have its own name, pronouns, personality, appearance and pictures; anything left
          empty stays as the card has it.
        </p>
      ) : (
        <>
          <div className="forms-default-row">
            <label className="stack forms-default">
              <span>
                Pronouns in the default form <span className="muted small">(optional)</span>
              </span>
              <input value={c.pronouns ?? ""} placeholder="she/her" maxLength={40} onChange={(e) => update({ pronouns: e.target.value })} />
            </label>
          </div>
          {forms.map((f, i) => (
            <FormCard
              key={f.id}
              form={f}
              index={i}
              owner={c}
              open={open === f.id || !f.name.trim()}
              onToggle={(v, el) => toggle(f.id, v, el)}
              onChange={(patch) => setForm(f.id, patch)}
              onRemove={() => update({ forms: forms.filter((x) => x.id !== f.id) })}
              openPictures={(which) => openPictures(f.id, which)}
            />
          ))}
          <p className="field-note">
            The form {name} is in goes to the model with every reply. Switch it in the chat header next to Tone, or leave it on Auto and the model switches
            it when the story calls for it. You can also switch it in your own message by writing a form's name in brackets, as in “I turn into a [werewolf]”,
            and bring {name} back to the default form by writing their name in brackets, as in “[{c.name.trim() || "Name"}] takes off the outfit”. Brackets in the Author's note work the same way on
            your next send.
          </p>
        </>
      )}
    </div>
  );
}

function FormCard(props: {
  form: CharacterForm;
  index: number;
  owner: Character;
  open: boolean;
  onToggle: (open: boolean, header: HTMLElement) => void;
  onChange: (patch: Partial<CharacterForm>) => void;
  onRemove: () => void;
  openPictures: (which: FormPictures) => void;
}) {
  const { form: f, owner: c, onChange } = props;
  const characters = useStore((s) => s.characters);
  const cards = useStore((s) => s.cards);
  const [knownText, setKnownText] = useState(() => (f.knownBy ?? []).filter((k) => k !== USER_KNOWS).join(", "));
  const [armed, setArmed] = useState(false);
  const youKnow = (f.knownBy ?? []).includes(USER_KNOWS);
  const setKnown = (you: boolean, text: string) => {
    const names = text
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    onChange({ knownBy: [...(you ? [USER_KNOWS] : []), ...names] });
  };
  const suggestions = [...new Set([...characters.filter((x) => x.id !== c.id).map((x) => x.name.trim()), ...cards.filter((x) => x.type === "npc").map((x) => x.title.trim())])].filter(Boolean);
  const own = (list: Expression[] | undefined) => (list ?? []).filter((e) => e.image).length;
  const picture = shownImage(f.avatar) || (f.avatar === NO_IMAGE ? "" : shownImage(c.avatar));
  const title = f.name.trim() || `Form ${props.index + 1}`;

  return (
    <details className="form-card" open={props.open}>
      <summary
        onClick={(e) => {
          // React decides which Form is open. Letting <details> toggle itself
          // as well made the Form that closed report back late and shut the
          // one just clicked, so it took two clicks to open a Form.
          e.preventDefault();
          props.onToggle(!props.open, e.currentTarget);
        }}
      >
        {picture ? <img src={picture} alt="" /> : <span className="form-dot" aria-hidden />}
        <strong>{title}</strong>
        {f.displayName?.trim() && <span className="muted small">as {f.displayName.trim()}</span>}
        {f.pronouns?.trim() && <span className="muted small">({f.pronouns.trim()})</span>}
        {f.secret && <span className="pill">Secret</span>}
      </summary>
      <div className="form-body">
        <div className="form-row">
          <label className="stack">
            Form name
            <input value={f.name} maxLength={40} placeholder="Disguise" autoFocus={!f.name} onChange={(e) => onChange({ name: e.target.value })} />
          </label>
          <label className="stack">
            <span>
            <span>
              Called <span className="muted small">(optional)</span>
            </span>
          </span>
            <input value={f.displayName ?? ""} maxLength={60} placeholder={`${c.name.trim() || "Same name"}`} onChange={(e) => onChange({ displayName: e.target.value })} />
          </label>
          <label className="stack">
            <span>
            <span>
              Pronouns <span className="muted small">(optional)</span>
            </span>
          </span>
            <input value={f.pronouns ?? ""} maxLength={40} placeholder={c.pronouns?.trim() || "he/him"} onChange={(e) => onChange({ pronouns: e.target.value })} />
          </label>
        </div>
        <label className="stack">
          <span>
            <span>
              Appearance <span className="muted small">(optional)</span>
            </span>
          </span>
          <textarea
            rows={3}
            value={f.appearance ?? ""}
            placeholder="How they look in this form. Empty: as the description says."
            onChange={(e) => onChange({ appearance: e.target.value })}
          />
        </label>
        <label className="stack">
          <span>
            <span>
              Personality <span className="muted small">(optional)</span>
            </span>
          </span>
          <textarea
            rows={3}
            value={f.personality ?? ""}
            placeholder={c.personality.trim() ? `Empty: same as the card (${clip(c.personality)})` : "Empty: same as the card"}
            onChange={(e) => onChange({ personality: e.target.value })}
          />
        </label>
        <SideField character={c} formId={f.id} onChange={(side, sideBasis) => onChange({ side, sideBasis })} />

        <div className="form-pictures">
          <button className="small-btn" onClick={() => props.openPictures("expressions")}>
            Expressions{own(f.expressions) || f.avatar ? ` (${own(f.expressions) + (f.avatar ? 1 : 0)} own)` : ""}
          </button>
          <button className="small-btn" onClick={() => props.openPictures("sprites")}>
            Sprites{own(f.sprites) || f.sprite || hasCoreSprites(f.coreSprites) ? ` (${own(f.sprites) + (f.sprite ? 1 : 0) + Object.keys(parseCoreSprites(f.coreSprites)).length} own)` : ""}
          </button>
          <button
            className="small-btn"
            onClick={() => props.openPictures("shots")}
            title={f.shots?.length ? "Only this form's shots fire while in it." : "No shots of its own yet, so none fire in this form. Its Dynamic Shots page can import some from another form."}
          >
            Dynamic Shots{f.shots?.length ? ` (${f.shots.length} own)` : ""}
          </button>
          <span className="field-note">
            A form with its own main portrait or main sprite shows it for any mood it has no picture for, or one set to No image. Without one, pictures this form
            doesn't have come from the default form, unless you set them to No image. Dynamic Shots aren't borrowed: a form fires only its own, and none
            if it has none. Each page has Import from another form to copy pictures or shots across.
          </span>
        </div>

        <label className="check">
          <input type="checkbox" checked={!!f.secret} onChange={(e) => onChange({ secret: e.target.checked })} />
          Secret identity: most people don't know this is {c.name.trim() || "them"}
        </label>
        {f.secret && (
          <div className="form-secret">
            <span className="small muted">Who knows</span>
            <label className="check">
              <input type="checkbox" checked={youKnow} onChange={(e) => setKnown(e.target.checked, knownText)} />
              You (whoever your persona is)
            </label>
            <input
              value={knownText}
              list={`knowers-${f.id}`}
              placeholder="Names, comma separated: Ruth, Captain Vell"
              aria-label="Others who know"
              onChange={(e) => setKnownText(e.target.value)}
              onBlur={() => setKnown(youKnow, knownText)}
            />
            <datalist id={`knowers-${f.id}`}>
              {suggestions.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <textarea
              rows={2}
              value={f.knownNote ?? ""}
              placeholder="Anything else, e.g. the innkeeper suspects but has no proof."
              aria-label="About the secret"
              onChange={(e) => onChange({ knownNote: e.target.value })}
            />
            <span className="field-note">Everyone not listed treats {f.displayName?.trim() || "this form"} as who they appear to be.</span>
          </div>
        )}
        <div className="row">
          {armed ? (
            <button className="danger small-btn" onClick={props.onRemove}>
              Remove {title} and its pictures
            </button>
          ) : (
            <button className="ghost small-btn remove" onClick={() => setArmed(true)}>
              Remove form
            </button>
          )}
        </div>
      </div>
    </details>
  );
}

/** The nearest ancestor that scrolls, or the page. */
function scrollParent(el: HTMLElement): Element | Window {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return window;
}

function clip(s: string): string {
  const t = s.trim().replace(/\s+/g, " ");
  return t.length > 40 ? `${t.slice(0, 40)}…` : t;
}
