import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { createTempDir } from "./support/temp.js";
import { scanCodexHome } from "../src/scanner.js";

describe("default sync profile", () => {
  test("includes Codex state files and excludes secrets, live databases, cache, and logs", async () => {
    const codexHome = await createTempDir();
    await writeFile(path.join(codexHome, "AGENTS.md"), "global instructions");
    await writeFile(path.join(codexHome, "config.toml"), "model = 'gpt'");
    await writeFile(path.join(codexHome, "auth.json"), '{"token":"secret"}');
    await writeFile(path.join(codexHome, "logs_2.sqlite"), "sqlite");
    await writeFile(path.join(codexHome, "sandbox.log"), "log");
    await mkdir(path.join(codexHome, "sessions", "2026", "04"), {
      recursive: true,
    });
    await writeFile(
      path.join(codexHome, "sessions", "2026", "04", "rollout.jsonl"),
      "{}\n",
    );
    await mkdir(path.join(codexHome, "cache"), { recursive: true });
    await writeFile(path.join(codexHome, "cache", "artifact.json"), "{}");

    const result = await scanCodexHome({
      codexHome,
      now: Date.now() + 180_000,
    });

    expect(result.entries.map((entry) => entry.path).sort()).toEqual([
      "AGENTS.md",
      "config.toml",
      "sessions/2026/04/rollout.jsonl",
    ]);
    expect(result.skipped.map((entry) => entry.path).sort()).toContain(
      "auth.json",
    );
    expect(result.skipped.map((entry) => entry.path).sort()).toContain(
      "logs_2.sqlite",
    );
    expect(result.skipped.map((entry) => entry.path).sort()).toContain(
      "cache/artifact.json",
    );
  });

  test("skips files above the configured size limit and files modified too recently", async () => {
    const codexHome = await createTempDir();
    await writeFile(path.join(codexHome, "history.jsonl"), "0123456789");
    await writeFile(path.join(codexHome, "session_index.jsonl"), "{}\n");

    const result = await scanCodexHome({
      codexHome,
      maxFileBytes: 4,
      stableAgeMs: 120_000,
      now: Date.now(),
    });

    expect(result.entries).toEqual([]);
    expect(result.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "history.jsonl", reason: "too-large" }),
        expect.objectContaining({
          path: "session_index.jsonl",
          reason: "recently-modified",
        }),
      ]),
    );
  });
});

describe("custom sync profile", () => {
  test("custom include patterns add to defaults", async () => {
    const codexHome = await createTempDir();
    await writeFile(path.join(codexHome, "AGENTS.md"), "instructions");
    await writeFile(path.join(codexHome, "notes.txt"), "my notes");
    await writeFile(path.join(codexHome, "data.csv"), "a,b,c");

    const result = await scanCodexHome({
      codexHome,
      now: Date.now() + 180_000,
      includePatterns: ["**/*.txt"],
    });

    expect(result.entries.map((e) => e.path).sort()).toEqual([
      "AGENTS.md",
      "notes.txt",
    ]);
  });

  test("custom exclude patterns add to defaults", async () => {
    const codexHome = await createTempDir();
    await writeFile(path.join(codexHome, "AGENTS.md"), "instructions");
    await writeFile(path.join(codexHome, "config.toml"), "key = 1");

    const result = await scanCodexHome({
      codexHome,
      now: Date.now() + 180_000,
      excludePatterns: ["AGENTS.md"],
    });

    expect(result.entries.map((e) => e.path)).toEqual(["config.toml"]);
    expect(result.skipped.map((e) => e.path)).toContain("AGENTS.md");
  });

  test("custom patterns do not override default excludes", async () => {
    const codexHome = await createTempDir();
    await writeFile(path.join(codexHome, "auth.json"), '{"token":"secret"}');

    const result = await scanCodexHome({
      codexHome,
      now: Date.now() + 180_000,
      includePatterns: ["**/*.json"],
    });

    expect(result.entries.map((e) => e.path)).toEqual([]);
    expect(result.skipped.map((e) => e.path)).toContain("auth.json");
  });

  test("custom include and exclude patterns work together", async () => {
    const codexHome = await createTempDir();
    await writeFile(path.join(codexHome, "notes.txt"), "notes");
    await writeFile(path.join(codexHome, "secret.txt"), "secret");

    const result = await scanCodexHome({
      codexHome,
      now: Date.now() + 180_000,
      includePatterns: ["**/*.txt"],
      excludePatterns: ["secret.txt"],
    });

    expect(result.entries.map((e) => e.path)).toEqual(["notes.txt"]);
    expect(result.skipped.map((e) => e.path)).toContain("secret.txt");
  });
});
