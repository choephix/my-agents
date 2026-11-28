import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export type BoxFolderSource = "setting" | "env" | "desk-config" | "none";

export interface ResolvedBoxFolder {
  folder: string | null;
  source: BoxFolderSource;
}

export interface ResolveBoxFolderOptions {
  home?: string;
  env?: NodeJS.ProcessEnv;
}

/** Expand a leading `~` and resolve an absolute path; returns null for empty or relative values. */
export function resolveAbsoluteFolder(raw: string, home = homedir()): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const expanded = trimmed.replace(/^~(?=$|[\\/])/, home);
  return path.isAbsolute(expanded) ? path.resolve(expanded) : null;
}

async function readJsonFile(filePath: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as unknown;
  } catch {
    return null;
  }
}

function readDeskBoxPaths(parsed: unknown): string[] {
  if (!parsed || typeof parsed !== "object" || !("boxes" in parsed) || !Array.isArray(parsed.boxes)) return [];
  return parsed.boxes.flatMap((box: unknown) =>
    box && typeof box === "object" && "path" in box && typeof box.path === "string" && box.path.trim()
      ? [box.path]
      : [],
  );
}

/**
 * Resolve the slip-box folder in priority order:
 * 1. Explicit `boxFolder` plugin setting
 * 2. `SLIPBOX_DIR` environment variable
 * 3. First box in `~/.config/slipbox-desk/settings.json`
 */
export async function resolveBoxFolder(
  settingFolder: string,
  options: ResolveBoxFolderOptions = {},
): Promise<ResolvedBoxFolder> {
  const home = options.home ?? homedir();
  const env = options.env ?? process.env;

  if (settingFolder.trim()) {
    return { folder: resolveAbsoluteFolder(settingFolder, home), source: "setting" };
  }

  const envFolder = env.SLIPBOX_DIR?.trim() ?? "";
  if (envFolder) {
    const resolved = resolveAbsoluteFolder(envFolder, home);
    if (resolved) return { folder: resolved, source: "env" };
  }

  const deskConfig = await readJsonFile(path.join(home, ".config", "slipbox-desk", "settings.json"));
  const deskPath = readDeskBoxPaths(deskConfig)[0];
  if (deskPath) {
    const resolved = resolveAbsoluteFolder(deskPath, home);
    if (resolved) return { folder: resolved, source: "desk-config" };
  }

  return { folder: null, source: "none" };
}

/**
 * Pick the slip-box a file belongs to: the deepest known box that contains it, else the primary
 * box from `resolveBoxFolder`. Known boxes are the primary box plus every box in
 * `~/.config/slipbox-desk/settings.json`, so a file in a second desk box resolves its own links.
 */
export async function resolveBoxFolderForFile(
  settingFolder: string,
  filePath: string,
  options: ResolveBoxFolderOptions = {},
): Promise<string | null> {
  const home = options.home ?? homedir();
  const primary = (await resolveBoxFolder(settingFolder, { ...options, home })).folder;
  const deskConfig = await readJsonFile(path.join(home, ".config", "slipbox-desk", "settings.json"));
  const deskFolders = readDeskBoxPaths(deskConfig).map((raw) => resolveAbsoluteFolder(raw, home));
  const absoluteFile = path.resolve(filePath);
  let best: string | null = null;
  for (const folder of [primary, ...deskFolders]) {
    if (!folder || (best && folder.length <= best.length)) continue;
    const rel = path.relative(folder, absoluteFile);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) best = folder;
  }
  return best ?? primary;
}
