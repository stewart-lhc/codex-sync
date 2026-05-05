export type SkipReason = "excluded" | "too-large" | "recently-modified";

export interface ScanOptions {
  codexHome: string;
  maxFileBytes?: number;
  stableAgeMs?: number;
  now?: number;
  includePatterns?: string[];
  excludePatterns?: string[];
}

export interface ScannedFile {
  path: string;
  absolutePath: string;
  size: number;
  mtimeMs: number;
  plaintextSha256: string;
}

export interface SkippedFile {
  path: string;
  reason: SkipReason;
  detail?: string;
}

export interface ScanResult {
  entries: ScannedFile[];
  skipped: SkippedFile[];
}

export interface ManifestEntry {
  path: string;
  size: number;
  mtimeMs: number;
  plaintextSha256: string;
  objectId: string;
}

export interface Manifest {
  version: 1;
  snapshotId: string;
  createdAt: string;
  deviceId: string;
  toolVersion: string;
  entries: ManifestEntry[];
  deleted: string[];
}

export interface EncryptedPayload {
  version: 1;
  alg: "AES-256-GCM";
  purpose: string;
  nonce: Buffer;
  tag: Buffer;
  ciphertext: Buffer;
}

export interface SerializedEncryptedPayload {
  version: 1;
  alg: "AES-256-GCM";
  purpose: string;
  nonce: string;
  tag: string;
  ciphertext: string;
  encoding: "base64";
}

export interface Keybox {
  version: 1;
  kdf: "scrypt";
  params: {
    N: number;
    r: number;
    p: number;
    maxmem: number;
  };
  salt: string;
  encryptedVaultKey: SerializedEncryptedPayload;
}

export interface LocalConfig {
  version: 1;
  repoUrl: string;
  branch: "codex-sync";
  codexHome: string;
  stateDir: string;
  repoDir: string;
  deviceId: string;
  deviceName: string;
  maxFileBytes: number;
  stableAgeMs: number;
  includePatterns?: string[];
  excludePatterns?: string[];
}

export interface LocalState {
  version: 1;
  deviceId: string;
  keySource?: "keychain" | "file";
  lastAppliedSnapshotId?: string;
  lastAppliedHashes: Record<string, string>;
  lastLocalSnapshotId?: string;
  lastLocalHashes: Record<string, string>;
  lastSyncAt?: string;
}

export type StoredObjectReader = (objectId: string) => Promise<Buffer>;

export interface ConflictRecord {
  path: string;
  conflictPath: string;
  deviceId: string;
  snapshotId: string;
  createdAt: string;
}

export interface RestoreResult {
  applied: string[];
  conflicts: ConflictRecord[];
  skippedDeletes: string[];
}

export interface ProgressEvent {
  phase: string;
  message: string;
  current?: number;
  total?: number;
  path?: string;
}

export type ProgressReporter = (event: ProgressEvent) => void;

export interface JoinRepositoryOptions {
  mode: "init" | "join";
  repoUrl: string;
  codexHome: string;
  stateDir: string;
  password: string;
  deviceName?: string;
  maxFileBytes?: number;
  stableAgeMs?: number;
  includePatterns?: string[];
  excludePatterns?: string[];
  onProgress?: ProgressReporter;
}

export interface RunSyncOptions {
  codexHome?: string;
  stateDir?: string;
  maxFileBytes?: number;
  stableAgeMs?: number;
  scheduled?: boolean;
  onProgress?: ProgressReporter;
}

export interface SyncResult {
  snapshotId?: string;
  scanned: number;
  skipped: SkippedFile[];
  applied: string[];
  conflicts: ConflictRecord[];
  pushed: boolean;
}
