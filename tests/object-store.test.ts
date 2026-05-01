import { describe, expect, test } from "vitest";
import { createManifestFromScan } from "../src/object-store.js";
import { createTempDir } from "./support/temp.js";
import type { ScanResult } from "../src/types.js";

describe("manifest generation", () => {
  test("does not mark skipped files as deleted", async () => {
    const repoDir = await createTempDir();
    const codexHome = await createTempDir();
    const scan: ScanResult = {
      entries: [],
      skipped: [{ path: "history.jsonl", reason: "recently-modified" }],
    };

    const manifest = await createManifestFromScan({
      repoDir,
      codexHome,
      scan,
      vaultKey: Buffer.alloc(32, 4),
      deviceId: "device-a",
      previousLocalHashes: {
        "history.jsonl": "previous-hash",
      },
    });

    expect(manifest.deleted).toEqual([]);
  });
});
