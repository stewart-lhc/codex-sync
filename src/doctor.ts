import { execa } from "execa";

export interface RemoteCheck {
  repo: string;
  ok: boolean;
  detail: string;
}

export async function checkRemoteAccess(repo: string): Promise<RemoteCheck> {
  const result = await execa("git", ["ls-remote", repo], {
    reject: false,
    timeout: 30_000,
  });
  return {
    repo,
    ok: result.exitCode === 0,
    detail:
      result.exitCode === 0
        ? "reachable"
        : result.stderr || result.stdout || "git ls-remote failed",
  };
}
