#!/bin/sh
# MidiTakt: fetch what it needs and build it. Run it once, and again after an update.
set -e
cd "$(dirname "$0")"
major=$(node -p "parseInt(process.versions.node)" 2>/dev/null || echo 0)
if [ "$major" -lt 24 ]; then
  echo "MidiTakt needs Node.js 24 or newer (found: $(node -v 2>/dev/null || echo none))."
  echo "Install it from https://nodejs.org/ (or with your package manager / nvm) and run ./install.sh again."
  exit 1
fi
npm ci
npm run build
echo
echo "Done. Start MidiTakt with ./start.sh and open http://127.0.0.1:8070/"
