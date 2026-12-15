import { statSync } from "node:fs";
import { open, readFile } from "node:fs/promises";
import path from "node:path";
import type { Suggestion } from "../shared/rpc";
import { nameMatch } from "../shared/parse";
import type { EffortScan } from "./scan";
import { Lru } from "./lru";

export interface AgentTranscript {
  title: string | null;
  file: string;
}

/** One of the workspace's effort folders. */
export interface SuggestRoot {
  root: string;
  /** The effort folder inside the workspace (`.scratch`, `.slipbox/efforts`; see `rootParts`). */
  dir: string;
  scans: readonly EffortScan[];
  /** Another workspace sees this effort folder too. */
  shared: boolean;
}

const TAIL_BYTES = 256 * 1024;
/** One per transcript of the last 3 days in an unbound workspace: 57 on 2026-10-21. */
const tails = new Lru<string, { mtimeMs: number; size: number; dirs: string; counts: Map<string, number> }>(500);

const SLUG = "[A-Za-z0-9._-]+";
/** Key of a `[[efforts/<slug>…]]` wikilink in `mentions`' counts: it names a slug in any effort folder called `efforts`. */
const WIKILINK = "[[efforts";
const patterns = new Map<string, RegExp>();
/** `<effortDir>/<slug>/` for every effort folder (longest first), or a `[[efforts/<slug>` wikilink. */
function mentionPattern(effortDirs: readonly string[]): RegExp {
  const key = effortDirs.join("\0");
  let pattern = patterns.get(key);
  if (!pattern) {
    const dirs = [...effortDirs]
      .sort((a, b) => b.length - a.length)
      .map((dir) => dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    pattern = new RegExp(`(${dirs})/(${SLUG})/|\\[\\[efforts/(${SLUG})[/\\]|#]`, "g");
    patterns.set(key, pattern);
  }
  return pattern;
}

const mentionKey = (dir: string, slug: string) => `${dir}\0${slug}`;

/**
 * Mentions of `<effortDir>/<slug>/` and `[[efforts/<slug>` in the last 256 KB of a transcript, by
 * `mentionKey`; cached by mtime, size and effort folders.
 */
async function mentions(file: string, effortDirs: readonly string[]): Promise<Map<string, number>> {
  const info = statSync(file);
  const dirs = effortDirs.join("\0");
  const cached = tails.get(file);
  if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size && cached.dirs === dirs) return cached.counts;
  const handle = await open(file, "r");
  let text: string;
  try {
    const length = Math.min(info.size, TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, info.size - length);
    text = buffer.toString("utf8");
  } finally {
    await handle.close();
  }
  const counts = new Map<string, number>();
  for (const match of text.matchAll(mentionPattern(effortDirs))) {
    const key = match[3] ? mentionKey(WIKILINK, match[3]) : mentionKey(match[1], match[2]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  tails.set(file, { mtimeMs: info.mtimeMs, size: info.size, dirs, counts });
  return counts;
}

/** Mentions of one effort: its own `<dir>/<slug>/`, plus wikilinks when its folder is called `efforts`. */
function countFor(counts: Map<string, number>, dir: string, slug: string): number {
  const own = counts.get(mentionKey(dir, slug)) ?? 0;
  return path.basename(dir) === "efforts" ? own + (counts.get(mentionKey(WIKILINK, slug)) ?? 0) : own;
}

/** The effort `.omp/RULES.md` names: `serves the effort <slug>`, or a `<effortDir>/<slug>/` path (with that folder). */
async function rulesSlug(dir: string, effortDirs: readonly string[]): Promise<{ slug: string; dir: string | null } | null> {
  let text: string;
  try {
    text = await readFile(path.join(dir, ".omp", "RULES.md"), "utf8");
  } catch {
    return null;
  }
  const serves = /serves the effort [`*]*([A-Za-z0-9._-]+)/i.exec(text)?.[1];
  if (serves) return { slug: serves, dir: null };
  const pattern = mentionPattern(effortDirs);
  for (const match of text.matchAll(pattern)) if (match[2]) return { slug: match[2], dir: match[1] };
  return null;
}

/**
 * The effort a workspace without a binding probably serves, across all its effort folders, with
 * the evidence in words. Order: the folder's `.omp/RULES.md` → `<effortDir>/<slug>/` mentions in
 * this workspace's recent transcripts (3+ and twice the runner-up) → workspace name → newest
 * files, only in effort folders no other workspace uses. Null when nothing points anywhere.
 */
export async function suggest(input: {
  workspace: { name: string; dir: string };
  roots: readonly SuggestRoot[];
  effortDirs: readonly string[];
  transcripts: readonly AgentTranscript[];
}): Promise<Suggestion | null> {
  const { workspace, roots, effortDirs } = input;
  const candidates = roots.flatMap((root) => root.scans.map((scan) => ({ root, scan })));
  if (!candidates.length) return null;

  const fromRules = await rulesSlug(workspace.dir, effortDirs);
  const ruled =
    fromRules &&
    (candidates.find(({ root, scan }) => scan.slug === fromRules.slug && root.dir === fromRules.dir) ??
      candidates.find(({ scan }) => scan.slug === fromRules.slug));
  if (ruled) return { root: ruled.root.root, slug: ruled.scan.slug, reason: "why: this folder's .omp/RULES.md names it", source: "rules" };

  const total = new Map<(typeof candidates)[number], number>();
  const byChat = new Map<(typeof candidates)[number], { title: string | null; count: number }[]>();
  for (const transcript of input.transcripts) {
    let counts: Map<string, number>;
    try {
      counts = await mentions(transcript.file, effortDirs);
    } catch {
      continue;
    }
    if (!counts.size) continue;
    for (const candidate of candidates) {
      const count = countFor(counts, candidate.root.dir, candidate.scan.slug);
      if (!count) continue;
      total.set(candidate, (total.get(candidate) ?? 0) + count);
      byChat.set(candidate, [...(byChat.get(candidate) ?? []), { title: transcript.title, count }]);
    }
  }
  const ranked = [...total].sort((a, b) => b[1] - a[1]);
  if (ranked[0] && ranked[0][1] >= 3 && ranked[0][1] >= 2 * (ranked[1]?.[1] ?? 0)) {
    const [candidate, count] = ranked[0];
    const chats = byChat.get(candidate) ?? [];
    const where =
      chats.length === 1 && chats[0].title ? `“${chats[0].title}” chat` : `${chats.length === 1 ? "its chat" : `${chats.length} of its chats`}`;
    return { root: candidate.root.root, slug: candidate.scan.slug, reason: `why: named ${count}× in ${where}`, source: "transcripts" };
  }

  const byName = candidates
    .map((candidate) => ({ ...candidate, score: nameMatch(workspace.name, candidate.scan.slug) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.scan.touchedMs - a.scan.touchedMs);
  if (byName[0] && (byName.length === 1 || byName[0].score > byName[1].score)) {
    return { root: byName[0].root.root, slug: byName[0].scan.slug, reason: `why: workspace name “${workspace.name}” matches`, source: "name" };
  }

  const own = candidates.filter(({ root }) => !root.shared).sort((a, b) => b.scan.touchedMs - a.scan.touchedMs)[0];
  if (own) return { root: own.root.root, slug: own.scan.slug, reason: `why: newest files in this workspace's ${own.root.dir}`, source: "newest" };
  return null;
}
