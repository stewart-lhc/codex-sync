import { open, rm, stat } from "node:fs/promises";
import path from "node:path";
import { mkdir } from "node:fs/promises";

export async function withLock<T>(
  stateDir: string,
  action: () => Promise<T>,
): Promise<T> {
  await mkdir(stateDir, { recursive: true });
  const lockPath = path.join(stateDir, "sync.lock");
  await removeStaleLock(lockPath);
  const handle = await open(lockPath, "wx").catch(() => undefined);
  if (!handle) {
    throw new Error(`Another codex-sync process is running (${lockPath})`);
  }
  try {
    await handle.writeFile(`${process.pid}\n${new Date().toISOString()}\n`);
    return await action();
  } finally {
    await handle.close();
    await rm(lockPath, { force: true });
  }
}

async function removeStaleLock(lockPath: string): Promise<void> {
  try {
    const fileStat = await stat(lockPath);
    if (Date.now() - fileStat.mtimeMs > 30 * 60 * 1000) {
      await rm(lockPath, { force: true });
    }
  } catch {
    // No lock exists.
  }
}
