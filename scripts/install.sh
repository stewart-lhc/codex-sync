#!/usr/bin/env sh
set -eu

npm install
npm run build
npm link

echo "codex-sync installed. Run: codex-sync doctor"
