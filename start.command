#!/bin/bash
# Starts ochecast with your installed Node.js — double-click in Finder (macOS).
# No Node.js? Use the ready-made download instead, see USER-GUIDE.md.
cd "$(dirname "$0")" || exit 1

# Finder starts this without your shell setup: add the usual Node.js locations.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  . "$HOME/.nvm/nvm.sh"
fi

pause() { read -r -p "Press Enter to close this window." _; }

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js was not found."
  echo "Install it from https://nodejs.org (version 20 or newer),"
  echo "or download the ready-made ochecast app (see USER-GUIDE.md)."
  pause
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "First start: installing ochecast's parts (needs internet once) ..."
  npm install --omit=dev || { pause; exit 1; }
fi

npm start || pause
