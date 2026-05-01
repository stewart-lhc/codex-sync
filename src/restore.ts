import { appendFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { conflictsPath, loadState, saveState } from "./config.js";
import { fromPosixPath, sanitizeId } from "./paths.js";
import { pathExists } from "./fs-utils.js";
import { sha256 } from "./scanner.js";
import type {
  ConflictRecord,
  Manifest,
  RestoreResult,
  StoredObjectReader,
} from "./types.js";

export async function applyManifestToCodexHome(input: {
  codexHome: string;
  stateDir: string;
  manifest: Manifest;
  reader: StoredObjectReader;
  localDeviceId?: string;
  timestamp?: string;
  dryRun?: boolean;
}): Promise<RestoreResult> {
  const timestamp =
    input.timestamp ??
    new Date()
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}Z$/, "Z");
  const state = await loadState(
    input.stateDir,
    input.localDeviceId ?? input.manifest.deviceId,
  );
  const applied: string[] = [];
  const conflicts: ConflictRecord[] = [];
  const skippedDeletes: string[] = [];

  for (const entry of input.manifest.entries) {
    const target = path.join(input.codexHome, fromPosixPath(entry.path));
    const localHash = await hashFileIfExists(target);
    if (localHash === entry.plaintextSha256) {
      state.lastAppliedHashes[entry.path] = entry.plaintextSha256;
      continue;
    }

    const lastHash = state.lastAppliedHashes[entry.path];
    const canApply =
      localHash === undefined ||
      (lastHash !== undefined && localHash === lastHash);
    const remoteContent = await input.reader(entry.objectId);
    if (canApply) {
      if (!input.dryRun) {
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, remoteContent);
      }
      state.lastAppliedHashes[entry.path] = entry.plaintextSha256;
      applied.push(entry.path);
      continue;
    }

    const conflictPath = createConflictPath(
      entry.path,
      input.manifest.deviceId,
      timestamp,
    );
    if (!input.dryRun) {
      const absoluteConflict = path.join(
        input.codexHome,
        fromPosixPath(conflictPath),
      );
      await mkdir(path.dirname(absoluteConflict), { recursive: true });
      await writeFile(absoluteConflict, remoteContent);
      const record: ConflictRecord = {
        path: entry.path,
        conflictPath,
        deviceId: input.manifest.deviceId,
        snapshotId: input.manifest.snapshotId,
        createdAt: new Date().toISOString(),
      };
      await appendFile(
        conflictsPath(input.stateDir),
        `${JSON.stringify(record)}\n`,
      );
      conflicts.push(record);
    } else {
      conflicts.push({
        path: entry.path,
        conflictPath,
        deviceId: input.manifest.deviceId,
        snapshotId: input.manifest.snapshotId,
        createdAt: new Date().toISOString(),
      });
    }
  }

  for (const deletedPath of input.manifest.deleted) {
    const target = path.join(input.codexHome, fromPosixPath(deletedPath));
    const localHash = await hashFileIfExists(target);
    if (localHash === undefined) {
      delete state.lastAppliedHashes[deletedPath];
      continue;
    }
    if (state.lastAppliedHashes[deletedPath] === localHash) {
      if (!input.dryRun) {
        await rm(target, { force: true });
      }
      delete state.lastAppliedHashes[deletedPath];
    } else {
      skippedDeletes.push(deletedPath);
    }
  }

  if (!input.dryRun) {
    state.lastAppliedSnapshotId = input.manifest.snapshotId;
    await saveState(input.stateDir, state);
  }

  return { applied, conflicts, skippedDeletes };
}

export function createConflictPath(
  relativePath: string,
  deviceId: string,
  timestamp: string,
): string {
  const parsed = path.posix.parse(relativePath);
  const conflictBase = `${parsed.name}.codex-sync-conflict.${sanitizeId(deviceId)}.${timestamp}${parsed.ext}`;
  return path.posix.join(parsed.dir, conflictBase);
}

async function hashFileIfExists(filePath: string): Promise<string | undefined> {
  if (!(await pathExists(filePath))) {
    return undefined;
  }
  return sha256(await readFile(filePath));
}
