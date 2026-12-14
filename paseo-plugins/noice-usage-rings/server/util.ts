import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { LimitKind } from "../shared/model";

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

/** Known windows. `kind` doubles as the short label drawn in the hover card. */
const WINDOWS: Record<string, { kind: LimitKind; ms?: number }> = {
  "5h": { kind: "5h", ms: 5 * 3_600_000 },
  "1d": { kind: "1d", ms: 86_400_000 },
  daily: { kind: "1d", ms: 86_400_000 },
  "7d": { kind: "7d", ms: 7 * 86_400_000 },
  "1w": { kind: "7d", ms: 7 * 86_400_000 },
  weekly: { kind: "7d", ms: 7 * 86_400_000 },
  mo: { kind: "mo", ms: 30 * 86_400_000 },
  monthly: { kind: "mo", ms: 30 * 86_400_000 },
};

export function shortWindow(window: string): string {
  return WINDOWS[window]?.kind ?? window;
}

/** The Fable tier gets its own kind ahead of its window; otherwise the window decides. */
export function limitKind(window: string, tier?: string): LimitKind {
  if (tier?.toLowerCase() === "fable") return "fable";
  return WINDOWS[window.toLowerCase()]?.kind ?? "other";
}

export function durationOf(window: string, reported?: number): { durationMs?: number } {
  const ms = typeof reported === "number" && reported > 0 ? reported : WINDOWS[window]?.ms;
  return ms ? { durationMs: ms } : {};
}

export function titleCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
