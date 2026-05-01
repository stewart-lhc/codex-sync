import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import type {
  EncryptedPayload,
  Keybox,
  SerializedEncryptedPayload,
} from "./types.js";

const KEYBOX_PURPOSE = "codex-sync:keybox:v1";
const DEFAULT_SCRYPT = { N: 2 ** 18, r: 8, p: 1, maxmem: 512 * 1024 * 1024 };

export async function createKeybox(
  vaultKey: Buffer,
  password: string,
): Promise<Keybox> {
  assertVaultKey(vaultKey);
  const salt = randomBytes(16);
  const kek = await deriveKey(password, salt, DEFAULT_SCRYPT);
  return {
    version: 1,
    kdf: "scrypt",
    params: DEFAULT_SCRYPT,
    salt: salt.toString("base64"),
    encryptedVaultKey: serializeEncryptedPayload(
      encryptBuffer(vaultKey, kek, KEYBOX_PURPOSE),
    ),
  };
}

export async function decryptKeybox(
  keybox: Keybox,
  password: string,
): Promise<Buffer> {
  const salt = Buffer.from(keybox.salt, "base64");
  const kek = await deriveKey(password, salt, keybox.params);
  try {
    const vaultKey = decryptBuffer(
      parseEncryptedPayload(keybox.encryptedVaultKey),
      kek,
      KEYBOX_PURPOSE,
    );
    assertVaultKey(vaultKey);
    return vaultKey;
  } catch (error) {
    throw new Error(
      `Unable to decrypt keybox. Check the sync password. ${error instanceof Error ? error.message : ""}`.trim(),
    );
  }
}

export function encryptBuffer(
  plaintext: Buffer,
  key: Buffer,
  purpose: string,
): EncryptedPayload {
  assertVaultKey(key);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(purpose));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    version: 1,
    alg: "AES-256-GCM",
    purpose,
    nonce,
    tag: cipher.getAuthTag(),
    ciphertext,
  };
}

export function decryptBuffer(
  payload: EncryptedPayload,
  key: Buffer,
  purpose: string,
): Buffer {
  assertVaultKey(key);
  if (payload.alg !== "AES-256-GCM" || payload.purpose !== purpose) {
    throw new Error("Encrypted payload purpose mismatch");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, payload.nonce);
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(payload.tag);
  return Buffer.concat([decipher.update(payload.ciphertext), decipher.final()]);
}

export function computeObjectId(content: Buffer, vaultKey: Buffer): string {
  assertVaultKey(vaultKey);
  const contentHash = createHash("sha256").update(content).digest("hex");
  return createHmac("sha256", vaultKey)
    .update(`${contentHash}:${content.length}`)
    .digest("hex");
}

export function serializeEncryptedPayload(
  payload: EncryptedPayload,
): SerializedEncryptedPayload {
  return {
    version: 1,
    alg: payload.alg,
    purpose: payload.purpose,
    nonce: payload.nonce.toString("base64"),
    tag: payload.tag.toString("base64"),
    ciphertext: payload.ciphertext.toString("base64"),
    encoding: "base64",
  };
}

export function parseEncryptedPayload(
  payload: SerializedEncryptedPayload,
): EncryptedPayload {
  return {
    version: 1,
    alg: payload.alg,
    purpose: payload.purpose,
    nonce: Buffer.from(payload.nonce, "base64"),
    tag: Buffer.from(payload.tag, "base64"),
    ciphertext: Buffer.from(payload.ciphertext, "base64"),
  };
}

export function constantTimeEquals(first: Buffer, second: Buffer): boolean {
  return first.length === second.length && timingSafeEqual(first, second);
}

function assertVaultKey(key: Buffer): void {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error("Expected a 32 byte key");
  }
}

function deriveKey(
  password: string,
  salt: Buffer,
  options: { N: number; r: number; p: number; maxmem: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 32, options, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}
