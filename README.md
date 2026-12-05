# LAISEE

**Local AI Story Engine and Editor.** Local-first roleplay with language models that run on your own computer. LAISEE is a desktop app for chatbot roleplayers: one character, narrative cards for premise, lore and locations, and a chronicle that remembers what happened. Your stories never leave your machine.

> **Status:** early development. You can import character cards, write narrative cards (genre, premise, location, lore, NPC, item, rule, custom), attach them to a story and chat with a local model. The chronicle, scene tracking, swipes and message editing come next. See `future_features.md` for what's planned later.

## Supported model servers

Any of these, running on the same computer:

| Server | Default address |
| --- | --- |
| [Ollama](https://ollama.com) | `http://127.0.0.1:11434/v1` |
| [LM Studio](https://lmstudio.ai) | `http://127.0.0.1:1234/v1` |
| [KoboldCpp](https://github.com/LostRuins/koboldcpp) | `http://127.0.0.1:5001/v1` |
| [llama.cpp server](https://github.com/ggml-org/llama.cpp) | `http://127.0.0.1:8080/v1` |

LAISEE finds them automatically on first launch. It refuses any address that isn't on this computer.

If the server was started with an API key (for example `--api-key` on llama.cpp, KoboldCpp or vLLM, LM Studio's "Require API key", or a proxy in front of Ollama), enter it under **API key** in the connection settings. LAISEE sends it as a `Bearer` token on every request and keeps it in the system keychain, not in `laisee.db`.

## Privacy and safety

- No accounts, no telemetry, no network calls except to the model server on this computer.
- The app can only read and write its own data folder. It has no file system or shell access.
- Your stories live in one SQLite file, `laisee.db`, in the app's data folder.
- Server API keys live in the system keychain (Keychain on macOS, Credential Manager on Windows), never in the database, exports or logs.

## Development

You need Node 22+ and Rust (stable). On Linux, also install Tauri's [system libraries](https://v2.tauri.app/start/prerequisites/).

```sh
npm install
npm run tauri dev      # run the app with hot reload
npm test               # unit tests
npm run typecheck
```

No model handy? `node scripts/fake-model.mjs` starts a stand-in server on Ollama's port that streams a canned reply.

To check a change against a real model, run the **Real model check** workflow in the Actions tab (it also runs on pull requests that touch prompts, the chronicle or the model adapters). It installs Ollama on a GitHub machine, plays the starter story for 12 turns and attaches a report. Locally, with Ollama running: `MODEL=llama3.2 npx tsx scripts/real-model-check.ts report.md`.

### Layout

| Path | What's there |
| --- | --- |
| `src/core/` | Roleplay logic with no UI code: model adapters, auto-detect, character card import and export, the prompt builder, length limits |
| `src/db/` | Database access |
| `src/ui/` | React interface |
| `src-tauri/` | The Rust desktop shell, database migrations and permissions |

### Installers

Unsigned Mac and Windows installers are built by GitHub Actions: Actions → **Build installers** → Run workflow. On a Mac, right-click the app and choose Open the first time, because it isn't signed yet.

For quick testing on an Apple Silicon Mac, skip the dmg and install from a terminal. Every Mac build refreshes a **dev** pre-release, and this script downloads it into `~/Applications`, clears the download quarantine flag on that one app and opens it, so there's no "unidentified developer" prompt:

```sh
brew install gh && gh auth login     # once
scripts/install-mac-dev.sh           # install the newest dev build
scripts/install-mac-dev.sh --build   # build the current main on GitHub, wait, then install
```

Those two compile nothing on your Mac.

To avoid GitHub Actions minutes altogether, build on your Mac instead. `--local` pulls the latest code into your clone, builds the app with `npm ci` and `tauri build`, and installs it the same way. It doesn't need `gh`, and works on Intel Macs too. The first build takes several minutes; later ones reuse Rust's build cache and are much quicker.

```sh
xcode-select --install                                           # once: Xcode command line tools
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # once: Rust
brew install node                                                # once: Node 22 or newer
scripts/install-mac-dev.sh --local                               # pull, build and install
```

The script checks for these and tells you what's missing. The app is ad-hoc signed (not notarized), and your stories in `~/Library/Application Support/app.laisee.desktop` are kept across reinstalls.

## Coming from LMRP

LAISEE used to be called LMRP. The first time LAISEE opens, it copies your stories from the old data folder (`app.lmrp.desktop`) into its own, and moves each saved API key over the first time that connection is used. The old folder is left in place as a backup; delete it yourself once you're happy everything came across. On a Mac, Keychain may ask once whether LAISEE can read a key the old app saved: choose **Always Allow**.

## License

[AGPL-3.0-or-later](LICENSE).
