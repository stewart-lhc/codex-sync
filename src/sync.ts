import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { createKeybox, decryptKeybox } from "./crypto.js";
import {
  createLocalConfig,
  loadConfig,
  loadState,
  saveConfig,
  saveState,
} from "./config.js";
import {
  initializeRepositoryLayout,
  ensureGitRepo,
  pullSyncBranch,
  commitAndPushWithRetry,
} from "./git-store.js";
import { readJson, writeJson } from "./fs-utils.js";
import { saveVaultKey, loadVaultKey } from "./keychain.js";
import {
  createManifestFromScan,
  readLatestManifest,
  readObject,
  writeManifest,
} from "./object-store.js";
import { scanCodexHome } from "./scanner.js";
import { TOOL_VERSION, defaultStateDir } from "./paths.js";
import { applyManifestToCodexHome } from "./restore.js";
import { withLock } from "./lock.js";
import type {
  ConflictRecord,
  JoinRepositoryOptions,
  Keybox,
  LocalConfig,
  LocalState,
  Manifest,
  ProgressReporter,
  RunSyncOptions,
  SyncResult,
} from "./types.js";

export async function joinRepository(
  options: JoinRepositoryOptions,
): Promise<SyncResult> {
  report(options.onProgress, "config", "Preparing local configuration");
  const config = await createLocalConfig({
    repoUrl: options.repoUrl,
    codexHome: options.codexHome,
    stateDir: options.stateDir,
    deviceName: options.deviceName,
    maxFileBytes: options.maxFileBytes,
    stableAgeMs: options.stableAgeMs,
    includePatterns: options.includePatterns,
    excludePatterns: options.excludePatterns,
  });
  await saveConfig(config);
  report(options.onProgress, "git", "Opening sync repository");
  const repoDir = await ensureGitRepo(config.stateDir, options.repoUrl);
  config.repoDir = repoDir;
  await saveConfig(config);

  if (options.mode === "init") {
    report(options.onProgress, "git", "Preparing repository layout");
    await initializeRepositoryLayout(repoDir);
    const vaultKey = randomBytes(32);
    report(options.onProgress, "crypto", "Deriving encryption key");
    const keybox = await createKeybox(vaultKey, options.password);
    await writeJson(keyboxPath(repoDir), keybox);
    report(options.onProgress, "keychain", "Saving vault key");
    const keySource = await saveVaultKey(
      config.stateDir,
      config.deviceId,
      vaultKey,
    );
    const state = await loadState(config.stateDir, config.deviceId);
    state.keySource = keySource;
    await saveState(config.stateDir, state);
    const result = await createLocalSnapshotAndPush(
      config,
      vaultKey,
      "codex-sync init",
      options.onProgress,
    );
    return result;
  }

  report(options.onProgress, "git", "Pulling sync branch");
  await pullSyncBranch(repoDir);
  const keybox = await readJson<Keybox>(keyboxPath(repoDir));
  report(options.onProgress, "crypto", "Deriving encryption key");
  const vaultKey = await decryptKeybox(keybox, options.password);
  report(options.onProgress, "keychain", "Saving vault key");
  const keySource = await saveVaultKey(
    config.stateDir,
    config.deviceId,
    vaultKey,
  );
  const state = await loadState(config.stateDir, config.deviceId);
  state.keySource = keySource;
  await saveState(config.stateDir, state);

  const latest = await readLatestManifest(repoDir, vaultKey);
  let applied: string[] = [];
  let conflicts: ConflictRecord[] = [];
  if (latest) {
    report(options.onProgress, "restore", "Restoring latest snapshot");
    const restore = await applyManifestToCodexHome({
      codexHome: config.codexHome,
      stateDir: config.stateDir,
      manifest: latest,
      reader: (objectId) => readObject(repoDir, vaultKey, objectId),
      localDeviceId: config.deviceId,
    });
    applied = restore.applied;
    conflicts = restore.conflicts;
  }
  await writeDeviceAndEvent(config, {
    type: "join",
    applied: applied.length,
    conflicts: conflicts.length,
  });
  report(options.onProgress, "git", "Pushing device metadata");
  const pushed = await commitAndPushWithRetry(
    repoDir,
    `codex-sync join ${config.deviceName}`,
  );
  return {
    scanned: 0,
    skipped: [],
    applied,
    conflicts,
    pushed,
  };
}

export async function runSync(
  options: RunSyncOptions = {},
): Promise<SyncResult> {
  const stateDir = options.stateDir ?? defaultStateDir();
  return withLock(stateDir, async () => {
    const config = await loadConfig(stateDir);
    const effectiveConfig: LocalConfig = {
      ...config,
      codexHome: options.codexHome ?? config.codexHome,
      maxFileBytes: options.maxFileBytes ?? config.maxFileBytes,
      stableAgeMs: options.stableAgeMs ?? config.stableAgeMs,
    };
    const vaultKey = await loadVaultKey(
      effectiveConfig.stateDir,
      effectiveConfig.deviceId,
    );
    report(options.onProgress, "git", "Pulling sync branch");
    await pullSyncBranch(effectiveConfig.repoDir);

    const stateBeforeRestore = await loadState(
      effectiveConfig.stateDir,
      effectiveConfig.deviceId,
    );
    const latest = await readLatestManifest(effectiveConfig.repoDir, vaultKey);
    let applied: string[] = [];
    let conflicts: ConflictRecord[] = [];
    if (
      latest &&
      latest.snapshotId !== stateBeforeRestore.lastLocalSnapshotId
    ) {
      report(options.onProgress, "restore", "Restoring latest snapshot");
      const restore = await applyManifestToCodexHome({
        codexHome: effectiveConfig.codexHome,
        stateDir: effectiveConfig.stateDir,
        manifest: latest,
        reader: (objectId) =>
          readObject(effectiveConfig.repoDir, vaultKey, objectId),
        localDeviceId: effectiveConfig.deviceId,
      });
      applied = restore.applied;
      conflicts = restore.conflicts;
    }

    const result = await createLocalSnapshotAndPush(
      effectiveConfig,
      vaultKey,
      "codex-sync sync",
      options.onProgress,
    );
    return {
      ...result,
      applied,
      conflicts,
    };
  });
}

async function createLocalSnapshotAndPush(
  config: LocalConfig,
  vaultKey: Buffer,
  message: string,
  onProgress?: ProgressReporter,
): Promise<SyncResult> {
  const state = await loadState(config.stateDir, config.deviceId);
  report(onProgress, "scan", "Scanning Codex home");
  const scan = await scanCodexHome({
    codexHome: config.codexHome,
    maxFileBytes: config.maxFileBytes,
    stableAgeMs: config.stableAgeMs,
    includePatterns: config.includePatterns,
    excludePatterns: config.excludePatterns,
  });
  report(
    onProgress,
    "scan",
    `Scanned ${scan.entries.length} files; skipped ${scan.skipped.length}`,
  );
  const manifest = await createManifestFromScan({
    repoDir: config.repoDir,
    codexHome: config.codexHome,
    scan,
    vaultKey,
    deviceId: config.deviceId,
    previousLocalHashes: state.lastLocalHashes,
    onProgress,
  });
  report(onProgress, "manifest", "Writing encrypted manifest");
  await writeManifest(config.repoDir, vaultKey, manifest);
  await writeDeviceAndEvent(config, {
    type: message.includes("init") ? "init" : "sync",
    snapshotId: manifest.snapshotId,
    scanned: scan.entries.length,
    skipped: scan.skipped.length,
  });
  report(onProgress, "git", "Pushing encrypted snapshot");
  const pushed = await commitAndPushWithRetry(
    config.repoDir,
    `${message} ${manifest.snapshotId}`,
  );
  await updateStateAfterSnapshot(config, state, manifest);
  return {
    snapshotId: manifest.snapshotId,
    scanned: scan.entries.length,
    skipped: scan.skipped,
    applied: [],
    conflicts: [],
    pushed,
  };
}

function report(
  onProgress: ProgressReporter | undefined,
  phase: string,
  message: string,
): void {
  onProgress?.({ phase, message });
}

async function updateStateAfterSnapshot(
  config: LocalConfig,
  state: LocalState,
  manifest: Manifest,
): Promise<void> {
  state.lastLocalSnapshotId = manifest.snapshotId;
  state.lastLocalHashes = Object.fromEntries(
    manifest.entries.map((entry) => [entry.path, entry.plaintextSha256]),
  );
  state.lastAppliedSnapshotId = manifest.snapshotId;
  state.lastAppliedHashes = {
    ...state.lastAppliedHashes,
    ...state.lastLocalHashes,
  };
  state.lastSyncAt = new Date().toISOString();
  await saveState(config.stateDir, state);
}

async function writeDeviceAndEvent(
  config: LocalConfig,
  event: Record<string, unknown>,
): Promise<void> {
  await mkdir(path.join(config.repoDir, "devices"), { recursive: true });
  await mkdir(path.join(config.repoDir, "events", config.deviceId), {
    recursive: true,
  });
  await writeJson(
    path.join(config.repoDir, "devices", `${config.deviceId}.json`),
    {
      version: 1,
      deviceId: config.deviceId,
      deviceName: config.deviceName,
      os: `${os.platform()} ${os.release()}`,
      toolVersion: TOOL_VERSION,
      lastSyncAt: new Date().toISOString(),
    },
  );
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  await writeJson(
    path.join(config.repoDir, "events", config.deviceId, `${timestamp}.json`),
    {
      version: 1,
      deviceId: config.deviceId,
      createdAt: new Date().toISOString(),
      ...event,
    },
  );
}

function keyboxPath(repoDir: string): string {
  return path.join(repoDir, "keybox", "v1.json");
}
