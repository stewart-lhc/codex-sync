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
import { checkRemoteAccess } from "./doctor.js";
import {
  buildScanSummary,
  megabytesToBytes,
  secondsToMilliseconds,
} from "./reporting.js";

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
    .option("--max-file-mb <number>", "Maximum file size to sync, in MiB")
    .option(
      "--stable-age-seconds <number>",
      "Only sync files older than this many seconds",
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
        maxFileBytes: options.maxFileMb
          ? megabytesToBytes(options.maxFileMb)
          : undefined,
        stableAgeMs: options.stableAgeSeconds
          ? secondsToMilliseconds(options.stableAgeSeconds)
          : undefined,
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
    .option("--max-file-mb <number>", "Maximum file size to sync, in MiB")
    .option(
      "--stable-age-seconds <number>",
      "Only sync files older than this many seconds",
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
        maxFileBytes: options.maxFileMb
          ? megabytesToBytes(options.maxFileMb)
          : undefined,
        stableAgeMs: options.stableAgeSeconds
          ? secondsToMilliseconds(options.stableAgeSeconds)
          : undefined,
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
    .option("--max-file-mb <number>", "Maximum file size to sync, in MiB")
    .option(
      "--stable-age-seconds <number>",
      "Only sync files older than this many seconds",
    )
    .action(async (options) => {
      const result = await runSync({
        stateDir: path.resolve(options.stateDir),
        codexHome: options.codexHome
          ? path.resolve(options.codexHome)
          : undefined,
        maxFileBytes: options.maxFileMb
          ? megabytesToBytes(options.maxFileMb)
          : undefined,
        stableAgeMs: options.stableAgeSeconds
          ? secondsToMilliseconds(options.stableAgeSeconds)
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
    .option("--max-file-mb <number>", "Maximum file size to scan, in MiB")
    .option(
      "--stable-age-seconds <number>",
      "Only count files older than this many seconds",
    )
    .action(async (options) => {
      const config = await loadConfig(path.resolve(options.stateDir));
      const state = await loadState(config.stateDir, config.deviceId);
      const maxFileBytes = options.maxFileMb
        ? megabytesToBytes(options.maxFileMb)
        : config.maxFileBytes;
      const stableAgeMs = options.stableAgeSeconds
        ? secondsToMilliseconds(options.stableAgeSeconds)
        : config.stableAgeMs;
      const scan = await scanCodexHome({
        codexHome: config.codexHome,
        maxFileBytes,
        stableAgeMs,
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
            thresholds: {
              maxFileBytes,
              stableAgeMs,
            },
            profile: buildScanSummary(scan),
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
    .option("--repo <git-url>", "Check a Git remote before init/join")
    .option("--max-file-mb <number>", "Maximum file size to scan, in MiB", "95")
    .option(
      "--stable-age-seconds <number>",
      "Only count files older than this many seconds",
      "0",
    )
    .action(async (options) => {
      const codexHome = path.resolve(options.codexHome);
      const git = await execa("git", ["--version"], { reject: false });
      const nodeVersion = process.version;
      const keychain = await keychainAvailable();
      const codexHomeExists = await pathExists(codexHome);
      const maxFileBytes = megabytesToBytes(options.maxFileMb);
      const stableAgeMs = secondsToMilliseconds(options.stableAgeSeconds);
      const scan = codexHomeExists
        ? await scanCodexHome({ codexHome, maxFileBytes, stableAgeMs })
        : { entries: [], skipped: [] };
      const configExists = await pathExists(
        path.join(path.resolve(options.stateDir), "config.json"),
      );
      const remote = options.repo
        ? await checkRemoteAccess(options.repo)
        : undefined;
      console.log(
        JSON.stringify(
          {
            ok: git.exitCode === 0 && codexHomeExists && (!remote || remote.ok),
            git: git.stdout || git.stderr,
            node: nodeVersion,
            keychain,
            codexHome,
            codexHomeExists,
            configExists,
            remote,
            thresholds: {
              maxFileBytes,
              stableAgeMs,
            },
            profile: {
              ...buildScanSummary(scan),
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
