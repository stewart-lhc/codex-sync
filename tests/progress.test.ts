import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { describe, expect, test } from "vitest";
import { joinRepository } from "../src/sync.js";
import { createTempDir } from "./support/temp.js";

describe("progress reporting", () => {
  test("reports long-running init phases", async () => {
    const remote = await createTempDir();
    await execa("git", ["init", "--bare", remote]);
    const codexHome = await createTempDir();
    const stateDir = await createTempDir();
    await mkdir(path.join(codexHome, "sessions"), { recursive: true });
    await writeFile(path.join(codexHome, "sessions", "one.jsonl"), "{}\n");

    const messages: string[] = [];
    await joinRepository({
      mode: "init",
      repoUrl: remote,
      codexHome,
      stateDir,
      password: "pw",
      stableAgeMs: 0,
      onProgress: (event) => messages.push(event.message),
    });

    expect(messages).toEqual(
      expect.arrayContaining([
        "Opening sync repository",
        "Deriving encryption key",
        "Scanning Codex home",
        "Encrypting changed files",
        "Pushing encrypted snapshot",
      ]),
    );
  });
});
