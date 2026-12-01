import { useEffect, useState } from "react";
import { backendLabel, KNOWN_BACKENDS } from "../../core/backends";
import type { DetectedBackend } from "../../core/detect";
import type { BackendKind, ConnectionProfile } from "../../core/types";
import { newId } from "../../db/repo";
import { LimitedField } from "./LimitedField";
import type { Persona } from "../../core/cards/types";
import { useStore } from "../store";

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
  const isSaved = profiles.some((p) => p.id === editing.id);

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
  useEffect(() => {
    if (profiles.length > 0) return;
    void runDetect().then((found) => {
      if (found[0]) applyDetected(found[0]);
    });
  }, []);

  const applyDetected = (d: DetectedBackend) => {
    const existing = profiles.find((p) => p.kind === d.kind);
    setEditing(
      existing ?? { ...blank(), name: d.label, kind: d.kind, baseUrl: d.defaultUrl, model: d.models[0] ?? "" },
    );
    setModels(d.models);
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
        <div className="card">
          <h2>Find a model server</h2>
          <p className="muted">LMRP looks for model servers running on this computer. Nothing is sent anywhere else.</p>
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
                      {d.models.length} model{d.models.length === 1 ? "" : "s"} at {d.defaultUrl}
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
      </div>
    </section>
  );
}

/** The player's own characters. The default one is used for new stories. */
function PersonasCard() {
  const personas = useStore((s) => s.personas);
  const defaultPersonaId = useStore((s) => s.defaultPersonaId);
  const { savePersona, deletePersona, setDefaultPersona, setNotice } = useStore.getState();
  const [editing, setEditing] = useState<Persona | null>(null);

  return (
    <div className="card">
      <h2>Your personas</h2>
      <p className="muted">Who you play as. The model sees the name and description.</p>
      {personas.length > 0 && (
        <ul className="profiles">
          {personas.map((p) => (
            <li key={p.id}>
              <button className="link" onClick={() => setEditing(p)}>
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
                setEditing(null);
              }}
            >
              Save persona
            </button>
            <button onClick={() => setEditing(null)}>Cancel</button>
            {personas.some((p) => p.id === editing.id) && (
              <button
                className="danger"
                onClick={async () => {
                  await deletePersona(editing.id);
                  setEditing(null);
                }}
              >
                Delete
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="actions">
          <button onClick={() => setEditing({ id: newId(), name: "", description: "" })}>New persona</button>
        </div>
      )}
    </div>
  );
}
