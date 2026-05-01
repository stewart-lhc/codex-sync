# Contributing

Thanks for helping improve `codex-sync`.

## Development Setup

```bash
git clone https://github.com/stewart-lhc/codex-sync.git
cd codex-sync
npm install
npm test
npm run build
npm run lint
npm run format:check
```

## Pull Request Expectations

- Keep changes focused.
- Add or update tests for behavior changes.
- Do not include real Codex sessions, tokens, local config, or sync repositories.
- Run the full validation suite before opening a pull request.
- Document user-facing CLI or behavior changes in `README.md` and `CHANGELOG.md`.

## Design Principles

- Prefer data preservation over clever merges.
- Treat the remote Git repository as untrusted storage.
- Keep the CLI scriptable: progress goes to stderr and machine-readable summaries go to stdout.
- Avoid platform-specific behavior unless it is isolated behind a small boundary.

## Reporting Bugs

Include:

- OS and Node.js version.
- `codex-sync --version`.
- The command you ran.
- Whether the issue happens with a temporary Codex home.
- Sanitized logs only. Do not paste secrets or raw private sessions.
