import { describe, expect, test } from "vitest";
import { containsExternalCodexProcess } from "../src/scheduler.js";

describe("scheduler process detection", () => {
  test("ignores the codex-sync daemon process while detecting real Codex processes", () => {
    expect(
      containsExternalCodexProcess([
        "123 /usr/local/bin/node /usr/local/bin/codex-sync daemon --state-dir /tmp/s",
        "456 /Applications/Codex.app/Contents/MacOS/Codex",
      ]),
    ).toBe(true);

    expect(
      containsExternalCodexProcess([
        "123 /usr/local/bin/node /usr/local/bin/codex-sync daemon --state-dir /tmp/s",
      ]),
    ).toBe(false);
  });
});
