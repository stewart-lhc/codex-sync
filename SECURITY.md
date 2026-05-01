# Security Policy

`codex-sync` handles sensitive local Codex data. Please report security issues privately before opening a public issue.

## Supported Versions

The project is currently pre-1.0. Security fixes will target the latest commit on `main` until formal releases begin.

## Reporting a Vulnerability

Please report vulnerabilities through GitHub Security Advisories for this repository when available. If that is not available, contact the repository owner through GitHub with a minimal description and ask for a private disclosure channel.

Do not include real tokens, raw Codex session contents, or private repository data in public issues.

## Security Boundaries

Expected protections:

- Synced file content is encrypted before it reaches the Git repository.
- The sync password is not stored.
- Auth files and sandbox secrets are excluded by default.
- Local conflicts preserve local files.

Not guaranteed:

- Hiding file sizes, device counts, event timing, or the existence of encrypted objects.
- Multi-user access control inside a shared sync repository.
- Recovery if the sync password and all local keychain copies are lost.

## Recommended Usage

- Use a dedicated private Git repository for sync data.
- Use a strong unique sync password.
- Test `init`, `join`, and `sync` with temporary Codex homes before syncing real data.
- Keep regular backups of important project repositories separately.
