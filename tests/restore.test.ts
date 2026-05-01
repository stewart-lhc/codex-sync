import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { createTempDir } from "./support/temp.js";
import { applyManifestToCodexHome } from "../src/restore.js";
import type { Manifest, StoredObjectReader } from "../src/types.js";

describe("restore and conflict handling", () => {
  test("writes remote files when local copy has not changed", async () => {
    const codexHome = await createTempDir();
    const stateDir = await createTempDir();
    const reader: StoredObjectReader = async () => Buffer.from("remote config");
    const manifest = manifestWith(
      "config.toml",
      "remote-object",
      "remote-hash",
    );

    await applyManifestToCodexHome({ codexHome, stateDir, manifest, reader });

    await expect(
      readFile(path.join(codexHome, "config.toml"), "utf8"),
    ).resolves.toBe("remote config");
  });

  test("preserves local changes and writes remote content as a conflict sibling", async () => {
    const codexHome = await createTempDir();
    const stateDir = await createTempDir();
    await writeFile(path.join(codexHome, "config.toml"), "old");

    const oldManifest = manifestWith(
      "config.toml",
      "old-object",
      sha256Text("old"),
    );
    const oldReader: StoredObjectReader = async () => Buffer.from("old");
    await applyManifestToCodexHome({
      codexHome,
      stateDir,
      manifest: oldManifest,
      reader: oldReader,
    });

    await writeFile(path.join(codexHome, "config.toml"), "local edit");
    const newManifest = manifestWith(
      "config.toml",
      "remote-object",
      sha256Text("remote edit"),
    );
    const newReader: StoredObjectReader = async () =>
      Buffer.from("remote edit");

    const result = await applyManifestToCodexHome({
      codexHome,
      stateDir,
      manifest: newManifest,
      reader: newReader,
      timestamp: "20260430T010203Z",
    });

    expect(result.conflicts).toHaveLength(1);
    expect(await readFile(path.join(codexHome, "config.toml"), "utf8")).toBe(
      "local edit",
    );
    await expect(
      readFile(
        path.join(
          codexHome,
          "config.codex-sync-conflict.device-a.20260430T010203Z.toml",
        ),
        "utf8",
      ),
    ).resolves.toBe("remote edit");
  });

  test("preserves existing local files during first restore by writing remote content as a conflict", async () => {
    const codexHome = await createTempDir();
    const stateDir = await createTempDir();
    await writeFile(path.join(codexHome, "config.toml"), "local before join");

    const manifest = manifestWith(
      "config.toml",
      "remote-object",
      sha256Text("remote from repo"),
    );
    const reader: StoredObjectReader = async () =>
      Buffer.from("remote from repo");

    const result = await applyManifestToCodexHome({
      codexHome,
      stateDir,
      manifest,
      reader,
      localDeviceId: "new-device",
      timestamp: "20260430T010203Z",
    });

    expect(result.conflicts).toHaveLength(1);
    expect(await readFile(path.join(codexHome, "config.toml"), "utf8")).toBe(
      "local before join",
    );
    await expect(
      readFile(
        path.join(
          codexHome,
          "config.codex-sync-conflict.device-a.20260430T010203Z.toml",
        ),
        "utf8",
      ),
    ).resolves.toBe("remote from repo");
  });
});

function manifestWith(
  filePath: string,
  objectId: string,
  plaintextSha256: string,
): Manifest {
  return {
    version: 1,
    snapshotId: "snap-1",
    createdAt: "2026-04-30T00:00:00.000Z",
    deviceId: "device-a",
    toolVersion: "0.1.0",
    entries: [
      {
        path: filePath,
        size: 4,
        mtimeMs: 1,
        plaintextSha256,
        objectId,
      },
    ],
    deleted: [],
  };
}

function sha256Text(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
