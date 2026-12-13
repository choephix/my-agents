import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Runs a CLI and parses its stdout as JSON. Rejects with a short message on any failure. */
export async function runJson(command: string, args: string[], timeoutMs: number): Promise<unknown> {
  let stdout: string;
  try {
    ({ stdout } = await execFileAsync(command, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }));
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { killed?: boolean; stderr?: string };
    if (failure.code === "ENOENT") throw new Error(`${command} not found on the daemon's PATH`);
    if (failure.killed) throw new Error(`${command} timed out after ${Math.round(timeoutMs / 1000)} s`);
    const detail = failure.stderr?.trim().split("\n").pop() || failure.message;
    throw new Error(`${command} ${args.join(" ")} failed: ${detail}`);
  }
  try {
    return JSON.parse(stdout);
  } catch {
    throw new Error(`${command} ${args.join(" ")} printed no JSON`);
  }
}

const WINDOWS: Record<string, { label: string; ms?: number }> = {
  "5h": { label: "5h", ms: 5 * 3_600_000 },
  "1d": { label: "1d", ms: 86_400_000 },
  daily: { label: "1d", ms: 86_400_000 },
  "7d": { label: "7d", ms: 7 * 86_400_000 },
  "1w": { label: "7d", ms: 7 * 86_400_000 },
  weekly: { label: "7d", ms: 7 * 86_400_000 },
  monthly: { label: "mo", ms: 30 * 86_400_000 },
};

export function shortWindow(window: string): string {
  return WINDOWS[window]?.label ?? window;
}

export function durationOf(window: string, reported?: number): { durationMs?: number } {
  const ms = typeof reported === "number" && reported > 0 ? reported : WINDOWS[window]?.ms;
  return ms ? { durationMs: ms } : {};
}

export function titleCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
