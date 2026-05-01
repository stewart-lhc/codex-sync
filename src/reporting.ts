import type { ScanResult, SkipReason, SkippedFile } from "./types.js";

export interface ScanSummary {
  included: number;
  skipped: number;
  skippedByReason: Partial<Record<SkipReason, number>>;
  includedExamples: string[];
  skippedExamples: SkippedFile[];
}

export function megabytesToBytes(value: string | number): number {
  const parsed = parsePositiveNumber(value, "max file size");
  return Math.floor(parsed * 1024 * 1024);
}

export function secondsToMilliseconds(value: string | number): number {
  const parsed = parseNumber(value, "stable age");
  if (parsed < 0) {
    throw new Error("stable age must be non-negative.");
  }
  return Math.floor(parsed * 1000);
}

export function buildScanSummary(
  scan: ScanResult,
  exampleLimit = 10,
): ScanSummary {
  const skippedByReason: Partial<Record<SkipReason, number>> = {};
  for (const skipped of scan.skipped) {
    skippedByReason[skipped.reason] =
      (skippedByReason[skipped.reason] ?? 0) + 1;
  }

  return {
    included: scan.entries.length,
    skipped: scan.skipped.length,
    skippedByReason,
    includedExamples: scan.entries
      .slice(0, exampleLimit)
      .map((entry) => entry.path),
    skippedExamples: scan.skipped.slice(0, exampleLimit),
  };
}

function parsePositiveNumber(value: string | number, label: string): number {
  const parsed = parseNumber(value, label);
  if (parsed <= 0) {
    throw new Error(`${label} must be positive.`);
  }
  return parsed;
}

function parseNumber(value: string | number, label: string): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${label} must be a number.`);
  }
  return parsed;
}
