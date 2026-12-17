import { useEffect, useState } from "react";
import { TitleCard } from "./TravelStage";
import { TITLE_STYLE_INFO, TITLE_STYLES, type TitleCardsWhen, type TitleStyle } from "../../core/titleCards";
import { contextAdvice } from "../../core/adapters/contextSize";
import { backendLabel, KNOWN_BACKENDS } from "../../core/backends";
import type { DetectedBackend } from "../../core/detect";
import type { BackendKind, ConnectionProfile } from "../../core/types";
import { newId } from "../../db/repo";
import { DEFAULT_IMAGE_STYLE, DEFAULT_IMAGE_URL } from "../../core/imageGen";
import { useStore, type TextSize, type Theme, type ThoughtsPlace, type VnAutoWait, type VnFade, type VnHeadIcon, type VnTextSpeed } from "../store";
import type { ShotShape } from "../../core/dynamicShots";
import { COMPACT_PROFILE, type LimitsProfileName } from "../../core/limits";
import {
  BUILT_IN_PRESETS,
  DEFAULT_SAMPLERS,
  DEFAULT_TEMPERATURE,
  parseStopText,
  sameSettings,
  stopText,
  supports,
  type SamplerKey,
  type Samplers,
} from "../../core/samplers";

const blank = (): ConnectionProfile => ({
  id: newId(),
  name: "Ollama",
  kind: "ollama",
  baseUrl: KNOWN_BACKENDS[0]!.defaultUrl,
  model: "",
  contextSize: 8192,
  maxTokens: 400,
  temperature: DEFAULT_TEMPERATURE,
  samplers: DEFAULT_SAMPLERS,
  presetId: "balanced",
});

type Status = { kind: "ok" | "err" | "busy"; text: string };

export function SettingsView() {
  const profiles = useStore((s) => s.profiles);
  const activeProfileId = useStore((s) => s.activeProfileId);
  const { saveProfile, deleteProfile, setActiveProfile, detect, testProfile, checkContextSize, setView } = useStore.getState();

  const [editing, setEditing] = useState<ConnectionProfile>(
    () => profiles.find((p) => p.id === activeProfileId) ?? blank(),
  );
  const [models, setModels] = useState<string[]>([]);
  const [detected, setDetected] = useState<DetectedBackend[] | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [detectStatus, setDetectStatus] = useState<Status | null>(null);
  const [showKey, setShowKey] = useState(false);
  const isSaved = profiles.some((p) => p.id === editing.id);
  const serverInfo = useStore((s) => s.serverContext[editing.id] ?? null);
  const advice = contextAdvice(editing.contextSize, serverInfo);
  const [filled, setFilled] = useState<number | null>(null);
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
      const model = editing.model || list[0] || "";
      if (!editing.model && list[0]) update({ model: list[0] });
      // Fill in the context size the server reports, for a new connection or one still on the default.
      const info = await checkContextSize({ ...editing, model });
      const fresh = !isSaved || editing.contextSize === blank().contextSize;
      const fit = info?.setByApp ? (info.max && editing.contextSize > info.max ? info.max : null) : (info?.loaded ?? null);
      if (fresh && fit && fit !== editing.contextSize) {
        update({ contextSize: fit });
        setFilled(fit);
      } else setFilled(null);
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
                onChange={(e) => {
                  update({ contextSize: Number(e.target.value) });
                  setFilled(null);
                }}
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
            {filled ? (
              <span className="hint wide">Filled in from the server.</span>
            ) : advice && advice.level !== "ok" ? (
              <span className={`hint wide context-advice ${advice.level}`}>
                {advice.text}{" "}
                {advice.suggest && (
                  <button type="button" className="link" onClick={() => update({ contextSize: advice.suggest! })}>
                    Use {advice.suggest.toLocaleString("en-US")}
                  </button>
                )}
              </span>
            ) : advice ? (
              <span className="hint wide">{advice.text}</span>
            ) : (
              <span className="hint wide">
                {serverInfo === null && editing.id in useStore.getState().serverContext
                  ? "This server doesn't report its context size; match what the model was loaded with."
                  : "Press Test to read it from the server, where it reports one."}
              </span>
            )}
          </div>

          <SamplersSection editing={editing} update={update} />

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
        <RepliesCard />
        <PicturesCard />
        <AppearanceCard />
      </div>
    </section>
  );
}

/**
 * Who the player plays: any character. This shows which one new stories start
 * with, and points to the Library, where it's chosen.
 */
function PersonasCard() {
  const personas = useStore((s) => s.personas);
  const defaultPersonaId = useStore((s) => s.defaultPersonaId);
  const { setView } = useStore.getState();
  const current = personas.find((p) => p.id === defaultPersonaId);
  return (
    <div className="card">
      <h2>Who you play</h2>
      <p className="muted">
        You can play any character, sent with their short Side Character Mode text. Pick one for each story under Playing as in the Scene pane, or a default with Play as by
        default on their card. {current ? `New stories start with you as ${current.name}.` : "New stories start with no one picked."}
      </p>
      <div className="actions">
        <button onClick={() => setView({ name: "character", id: null })}>New character</button>
        {current && <button onClick={() => setView({ name: "character", id: current.id })}>Edit {current.name}</button>}
      </div>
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
            <button disabled={!connected} onClick={() => setView({ name: "cards", filter: "character" })}>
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

/**
 * The picture server for making portraits and expressions. Draw Things only for
 * now: its HTTP API server needs no key, and it only listens on this Mac.
 */
/** How replies are written: the hidden reroll, and the story size that bounds the prompt. */
function RepliesCard() {
  const hiddenReroll = useStore((s) => s.hiddenReroll);
  const limitsName = useStore((s) => s.limitsProfile);
  const { setHiddenReroll, setLimitsProfileName } = useStore.getState();
  return (
    <div className="card">
      <h2>Replies</h2>
      <label className="check">
        <input type="checkbox" checked={hiddenReroll} onChange={(e) => void setHiddenReroll(e.target.checked)} />
        Hidden reroll
      </label>
      <p className="muted small">
        Each reply to your turn is written twice and only the second is shown, the way a reroll often follows your
        lead better. The first is thrown away unseen. Replies take about twice as long on a local model, and the
        chat shows "Thinking…" meanwhile. Continue and rerolls you ask for are written once.
      </p>
      <div className="form two">
        <label>
          Story size
          <select value={limitsName} onChange={(e) => void setLimitsProfileName(e.target.value as LimitsProfileName)}>
            <option value="standard">Standard</option>
            <option value="compact">Compact, for small models</option>
          </select>
        </label>
      </div>
      <p className="muted small">
        {limitsName === "compact"
          ? `Compact keeps prompts small for small models and short context windows: shorter limits on every field (a character's description ${COMPACT_PROFILE.limits["character.description"].toLocaleString()} characters, a lore card ${COMPACT_PROFILE.limits.lore}), keyword cards and the chronicle get a smaller share of the context, keywords are looked for in the last ${COMPACT_PROFILE.scanDepth} messages, replies stop at ${COMPACT_PROFILE.replyCap} tokens and example dialogue isn't sent. The Scene pane says when a story has more cards attached than Compact allows. Text over a limit is kept whole and only marked red.`
          : "Standard suits models with room to spare. Pick Compact for small models: shorter fields, smaller shares of the context for keyword cards and the chronicle, shorter replies and no example dialogue."}
      </p>
    </div>
  );
}

function PicturesCard() {
  const savedUrl = useStore((s) => s.imageServerUrl);
  const savedStyle = useStore((s) => s.imageStyle);
  const { setImageSettings, testImageServer } = useStore.getState();
  const [url, setUrl] = useState(savedUrl);
  const [style, setStyle] = useState(savedStyle);
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => setUrl(savedUrl), [savedUrl]);
  useEffect(() => setStyle(savedStyle), [savedStyle]);

  const test = async () => {
    setStatus({ kind: "busy", text: "Connecting…" });
    try {
      const info = await testImageServer(url);
      await setImageSettings({ url });
      setStatus({ kind: "ok", text: `Connected to Draw Things${info.model ? `, using ${info.model}` : ""}. Saved.` });
    } catch (err) {
      setStatus({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  const saveUrl = async () => {
    try {
      await setImageSettings({ url });
      setStatus(null);
    } catch (err) {
      setStatus({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="card pictures-card">
      <h2>Pictures</h2>
      <p className="muted">
        Make portraits and expressions with Draw Things, running on this Mac. In Draw Things, open Settings, turn on <strong>API Server</strong>, and
        choose <strong>HTTP</strong>. No key is needed. The model, picture size and steps are the ones set in Draw Things.
      </p>
      <div className="form">
        <label className="wide">
          Draw Things address
          <div className="row">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onBlur={() => url !== savedUrl && void saveUrl()}
              placeholder={DEFAULT_IMAGE_URL}
              spellCheck={false}
            />
            <button onClick={() => void test()}>Test</button>
          </div>
          <span className="hint">Usually {DEFAULT_IMAGE_URL}. Match the port shown under API Server in Draw Things.</span>
        </label>
        <label className="wide">
          Style for every picture
          <textarea
            rows={2}
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            onBlur={() => style !== savedStyle && void setImageSettings({ style })}
          />
          <span className="hint">
            Added before each character's look, so all pictures match. For example, add "anime style" or "oil painting". Pictures of places use it too, without the portrait words.{" "}
            {style !== DEFAULT_IMAGE_STYLE && (
              <button type="button" className="link" onClick={() => void setImageSettings({ style: DEFAULT_IMAGE_STYLE })}>
                Reset
              </button>
            )}
          </span>
        </label>
      </div>
      {status && <p className={`status ${status.kind}`}>{status.text}</p>}
    </div>
  );
}

function AppearanceCard() {
  const theme = useStore((s) => s.theme);
  const textSize = useStore((s) => s.textSize);
  const thoughtsPlace = useStore((s) => s.thoughtsPlace);
  const backdropOn = useStore((s) => s.backdropOn);
  const backdropStrength = useStore((s) => s.backdropStrength);
  const bubbleOpacity = useStore((s) => s.bubbleOpacity);
  const vnFade = useStore((s) => s.vnFade);
  const vnHeadIcon = useStore((s) => s.vnHeadIcon);
  const vnTextSpeed = useStore((s) => s.vnTextSpeed);
  const vnAutoWait = useStore((s) => s.vnAutoWait);
  const shotShape = useStore((s) => s.shotShape);
  const { setAppearance, setThoughts, setLayout } = useStore.getState();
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
        <label>
          Character's Thoughts
          <select value={thoughtsPlace} onChange={(e) => void setThoughts({ place: e.target.value as ThoughtsPlace })}>
            <option value="composer">Above the prompt box</option>
            <option value="top">Under the story header</option>
          </select>
        </label>
        <label>
          Visual Novel sprite fade
          <select
            value={vnFade}
            onChange={(e) => void setLayout({ vnFade: e.target.value as VnFade })}
            title="How quickly a sprite fades into a new mood or Form, and onto or off the stage. The text box steps aside for a matching moment while it happens. Off swaps at once with no pause; with Reduce motion turned on in your system settings, sprites always swap at once."
          >
            <option value="off">Off (swap at once)</option>
            <option value="fast">Fast</option>
            <option value="normal">Normal</option>
            <option value="slow">Slow</option>
          </select>
        </label>
        <label>
          RPG speaker head icon
          <select
            value={vnHeadIcon}
            onChange={(e) => void setLayout({ vnHeadIcon: e.target.value as VnHeadIcon })}
            title="RPG mode only: a small portrait of whoever is speaking, at the right of the text, cut from their sprite with its mood and the location's lighting. Set where it's cut on each sprite's Frame page (Head icon); the top third by default. It never shows your own character."
          >
            <option value="always">Always</option>
            <option value="offstage">Only when they're not on the stage</option>
            <option value="off">Off</option>
          </select>
        </label>
        <label>
          Visual Novel text speed
          <select
            value={vnTextSpeed}
            onChange={(e) => void setLayout({ vnTextSpeed: e.target.value as VnTextSpeed })}
            title="How fast a new reply's words appear in the Visual Novel and RPG views. Click the text (or press Space) to show the rest of the page at once. Off shows the whole reply as it arrives; with Reduce motion turned on in your system settings, words always appear at once."
          >
            <option value="off">Off (show at once)</option>
            <option value="slow">Slow</option>
            <option value="normal">Normal</option>
            <option value="fast">Fast</option>
          </select>
        </label>
        <label>
          Auto-advance wait
          <select
            value={vnAutoWait}
            onChange={(e) => void setLayout({ vnAutoWait: e.target.value as VnAutoWait })}
            title="With Auto turned on in the Visual Novel or RPG top row, how long a finished page stays before the next one turns by itself."
          >
            <option value="short">Short</option>
            <option value="normal">Normal</option>
            <option value="long">Long</option>
          </select>
        </label>
        <label>
          Dynamic Shot shape
          <select
            value={shotShape}
            onChange={(e) => void setLayout({ shotShape: e.target.value as ShotShape })}
            title="The shape a Dynamic Shot cuts in as over the Visual Novel stage. Whatever the shape, it only ever shows the shot's own picture."
          >
            <option value="triangle">Slanted triangle</option>
            <option value="circle">Circle</option>
            <option value="square">Square</option>
          </select>
        </label>
      </div>
      <TitleCardSettings />
      <div className="backdrop-settings">
        <label className="check">
          <input type="checkbox" checked={backdropOn} onChange={(e) => void setLayout({ backdropOn: e.target.checked })} />
          Show the current location's picture behind the chat
        </label>
        <div className="form two">
          <label>
            <span className="slider-head">
              Picture strength <span className="muted small">{Math.round(backdropStrength * 100)}%</span>
            </span>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              disabled={!backdropOn}
              value={Math.round(backdropStrength * 100)}
              onChange={(e) => void setLayout({ backdropStrength: Number(e.target.value) / 100 })}
              aria-label="Picture strength"
            />
          </label>
          <label>
            <span className="slider-head">
              Message bubbles <span className="muted small">{Math.round(bubbleOpacity * 100)}% solid</span>
            </span>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              disabled={!backdropOn}
              value={Math.round(bubbleOpacity * 100)}
              onChange={(e) => void setLayout({ bubbleOpacity: Number(e.target.value) / 100 })}
              aria-label="Message bubble opacity"
            />
          </label>
        </div>
        <p className="muted small">
          Location cards get pictures under Narrative cards. Lower the picture strength if text is hard to read; bubbles below 100% let the picture show
          through them.
        </p>
      </div>
    </div>
  );
}

interface SamplerField {
  key: SamplerKey;
  label: string;
  min: number;
  max?: number;
  step: number;
  placeholder: string;
}

const SAMPLER_GROUPS: { title: string; hint: string; fields: SamplerField[] }[] = [
  {
    title: "Word choice",
    hint: "Min-p trims unlikely words relative to the likeliest one and suits most models. Top-p and Top-k are older cuts; leave them empty when using min-p.",
    fields: [
      { key: "minP", label: "Min-p", min: 0, max: 1, step: 0.01, placeholder: "Off" },
      { key: "topP", label: "Top-p", min: 0, max: 1, step: 0.01, placeholder: "Off" },
      { key: "topK", label: "Top-k", min: 0, step: 1, placeholder: "Off" },
    ],
  },
  {
    title: "Repetition",
    hint: "DRY stops the model looping whole phrases without dulling common words. The classic penalty (1 is off) works on single words over the last Range tokens.",
    fields: [
      { key: "dryMultiplier", label: "DRY strength", min: 0, max: 5, step: 0.05, placeholder: "Off" },
      { key: "dryBase", label: "DRY base", min: 1, max: 4, step: 0.05, placeholder: "1.75" },
      { key: "dryAllowedLength", label: "DRY allowed length", min: 1, max: 20, step: 1, placeholder: "2" },
      { key: "repPen", label: "Repetition penalty", min: 1, max: 2, step: 0.01, placeholder: "Off" },
      { key: "repPenRange", label: "Penalty range (tokens)", min: 0, step: 64, placeholder: "Server's" },
    ],
  },
  {
    title: "Variety",
    hint: "XTC sometimes skips the likeliest words for fresher prose, at some cost to sense. Chance 0 is off; 0.5 with threshold 0.1 is a common start.",
    fields: [
      { key: "xtcProbability", label: "XTC chance", min: 0, max: 1, step: 0.05, placeholder: "Off" },
      { key: "xtcThreshold", label: "XTC threshold", min: 0, max: 0.5, step: 0.01, placeholder: "0.1" },
    ],
  },
];

const SAMPLER_NAMES: Record<keyof Samplers, string> = {
  minP: "min-p",
  topP: "top-p",
  topK: "top-k",
  repPen: "repetition penalty",
  repPenRange: "penalty range",
  dryMultiplier: "DRY",
  dryBase: "DRY",
  dryAllowedLength: "DRY",
  xtcProbability: "XTC",
  xtcThreshold: "XTC",
  stop: "stop words",
};

/** Sampler settings and presets for the connection being edited. */
function SamplersSection({
  editing,
  update,
}: {
  editing: ConnectionProfile;
  update: (patch: Partial<ConnectionProfile>) => void;
}) {
  const userPresets = useStore((s) => s.samplerPresets);
  const { saveSamplerPreset, deleteSamplerPreset } = useStore.getState();
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [stopDraft, setStopDraft] = useState(() => stopText(editing.samplers?.stop));
  useEffect(() => setStopDraft(stopText(editing.samplers?.stop)), [editing.id]);

  const all = [...BUILT_IN_PRESETS, ...userPresets];
  const picked = all.find((p) => p.id === editing.presetId);
  const matches = picked && sameSettings(picked, editing);
  const samplers = editing.samplers ?? {};
  const setSampler = (key: keyof Samplers, value: Samplers[keyof Samplers]) => {
    const next: Samplers = { ...samplers, [key]: value };
    if (value === undefined) delete next[key];
    update({ samplers: next });
  };
  const unsupported = [...new Set((Object.keys(SAMPLER_NAMES) as (keyof Samplers)[]).filter((k) => !supports(editing.kind, k)).map((k) => SAMPLER_NAMES[k]))];

  const savePreset = async () => {
    const name = naming?.trim();
    if (!name) return;
    const same = userPresets.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const id = same?.id ?? newId();
    await saveSamplerPreset({ id, name, temperature: editing.temperature, samplers: editing.samplers ?? {} });
    update({ presetId: id });
    setNaming(null);
  };

  return (
    <div className="samplers">
      <div className="samplers-title">
        <h3>Samplers</h3>
        <button type="button" className="link" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Hide settings" : "Show settings"}
        </button>
      </div>
      <div className="samplers-head">
        <label className="preset-pick">
          Preset
          <select
            value={matches ? picked!.id : ""}
            onChange={(e) => {
              const p = all.find((x) => x.id === e.target.value);
              if (!p) return;
              update({ presetId: p.id, temperature: p.temperature, samplers: { ...p.samplers } });
              setStopDraft(stopText(p.samplers.stop));
            }}
          >
            {!matches && <option value="">{picked ? `${picked.name} (changed)` : "Custom"}</option>}
            <optgroup label="Built in">
              {BUILT_IN_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
            {userPresets.length > 0 && (
              <optgroup label="Yours">
                {userPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        {naming === null ? (
          <button type="button" onClick={() => setNaming(picked && !picked.builtIn ? picked.name : "")}>
            Save as preset
          </button>
        ) : (
          <span className="row preset-name">
            <input
              autoFocus
              value={naming}
              placeholder="Preset name"
              onChange={(e) => setNaming(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void savePreset();
                if (e.key === "Escape") setNaming(null);
              }}
            />
            <button type="button" className="primary" disabled={!naming.trim()} onClick={() => void savePreset()}>
              Save
            </button>
            <button type="button" onClick={() => setNaming(null)}>
              Cancel
            </button>
          </span>
        )}
        {picked && !picked.builtIn && naming === null && (
          <button
            type="button"
            className="danger"
            onClick={() => {
              void deleteSamplerPreset(picked.id);
              update({ presetId: undefined });
            }}
          >
            Delete preset
          </button>
        )}
      </div>
      <p className="hint">
        Presets set temperature and the samplers below, and each connection keeps its own pick. An empty box isn't sent,
        so the server uses its own value. Story passes like the chronicle always run without these.
        {unsupported.length > 0 && ` ${backendLabel(editing.kind)} doesn't read ${listJoin(unsupported)}, so those are left out.`}
      </p>
      {open && (
        <>
          {SAMPLER_GROUPS.map((g) => (
            <div key={g.title} className="sampler-group">
              <h4>{g.title}</h4>
              <p className="hint">{g.hint}</p>
              <div className="form samplers-form">
                {g.fields.map((f) => {
                  const ok = supports(editing.kind, f.key);
                  return (
                    <label key={f.key} className={ok ? undefined : "off"} title={ok ? undefined : `${backendLabel(editing.kind)} doesn't read this`}>
                      {f.label}
                      <input
                        type="number"
                        min={f.min}
                        max={f.max}
                        step={f.step}
                        disabled={!ok}
                        placeholder={ok ? f.placeholder : "Not used"}
                        value={samplers[f.key] ?? ""}
                        onChange={(e) => setSampler(f.key, e.target.value === "" ? undefined : Number(e.target.value))}
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="sampler-group">
            <h4>Stop words</h4>
            <div className="form samplers-form">
              <label className="wide">
                <textarea
                  rows={3}
                  value={stopDraft}
                  disabled={!supports(editing.kind, "stop")}
                  placeholder={"One per line, for example\nUser:\nWrite \\n for a line break."}
                  onChange={(e) => {
                    setStopDraft(e.target.value);
                    const list = parseStopText(e.target.value);
                    setSampler("stop", list.length ? list : undefined);
                  }}
                  spellCheck={false}
                />
                <span className="hint">The reply ends as soon as the model writes one of these. Useful when a model starts writing your turn.</span>
              </label>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function listJoin(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

/** A made-up place, so the title card preview in Settings has something to announce. */
const SAMPLE_PLACE = {
  title: "Saltmarrow Village",
  content: "A fishing village clinging to grey cliffs, its nets strung between the houses to dry. The bell on the harbour wall rings whenever a boat comes home.",
  titleCard: { description: true },
};

/** When location title cards show during a move in the VN and RPG views, and how they look. */
function TitleCardSettings() {
  const when = useStore((s) => s.titleCards);
  const style = useStore((s) => s.titleStyle);
  const { setLayout } = useStore.getState();
  return (
    <div className="title-card-settings">
      <div className="form two">
        <label>
          Location title cards
          <select
            value={when}
            onChange={(e) => void setLayout({ titleCards: e.target.value as TitleCardsWhen })}
            title="When the story moves to another location in the Visual Novel or RPG view, a card announcing the place shows while the sprites are away: before the travel reply starts, or after it has finished. Click a title card to move on sooner."
          >
            <option value="before">Before the travel reply</option>
            <option value="after">After the travel reply</option>
            <option value="off">Off</option>
          </select>
        </label>
        <label>
          Title card style
          <select value={style} onChange={(e) => void setLayout({ titleStyle: e.target.value as TitleStyle })} title={TITLE_STYLE_INFO[style].hint}>
            {TITLE_STYLES.map((s) => (
              <option key={s} value={s}>
                {TITLE_STYLE_INFO[s].label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="title-preview" aria-label="Title card preview">
        <TitleCard card={SAMPLE_PLACE} style={style} preview />
      </div>
      <p className="muted small">
        {TITLE_STYLE_INFO[style].hint} Each location card can show its description with its title card, and pick its own style.
      </p>
    </div>
  );
}
