import { minimatch } from "minimatch";

const matchOptions = { dot: true, nocase: process.platform === "win32" };

export const includePatterns = [
  "AGENTS.md",
  "config.toml",
  ".codex-global-state.json",
  "history.jsonl",
  "session_index.jsonl",
  "sessions/**",
  "archived_sessions/**",
  "skills/**",
  "superpowers/**",
  "rules/**",
  "memories/**",
  "automations/**",
  "scripts/**",
  "plugins/**/*.json",
  "plugins/**/*.toml",
  "plugins/**/*.yaml",
  "plugins/**/*.yml",
  "plugins/**/*.md",
];

export const excludePatterns = [
  "auth.json",
  "cap_sid",
  "installation_id",
  ".sandbox*",
  ".sandbox*/**",
  ".sandbox-secrets/**",
  "cache/**",
  ".tmp/**",
  "tmp/**",
  "log/**",
  "logs*",
  "logs*/**",
  "*.log",
  "**/*.log",
  "*.sqlite",
  "**/*.sqlite",
  "*.sqlite-wal",
  "**/*.sqlite-wal",
  "*.sqlite-shm",
  "**/*.sqlite-shm",
  "generated_images/**",
  "worktrees/**",
  "vendor_imports/**",
  "models_cache.json",
];

export function isIncluded(relativePath: string): boolean {
  return includePatterns.some((pattern) =>
    minimatch(relativePath, pattern, matchOptions),
  );
}

export function isExcluded(relativePath: string): boolean {
  return excludePatterns.some((pattern) =>
    minimatch(relativePath, pattern, matchOptions),
  );
}
