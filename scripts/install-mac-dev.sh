#!/usr/bin/env bash
# Installs the latest LMRP development build on an Apple Silicon Mac.
#
#   scripts/install-mac-dev.sh           install the newest "dev" build
#   scripts/install-mac-dev.sh --build   start a fresh Mac build on GitHub,
#                                        wait for it, then install it
#
# Nothing is compiled on this Mac: GitHub Actions builds the app and this
# script only downloads it. It touches two things: ~/Applications/LMRP.app
# (replaced) and the download quarantine flag on that one app, so macOS opens
# it without the "unidentified developer" prompt. Your stories live in
# ~/Library/Application Support/app.lmrp.desktop and are left alone.
#
# Needs the GitHub CLI, signed in to an account that can read the repo:
#   brew install gh && gh auth login
set -euo pipefail

REPO="rick-jda/lmrp"
ASSET="LMRP-macos-arm64.app.tar.gz"
DEST="$HOME/Applications"
APP="$DEST/LMRP.app"

if ! command -v gh >/dev/null 2>&1; then
  echo "This needs the GitHub CLI. Install it with: brew install gh && gh auth login" >&2
  exit 1
fi
if [ "$(uname -m)" != "arm64" ]; then
  echo "This build is for Apple Silicon Macs only." >&2
  exit 1
fi

if [ "${1:-}" = "--build" ]; then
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
gh release download dev -R "$REPO" -p "$ASSET" -D "$tmp"
tar -xzf "$tmp/$ASSET" -C "$tmp"
if [ ! -d "$tmp/LMRP.app" ]; then
  echo "The download didn't contain LMRP.app." >&2
  exit 1
fi

# Quit a running copy so it can be replaced.
osascript -e 'tell application id "app.lmrp.desktop" to quit' >/dev/null 2>&1 || true

mkdir -p "$DEST"
rm -rf "$APP"
mv "$tmp/LMRP.app" "$APP"
xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true

echo "Installed $APP"
open "$APP"
