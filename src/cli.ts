import { Command } from "commander";
import { execa } from "execa";
import { stdin as input, stdout as output } from "node:process";
import path from "node:path";
import { loadConfig, loadState, conflictsPath } from "./config.js";
import { defaultCodexHome, defaultStateDir, TOOL_VERSION } from "./paths.js";
import { scanCodexHome } from "./scanner.js";
import { keychainAvailable } from "./keychain.js";
import { joinRepository, runSync } from "./sync.js";
import { installHooks, uninstallHooks, runDaemon } from "./scheduler.js";
import { loadVaultKey } from "./keychain.js";
import { pullSyncBranch } from "./git-store.js";
import {
  readLatestManifest,
  readManifest,
  readObject,
} from "./object-store.js";
import { applyManifestToCodexHome } from "./restore.js";
import { pathExists } from "./fs-utils.js";

export function createProgram(): Command {
  const program = new Command();
  program
    .name("codex-sync")
    .description(
      "Encrypted Git-backed cross-device sync for Codex sessions and configuration.",
    )
    .version(TOOL_VERSION);

  program
    .command("init")
    .requiredOption("--repo <git-url>", "Private Git repository URL")
    .option("--codex-home <path>", "Codex home directory", defaultCodexHome())
    .option(
      "--state-dir <path>",
      "codex-sync state directory",
      defaultStateDir(),
    )
    .option("--device-name <name>", "Human-readable device name")
    .option(
      "--include <glob>",
      "Additional include glob (repeatable)",
      collect,
      [],
    )
    .option(
      "--exclude <glob>",
      "Additional exclude glob (repeatable)",
      collect,
      [],
    )
    .action(async (options) => {
      const password = await readPassword();
      const result = await joinRepository({
        mode: "init",
        repoUrl: options.repo,
        codexHome: path.resolve(options.codexHome),
        stateDir: path.resolve(options.stateDir),
        password,
        deviceName: options.deviceName,
        includePatterns:
          options.include.length > 0 ? options.include : undefined,
        excludePatterns:
          options.exclude.length > 0 ? options.exclude : undefined,
        onProgress: printProgress,
      });
      printSyncResult(result);
    });

  program
    .command("join")
    .requiredOption("--repo <git-url>", "Private Git repository URL")
    .option("--codex-home <path>", "Codex home directory", defaultCodexHome())
    .option(
      "--state-dir <path>",
      "codex-sync state directory",
      defaultStateDir(),
    )
    .option("--device-name <name>", "Human-readable device name")
    .option(
      "--include <glob>",
      "Additional include glob (repeatable)",
      collect,
      [],
    )
    .option(
      "--exclude <glob>",
      "Additional exclude glob (repeatable)",
      collect,
      [],
    )
    .action(async (options) => {
      const password = await readPassword();
      const result = await joinRepository({
        mode: "join",
        repoUrl: options.repo,
        codexHome: path.resolve(options.codexHome),
        stateDir: path.resolve(options.stateDir),
        password,
        deviceName: options.deviceName,
        includePatterns:
          options.include.length > 0 ? options.include : undefined,
        excludePatterns:
          options.exclude.length > 0 ? options.exclude : undefined,
        onProgress: printProgress,
      });
      printSyncResult(result);
    });

  program
    .command("sync")
    .option(
      "--state-dir <path>",
      "codex-sync state directory",
      defaultStateDir(),
    )
    .option("--codex-home <path>", "Override Codex home directory")
    .option("--scheduled", "Mark this as a scheduled sync")
    .action(async (options) => {
      const result = await runSync({
        stateDir: path.resolve(options.stateDir),
        codexHome: options.codexHome
          ? path.resolve(options.codexHome)
          : undefined,
        scheduled: options.scheduled,
        onProgress: printProgress,
      });
      printSyncResult(result);
    });

  program
    .command("restore")
    .option(
      "--state-dir <path>",
      "codex-sync state directory",
      defaultStateDir(),
    )
    .option("--snapshot <id>", "Snapshot id or latest", "latest")
    .option("--dry-run", "Preview restore without writing files", false)
    .action(async (options) => {
      const config = await loadConfig(path.resolve(options.stateDir));
      const vaultKey = await loadVaultKey(config.stateDir, config.deviceId);
      await pullSyncBranch(config.repoDir);
      const manifest =
        options.snapshot === "latest"
          ? await readLatestManifest(config.repoDir, vaultKey)
          : await readManifest(config.repoDir, vaultKey, options.snapshot);
      if (!manifest) {
        console.log("No snapshots found.");
        return;
      }
      const result = await applyManifestToCodexHome({
        codexHome: config.codexHome,
        stateDir: config.stateDir,
        manifest,
        reader: (objectId) => readObject(config.repoDir, vaultKey, objectId),
        localDeviceId: config.deviceId,
        dryRun: options.dryRun,
      });
      console.log(
        JSON.stringify({ snapshotId: manifest.snapshotId, ...result }, null, 2),
      );
    });

  program
    .command("status")
    .option(
      "--state-dir <path>",
      "codex-sync state directory",
      defaultStateDir(),
    )
    .action(async (options) => {
      const config = await loadConfig(path.resolve(options.stateDir));
      const state = await loadState(config.stateDir, config.deviceId);
      const scan = await scanCodexHome({
        codexHome: config.codexHome,
        maxFileBytes: config.maxFileBytes,
        stableAgeMs: config.stableAgeMs,
        includePatterns: config.includePatterns,
        excludePatterns: config.excludePatterns,
      });
      console.log(
        JSON.stringify(
          {
            deviceId: config.deviceId,
            deviceName: config.deviceName,
            repoUrl: config.repoUrl,
            codexHome: config.codexHome,
            lastSyncAt: state.lastSyncAt,
            lastLocalSnapshotId: state.lastLocalSnapshotId,
            scanned: scan.entries.length,
            skipped: scan.skipped.length,
            conflictsLog: conflictsPath(config.stateDir),
          },
          null,
          2,
        ),
      );
    });

  program
    .command("doctor")
    .option(
      "--state-dir <path>",
      "codex-sync state directory",
      defaultStateDir(),
    )
    .option("--codex-home <path>", "Codex home directory", defaultCodexHome())
    .action(async (options) => {
      const codexHome = path.resolve(options.codexHome);
      const stateDir = path.resolve(options.stateDir);
      const git = await execa("git", ["--version"], { reject: false });
      const nodeVersion = process.version;
      const keychain = await keychainAvailable();
      const codexHomeExists = await pathExists(codexHome);
      const configExists = await pathExists(path.join(stateDir, "config.json"));
      const config = configExists ? await loadConfig(stateDir) : undefined;
      const scan = codexHomeExists
        ? await scanCodexHome({
            codexHome,
            stableAgeMs: 0,
            includePatterns: config?.includePatterns,
            excludePatterns: config?.excludePatterns,
          })
        : { entries: [], skipped: [] };
      console.log(
        JSON.stringify(
          {
            ok: git.exitCode === 0 && codexHomeExists,
            git: git.stdout || git.stderr,
            node: nodeVersion,
            keychain,
            codexHome,
            codexHomeExists,
            configExists,
            profile: {
              included: scan.entries.length,
              skipped: scan.skipped.length,
              skippedExamples: scan.skipped.slice(0, 10),
              customIncludes: config?.includePatterns,
              customExcludes: config?.excludePatterns,
            },
          },
          null,
          2,
        ),
      );
    });

  program
    .command("install-hooks")
    .option(
      "--state-dir <path>",
      "codex-sync state directory",
      defaultStateDir(),
    )
    .action(async (options) => {
      await installHooks(path.resolve(options.stateDir));
      console.log("Hooks installed.");
    });

  program.command("uninstall-hooks").action(async () => {
    await uninstallHooks();
    console.log("Hooks removed.");
  });

  program
    .command("daemon")
    .option(
      "--state-dir <path>",
      "codex-sync state directory",
      defaultStateDir(),
    )
    .action(async (options) => {
      await runDaemon(path.resolve(options.stateDir));
    });

  program
    .command("run")
    .argument("<command...>", "Command to run between pre/post sync")
    .allowUnknownOption(true)
    .action(async (command: string[]) => {
      await runSync();
      const [cmd, ...args] = command;
      const child = await execa(cmd, args, { stdio: "inherit", reject: false });
      await runSync();
      process.exitCode = child.exitCode ?? 0;
    });

  return program;
}

async function readPassword(): Promise<string> {
  if (process.env.CODEX_SYNC_PASSWORD) {
    return process.env.CODEX_SYNC_PASSWORD;
  }
  const password = await readHiddenLine("Sync password: ");
  if (!password) {
    throw new Error("Sync password cannot be empty.");
  }
  return password;
}

export async function readHiddenLine(prompt: string): Promise<string> {
  output.write(prompt);
  if (!input.isTTY || !output.isTTY) {
    return readLineFromStdin();
  }

  input.setRawMode(true);
  input.resume();
  input.setEncoding("utf8");

  return new Promise((resolve, reject) => {
    let value = "";
    const cleanup = (): void => {
      input.setRawMode(false);
      input.pause();
      input.off("data", onData);
      input.off("error", onError);
      output.write("\n");
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const onData = (chunk: string): void => {
      for (const char of chunk) {
        if (char === "\u0003") {
          cleanup();
          reject(new Error("Password prompt cancelled."));
          return;
        }
        if (char === "\r" || char === "\n") {
          cleanup();
          resolve(value);
          return;
        }
        if (char === "\u0008" || char === "\u007f") {
          value = value.slice(0, -1);
          continue;
        }
        value += char;
      }
    };
    input.on("data", onData);
    input.on("error", onError);
  });
}

function readLineFromStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let value = "";
    input.setEncoding("utf8");
    input.resume();
    const cleanup = (): void => {
      input.pause();
      input.off("data", onData);
      input.off("error", onError);
      input.off("end", onEnd);
    };
    const finish = (): void => {
      cleanup();
      resolve(value.replace(/\r?\n$/, ""));
    };
    const onData = (chunk: string): void => {
      value += chunk;
      if (value.includes("\n")) {
        finish();
      }
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const onEnd = (): void => finish();
    input.on("data", onData);
    input.on("error", onError);
    input.on("end", onEnd);
  });
}

function printSyncResult(result: {
  snapshotId?: string;
  scanned: number;
  skipped: unknown[];
  applied: unknown[];
  conflicts: unknown[];
  pushed: boolean;
}): void {
  console.log(
    JSON.stringify(
      {
        snapshotId: result.snapshotId,
        scanned: result.scanned,
        skipped: result.skipped.length,
        applied: result.applied.length,
        conflicts: result.conflicts.length,
        pushed: result.pushed,
      },
      null,
      2,
    ),
  );
}

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

function printProgress(event: {
  message: string;
  current?: number;
  total?: number;
  path?: string;
}): void {
  const counter =
    event.current !== undefined && event.total !== undefined
      ? ` (${event.current}/${event.total})`
      : "";
  const file = event.path ? ` ${event.path}` : "";
  process.stderr.write(`[codex-sync] ${event.message}${counter}${file}\n`);
}
