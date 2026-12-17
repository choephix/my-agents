// Obsidian-style embeds in assistant replies, display only.
//
//   ![[/abs/file.md]]            the whole file (front matter dropped)
//   ![[~/file.md#L10-L40]]       lines 10–40 (`#L10` is one line)
//   ![[~/file.md#Some heading]]  that heading's section
//   ![[~/file.md|Label]]         any of the above under another label
//   ![[~/shot.svg]]              a picture (png, jpg, gif, webp, avif, svg) under its file link
//   [[~/any/file]]               a plain link to the file
//   ![[2026-11-18-note]]         a name looked up in the slip boxes
//   ![[efforts/slip-box/map]]    the box file whose path ends with these folders and name
//
// An embed draws as a `> [!NOTE]` callout whose first line links the file with
// the title EMBED_TITLE; the md-embed Tern plugin (tern-plugins/md-embed) keys its styling on that
// title. A slip's emoji and kind lead that line (`💥 proposal · name.md`), and its kind follows the
// title (`Embedded file · proposal`), which the plugin tints the card by. Tern's native view draws
// the callout as a card; a plain terminal gets
// a quote without the `[!NOTE]` line, since omp's terminal Markdown has no
// callouts. Only `.md` files and pictures on absolute or `~` paths, or names found
// in a slip box, embed; anything that does not resolve stays as written.
// Needs `extensionRenderers.assistantText` on.
//
// Footnotes in an embedded file (`phrase[^id]`, `[phrase][^id]`, `[^id]: …`) show as `phrase[1]` with the notes
// it uses as a numbered list under a rule at the card's end, since neither the terminal nor Tern draws footnotes.
//
// Boxes: `boxes[].path` in the slip box desk's `~/.config/slipbox-desk/settings.json`, re-read when the file changes.
import type { Dirent } from "node:fs";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { nativeRendering } from "@oh-my-pi/pi-tui";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, normalize, relative, resolve } from "node:path";

export const EMBED_TITLE = "Embedded file";
const MAX_LINES = 300;
export const MAX_DEPTH = 2;
const MAX_BYTES = 2 * 1024 * 1024;
export const MARKDOWN = /\.(md|markdown)$/i;
const PICTURE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;

export const EMBED = /!\[\[([^\[\]\n]+?)\]\]/g;
const WIKILINK = /(?<!!)\[\[([^\[\]\n]+?)\]\]/g;
/** A trailing `![[` or `[[` the stream has not closed yet. */
const OPEN_TAIL = /!?\[\[[^\[\]\n]*\]?$/;
const FENCE = /^\s*(?:>\s?)*\s*(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;

export interface RenderOptions {
	/** Whether a Tern native view draws the text; false drops the `[!NOTE]` line. */
	callouts: boolean;
	/** The session's working folder: its box is the second place a name is looked up. */
	cwd?: string;
}

export interface Target {
	path: string;
	fragment: string | undefined;
	alias: string | undefined;
	/** A name several box files match: their paths, and `path` is the box of the first. */
	several?: string[];
}

/** Where a link is written: the file that embeds it, and the session's working folder. */
export interface From {
	file?: string;
	cwd?: string;
}

interface Cached {
	mtimeMs: number;
	size: number;
	lines: string[];
}

const cache = new Map<string, Cached>();

let settingsFile = join(homedir(), ".config", "slipbox-desk", "settings.json");
let listed: { stamp: string | null; boxes: string[] } = { stamp: null, boxes: [] };

/** Reads the box list from `path` instead of the desk's settings file. */
export function useSettingsFile(path: string): void {
	settingsFile = path;
	listed = { stamp: null, boxes: [] };
}

function isFolder(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

/**
 * The boxes: each `boxes[].path` in the desk's settings file, `~` expanded and made absolute, in the file's order.
 * Folders that don't exist are left out; an unreadable or invalid file lists none.
 */
export function boxes(): string[] {
	let stamp: string | null;
	try {
		const stat = statSync(settingsFile);
		stamp = `${settingsFile}:${stat.mtimeMs}:${stat.size}`;
	} catch {
		stamp = null;
	}
	if (stamp !== listed.stamp) {
		const paths: string[] = [];
		try {
			const value: unknown = stamp && JSON.parse(readFileSync(settingsFile, "utf8")).boxes;
			if (Array.isArray(value)) {
				for (const box of value) {
					const path: unknown = box && typeof box === "object" ? Reflect.get(box, "path") : undefined;
					if (typeof path !== "string" || !path.trim()) continue;
					const full = resolve(path.trim().replace(/^~(?=$|\/)/, homedir()));
					if (!paths.includes(full)) paths.push(full);
				}
			}
		} catch { }
		listed = { stamp, boxes: paths };
	}
	return listed.boxes.filter(isFolder);
}

/** The box holding `path` (the box folder itself counts), the nearest one when boxes nest; undefined when none does. */
export function boxOf(path: string | undefined): string | undefined {
	if (!path) return undefined;
	let best: string | undefined;
	for (const box of boxes()) {
		const rel = relative(box, path);
		if (rel.startsWith("..") || isAbsolute(rel)) continue;
		if (!best || box.length > best.length) best = box;
	}
	return best;
}

/**
 * Each box's files by file name, with each folder's mtime when it was read. Reused while every
 * folder keeps its mtime (a file added, removed or renamed changes its folder's), so a lookup costs
 * one stat per folder; nothing runs between lookups. Dot-folders and `node_modules` are skipped;
 * symlinked folders are not followed. One index per box folder.
 */
const indexes = new Map<string, { folders: Map<string, number>; files: Map<string, string[]> }>();

export function boxFiles(root: string): Map<string, string[]> {
	const fresh = (folder: string, mtimeMs: number) => {
		try {
			return statSync(folder).mtimeMs === mtimeMs;
		} catch {
			return false;
		}
	};
	const index = indexes.get(root);
	if (index && [...index.folders].every(([folder, mtimeMs]) => fresh(folder, mtimeMs))) {
		return index.files;
	}
	const folders = new Map<string, number>();
	const files = new Map<string, string[]>();
	const pending = [root];
	for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
		let entries: Dirent[];
		try {
			folders.set(folder, statSync(folder).mtimeMs);
			entries = readdirSync(folder, { withFileTypes: true });
		} catch {
			folders.set(folder, -1);
			continue;
		}
		for (const entry of entries) {
			const full = join(folder, entry.name);
			if (entry.isDirectory()) {
				if (!entry.name.startsWith(".") && entry.name !== "node_modules") pending.push(full);
			} else if (entry.isFile() || entry.isSymbolicLink()) {
				const same = files.get(entry.name);
				if (same) same.push(full);
				else files.set(entry.name, [full]);
			}
		}
	}
	indexes.set(root, { folders, files });
	return files;
}

/**
 * A target looked up in the boxes: not absolute, not `~/`, and every `/`-separated part a
 * name (no empty, `.` or `..` part).
 */
export function isBoxName(path: string): boolean {
	if (path.startsWith("/") || path === "~" || path.startsWith("~/")) return false;
	return path.split("/").every(part => part !== "" && part !== "." && part !== "..");
}

/**
 * The box files a box name names, `<name>.md` when it has no extension: those whose
 * box-relative path is the name or ends with `/` + it, so `a/map` finds `efforts/a/map.md` but
 * `map` never finds `roadmap.md`. Only files sharing the name's file name are compared; files
 * inside a deeper box nested in this one are left to that box.
 */
function boxMatches(box: string, name: string): string[] {
	const want = /\.[a-z\d]+$/i.test(name) ? name : `${name}.md`;
	return (boxFiles(box).get(basename(want)) ?? []).filter(full => {
		const rel = relative(box, full);
		return (rel === want || rel.endsWith(`/${want}`)) && boxOf(full) === box;
	});
}

/**
 * The files a box name names, looked up in order: the box holding `from.file`, the box holding `from.cwd`, every
 * box. The first of these with a match gives the result: one file, or several. Empty when none matches.
 */
export function lookUp(name: string, from: From = {}): string[] {
	const own = boxOf(from.file);
	const session = boxOf(from.cwd);
	const steps = [own ? [own] : [], session && session !== own ? [session] : [], boxes()];
	for (const step of steps) {
		const matches = step.flatMap(box => boxMatches(box, name));
		if (matches.length) return matches;
	}
	return [];
}

/**
 * `path[#fragment][|alias]` with the path made absolute; undefined unless it names an existing file.
 * A path that is not absolute and not `~/` is looked up in the boxes by `lookUp`; with no match it
 * resolves as before (and, being relative, does not resolve).
 */
export function parseTarget(raw: string, from: From = {}): Target | undefined {
	const [ref, ...aliasParts] = raw.split("|");
	const alias = aliasParts.join("|").trim() || undefined;
	const hash = ref!.indexOf("#");
	let path = (hash < 0 ? ref! : ref!.slice(0, hash)).trim();
	const fragment = hash < 0 ? undefined : ref!.slice(hash + 1).trim() || undefined;
	if (isBoxName(path)) {
		const matches = lookUp(path, from);
		if (matches.length > 1) return { path: boxOf(matches[0])!, fragment, alias: alias ?? path, several: matches };
		if (matches.length === 1) path = matches[0]!;
	}
	if (path === "~" || path.startsWith("~/")) path = homedir() + path.slice(1);
	if (!isAbsolute(path)) return undefined;
	path = normalize(path);
	try {
		if (!statSync(path).isFile()) return undefined;
	} catch {
		return undefined;
	}
	return { path, fragment, alias };
}

export function readLines(path: string): string[] | undefined {
	const stat = statSync(path);
	if (stat.size > MAX_BYTES) return undefined;
	const hit = cache.get(path);
	if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.lines;
	const lines = readFileSync(path, "utf8").replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
	cache.set(path, { mtimeMs: stat.mtimeMs, size: stat.size, lines });
	return lines;
}

/** Lines outside fenced code, as a mask: true where the line is fence or fence content. */
export function fencedLines(lines: readonly string[]): boolean[] {
	const mask: boolean[] = [];
	let open: string | undefined;
	for (const line of lines) {
		const fence = FENCE.exec(line)?.[1];
		if (open) {
			mask.push(true);
			if (fence && fence[0] === open[0] && fence.length >= open.length) open = undefined;
		} else if (fence) {
			mask.push(true);
			open = fence;
		} else {
			mask.push(false);
		}
	}
	return mask;
}

/** The slice of `lines` a fragment names and the label suffix for it; undefined when it names nothing. */
export function slice(lines: readonly string[], fragment: string | undefined): { lines: string[]; label: string } | undefined {
	if (!fragment) {
		let start = 0;
		if (lines[0] === "---") {
			const end = lines.indexOf("---", 1);
			if (end > 0) start = end + 1;
		}
		while (start < lines.length && lines[start]!.trim() === "") start++;
		return { lines: lines.slice(start), label: "" };
	}
	const range = /^L(\d+)(?:-L?(\d+))?$/i.exec(fragment);
	if (range) {
		const from = Number(range[1]);
		const to = range[2] ? Number(range[2]) : from;
		if (from < 1 || to < from || from > lines.length) return undefined;
		const last = Math.min(to, lines.length);
		return { lines: lines.slice(from - 1, last), label: from === last ? ` · L${from}` : ` · L${from}–${last}` };
	}
	const want = fragment.toLowerCase();
	const fenced = fencedLines(lines);
	for (let i = 0; i < lines.length; i++) {
		const heading = !fenced[i] && HEADING.exec(lines[i]!);
		if (!heading || heading[2]!.trim().toLowerCase() !== want) continue;
		const level = heading[1]!.length;
		let end = i + 1;
		while (end < lines.length) {
			const next = !fenced[end] && HEADING.exec(lines[end]!);
			if (next && next[1]!.length <= level) break;
			end++;
		}
		return { lines: lines.slice(i + 1, end), label: ` · ${heading[2]!.trim()}` };
	}
	return undefined;
}

const NOTE_DEFINITION = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/;
const NOTE_INDENT = /^(?: {4}|\t)/;
// A link or choice destination (kept as written), `[phrase][^id]` (a phrase never starts with `^`, so `[^a][^b]`
// stays two references), or a bare `[^id]`.
const NOTE_REFERENCE = /\]\((?:<[^>\n]*>|[^)\s]*)\)|\[(?!\^)([^[\]\n]+)\]\[\^([^\]\s]+)\]|\[\^([^\]\s]+)\]/g;
// A line that starts a block of its own, so it never carries on the first paragraph of a definition above it.
const NOTE_BLOCK = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|[-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|(?:[-*_][ \t]*){3,}$|<\/?(?:details|summary)\b|\|)/i;

/**
 * The file's footnote definitions (`[^id]: …` outside fences, running on over lines indented four spaces or a tab,
 * blank lines between them included; the first of an id counts) and its lines with every definition line blanked,
 * so line numbers and `#L` ranges stay put.
 */
export function readNotes(lines: readonly string[]): { lines: readonly string[]; notes: Map<string, string[]> } {
	const notes = new Map<string, string[]>();
	if (!lines.some(line => line.includes("[^"))) return { lines, notes };
	const out = [...lines];
	const fenced = fencedLines(lines);
	// Whether the next non-blank line after `i` is indented, so a blank line at `i` stays inside the definition.
	const indentedNext = (i: number) => {
		while (++i < lines.length) if (lines[i]!.trim()) return NOTE_INDENT.test(lines[i]!);
		return false;
	};
	let body: string[] | undefined;
	let lazy = false;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		if (body) {
			const blank = !line.trim();
			const on = blank
				? indentedNext(i)
				: NOTE_INDENT.test(line) || (lazy && !fenced[i] && !NOTE_DEFINITION.test(line) && !NOTE_BLOCK.test(line));
			if (on) {
				lazy &&= !blank && !NOTE_INDENT.test(line);
				body.push(line.replace(NOTE_INDENT, ""));
				out[i] = "";
				continue;
			}
			body = undefined;
		}
		const definition = !fenced[i] && NOTE_DEFINITION.exec(line);
		if (!definition) continue;
		body = [definition[2]!];
		lazy = true;
		if (!notes.has(definition[1]!)) notes.set(definition[1]!, body);
		out[i] = "";
	}
	return { lines: out, notes };
}

/**
 * `lines` with each footnote reference outside code numbered by first use (`phrase[^id]` and `[phrase][^id]` both
 * become `phrase[2]`, brackets escaped; superscripts misread after a number, `2026¹`, and side by side, `¹²`), and
 * `list`, a rule and the notes they use as a numbered list, notes inside notes included; empty when none is used.
 * Neither omp's terminal nor Tern's chat Markdown draws footnotes. A reference to an id with no definition stays as written.
 */
export function numberNotes(lines: readonly string[], notes: ReadonlyMap<string, string[]>): { body: readonly string[]; list: string[] } {
	if (!notes.size) return { body: lines, list: [] };
	const order: string[] = [];
	const number = (text: readonly string[]) => {
		const fenced = fencedLines(text);
		return text.map((line, i) => {
			if (fenced[i] || !line.includes("[^")) return line;
			const { plain, restore } = maskCode(line);
			const numbered = plain.replace(NOTE_REFERENCE, (whole, phrase: string | undefined, a?: string, b?: string, at?: number) => {
				const id = a ?? b;
				if (!id || !notes.has(id) || plain[at! - 1] === "\\") return whole;
				const n = order.includes(id) ? order.indexOf(id) + 1 : order.push(id);
				return `${phrase ?? ""}\\[${n}\\]`;
			});
			return restore(numbered);
		});
	};
	const body = number(lines);
	const list: string[] = [];
	if (!order.length) return { body, list };
	list.push("---", "");
	for (let i = 0; i < order.length; i++) {
		const marker = `${i + 1}. `;
		const indent = " ".repeat(marker.length);
		const note = number(notes.get(order[i]!)!);
		note.forEach((line, j) => list.push(j === 0 ? marker + line : line.trim() ? indent + line : ""));
	}
	return { body, list };
}

function link(label: string, path: string, title?: string): string {
	const dest = /[\s<>()]/.test(path) ? `<${path}>` : path;
	return `[${label.replace(/([\\\[\]])/g, "\\$1")}](${dest}${title ? ` "${title}"` : ""})`;
}

/**
 * The callout for a box name several box files match: a note linking each of them, named by their box path when
 * all share one box, else by their path with the home folder as `~`.
 */
function severalBlock(target: Target, opts: RenderOptions): string[] {
	const paths = target.several!;
	const oneBox = paths.every(path => boxOf(path) === target.path);
	const home = homedir();
	const name = (path: string) =>
		oneBox ? relative(target.path, path) : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
	const names = paths.map(path => link(name(path), path)).sort();
	const header = link(target.alias!, target.path, EMBED_TITLE);
	const where = oneBox ? "the slip box" : "the slip boxes";
	const block = [...(opts.callouts ? ["[!NOTE]"] : []), header, "", `*Several files in ${where} have this name: ${names.join(", ")}.*`];
	return block.map(line => (line === "" ? ">" : `> ${line}`));
}

/** The callout for a picture: its header link, then the picture as a Markdown image (absolute path; see `link`). */
function pictureBlock(target: Target, opts: RenderOptions): string[] {
	const name = target.alias ?? basename(target.path);
	const header = link(name, target.path, EMBED_TITLE);
	const picture = `!${link(name, target.path)}`;
	const block = [...(opts.callouts ? ["[!NOTE]"] : []), header, "", picture];
	return block.map(line => (line === "" ? ">" : `> ${line}`));
}

/** The callout lines for one embed, unprefixed; undefined when it does not resolve or embeds a file already open above it. */
function embedBlock(raw: string, opts: RenderOptions, stack: readonly string[]): string[] | undefined {
	const target = parseTarget(raw, { file: stack.at(-1), cwd: opts.cwd });
	if (target?.several) return severalBlock(target, opts);
	if (target && PICTURE.test(target.path)) return pictureBlock(target, opts);
	if (!target || !MARKDOWN.test(target.path) || stack.includes(target.path)) return undefined;
	const all = readLines(target.path);
	if (!all) return undefined;
	// Footnotes: definitions leave the text (blanked, so `#L` ranges hold) and come back numbered after it.
	const read = readNotes(all);
	let notes = read.notes;
	let part = slice(read.lines, target.fragment);
	if (!part) return undefined;
	// A range holding only definitions shows them as written.
	if (notes.size && !part.lines.some(line => line.trim())) {
		part = slice(all, target.fragment)!;
		notes = new Map();
	}

	let body = part.lines;
	const cut = body.length - MAX_LINES;
	if (cut > 0) body = body.slice(0, MAX_LINES);
	while (body.length && body[body.length - 1]!.trim() === "") body = body.slice(0, -1);
	const numbered = numberNotes(body, notes);
	const inner = [...stack, target.path];
	const render = (text: readonly string[]) =>
		(inner.length >= MAX_DEPTH ? linkOnly(text.join("\n"), { file: target.path, cwd: opts.cwd }) : transform(text.join("\n"), opts, inner)).split("\n");
	const lines = render(numbered.body);
	if (cut > 0) lines.push("", `*… ${cut} more lines in ${link(basename(target.path), target.path)}*`);
	if (numbered.list.length) lines.push("", ...render(numbered.list));

	const front = frontMatter(all);
	const kind = slipKind(target.path, front);
	const tag = [front.get("emoji"), kind].filter(Boolean).join(" ");
	const label = `${tag ? `${tag} · ` : ""}${target.alias ?? `${basename(target.path)}${part.label}`}`;
	const header = link(label, target.path, kind ? `${EMBED_TITLE} · ${kind}` : EMBED_TITLE);
	const block = opts.callouts ? ["[!NOTE]", header] : [header];
	if (lines.some(line => line.trim() !== "")) block.push("", ...lines);
	const callout = block.map(line => (line === "" ? ">" : `> ${line}`));
	// A settled slip folds: the md-embed Tern plugin draws the `settled` summary as a tag on the card's
	// top right and shows only the card's file line until it is clicked. A plain terminal has no
	// `<details>`, so there it stays open.
	if (!opts.callouts || !front.get("settled")) return callout;
	return ["<details>", "<summary>settled</summary>", "", ...callout, "", "</details>"];
}

/** The top-level `key: value` fields of a file's front matter, values without quotes or a trailing `# comment`; empty values left out. */
function frontMatter(lines: readonly string[]): Map<string, string> {
	const fields = new Map<string, string>();
	if (lines[0] !== "---") return fields;
	for (let i = 1; i < lines.length && lines[i] !== "---"; i++) {
		const match = /^([\w-]+):(.*)$/.exec(lines[i]!);
		if (!match) continue;
		const value = match[2]!.replace(/(?:^|[ \t])#.*$/, "").trim().replace(/^(["'])(.*)\1$/, "$2");
		if (value) fields.set(match[1]!, value);
	}
	return fields;
}

/**
 * A slip's kind, as the slip box desk reads it (slipbox-desk server/box.ts, `agentKind` and where it is called): agent
 * documents by where they lie (`scraps/`, an effort's `map.md`, `issues/` and the rest), else `kind:`, else captures
 * and memos by their folder. An effort in a project's `.scratch/` reads like one in a box. Markdown files in a box's
 * `attachments/` and files in no box without `kind:` have none.
 */
function slipKind(path: string, front: ReadonlyMap<string, string>): string | undefined {
	const box = boxOf(path);
	const rel = box ? relative(box, path) : undefined;
	const effort = /^efforts\/[^/]+\/(.+)$/.exec(rel ?? "")?.[1] ?? /\/\.scratch\/[^/]+\/(.+)$/.exec(path)?.[1];
	if (effort) return effort === "map.md" ? "map" : `/${effort}`.includes("/issues/") ? "ticket" : "research";
	if (rel === undefined) return front.get("kind");
	const folder = rel.split("/")[0];
	if (folder === "attachments") return undefined;
	if (folder === "scraps") return "scrap";
	return front.get("kind") ?? (folder === "captures" ? "capture" : folder === "memos" || folder === "mocks" ? "note" : undefined);
}

/** Embeds MAX_DEPTH levels down, drawn as plain links. */
function linkOnly(text: string, from: From): string {
	return text.replace(EMBED, (whole, raw: string) => {
		const target = parseTarget(raw, from);
		return target && !target.several ? link(target.alias ?? basename(target.path), target.path) : whole;
	});
}

const CONTAINER = /^((?:[ \t]*>[ \t]?)*)([ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+)?/;

/** Rewrites one line that holds embeds into its pieces, keeping the line's quote and list container. */
function expandLine(
	plain: string,
	restore: (text: string) => string,
	opts: RenderOptions,
	stack: readonly string[],
): string | undefined {
	if (!plain.includes("![[")) return undefined;
	const [, lead = "", marker = ""] = CONTAINER.exec(plain)!;
	const rest = plain.slice(lead.length + marker.length);
	const indent = " ".repeat(marker.length);
	const blank = (lead + indent).trimEnd();

	const out: string[] = [];
	let first = true;
	let changed = false;
	const prefix = () => {
		const p = first ? lead + marker : lead + indent;
		first = false;
		return p;
	};
	let last = 0;
	for (const match of rest.matchAll(EMBED)) {
		const block = embedBlock(match[1]!, opts, stack);
		if (!block) continue;
		const before = rest.slice(last, match.index).trim();
		if (before) out.push(prefix() + restore(before), blank);
		block.forEach((blockLine, i) => out.push((i === 0 ? prefix() : lead + indent) + blockLine));
		out.push(blank);
		last = match.index! + match[0].length;
		changed = true;
	}
	if (!changed) return undefined;
	const after = rest.slice(last).trim();
	if (after) out.push(prefix() + restore(after));
	else out.pop();
	return out.join("\n");
}

/** A line with its inline code spans swapped for placeholders, and the function that puts them back. */
export function maskCode(line: string): { plain: string; restore: (text: string) => string } {
	const masked: string[] = [];
	const plain = line.replace(/(`+)(?:(?!\1)[\s\S])*?\1/g, span => {
		masked.push(span);
		return `\u0000${masked.length - 1}\u0000`;
	});
	return { plain, restore: piece => piece.replace(/\u0000(\d+)\u0000/g, (_, n: string) => masked[Number(n)]!) };
}

/** The text with every resolvable embed and wiki link outside code expanded. */
export function transform(text: string, opts: RenderOptions, stack: readonly string[] = []): string {
	if (!text.includes("[[")) return text;
	const lines = text.split("\n");
	const fenced = fencedLines(lines);
	return lines
		.map((line, i) => {
			if (fenced[i] || !line.includes("[[")) return line;
			const { plain: masked, restore } = maskCode(line);
			const plain = masked.replace(WIKILINK, (whole, raw: string) => {
				const target = parseTarget(raw, { file: stack.at(-1), cwd: opts.cwd });
				if (!target || target.several) return whole;
				return link(target.alias ?? `${basename(target.path)}${target.fragment ? `#${target.fragment}` : ""}`, target.path);
			});
			return expandLine(plain, restore, opts, stack) ?? restore(plain);
		})
		.join("\n");
}

export default function mdEmbed(pi: ExtensionAPI) {
	// The session's working folder: omp's process folder until a session event hands over `ctx.cwd`.
	let cwd = process.cwd();
	pi.on("session_start", (_event, ctx) => {
		cwd = ctx.cwd;
	});
	pi.on("session_switch", (_event, ctx) => {
		cwd = ctx.cwd;
	});

	pi.registerAssistantTextRenderer(({ text, streaming }) => {
		try {
			const source = streaming ? text.replace(OPEN_TAIL, "") : text;
			const out = transform(source, { callouts: nativeRendering(), cwd });
			return out === text ? undefined : out;
		} catch {
			return undefined;
		}
	});
}
