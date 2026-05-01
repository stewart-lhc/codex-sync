import { gzip, gunzip } from "node:zlib";
import { promisify } from "node:util";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import {
  computeObjectId,
  decryptBuffer,
  encryptBuffer,
  parseEncryptedPayload,
  serializeEncryptedPayload,
} from "./crypto.js";
import { pathExists, readJson, writeJson } from "./fs-utils.js";
import { TOOL_VERSION, sanitizeId } from "./paths.js";
import type {
  Manifest,
  ManifestEntry,
  ProgressReporter,
  ScanResult,
  SerializedEncryptedPayload,
} from "./types.js";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

interface BlobFile {
  version: 1;
  objectId: string;
  payload: SerializedEncryptedPayload;
}

interface ManifestFile {
  version: 1;
  payload: SerializedEncryptedPayload;
}

export function objectPath(repoDir: string, objectId: string): string {
  return path.join(
    repoDir,
    "objects",
    objectId.slice(0, 2),
    `${objectId}.blob`,
  );
}

export async function writeObject(
  repoDir: string,
  vaultKey: Buffer,
  plaintext: Buffer,
): Promise<string> {
  const objectId = computeObjectId(plaintext, vaultKey);
  const target = objectPath(repoDir, objectId);
  if (await pathExists(target)) {
    return objectId;
  }
  const compressed = await gzipAsync(plaintext);
  const payload = serializeEncryptedPayload(
    encryptBuffer(compressed, vaultKey, `object:${objectId}`),
  );
  await mkdir(path.dirname(target), { recursive: true });
  await writeJson(target, {
    version: 1,
    objectId,
    payload,
  } satisfies BlobFile);
  return objectId;
}

export async function readObject(
  repoDir: string,
  vaultKey: Buffer,
  objectId: string,
): Promise<Buffer> {
  const blob = await readJson<BlobFile>(objectPath(repoDir, objectId));
  if (blob.objectId !== objectId) {
    throw new Error(`Object id mismatch for ${objectId}`);
  }
  const compressed = decryptBuffer(
    parseEncryptedPayload(blob.payload),
    vaultKey,
    `object:${objectId}`,
  );
  return gunzipAsync(compressed);
}

export async function createManifestFromScan(input: {
  repoDir: string;
  codexHome: string;
  scan: ScanResult;
  vaultKey: Buffer;
  deviceId: string;
  previousLocalHashes?: Record<string, string>;
  onProgress?: ProgressReporter;
}): Promise<Manifest> {
  const entries: ManifestEntry[] = [];
  input.onProgress?.({
    phase: "encrypt",
    message: "Encrypting changed files",
    current: 0,
    total: input.scan.entries.length,
  });
  for (const [index, file] of input.scan.entries.entries()) {
    const plaintext = await readFile(file.absolutePath);
    const objectId = await writeObject(
      input.repoDir,
      input.vaultKey,
      plaintext,
    );
    entries.push({
      path: file.path,
      size: file.size,
      mtimeMs: file.mtimeMs,
      plaintextSha256: file.plaintextSha256,
      objectId,
    });
    const current = index + 1;
    if (shouldReportProgress(current, input.scan.entries.length)) {
      input.onProgress?.({
        phase: "encrypt",
        message: `Encrypted ${current}/${input.scan.entries.length} files`,
        current,
        total: input.scan.entries.length,
        path: file.path,
      });
    }
  }

  const currentPaths = new Set(entries.map((entry) => entry.path));
  const skippedPaths = new Set(input.scan.skipped.map((entry) => entry.path));
  const deleted = Object.keys(input.previousLocalHashes ?? {})
    .filter(
      (filePath) => !currentPaths.has(filePath) && !skippedPaths.has(filePath),
    )
    .sort();
  const now = new Date();
  return {
    version: 1,
    snapshotId: createSnapshotId(input.deviceId, now),
    createdAt: now.toISOString(),
    deviceId: input.deviceId,
    toolVersion: TOOL_VERSION,
    entries,
    deleted,
  };
}

function shouldReportProgress(current: number, total: number): boolean {
  return current === 1 || current === total || current % 25 === 0;
}

export async function writeManifest(
  repoDir: string,
  vaultKey: Buffer,
  manifest: Manifest,
): Promise<string> {
  const createdAt = new Date(manifest.createdAt);
  const yyyy = String(createdAt.getUTCFullYear());
  const mm = String(createdAt.getUTCMonth() + 1).padStart(2, "0");
  const target = path.join(
    repoDir,
    "manifests",
    yyyy,
    mm,
    `${manifest.snapshotId}.manifest.enc`,
  );
  const payload = serializeEncryptedPayload(
    encryptBuffer(
      Buffer.from(JSON.stringify(manifest)),
      vaultKey,
      `manifest:${manifest.snapshotId}`,
    ),
  );
  await mkdir(path.dirname(target), { recursive: true });
  await writeJson(target, { version: 1, payload } satisfies ManifestFile);
  return target;
}

export async function readManifest(
  repoDir: string,
  vaultKey: Buffer,
  snapshotId: string,
): Promise<Manifest> {
  const manifestPath = await findManifestPath(repoDir, snapshotId);
  const wrapper = await readJson<ManifestFile>(manifestPath);
  const plaintext = decryptBuffer(
    parseEncryptedPayload(wrapper.payload),
    vaultKey,
    `manifest:${snapshotId}`,
  );
  return JSON.parse(plaintext.toString("utf8")) as Manifest;
}

export async function readLatestManifest(
  repoDir: string,
  vaultKey: Buffer,
): Promise<Manifest | undefined> {
  const paths = await listManifestPaths(repoDir);
  if (paths.length === 0) {
    return undefined;
  }
  const latest = paths.sort().at(-1);
  if (!latest) {
    return undefined;
  }
  const snapshotId = path.basename(latest).replace(/\.manifest\.enc$/, "");
  return readManifest(repoDir, vaultKey, snapshotId);
}

export async function listManifestPaths(repoDir: string): Promise<string[]> {
  const fg = (await import("fast-glob")).default;
  const files = await fg(["manifests/**/*.manifest.enc"], {
    cwd: repoDir,
    dot: true,
    onlyFiles: true,
    unique: true,
    followSymbolicLinks: false,
  });
  return files.map((file) => path.join(repoDir, file));
}

async function findManifestPath(
  repoDir: string,
  snapshotId: string,
): Promise<string> {
  const files = await listManifestPaths(repoDir);
  const found = files.find(
    (file) => path.basename(file) === `${snapshotId}.manifest.enc`,
  );
  if (!found) {
    throw new Error(`Manifest not found: ${snapshotId}`);
  }
  return found;
}

function createSnapshotId(deviceId: string, date: Date): string {
  const timestamp = date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  return `${timestamp}-${sanitizeId(deviceId).slice(0, 12)}-${randomBytes(4).toString("hex")}`;
}
