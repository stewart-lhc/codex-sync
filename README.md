# codex-sync

[![CI](https://github.com/stewart-lhc/codex-sync/actions/workflows/ci.yml/badge.svg)](https://github.com/stewart-lhc/codex-sync/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Encrypted Git-backed cross-device sync for Codex sessions, global settings, skills, rules, memories, automations, scripts, and plugin metadata.

`codex-sync` is for people who use Codex on more than one machine and want the same working memory everywhere without syncing project source code or leaking plaintext session data into a remote repository.

## Highlights

- End-to-end encrypted sync over your own private Git repository.
- Incremental encrypted object store instead of repeated full archives.
- Conservative conflict handling: local files are preserved and remote conflicts are written beside them.
- Windows and macOS support, with optional login/hourly hooks.
- Safe default profile that excludes auth tokens, sandbox secrets, SQLite/WAL files, logs, caches, generated images, and worktrees.
- CLI-first workflow that can later power tray apps or local dashboards.

## Project Status

This project is early and intentionally conservative. The core CLI, encryption, Git storage, restore logic, conflict handling, and tests are implemented, but you should still treat it as alpha software until you have tested it against your own Codex setup.

Before using it with real data:

1. Create a dedicated private Git repository for sync data.
2. Run `codex-sync doctor`.
3. Run `codex-sync init` and `codex-sync join` on test Codex homes if you can.
4. Keep your normal project code in Git; do not use this tool as a source-code backup system.

## Installation

Requirements:

- Node.js 24 or newer.
- Git CLI.
- A GitHub/Git remote you can push to.
- Windows or macOS for automatic hooks.

Install from the repository:

```bash
git clone https://github.com/stewart-lhc/codex-sync.git
cd codex-sync
npm install
npm run build
npm link
```

Windows PowerShell helper:

```powershell
.\scripts\install.ps1
```

macOS/Linux shell helper:

```bash
./scripts/install.sh
```

Check the CLI:

```bash
codex-sync --help
codex-sync doctor
```

Check Git remote access before initializing:

```bash
codex-sync doctor --repo <private-git-url>
```

## Quick Start

Create an empty private Git repository for encrypted sync data. Then initialize the first device:

```bash
codex-sync init --repo <private-git-url>
```

For test runs where you just created files and do not want to wait for the default 120 second stability window:

```bash
codex-sync init --repo <private-git-url> --stable-age-seconds 0
```

Join a second device:

```bash
codex-sync join --repo <same-private-git-url>
```

Run manual sync:

```bash
codex-sync sync
codex-sync status
```

Tune scan thresholds when needed:

```bash
codex-sync sync --stable-age-seconds 30 --max-file-mb 50
codex-sync status --stable-age-seconds 0
```

Preview a restore:

```bash
codex-sync restore --snapshot latest --dry-run
```

Wrap a Codex command with pre/post sync:

```bash
codex-sync run -- codex
```

Install automatic login/hourly hooks after manual sync is working:

```bash
codex-sync install-hooks
```

## What Gets Synced

Included by default:

- `AGENTS.md`
- `config.toml`
- `.codex-global-state.json`
- `history.jsonl`
- `session_index.jsonl`
- `sessions/**`
- `archived_sessions/**`
- `skills/**`
- `superpowers/**`
- `rules/**`
- `memories/**`
- `automations/**`
- `scripts/**`
- Plugin text and metadata files such as `*.json`, `*.toml`, `*.yaml`, `*.yml`, and `*.md`

Excluded by default:

- `auth.json`
- `cap_sid`
- `installation_id`
- `.sandbox*/**`
- `.sandbox-secrets/**`
- `cache/**`
- `.tmp/**`
- `tmp/**`
- `log/**`
- `logs*`
- `*.log`
- `*.sqlite`
- `*.sqlite-wal`
- `*.sqlite-shm`
- `generated_images/**`
- `worktrees/**`
- `vendor_imports/**`
- `models_cache.json`

Files larger than 95 MiB are skipped. Files modified in the last 120 seconds are skipped to avoid copying partially written Codex state.

## Security Model

The sync repository is treated as untrusted storage.

- `init` generates a random 32-byte vault key.
- The sync password protects that vault key through `scrypt`.
- Manifests and file objects are encrypted with `AES-256-GCM`.
- Object IDs are HMAC-based so repository observers cannot directly guess file contents from hashes.
- The vault key is stored in the OS keychain when available.
- If keychain support is unavailable, manual sync can fall back to `~/.codex-sync/vault.key`; automatic hooks are refused in that mode.

The repository should still be private because device metadata and encrypted object sizes can reveal operational patterns.

## Conflict Handling

`codex-sync` does not silently overwrite local edits when both local and remote files changed.

If a conflict is detected, the local file remains in place and the remote version is written beside it:

```text
config.codex-sync-conflict.<device>.<timestamp>.toml
```

Conflict records are appended to:

```text
~/.codex-sync/conflicts.jsonl
```

## Repository Layout

The encrypted sync repository uses the fixed branch `codex-sync`:

```text
keybox/v1.json
devices/<deviceId>.json
manifests/<yyyy>/<mm>/<snapshotId>.manifest.enc
objects/<prefix>/<objectId>.blob
events/<deviceId>/<timestamp>.json
.gitattributes
```

`objects/**` and `manifests/**` contain encrypted content. Device and event files contain non-sensitive operational metadata.

## Commands

```text
codex-sync init --repo <git-url>
codex-sync join --repo <git-url>
codex-sync sync [--stable-age-seconds <seconds>] [--max-file-mb <MiB>]
codex-sync restore --snapshot latest --dry-run
codex-sync status [--stable-age-seconds <seconds>] [--max-file-mb <MiB>]
codex-sync doctor [--repo <git-url>]
codex-sync install-hooks
codex-sync uninstall-hooks
codex-sync run -- <command>
```

Use `CODEX_SYNC_PASSWORD` for non-interactive automation:

```bash
CODEX_SYNC_PASSWORD="..." codex-sync init --repo <git-url>
```

## Real-World Test Run

Before syncing your real Codex home across devices, run a controlled test:

```bash
mkdir /tmp/codex-sync-test-home
echo "test instructions" > /tmp/codex-sync-test-home/AGENTS.md
codex-sync init \
  --repo <private-git-url> \
  --codex-home /tmp/codex-sync-test-home \
  --state-dir /tmp/codex-sync-test-state \
  --stable-age-seconds 0
```

The command prints progress to stderr and a JSON summary to stdout. After that, run:

```bash
codex-sync status --state-dir /tmp/codex-sync-test-state --stable-age-seconds 0
```

The status output includes scan thresholds, included examples, skipped examples, and skipped reason counts.

## Development

```bash
npm install
npm test
npm run build
npm run lint
npm run format:check
```

Run the CLI from source:

```bash
npm run build
node dist/main.js --help
```

Link the CLI locally:

```bash
npm link
codex-sync --version
```

## Roadmap

- Better first-run wizard for creating or validating the sync repository.
- Configurable include/exclude profiles.
- Smarter conflict inspection and guided resolution.
- Signed release artifacts.
- Packaged installers for Windows and macOS.
- Tray application built on top of the existing CLI core.
- More detailed sync telemetry without leaking sensitive content.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) before opening issues or pull requests.

## License

MIT. See [LICENSE](LICENSE).
