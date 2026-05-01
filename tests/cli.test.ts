import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";

describe("CLI password prompt", () => {
  test("does not use readline question for the sync password because it echoes input", async () => {
    const source = await readFile(
      path.join(process.cwd(), "src", "cli.ts"),
      "utf8",
    );

    expect(source).not.toContain('rl.question("Sync password: ")');
    expect(source).toContain("readHiddenLine");
  });
});
