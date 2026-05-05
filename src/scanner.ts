import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import {
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_STABLE_AGE_MS,
  toPosixPath,
} from "./paths.js";
import { createProfileMatcher } from "./profile.js";
import type {
  ScanOptions,
  ScanResult,
  ScannedFile,
  SkippedFile,
} from "./types.js";

export async function scanCodexHome(options: ScanOptions): Promise<ScanResult> {
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const stableAgeMs = options.stableAgeMs ?? DEFAULT_STABLE_AGE_MS;
  const now = options.now ?? Date.now();
  const matcher = createProfileMatcher(
    options.includePatterns,
    options.excludePatterns,
  );
  const files = await fg(["**/*"], {
    cwd: options.codexHome,
    dot: true,
    onlyFiles: true,
    unique: true,
    followSymbolicLinks: false,
  });
  const entries: ScannedFile[] = [];
  const skipped: SkippedFile[] = [];

  for (const rawPath of files.sort()) {
    const relativePath = toPosixPath(rawPath);
    if (matcher.isExcluded(relativePath)) {
      skipped.push({ path: relativePath, reason: "excluded" });
      continue;
    }
    if (!matcher.isIncluded(relativePath)) {
      continue;
    }

    const absolutePath = path.join(
      options.codexHome,
      ...relativePath.split("/"),
    );
    const fileStat = await stat(absolutePath);
    if (fileStat.size > maxFileBytes) {
      skipped.push({
        path: relativePath,
        reason: "too-large",
        detail: `${fileStat.size} > ${maxFileBytes}`,
      });
      continue;
    }
    if (now - fileStat.mtimeMs < stableAgeMs) {
      skipped.push({
        path: relativePath,
        reason: "recently-modified",
        detail: `${Math.max(0, Math.round(now - fileStat.mtimeMs))}ms old`,
      });
      continue;
    }

    const content = await readFile(absolutePath);
    entries.push({
      path: relativePath,
      absolutePath,
      size: fileStat.size,
      mtimeMs: fileStat.mtimeMs,
      plaintextSha256: sha256(content),
    });
  }

  return { entries, skipped };
}

export function sha256(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex");
}
