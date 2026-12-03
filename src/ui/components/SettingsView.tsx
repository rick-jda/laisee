import { useEffect, useState } from "react";
import { backendLabel, KNOWN_BACKENDS } from "../../core/backends";
import type { DetectedBackend } from "../../core/detect";
import type { BackendKind, ConnectionProfile } from "../../core/types";
import { newId } from "../../db/repo";
import { LimitedField } from "./LimitedField";
import type { Persona } from "../../core/cards/types";
import { isNarrator } from "../../core/narrator";
import { PERSONA_TARGET } from "../../core/persona";
import { useStore, type TextSize, type Theme } from "../store";

const blank = (): ConnectionProfile => ({
  id: newId(),
  name: "Ollama",
  kind: "ollama",
  baseUrl: KNOWN_BACKENDS[0]!.defaultUrl,
  model: "",
  contextSize: 8192,
  maxTokens: 400,
  temperature: 0.8,
});

type Status = { kind: "ok" | "err" | "busy"; text: string };

export function SettingsView() {
  const profiles = useStore((s) => s.profiles);
  const activeProfileId = useStore((s) => s.activeProfileId);
  const { saveProfile, deleteProfile, setActiveProfile, detect, testProfile, setView } = useStore.getState();

  const [editing, setEditing] = useState<ConnectionProfile>(
    () => profiles.find((p) => p.id === activeProfileId) ?? blank(),
  );
  const [models, setModels] = useState<string[]>([]);
  const [detected, setDetected] = useState<DetectedBackend[] | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [detectStatus, setDetectStatus] = useState<Status | null>(null);
  const [showKey, setShowKey] = useState(false);
  const isSaved = profiles.some((p) => p.id === editing.id);
  // Remembered from when the page opened, so the welcome stays up through setup.
  const [firstRun] = useState(profiles.length === 0);

  const update = (patch: Partial<ConnectionProfile>) => setEditing((e) => ({ ...e, ...patch }));

  const runDetect = async () => {
    setDetectStatus({ kind: "busy", text: "Looking for model servers on this computer…" });
    const found = await detect();
    setDetected(found);
    setDetectStatus(
      found.length
        ? { kind: "ok", text: `Found ${found.map((f) => f.label).join(", ")}.` }
        : { kind: "err", text: "No model server found. Start Ollama, LM Studio, KoboldCpp or llama.cpp, then try again." },
    );
    return found;
  };

  // First run: look for a server straight away and fill in the first one found.
  // While none is running, look again every few seconds, so starting Ollama is enough.
  useEffect(() => {
    if (profiles.length > 0) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = async () => {
      const found = await runDetect();
      if (stopped) return;
      if (found[0]) applyDetected(found[0]);
      else timer = setTimeout(() => void attempt(), 5000);
    };
    void attempt();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  const applyDetected = (d: DetectedBackend) => {
    const existing = profiles.find((p) => p.kind === d.kind);
    setEditing(
      existing ?? { ...blank(), name: d.label, kind: d.kind, baseUrl: d.defaultUrl, model: d.models[0] ?? "" },
    );
    setModels(d.models);
    setStatus(
      d.needsKey && !existing?.apiKey
        ? { kind: "err", text: `${d.label} needs an API key. Enter the key the server was started with, then press Test.` }
        : null,
    );
  };

  const runTest = async () => {
    setStatus({ kind: "busy", text: "Connecting…" });
    try {
      const list = await testProfile(editing);
      setModels(list);
      if (!editing.model && list[0]) update({ model: list[0] });
      setStatus({ kind: "ok", text: `Connected. ${list.length} model${list.length === 1 ? "" : "s"} available.` });
    } catch (err) {
      setStatus({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  const save = async () => {
    try {
      await saveProfile(editing, true);
      setStatus({ kind: "ok", text: "Saved. This connection is now in use." });
    } catch (err) {
      setStatus({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <section className="settings">
      <header className="chat-header">
        <h1>Settings</h1>
        {profiles.length > 0 && <button onClick={() => setView({ name: "chat" })}>Back to story</button>}
      </header>

      <div className="settings-body">
        {firstRun && <Welcome found={!!detected?.length} connected={profiles.length > 0} />}
        <div className="card">
          <h2>Find a model server</h2>
          <p className="muted">LAISEE looks for model servers running on this computer. Nothing is sent anywhere else.</p>
          <button className="primary" onClick={() => void runDetect()}>
            Auto-detect
          </button>
          {detectStatus && <p className={`status ${detectStatus.kind}`}>{detectStatus.text}</p>}
          {detected && detected.length > 0 && (
            <ul className="detected">
              {detected.map((d) => (
                <li key={d.kind}>
                  <span>
                    <strong>{d.label}</strong>
                    <span className="muted small">
                      {" "}
                      {d.needsKey ? "needs an API key" : `${d.models.length} model${d.models.length === 1 ? "" : "s"}`} at {d.defaultUrl}
                    </span>
                  </span>
                  <button onClick={() => applyDetected(d)}>Use</button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h2>{isSaved ? "Edit connection" : "New connection"}</h2>
          <div className="form">
            <label>
              Name
              <input value={editing.name} onChange={(e) => update({ name: e.target.value })} />
            </label>
            <label>
              Server type
              <select
                value={editing.kind}
                onChange={(e) => {
                  const kind = e.target.value as BackendKind;
                  const known = KNOWN_BACKENDS.find((b) => b.kind === kind);
                  update({ kind, baseUrl: known?.defaultUrl ?? editing.baseUrl, name: backendLabel(kind) });
                }}
              >
                {KNOWN_BACKENDS.map((b) => (
                  <option key={b.kind} value={b.kind}>
                    {b.label}
                  </option>
                ))}
                <option value="custom">Other (OpenAI-compatible)</option>
              </select>
            </label>
            <label className="wide">
              Address
              <input value={editing.baseUrl} onChange={(e) => update({ baseUrl: e.target.value })} spellCheck={false} />
            </label>
            <label className="wide">
              API key (optional)
              <div className="row">
                <input
                  type={showKey ? "text" : "password"}
                  value={editing.apiKey ?? ""}
                  onChange={(e) => update({ apiKey: e.target.value })}
                  placeholder="Only if the server asks for one"
                  autoComplete="off"
                  spellCheck={false}
                />
                <button type="button" onClick={() => setShowKey((v) => !v)} aria-pressed={showKey}>
                  {showKey ? "Hide" : "Show"}
                </button>
              </div>
              <span className="hint">
                For servers started with a key, like LM Studio, KoboldCpp, llama.cpp or vLLM with --api-key. Kept in your
                system keychain, never in stories or exports.
              </span>
            </label>
            <label className="wide">
              Model
              <div className="row">
                {models.length > 0 ? (
                  <select value={editing.model} onChange={(e) => update({ model: e.target.value })}>
                    {!models.includes(editing.model) && <option value={editing.model}>{editing.model || "Pick one"}</option>}
                    {models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={editing.model}
                    onChange={(e) => update({ model: e.target.value })}
                    placeholder="Press Test to load the list"
                    spellCheck={false}
                  />
                )}
                <button onClick={() => void runTest()}>Test</button>
              </div>
            </label>
            <label>
              Context size (tokens)
              <input
                type="number"
                min={512}
                step={512}
                value={editing.contextSize}
                onChange={(e) => update({ contextSize: Number(e.target.value) })}
              />
            </label>
            <label>
              Reply length (tokens)
              <input
                type="number"
                min={16}
                step={16}
                value={editing.maxTokens}
                onChange={(e) => update({ maxTokens: Number(e.target.value) })}
              />
            </label>
            <label>
              Temperature
              <input
                type="number"
                min={0}
                max={2}
                step={0.05}
                value={editing.temperature}
                onChange={(e) => update({ temperature: Number(e.target.value) })}
              />
            </label>
          </div>

          {status && <p className={`status ${status.kind}`}>{status.text}</p>}

          <div className="actions">
            <button className="primary" onClick={() => void save()} disabled={!editing.model.trim()}>
              {isSaved ? "Save and use" : "Add and use"}
            </button>
            {isSaved && (
              <button
                className="danger"
                onClick={() => {
                  void deleteProfile(editing.id);
                  setEditing(blank());
                }}
              >
                Delete
              </button>
            )}
          </div>
        </div>

        {profiles.length > 0 && (
          <div className="card">
            <h2>Saved connections</h2>
            <ul className="profiles">
              {profiles.map((p) => (
                <li key={p.id}>
                  <button className="link" onClick={() => setEditing(p)}>
                    {p.name} <span className="muted small">{p.model}</span>
                  </button>
                  {p.id === activeProfileId ? (
                    <span className="pill">In use</span>
                  ) : (
                    <button onClick={() => void setActiveProfile(p.id)}>Use</button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <PersonasCard />
        <AppearanceCard />
      </div>
    </section>
  );
}

/** The player's own characters. The default one is used for new stories. */
function PersonasCard() {
  const personas = useStore((s) => s.personas);
  const defaultPersonaId = useStore((s) => s.defaultPersonaId);
  const characters = useStore((s) => s.characters);
  const cards = useStore((s) => s.cards);
  const { savePersona, deletePersona, setDefaultPersona, setNotice, summarizePersona } = useStore.getState();
  const [editing, setEditing] = useState<Persona | null>(null);
  /** Where the persona being edited came from, when it was made from a character card. */
  const [madeFrom, setMadeFrom] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [sourceKey, setSourceKey] = useState("");
  const [working, setWorking] = useState(false);

  const mains = characters.filter((c) => !isNarrator(c.id));
  const npcs = cards.filter((c) => c.type === "npc");
  const edit = (p: Persona | null, note: string | null = null) => {
    setEditing(p);
    setMadeFrom(note);
  };

  /** "Create persona from character card": the model shortens the card; the card itself is left as it is. */
  async function fromCard() {
    const [kind, id] = sourceKey.split(":");
    const main = kind === "character" ? mains.find((c) => c.id === id) : undefined;
    const npc = kind === "npc" ? npcs.find((c) => c.id === id) : undefined;
    const src = main
      ? { name: main.name, description: main.description, personality: main.personality }
      : npc
        ? { name: npc.title, description: npc.content }
        : null;
    if (!src) return;
    setWorking(true);
    try {
      const summary = await summarizePersona(src);
      const how =
        summary.how === "model"
          ? `Summarized from ${src.name}'s card${summary.cut ? ", then cut at a sentence because the summary ran long" : ""}.`
          : summary.how === "cut"
            ? `No model answered, so this is ${src.name}'s description cut at a sentence.`
            : `Copied from ${src.name}'s card, which was already short.`;
      edit({ id: newId(), name: src.name, description: summary.description }, `${how} The card itself is unchanged. Adjust anything you like before saving.`);
      setPicking(false);
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="card">
      <h2>Your personas</h2>
      <p className="muted">Who you play as. The model sees the name and description.</p>
      {personas.length > 0 && (
        <ul className="profiles">
          {personas.map((p) => (
            <li key={p.id}>
              <button className="link" onClick={() => edit(p)}>
                {p.name}
              </button>
              {p.id === defaultPersonaId ? (
                <span className="pill">Default</span>
              ) : (
                <button onClick={() => void setDefaultPersona(p.id)}>Make default</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <div className="persona-edit">
          {madeFrom && <p className="muted">{madeFrom}</p>}
          <label className="stack">
            Name
            <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          </label>
          <LimitedField
            label="Description"
            limit="persona"
            rows={4}
            value={editing.description}
            onChange={(v) => setEditing({ ...editing, description: v })}
          />
          <div className="actions">
            <button
              className="primary"
              disabled={!editing.name.trim()}
              onClick={async () => {
                await savePersona({ ...editing, name: editing.name.trim() });
                setNotice(`Saved ${editing.name.trim()}.`);
                edit(null);
              }}
            >
              Save persona
            </button>
            <button onClick={() => edit(null)}>Cancel</button>
            {personas.some((p) => p.id === editing.id) && (
              <button
                className="danger"
                onClick={async () => {
                  await deletePersona(editing.id);
                  edit(null);
                }}
              >
                Delete
              </button>
            )}
          </div>
        </div>
      ) : picking ? (
        <div className="persona-edit">
          <label className="stack">
            Character card
            <select value={sourceKey} onChange={(e) => setSourceKey(e.target.value)} disabled={working}>
              <option value="">Choose a main character or NPC…</option>
              {mains.length > 0 && (
                <optgroup label="Main characters">
                  {mains.map((c) => (
                    <option key={c.id} value={`character:${c.id}`}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {npcs.length > 0 && (
                <optgroup label="NPCs">
                  {npcs.map((c) => (
                    <option key={c.id} value={`npc:${c.id}`}>
                      {c.title}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <p className="muted">
            The model shortens the card into a persona of about {PERSONA_TARGET} characters, since your persona is sent with every reply. You can
            edit it before saving, and the card stays as it is.
          </p>
          <div className="actions">
            <button className="primary" disabled={!sourceKey || working} onClick={() => void fromCard()}>
              {working ? "Shortening…" : "Create persona"}
            </button>
            <button disabled={working} onClick={() => setPicking(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button onClick={() => edit({ id: newId(), name: "", description: "" })}>New persona</button>
          <button disabled={!mains.length && !npcs.length} onClick={() => setPicking(true)}>
            Create persona from character card
          </button>
        </div>
      )}
    </div>
  );
}

/** First-run guide: get a model running, connect, then start playing. */
function Welcome({ found, connected }: { found: boolean; connected: boolean }) {
  const { addStarter, setView } = useStore.getState();
  return (
    <div className="card welcome">
      <h2>Welcome to LAISEE</h2>
      <p className="muted">
        LAISEE plays stories with an AI model that runs on your own computer. Nothing you write leaves this machine.
      </p>
      <ol>
        <li>
          {found || connected ? (
            <span>
              <strong>✓ Model server found.</strong>
            </span>
          ) : (
            <span>
              <strong>Start a model server.</strong> If you don't have one, install Ollama from <code>ollama.com</code>, then open a
              terminal and download a model:
              <Command text="ollama pull mistral-nemo" note="12B, good for roleplay with 16 GB of memory or more" />
              <Command text="ollama pull llama3.2" note="3B, for smaller machines" />
              <span className="muted small">LAISEE checks again every few seconds.</span>
            </span>
          )}
        </li>
        <li>
          {connected ? (
            <strong>✓ Connected.</strong>
          ) : (
            <span>
              <strong>Connect.</strong> <span className="muted">Pick a model in the connection below, then press Add and use.</span>
            </span>
          )}
        </li>
        <li>
          <strong>Start a story.</strong>{" "}
          <span className="cmd">
            <button className="primary" disabled={!connected} onClick={() => void addStarter()}>
              Play the starter story
            </button>
            <button disabled={!connected} onClick={() => setView({ name: "characters" })}>
              Import a character card
            </button>
          </span>
        </li>
      </ol>
    </div>
  );
}

function Command({ text, note }: { text: string; note: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="cmd">
      <code>{text}</code>
      <button
        className="ghost"
        onClick={() =>
          void navigator.clipboard
            .writeText(text)
            .then(() => setCopied(true))
            .catch(() => undefined)
        }
      >
        {copied ? "Copied" : "Copy"}
      </button>
      <span className="muted small">{note}</span>
    </span>
  );
}

function AppearanceCard() {
  const theme = useStore((s) => s.theme);
  const textSize = useStore((s) => s.textSize);
  const { setAppearance } = useStore.getState();
  return (
    <div className="card">
      <h2>Appearance</h2>
      <div className="form two">
        <label>
          Theme
          <select value={theme} onChange={(e) => void setAppearance({ theme: e.target.value as Theme })}>
            <option value="system">Match the system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label>
          Chat text size
          <select value={textSize} onChange={(e) => void setAppearance({ textSize: e.target.value as TextSize })}>
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </label>
      </div>
    </div>
  );
}
