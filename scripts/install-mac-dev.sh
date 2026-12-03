#!/usr/bin/env bash
# Installs the latest LAISEE development build on a Mac.
#
#   scripts/install-mac-dev.sh           install the newest "dev" build
#   scripts/install-mac-dev.sh --build   start a fresh Mac build on GitHub,
#                                        wait for it, then install it
#   scripts/install-mac-dev.sh --local   pull the latest code and build it on
#                                        this Mac, then install it (no GitHub
#                                        Actions minutes, no gh needed)
#
# Without --local nothing is compiled on this Mac: GitHub Actions builds the
# app and this script only downloads it (Apple Silicon only). Either way it
# touches two things: ~/Applications/LAISEE.app (replaced) and the download
# quarantine flag on that one app, so macOS opens it without the "unidentified
# developer" prompt. Your stories live in
# ~/Library/Application Support/app.laisee.desktop and are left alone.
#
# The app used to be called LMRP. An old ~/Applications/LMRP.app is quit and
# removed. Its stories in ~/Library/Application Support/app.lmrp.desktop are
# not touched: LAISEE copies them over the first time it opens.
#
# The download modes need the GitHub CLI, signed in to an account that can
# read the repo:
#   brew install gh && gh auth login
#
# --local needs, once: Xcode command line tools, Rust and Node 22 (or newer).
# The script checks for them and says how to install anything missing.
set -euo pipefail

REPO="rick-jda/laisee"
ASSET="LAISEE-macos-arm64.app.tar.gz"
DEST="$HOME/Applications"
APP="$DEST/LAISEE.app"
# The app from before the rename to LAISEE.
OLD_APP="$DEST/LMRP.app"

MODE="${1:-}"
case "$MODE" in
  ""|--build|--local) ;;
  *)
    echo "Unknown option: $MODE (use --build, --local or nothing)" >&2
    exit 1
    ;;
esac

# Quits a running copy and puts the given LAISEE.app in ~/Applications.
install_app() {
  local src="$1"
  osascript -e 'tell application id "app.laisee.desktop" to quit' >/dev/null 2>&1 || true
  # Quit the old LMRP too, so its stories aren't mid-save when LAISEE copies them.
  osascript -e 'tell application id "app.lmrp.desktop" to quit' >/dev/null 2>&1 || true
  if [ -d "$OLD_APP" ]; then
    rm -rf "$OLD_APP"
    echo "Removed the old $OLD_APP (your stories are kept and carried over)"
  fi
  mkdir -p "$DEST"
  rm -rf "$APP"
  ditto "$src" "$APP"
  xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true
  echo "Installed $APP"
  open "$APP"
}

if [ "$MODE" = "--local" ]; then
  ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  cd "$ROOT"

  # Rust's installer puts cargo in ~/.cargo/bin, which a new shell may not have yet.
  # shellcheck disable=SC1091
  [ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"

  missing=0
  if ! xcode-select -p >/dev/null 2>&1; then
    echo "Missing: Xcode command line tools. Install with: xcode-select --install" >&2
    missing=1
  fi
  if ! command -v cargo >/dev/null 2>&1; then
    echo "Missing: Rust. Install with: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" >&2
    missing=1
  fi
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "Missing: Node.js 22 or newer. Install with: brew install node (or from https://nodejs.org)" >&2
    missing=1
  elif [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
    echo "Node $(node -v) is too old; LAISEE needs 22 or newer. Update with: brew upgrade node" >&2
    missing=1
  fi
  if ! command -v git >/dev/null 2>&1; then
    echo "Missing: git. It comes with the Xcode command line tools: xcode-select --install" >&2
    missing=1
  fi
  if [ "$missing" -ne 0 ]; then
    echo "Install the above, open a new terminal, then run this again." >&2
    exit 1
  fi

  echo "Pulling the latest code..."
  if ! git pull --ff-only; then
    echo "Couldn't fast-forward this clone (local changes or a diverged branch?). Fix that, or run again after: git stash" >&2
    exit 1
  fi

  echo "Installing JavaScript packages..."
  npm ci

  echo "Building the app (the first build takes several minutes; later ones are much faster)..."
  npx tauri build --bundles app

  built="$ROOT/src-tauri/target/release/bundle/macos/LAISEE.app"
  if [ ! -d "$built" ]; then
    echo "The build finished but $built wasn't there." >&2
    exit 1
  fi
  install_app "$built"
  exit 0
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "This needs the GitHub CLI. Install it with: brew install gh && gh auth login" >&2
  echo "Or build on this Mac instead: scripts/install-mac-dev.sh --local" >&2
  exit 1
fi
if [ "$(uname -m)" != "arm64" ]; then
  echo "The downloaded build is for Apple Silicon Macs only. On this Mac use: scripts/install-mac-dev.sh --local" >&2
  exit 1
fi

if [ "$MODE" = "--build" ]; then
  echo "Starting a Mac build on GitHub..."
  started="$(date -u -v-60S +%Y-%m-%dT%H:%M:%SZ)"  # a minute early, in case the clock is ahead
  gh workflow run build-installers.yml -R "$REPO" --ref main -f platforms=mac
  run_id=""
  for _ in $(seq 1 20); do
    sleep 3
    run_id="$(gh run list -R "$REPO" -w build-installers.yml -e workflow_dispatch -L 5 \
      --json databaseId,createdAt -q "[.[] | select(.createdAt >= \"$started\")][0].databaseId // empty")"
    [ -n "$run_id" ] && break
  done
  if [ -z "$run_id" ]; then
    echo "Couldn't find the build that was just started. Check the Actions tab." >&2
    exit 1
  fi
  echo "Waiting for the build (usually 3 to 10 minutes; GitHub's Mac runners can queue longer)..."
  gh run watch "$run_id" -R "$REPO" --exit-status --interval 30 >/dev/null
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

echo "Downloading the latest development build..."
if ! gh release download dev -R "$REPO" -p "$ASSET" -D "$tmp"; then
  echo "There's no LAISEE build to download yet. Start one with: scripts/install-mac-dev.sh --build" >&2
  exit 1
fi
tar -xzf "$tmp/$ASSET" -C "$tmp"
if [ ! -d "$tmp/LAISEE.app" ]; then
  echo "The download didn't contain LAISEE.app." >&2
  exit 1
fi

install_app "$tmp/LAISEE.app"
