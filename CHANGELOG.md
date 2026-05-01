# Changelog

All notable changes to this project will be documented here.

## 0.1.0 - 2026-05-01

- Initial public release.
- Added encrypted Git-backed object store.
- Added CLI commands: `init`, `join`, `sync`, `restore`, `status`, `doctor`, `install-hooks`, `uninstall-hooks`, and `run`.
- Added `--stable-age-seconds` and `--max-file-mb` scan tuning options for MVP testing and recovery workflows.
- Added `doctor --repo` remote preflight checks.
- Added richer `status` and `doctor` scan summaries with skipped reason breakdowns and examples.
- Added conservative conflict handling.
- Added Windows Task Scheduler and macOS LaunchAgent hook installation.
- Added safe default sync profile for Codex sessions, skills, rules, memories, automations, scripts, and plugin metadata.
- Added tests for encryption, scanning, restore conflicts, manifest deletion behavior, scheduler process detection, progress reporting, and Git sync integration.
