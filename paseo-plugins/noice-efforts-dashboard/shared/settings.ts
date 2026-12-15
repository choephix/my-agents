import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Most commits the server sends per effort; `commitsShown` can't go above it. */
export const MAX_COMMITS = 100;
/** The choices on the settings screen; any whole number from 10 to `MAX_COMMITS` parses. */
export const COMMITS_SHOWN_CHOICES = [10, 30, 50, 100] as const;

/** Effort folders read inside each workspace when the setting is empty or has no valid entry. */
export const DEFAULT_EFFORT_DIRS: readonly string[] = [".scratch"];

/**
 * Clean `effortDirs` entries: relative folder paths inside a workspace (`.scratch`,
 * `.slipbox/efforts`). Whitespace, `./` and surrounding slashes go; absolute or `~` paths, `..`
 * segments and empty entries are dropped; duplicates keep their first place. Falls back to
 * `DEFAULT_EFFORT_DIRS` when nothing valid is left.
 */
export function effortDirsOf(entries: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of entries) {
    const text = entry.trim().replace(/\\/g, "/");
    if (!text || text.startsWith("/") || text.startsWith("~") || /^[A-Za-z]:/.test(text)) continue;
    const segments = text.split("/").filter((segment) => segment && segment !== ".");
    if (!segments.length || segments.includes("..")) continue;
    const dir = segments.join("/");
    if (!out.includes(dir)) out.push(dir);
  }
  return out.length ? out : [...DEFAULT_EFFORT_DIRS];
}

/**
 * `effortDirs`: folders inside every workspace (and project) whose subfolders are efforts, in
 * order of preference (`.scratch`, `.slipbox/efforts`); cleaned by `effortDirsOf`.
 * `extraFolders`: folders scanned besides those of Paseo's workspaces: an effort folder itself
 * (`~/workspace/acme-app/.scratch`, or any folder named `efforts`) or a folder that holds one
 * or more (`~/workspace/acme-app`). `~` is the daemon user's home. `showHeaderButton`: the effort
 * pill in each workspace's header (a row of the ⋯ menu on phones).
 * `excludedFolders`: folders whose descendants are skipped unless explicitly listed as extras.
 * `commitsShown`: how many of the effort's newest commits Files & commits lists (the server sends
 * at most `MAX_COMMITS`).
 */
export const folderSettings = defineSettings({
  id: "folders",
  scope: "host",
  version: 1,
  schema: z.object({
    effortDirs: z.array(z.string()).default([...DEFAULT_EFFORT_DIRS]),
    extraFolders: z.array(z.string()).default([]),
    showHeaderButton: z.boolean().default(true),
    excludedFolders: z.array(z.string()).default([]),
    commitsShown: z.number().int().min(10).max(MAX_COMMITS).default(30),
  }),
});
