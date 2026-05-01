import { execa } from "execa";
import { describe, expect, test } from "vitest";
import { checkRemoteAccess } from "../src/doctor.js";
import { createTempDir } from "./support/temp.js";

describe("doctor remote preflight", () => {
  test("reports whether a Git remote is reachable", async () => {
    const remote = await createTempDir();
    await execa("git", ["init", "--bare", remote]);

    await expect(checkRemoteAccess(remote)).resolves.toMatchObject({
      ok: true,
      repo: remote,
    });
  });

  test("returns stderr details for unreachable remotes", async () => {
    const result = await checkRemoteAccess(
      "https://example.invalid/not-a-repo.git",
    );

    expect(result.ok).toBe(false);
    expect(result.repo).toBe("https://example.invalid/not-a-repo.git");
    expect(result.detail.length).toBeGreaterThan(0);
  });
});
