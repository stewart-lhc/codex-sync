import path from "node:path";
import { readFile, writeFile, chmod } from "node:fs/promises";
import { pathExists } from "./fs-utils.js";

const SERVICE = "codex-sync";

interface KeytarLike {
  getPassword(service: string, account: string): Promise<string | null>;
  setPassword(
    service: string,
    account: string,
    password: string,
  ): Promise<void>;
  deletePassword(service: string, account: string): Promise<boolean>;
}

export async function keychainAvailable(): Promise<boolean> {
  return (await loadKeytar()) !== undefined;
}

export async function saveVaultKey(
  stateDir: string,
  deviceId: string,
  vaultKey: Buffer,
): Promise<"keychain" | "file"> {
  const keytar = await loadKeytar();
  if (keytar) {
    await keytar.setPassword(SERVICE, deviceId, vaultKey.toString("base64"));
    return "keychain";
  }
  const filePath = fallbackKeyPath(stateDir);
  await writeFile(filePath, vaultKey.toString("base64"), { mode: 0o600 });
  await chmod(filePath, 0o600).catch(() => undefined);
  return "file";
}

export async function loadVaultKey(
  stateDir: string,
  deviceId: string,
): Promise<Buffer> {
  const keytar = await loadKeytar();
  if (keytar) {
    const value = await keytar.getPassword(SERVICE, deviceId);
    if (value) {
      return Buffer.from(value, "base64");
    }
  }
  const filePath = fallbackKeyPath(stateDir);
  if (await pathExists(filePath)) {
    return Buffer.from(await readFile(filePath, "utf8"), "base64");
  }
  throw new Error("Vault key not found. Run codex-sync join or init again.");
}

export async function deleteVaultKey(
  stateDir: string,
  deviceId: string,
): Promise<void> {
  const keytar = await loadKeytar();
  if (keytar) {
    await keytar.deletePassword(SERVICE, deviceId).catch(() => false);
  }
  if (await pathExists(fallbackKeyPath(stateDir))) {
    await writeFile(fallbackKeyPath(stateDir), "");
  }
}

function fallbackKeyPath(stateDir: string): string {
  return path.join(stateDir, "vault.key");
}

async function loadKeytar(): Promise<KeytarLike | undefined> {
  try {
    const module = (await import("keytar")) as unknown as KeytarLike & {
      default?: KeytarLike;
    };
    return module.default ?? module;
  } catch {
    return undefined;
  }
}
