import os from "node:os";
import path from "node:path";

export const SYNC_BRANCH = "codex-sync" as const;
export const DEFAULT_MAX_FILE_BYTES = 95 * 1024 * 1024;
export const DEFAULT_STABLE_AGE_MS = 120_000;
export const TOOL_VERSION = "0.1.0";

export function defaultCodexHome(): string {
  return path.join(os.homedir(), ".codex");
}

export function defaultStateDir(): string {
  return path.join(os.homedir(), ".codex-sync");
}

export function defaultRepoDir(stateDir = defaultStateDir()): string {
  return path.join(stateDir, "repo");
}

export function toPosixPath(value: string): string {
  return value.split(path.sep).join("/");
}

export function fromPosixPath(value: string): string {
  return value.split("/").join(path.sep);
}

export function sanitizeId(value: string): string {
  return (
    value.replace(/[^a-zA-Z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "") || "unknown"
  );
}
