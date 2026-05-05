import os from "node:os";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_STABLE_AGE_MS,
  SYNC_BRANCH,
  defaultCodexHome,
  defaultRepoDir,
  defaultStateDir,
} from "./paths.js";
import { pathExists, readJson, writeJson } from "./fs-utils.js";
import type { LocalConfig, LocalState } from "./types.js";

export function configPath(stateDir = defaultStateDir()): string {
  return path.join(stateDir, "config.json");
}

export function statePath(stateDir = defaultStateDir()): string {
  return path.join(stateDir, "state.json");
}

export function conflictsPath(stateDir = defaultStateDir()): string {
  return path.join(stateDir, "conflicts.jsonl");
}

export async function createLocalConfig(input: {
  repoUrl: string;
  codexHome?: string;
  stateDir?: string;
  deviceName?: string;
  deviceId?: string;
  maxFileBytes?: number;
  stableAgeMs?: number;
  includePatterns?: string[];
  excludePatterns?: string[];
}): Promise<LocalConfig> {
  const stateDir = input.stateDir ?? defaultStateDir();
  await mkdir(stateDir, { recursive: true });
  return {
    version: 1,
    repoUrl: input.repoUrl,
    branch: SYNC_BRANCH,
    codexHome: input.codexHome ?? defaultCodexHome(),
    stateDir,
    repoDir: defaultRepoDir(stateDir),
    deviceId: input.deviceId ?? randomUUID(),
    deviceName: input.deviceName ?? os.hostname(),
    maxFileBytes: input.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES,
    stableAgeMs: input.stableAgeMs ?? DEFAULT_STABLE_AGE_MS,
    ...(input.includePatterns && { includePatterns: input.includePatterns }),
    ...(input.excludePatterns && { excludePatterns: input.excludePatterns }),
  };
}

export async function saveConfig(config: LocalConfig): Promise<void> {
  await writeJson(configPath(config.stateDir), config);
}

export async function loadConfig(
  stateDir = defaultStateDir(),
): Promise<LocalConfig> {
  return readJson<LocalConfig>(configPath(stateDir));
}

export async function loadState(
  stateDir: string,
  deviceId: string,
): Promise<LocalState> {
  if (!(await pathExists(statePath(stateDir)))) {
    return {
      version: 1,
      deviceId,
      lastAppliedHashes: {},
      lastLocalHashes: {},
    };
  }
  const state = await readJson<LocalState>(statePath(stateDir));
  return {
    version: 1,
    deviceId,
    keySource: state.keySource,
    lastAppliedSnapshotId: state.lastAppliedSnapshotId,
    lastAppliedHashes: state.lastAppliedHashes ?? {},
    lastLocalSnapshotId: state.lastLocalSnapshotId,
    lastLocalHashes: state.lastLocalHashes ?? {},
    lastSyncAt: state.lastSyncAt,
  };
}

export async function saveState(
  stateDir: string,
  state: LocalState,
): Promise<void> {
  await writeJson(statePath(stateDir), state);
}
