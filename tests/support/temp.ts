import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export async function createTempDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), "codex-sync-"));
}
