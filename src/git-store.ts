import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { SYNC_BRANCH } from "./paths.js";
import { pathExists } from "./fs-utils.js";

export async function ensureGitRepo(
  stateDir: string,
  repoUrl: string,
): Promise<string> {
  const repoDir = path.join(stateDir, "repo");
  await mkdir(stateDir, { recursive: true });
  if (!(await pathExists(path.join(repoDir, ".git")))) {
    await execa("git", ["clone", repoUrl, repoDir]);
  }
  await configureGitIdentity(repoDir);
  await checkoutSyncBranch(repoDir);
  return repoDir;
}

export async function initializeRepositoryLayout(
  repoDir: string,
): Promise<void> {
  await writeFile(path.join(repoDir, ".gitattributes"), "* -text\n");
  await mkdir(path.join(repoDir, "keybox"), { recursive: true });
  await mkdir(path.join(repoDir, "devices"), { recursive: true });
  await mkdir(path.join(repoDir, "objects"), { recursive: true });
  await mkdir(path.join(repoDir, "manifests"), { recursive: true });
  await mkdir(path.join(repoDir, "events"), { recursive: true });
}

export async function pullSyncBranch(repoDir: string): Promise<void> {
  if (await remoteBranchExists(repoDir)) {
    await git(repoDir, ["pull", "--rebase", "origin", SYNC_BRANCH]);
  }
}

export async function commitAndPush(
  repoDir: string,
  message: string,
): Promise<boolean> {
  await git(repoDir, ["add", "-A"]);
  const status = await git(repoDir, ["status", "--porcelain"], false);
  if (status.stdout.trim().length === 0) {
    return false;
  }
  await git(repoDir, ["commit", "-m", message]);
  await pushSyncBranch(repoDir);
  return true;
}

export async function commitAndPushWithRetry(
  repoDir: string,
  message: string,
  retries = 2,
): Promise<boolean> {
  await git(repoDir, ["add", "-A"]);
  const status = await git(repoDir, ["status", "--porcelain"], false);
  const hasChanges = status.stdout.trim().length > 0;
  if (hasChanges) {
    await git(repoDir, ["commit", "-m", message]);
  }
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      await pushSyncBranch(repoDir);
      return hasChanges;
    } catch (error) {
      if (attempt === retries) {
        throw error;
      }
      await pullSyncBranch(repoDir);
    }
  }
  return false;
}

export async function pushSyncBranch(repoDir: string): Promise<void> {
  await git(repoDir, ["push", "-u", "origin", SYNC_BRANCH]);
}

export async function git(
  repoDir: string,
  args: string[],
  reject = true,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const result = await execa("git", ["-C", repoDir, ...args], { reject });
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode ?? 0,
  };
}

async function checkoutSyncBranch(repoDir: string): Promise<void> {
  if (await remoteBranchExists(repoDir)) {
    await git(repoDir, ["fetch", "origin", SYNC_BRANCH]);
    await git(repoDir, [
      "checkout",
      "-B",
      SYNC_BRANCH,
      `origin/${SYNC_BRANCH}`,
    ]);
  } else {
    await git(repoDir, ["checkout", "-B", SYNC_BRANCH]);
  }
}

async function remoteBranchExists(repoDir: string): Promise<boolean> {
  const result = await git(
    repoDir,
    ["ls-remote", "--heads", "origin", SYNC_BRANCH],
    false,
  );
  return result.stdout.trim().length > 0;
}

async function configureGitIdentity(repoDir: string): Promise<void> {
  await git(repoDir, ["config", "user.name", "codex-sync"]);
  await git(repoDir, ["config", "user.email", "codex-sync@local"]);
}
