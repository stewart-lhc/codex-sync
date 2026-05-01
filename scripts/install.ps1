$ErrorActionPreference = "Stop"

npm install
npm run build
npm link

Write-Host "codex-sync installed. Run: codex-sync doctor"
