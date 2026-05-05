# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run build          # Compile TypeScript to dist/
npm run dev            # Run CLI from source via tsx
npm test               # Run all tests (vitest run)
npm run test:watch     # Run tests in watch mode
npm run lint           # ESLint check
npm run format:check   # Prettier check
```

Run a single test file:

```bash
npx vitest run tests/crypto.test.ts
```

Run tests matching a pattern:

```bash
npx vitest run -t "test name substring"
```

## Architecture

`codex-sync` is a CLI tool that provides encrypted, Git-backed cross-device sync for Codex sessions and configuration. It encrypts files from `~/.codex` into an incremental object store, pushes to a private Git repo on a fixed `codex-sync` branch, and restores on other devices.

### Module Responsibilities

- **main.ts** — Entry point, delegates to `cli.ts`
- **cli.ts** — Commander-based CLI with commands: `init`, `join`, `sync`, `restore`, `status`, `doctor`, `install-hooks`, `uninstall-hooks`, `daemon`, `run`
- **sync.ts** — Core orchestration: `joinRepository()` handles init/join flows; `runSync()` pulls remote, restores, creates local snapshot, and pushes. Uses `withLock()` for mutual exclusion
- **crypto.ts** — AES-256-GCM encryption/decryption, scrypt KDF for password→key derivation, HMAC-based object IDs. The vault key is a random 32-byte key protected by the user's password via a `Keybox`
- **git-store.ts** — Git operations via `execa`: clone, pull --rebase, commit, push with retry. Always operates on the `codex-sync` branch
- **object-store.ts** — Incremental encrypted object store. Files are gzip-compressed then encrypted as blob files under `objects/<prefix>/<objectId>.blob`. Manifests are encrypted JSON under `manifests/<yyyy>/<mm>/`
- **scanner.ts** — Scans `~/.codex` using `fast-glob`, applies include/exclude profile patterns, skips files that are too large (>95 MiB) or recently modified (<120s)
- **profile.ts** — Include/exclude glob patterns for what gets synced. Uses `minimatch` with case-insensitive matching on Windows
- **restore.ts** — Applies a manifest to `~/.codex`. Conservative conflict handling: if a file changed both locally and remotely, the remote version is written as `<name>.codex-sync-conflict.<device>.<timestamp>.ext` beside the original
- **config.ts** — Manages `~/.codex-sync/config.json` (LocalConfig) and `state.json` (LocalState). State tracks last applied/local snapshot IDs and file hashes for change detection
- **paths.ts** — Constants (SYNC_BRANCH, defaults) and path utilities (`toPosixPath`, `fromPosixPath`, `sanitizeId`)
- **keychain.ts** — Vault key persistence: prefers OS keychain via optional `keytar` dependency, falls back to `~/.codex-sync/vault.key` file
- **lock.ts** — File-based lock (`sync.lock`) with 30-minute stale lock cleanup
- **scheduler.ts** — Platform-specific automatic sync: Windows schtasks, macOS launchd. Daemon mode polls for Codex process and syncs on start/stop

### Data Flow

```
sync → scan codex home → encrypt changed files → write manifest → git commit+push
restore → pull → read manifest → decrypt objects → write to codex home (with conflict detection)
```

### Security Model

- Remote repo is untrusted storage — all content is encrypted
- Object IDs are HMAC-based (vault key as HMAC secret) so observers can't guess contents from hashes
- Password → scrypt → KEK → decrypts vault key (in Keybox)
- Vault key stored in OS keychain when available; file fallback disables automatic hooks

### Design Principles (from CONTRIBUTING.md)

- Prefer data preservation over clever merges
- Treat the remote Git repository as untrusted storage
- Keep the CLI scriptable: progress → stderr, machine-readable summaries → stdout
- Avoid platform-specific behavior unless isolated behind a small boundary

## Tech Stack

- **Runtime**: Node.js >= 24, ESM (`"type": "module"`)
- **Language**: TypeScript 5.9, strict mode, ES2022 target, NodeNext module resolution
- **CLI**: Commander
- **Process execution**: execa
- **File scanning**: fast-glob
- **Glob matching**: minimatch
- **Optional**: keytar (OS keychain)
- **Testing**: Vitest (30s timeouts)
- **Linting**: ESLint 9 with typescript-eslint
- **Formatting**: Prettier
