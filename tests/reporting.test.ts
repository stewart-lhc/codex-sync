import { describe, expect, test } from "vitest";
import {
  buildScanSummary,
  megabytesToBytes,
  secondsToMilliseconds,
} from "../src/reporting.js";
import type { ScanResult } from "../src/types.js";

describe("reporting helpers", () => {
  test("converts user-facing threshold values to scanner units", () => {
    expect(megabytesToBytes("95")).toBe(95 * 1024 * 1024);
    expect(secondsToMilliseconds("120")).toBe(120_000);
  });

  test("rejects invalid threshold values", () => {
    expect(() => megabytesToBytes("0")).toThrow(/positive/);
    expect(secondsToMilliseconds("0")).toBe(0);
    expect(() => secondsToMilliseconds("-1")).toThrow(/non-negative/);
    expect(() => megabytesToBytes("not-a-number")).toThrow(/number/);
  });

  test("summarizes included files and skipped reasons", () => {
    const scan: ScanResult = {
      entries: [
        {
          path: "AGENTS.md",
          absolutePath: "/tmp/AGENTS.md",
          size: 10,
          mtimeMs: 1,
          plaintextSha256: "hash",
        },
      ],
      skipped: [
        { path: "auth.json", reason: "excluded" },
        { path: "logs_2.sqlite", reason: "excluded" },
        { path: "history.jsonl", reason: "recently-modified" },
      ],
    };

    expect(buildScanSummary(scan, 5)).toEqual({
      included: 1,
      skipped: 3,
      skippedByReason: {
        excluded: 2,
        "recently-modified": 1,
      },
      includedExamples: ["AGENTS.md"],
      skippedExamples: [
        { path: "auth.json", reason: "excluded" },
        { path: "logs_2.sqlite", reason: "excluded" },
        { path: "history.jsonl", reason: "recently-modified" },
      ],
    });
  });
});
