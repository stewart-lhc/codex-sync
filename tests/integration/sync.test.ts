import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { describe, expect, test } from "vitest";
import { createTempDir } from "../support/temp.js";
import { joinRepository, runSync } from "../../src/sync.js";
import { createProgram } from "../../src/cli.js";
import { loadConfig, loadState } from "../../src/config.js";

describe("encrypted git sync", () => {
  test("syncs a fake Codex session between two devices without plaintext in the Git repository", async () => {
    const remote = await createTempDir();
    await execa("git", ["init", "--bare", remote]);

    const aHome = await createTempDir();
    const bHome = await createTempDir();
    const aState = await createTempDir();
    const bState = await createTempDir();

    await mkdir(path.join(aHome, "sessions", "2026", "04"), {
      recursive: true,
    });
    await writeFile(
      path.join(aHome, "sessions", "2026", "04", "rollout.jsonl"),
      "hello from device a\n",
    );

    await joinRepository({
      mode: "init",
      repoUrl: remote,
      codexHome: aHome,
      stateDir: aState,
      password: "sync-password",
      deviceName: "Device A",
      stableAgeMs: 0,
    });

    await joinRepository({
      mode: "join",
      repoUrl: remote,
      codexHome: bHome,
      stateDir: bState,
      password: "sync-password",
      deviceName: "Device B",
      stableAgeMs: 0,
    });

    await expect(
      readFile(
        path.join(bHome, "sessions", "2026", "04", "rollout.jsonl"),
        "utf8",
      ),
    ).resolves.toBe("hello from device a\n");

    const grep = await execa(
      "git",
      ["--git-dir", remote, "grep", "-I", "hello from device a", "codex-sync"],
      {
        reject: false,
      },
    );
    expect(grep.exitCode).toBe(1);
  });

  test("creates a conflict file when both devices edit the same config", async () => {
    const remote = await createTempDir();
    await execa("git", ["init", "--bare", remote]);

    const aHome = await createTempDir();
    const bHome = await createTempDir();
    const aState = await createTempDir();
    const bState = await createTempDir();

    await writeFile(path.join(aHome, "config.toml"), "model = 'a'\n");
    await joinRepository({
      mode: "init",
      repoUrl: remote,
      codexHome: aHome,
      stateDir: aState,
      password: "sync-password",
      deviceName: "Device A",
      stableAgeMs: 0,
    });
    await joinRepository({
      mode: "join",
      repoUrl: remote,
      codexHome: bHome,
      stateDir: bState,
      password: "sync-password",
      deviceName: "Device B",
      stableAgeMs: 0,
    });

    await writeFile(path.join(aHome, "config.toml"), "model = 'a2'\n");
    await writeFile(path.join(bHome, "config.toml"), "model = 'b2'\n");

    await runSync({ codexHome: aHome, stateDir: aState, stableAgeMs: 0 });
    const result = await runSync({
      codexHome: bHome,
      stateDir: bState,
      stableAgeMs: 0,
    });

    expect(result.conflicts.length).toBeGreaterThan(0);
    expect(await readFile(path.join(bHome, "config.toml"), "utf8")).toBe(
      "model = 'b2'\n",
    );
  });

  test("CLI init can sync freshly written files when stable age is set to zero", async () => {
    const remote = await createTempDir();
    await execa("git", ["init", "--bare", remote]);
    const codexHome = await createTempDir();
    const stateDir = await createTempDir();
    await writeFile(path.join(codexHome, "AGENTS.md"), "fresh file");
    const previousPassword = process.env.CODEX_SYNC_PASSWORD;
    process.env.CODEX_SYNC_PASSWORD = "sync-password";
    const originalStderrWrite = process.stderr.write;
    process.stderr.write = (() => true) as typeof process.stderr.write;
    try {
      const program = createProgram();
      await program.parseAsync(
        [
          "node",
          "codex-sync",
          "init",
          "--repo",
          remote,
          "--codex-home",
          codexHome,
          "--state-dir",
          stateDir,
          "--stable-age-seconds",
          "0",
        ],
        { from: "node" },
      );
    } finally {
      process.stderr.write = originalStderrWrite;
      if (previousPassword === undefined) {
        delete process.env.CODEX_SYNC_PASSWORD;
      } else {
        process.env.CODEX_SYNC_PASSWORD = previousPassword;
      }
    }

    const config = await loadConfig(stateDir);
    const state = await loadState(stateDir, config.deviceId);
    expect(state.lastLocalHashes).toHaveProperty("AGENTS.md");
  });
});
