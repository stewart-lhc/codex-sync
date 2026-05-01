import { mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execa } from "execa";
import { loadConfig, loadState } from "./config.js";
import { defaultStateDir } from "./paths.js";
import { runSync } from "./sync.js";

export async function installHooks(
  stateDir = defaultStateDir(),
): Promise<void> {
  const config = await loadConfig(stateDir);
  const state = await loadState(config.stateDir, config.deviceId);
  if (state.keySource !== "keychain") {
    throw new Error(
      "Automatic hooks require OS keychain support. Manual sync remains available.",
    );
  }
  if (process.platform === "win32") {
    await installWindowsTasks(config.stateDir);
    return;
  }
  if (process.platform === "darwin") {
    await installMacLaunchAgent(config.stateDir);
    return;
  }
  throw new Error("Automatic hooks are supported on Windows and macOS only.");
}

export async function uninstallHooks(): Promise<void> {
  if (process.platform === "win32") {
    await execa("schtasks", ["/Delete", "/TN", "CodexSyncDaemon", "/F"], {
      reject: false,
    });
    await execa("schtasks", ["/Delete", "/TN", "CodexSyncHourly", "/F"], {
      reject: false,
    });
    return;
  }
  if (process.platform === "darwin") {
    const plist = macPlistPath();
    await execa("launchctl", ["unload", plist], { reject: false });
    await rm(plist, { force: true });
  }
}

export async function runDaemon(stateDir = defaultStateDir()): Promise<void> {
  let wasRunning = await isCodexRunning();
  if (wasRunning) {
    await runSync({ stateDir, scheduled: true }).catch(reportDaemonError);
  }
  setInterval(() => {
    void (async () => {
      const running = await isCodexRunning();
      if (running && !wasRunning) {
        await runSync({ stateDir, scheduled: true }).catch(reportDaemonError);
      }
      if (!running && wasRunning) {
        await runSync({ stateDir, scheduled: true }).catch(reportDaemonError);
      }
      wasRunning = running;
    })();
  }, 10_000);
}

export async function isCodexRunning(): Promise<boolean> {
  if (process.platform === "win32") {
    const result = await execa(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        "Get-Process | Where-Object { $_.ProcessName -match 'codex|openai|chatgpt' } | Select-Object -First 1",
      ],
      { reject: false },
    );
    return result.stdout.trim().length > 0;
  }
  const result = await execa("ps", ["-axo", "pid=,command="], {
    reject: false,
  });
  return (
    result.exitCode === 0 &&
    containsExternalCodexProcess(result.stdout.split(/\r?\n/))
  );
}

export function containsExternalCodexProcess(lines: string[]): boolean {
  return lines.some((line) => {
    const normalized = line.toLowerCase();
    if (!/(codex|openai|chatgpt)/.test(normalized)) {
      return false;
    }
    return !normalized.includes("codex-sync");
  });
}

async function installWindowsTasks(stateDir: string): Promise<void> {
  const command = windowsTaskCommand("daemon", stateDir);
  const hourly = windowsTaskCommand("sync --scheduled", stateDir);
  await execa("schtasks", [
    "/Create",
    "/TN",
    "CodexSyncDaemon",
    "/SC",
    "ONLOGON",
    "/TR",
    command,
    "/F",
  ]);
  await execa("schtasks", [
    "/Create",
    "/TN",
    "CodexSyncHourly",
    "/SC",
    "HOURLY",
    "/MO",
    "1",
    "/TR",
    hourly,
    "/F",
  ]);
}

function windowsTaskCommand(subcommand: string, stateDir: string): string {
  return `"${process.execPath}" "${entryPath()}" ${subcommand} --state-dir "${stateDir}"`;
}

async function installMacLaunchAgent(stateDir: string): Promise<void> {
  const plist = macPlistPath();
  await mkdir(path.dirname(plist), { recursive: true });
  await writeFile(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.codex-sync.daemon</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escapeXml(process.execPath)}</string>
    <string>${escapeXml(entryPath())}</string>
    <string>daemon</string>
    <string>--state-dir</string>
    <string>${escapeXml(stateDir)}</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>3600</integer>
  <key>StandardOutPath</key><string>${escapeXml(path.join(stateDir, "daemon.out.log"))}</string>
  <key>StandardErrorPath</key><string>${escapeXml(path.join(stateDir, "daemon.err.log"))}</string>
</dict>
</plist>
`,
  );
  await execa("launchctl", ["unload", plist], { reject: false });
  await execa("launchctl", ["load", plist]);
}

function macPlistPath(): string {
  return path.join(
    os.homedir(),
    "Library",
    "LaunchAgents",
    "com.codex-sync.daemon.plist",
  );
}

function entryPath(): string {
  return process.argv[1] ? path.resolve(process.argv[1]) : "codex-sync";
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function reportDaemonError(error: unknown): void {
  console.error(error instanceof Error ? error.message : String(error));
}
