// Footnotes as phrases that open, as the slip-box desk reads them (its server/footnotes.ts): `phrase[^id]`
// (underlined back to the previous clause break) or `[phrase][^id]` (that exact span) in prose, `[^id]: detail` on a
// line of its own, more of the detail on lines indented four spaces. Paseo's Markdown (md4c, footnotes off) prints a
// multi-word `[^id]: …` line as written and swallows a one-word `[^id]: word` as a link definition, so definitions
// leave the text before it renders (`readFootnotes`), and on web references become links to `#noice-fn:<id>`
// (`markFootnoteLinks`) that client/footnotes.tsx opens as popouts. Phones get numbered notes at the end instead
// (`formatNumberedFootnotes`). Pure TypeScript: the server and the client share it. The slipbox plugin carries the
// same file for its Slip panel; keep the two alike.

export const FN_PREFIX = "#noice-fn:";
export const FN_MARK_PREFIX = "#noice-fn-mark:";
export const FN_MISSING_PREFIX = "#noice-fn-missing:";

const DEFINITION = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*?)\r?$/;
const DEFINES = /^ {0,3}\[\^[^\]\s]+\]:/m;
const INDENT = /^(?: {4}|\t)/;
// A CommonMark fence line: a run of backticks or tildes, then the rest of the line.
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
// Any indent: agents nest fences inside list items deeper than three spaces.
const PROSE_FENCE = /^\s*(`{3,}|~{3,})/;
// A line that starts a block of its own, so it never carries on the paragraph of the definition above it.
const BLOCK = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|[-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|(?:[-*_][ \t]*){3,}\r?$|={2,}[ \t]*\r?$|<\/?(?:details|summary)\b|\|)/i;
const REFERENCE = /\[\^([^\]\s]+)\]/g;
// Where a line's text starts: after quote marks, a list marker, a task box and heading marks.
const LINE_PREFIX = /^[ \t]*(?:>[ \t]?)*[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?(?:\[[ xX]\][ \t]+)?(?:#{1,6}[ \t]+)?/;
// Spans a phrase never wraps across: wiki links, Markdown links and pictures, bare URLs.
const WIKI = /!?\[\[[^\]\n]+?\]\]/g;
// An angle-bracket destination may hold escaped `\>` (a choice's answer, see client/parse.ts `escapeChoiceTargets`).
const LINK = /!?\[(?:[^[\]\n]|\[[^[\]\n]*\])*\]\((?:<(?:\\.|[^>\\\n])*>|[^)\s]*)(?:[ \t]+"[^"\n]*")?\)/g;
const BARE_URL = /https?:\/\/[^\s<>[\]]+/g;
// Where a clause starts when backscanning a bare `phrase[^id]`: after punctuation and a space, a spaced dash, an
// opening parenthesis, or a table cell's bar.
const BOUNDARY = /[.?!,;:][ \t]+|[ \t][—–-][ \t]+|\(|\|/g;
// For phones: a link or choice destination (kept), `[phrase][^id]`, or a bare `[^id]`.
const NUMBERED_REFERENCE = /\]\((?:<[^>\n]*>|[^)\s]*)\)|\[(?!\^)([^[\]\n]+)\]\[\^([^\]\s]+)\]|\[\^([^\]\s]+)\]/g;

type Span = [number, number];

/** Whether the character at `at` is escaped: an odd number of backslashes before it. */
function escaped(text: string, at: number): boolean {
  let slashes = 0;
  while (text[at - 1 - slashes] === "\\") slashes++;
  return slashes % 2 === 1;
}

/** Inline-code spans `[start, end)` of one line, backticks included; an unmatched backtick runs to the line's end. */
function codeSpans(line: string): Span[] {
  const spans: Span[] = [];
  let cursor = 0;
  while (cursor < line.length) {
    const start = line.indexOf("`", cursor);
    if (start < 0) break;
    let run = 1;
    while (line[start + run] === "`") run++;
    const end = line.indexOf("`".repeat(run), start + run);
    if (end < 0) {
      spans.push([start, line.length]);
      break;
    }
    spans.push([start, end + run]);
    cursor = end + run;
  }
  return spans;
}

/** `edit` on each line outside fenced code; fence lines and their contents pass through. */
function mapProse(text: string, edit: (line: string) => string): string {
  let fence = "";
  return text.split("\n").map((line) => {
    const run = PROSE_FENCE.exec(line)?.[1];
    if (fence) {
      if (run && run[0] === fence[0] && run.length >= fence.length) fence = "";
      return line;
    }
    if (run) {
      fence = run;
      return line;
    }
    return edit(line);
  }).join("\n");
}

/**
 * `markdown`'s definitions and its text without them. A definition is a line starting `[^id]:` (up to three spaces
 * in) outside fenced code; it runs on over lines indented four spaces or a tab (blank lines between them too, so a
 * detail holds paragraphs, lists and fences) and over the lines of its first paragraph written without the indent.
 * The first definition of an id counts; later ones go too. Each line of one becomes a blank line. `extra` adds the
 * definitions of the rest of the file to a slice, where the slice defines no such id itself.
 */
export function readFootnotes(markdown: string, extra?: Readonly<Record<string, string>>): { body: string; notes: Map<string, string> } {
  const notes = new Map<string, string>();
  let body = markdown;
  if (markdown.includes("[^")) {
    const lines = markdown.split("\n");
    let fence = "";
    let id = "";
    let note: string[] | null = null;
    let blanks = 0;
    let first = false;
    let found = false;
    const close = () => {
      if (note && !notes.has(id)) notes.set(id, note.join("\n"));
      note = null;
    };
    for (let at = 0; at < lines.length; at++) {
      const line = lines[at]!;
      if (note) {
        if (!line.trim()) {
          blanks++;
          first = false;
          continue;
        }
        const indented = INDENT.test(line);
        if (indented || (first && !DEFINITION.test(line) && !FENCE.test(line) && !BLOCK.test(line))) {
          for (; blanks; blanks--) (note as string[]).push("");
          (note as string[]).push(line.replace(INDENT, "").replace(/\r$/, ""));
          first &&= !indented;
          lines[at] = "";
          continue;
        }
        close();
      }
      const fenced = FENCE.exec(line);
      if (fenced) {
        const run = fenced[1]!;
        if (!fence && !(run[0] === "`" && fenced[2]!.includes("`"))) {
          fence = run;
          continue;
        }
        if (fence && run[0] === fence[0] && run.length >= fence.length && !fenced[2]!.trim()) {
          fence = "";
          continue;
        }
      }
      if (fence) continue;
      const definition = DEFINITION.exec(line);
      if (!definition) continue;
      id = definition[1]!;
      note = [definition[2]!];
      blanks = 0;
      first = true;
      found = true;
      lines[at] = "";
    }
    close();
    // Definitions usually close the text; the blank lines they leave there go too.
    if (found) body = lines.join("\n").replace(/\n[ \t\r\n]*$/, "");
  }
  if (extra) {
    for (const [key, value] of Object.entries(extra)) if (!notes.has(key)) notes.set(key, value);
  }
  return { body, notes };
}

/** The notes `text` opens, and the ones those open, by id; undefined when none. */
export function pickUsedFootnotes(text: string, notes: ReadonlyMap<string, string>): Record<string, string> | undefined {
  if (!notes.size || !text.includes("[^")) return undefined;
  const used = new Map<string, string>();
  const walk = (from: string) => {
    for (const match of from.matchAll(REFERENCE)) {
      const id = match[1]!;
      const note = notes.get(id);
      if (note === undefined || used.has(id)) continue;
      used.set(id, note);
      walk(note);
    }
  };
  walk(text);
  return used.size ? Object.fromEntries(used) : undefined;
}

/** Whether `text` defines a footnote: the cheap check before reading it. */
export function hasFootnotes(text: string): boolean {
  return text.includes("[^") && DEFINES.test(text);
}

const target = (prefix: string, id: string) => `(<${prefix}${encodeURIComponent(id)}>)`;

/** Whether emphasis and brackets in `phrase` (its code spans aside) pair up, so a link around it keeps them whole. */
function balanced(phrase: string): boolean {
  let plain = phrase;
  for (const [start, end] of codeSpans(phrase).reverse()) plain = plain.slice(0, start) + plain.slice(end);
  let depth = 0;
  for (let at = 0; at < plain.length; at++) {
    if (escaped(plain, at)) continue;
    if (plain[at] === "[") depth++;
    else if (plain[at] === "]" && --depth < 0) return false;
  }
  if (depth) return false;
  const runs = (pattern: RegExp) => [...plain.matchAll(pattern)].filter((match) => !escaped(plain, match.index)).length;
  // Underscores inside a word (`snake_case`) are no emphasis.
  return runs(/\*\*/g) % 2 === 0
    && runs(/(?<!\*)\*(?!\*)/g) % 2 === 0
    && runs(/~~/g) % 2 === 0
    && runs(/(?<![\p{L}\p{N}_])_+|_+(?![\p{L}\p{N}_])/gu) % 2 === 0;
}

/**
 * `text` (its definitions gone) with each reference outside fenced code, inline code, wiki links and links as a link
 * that client/footnotes.tsx opens:
 * - `[phrase][^id]` as `[phrase](<#noice-fn:id>)`, or `#noice-fn-missing:id` when `notes` lacks `id`;
 * - bare `phrase[^id]` as a link around the phrase, back on the same line to the clause's start: punctuation and a
 *   space, a spaced dash, `(`, a table cell, a link, wiki link or bare URL, the previous reference, or the line's text
 *   start. Emphasis marks a phrase would cut in two are left outside it; when that fails, or no phrase is left, the
 *   reference becomes a small raised number, `[1](<#noice-fn-mark:id>)`, counted in `notes` order.
 * A bare reference to an id `notes` lacks, and an escaped one (`\[^id]`), stay as written. Run after wiki links,
 * issue links and choices are links, so those end a phrase.
 */
export function markFootnoteLinks(text: string, notes: ReadonlyMap<string, string>): string {
  if (!text.includes("[^")) return text;
  const order = [...notes.keys()];
  return mapProse(text, (line) => {
    if (!line.includes("[^")) return line;
    const code = codeSpans(line);
    const links: Span[] = [];
    let masked = line;
    const mask = (start: number, end: number) => {
      masked = masked.slice(0, start) + "x".repeat(end - start) + masked.slice(end);
    };
    for (const [start, end] of code) mask(start, end);
    for (const pattern of [WIKI, LINK, BARE_URL]) {
      for (const match of masked.matchAll(pattern)) {
        links.push([match.index, match.index + match[0].length]);
        mask(match.index, match.index + match[0].length);
      }
    }
    // Where a phrase may start, ascending: the line's text, after each boundary, and the end of each link.
    const stops = [LINE_PREFIX.exec(line)?.[0].length ?? 0, ...links.map(([, end]) => end)];
    for (const match of masked.matchAll(BOUNDARY)) stops.push(match.index + match[0].length);

    let out = "";
    let cursor = 0;
    let last = -1;
    for (const match of masked.matchAll(REFERENCE)) {
      const at = match.index;
      const end = at + match[0].length;
      const id = match[1]!;
      const after = at === last;
      last = end;
      stops.push(end);
      if (escaped(line, at)) continue;
      const mark = () => {
        out += line.slice(cursor, at);
        // `wow![1](…)` would be a picture.
        if (out.endsWith("!") && !escaped(out, out.length - 1)) out = `${out.slice(0, -1)}\\!`;
        out += `[${order.indexOf(id) + 1}]${target(FN_MARK_PREFIX, id)}`;
        cursor = end;
      };
      // `[phrase][^id]`: the brackets right before pair up on this line, and aren't a reference or a picture.
      if (!after && masked[at - 1] === "]" && !escaped(line, at - 1)) {
        let depth = 0;
        let open = -1;
        for (let back = at - 1; back >= cursor; back--) {
          if (escaped(line, back)) continue;
          if (masked[back] === "]") depth++;
          else if (masked[back] === "[" && --depth === 0) {
            open = back;
            break;
          }
        }
        if (open >= 0 && line[open + 1] !== "^" && line[open - 1] !== "!") {
          if (!line.slice(open + 1, at - 1).trim()) {
            if (notes.has(id)) mark();
            continue;
          }
          out += line.slice(cursor, at) + target(notes.has(id) ? FN_PREFIX : FN_MISSING_PREFIX, id);
          cursor = end;
          continue;
        }
      }
      if (!notes.has(id)) continue;
      let start = Math.max(cursor, ...stops.filter((stop) => stop <= at));
      let stop = at;
      while (start < stop && /\s/.test(line[start]!)) start++;
      // Emphasis opened before the phrase or closed after it stays outside the link.
      if (!balanced(line.slice(start, stop))) {
        const lead = /^[*_~]+/.exec(line.slice(start, stop))?.[0].length ?? 0;
        if (lead && balanced(line.slice(start + lead, stop))) start += lead;
        else {
          const tail = /[*_~]+$/.exec(line.slice(start, stop))?.[0].length ?? 0;
          if (tail && balanced(line.slice(start, stop - tail))) stop -= tail;
          else if (lead && tail && balanced(line.slice(start + lead, stop - tail))) {
            start += lead;
            stop -= tail;
          } else start = stop;
        }
      }
      if (!line.slice(start, stop).trim()) {
        mark();
        continue;
      }
      out += `${line.slice(cursor, start)}[${line.slice(start, stop)}]${target(FN_PREFIX, id)}${line.slice(stop, at)}`;
      cursor = end;
    }
    return cursor ? out + line.slice(cursor) : line;
  });
}

/**
 * For phones, where a plugin can't take a link's tap: each reference outside code numbered by first use
 * (`phrase[^id]` and `[phrase][^id]` both as `phrase[1]`), then a rule and the notes used as a numbered list, notes
 * inside notes included. A reference to an id `notes` lacks stays as written.
 */
export function formatNumberedFootnotes(text: string, notes: ReadonlyMap<string, string>): string {
  if (!notes.size || !text.includes("[^")) return text;
  const order: string[] = [];
  const number = (from: string) => mapProse(from, (line) => {
    if (!line.includes("[^")) return line;
    const code = codeSpans(line);
    return line.replace(NUMBERED_REFERENCE, (whole, phrase: string | undefined, a: string | undefined, b: string | undefined, at: number) => {
      const id = a ?? b;
      if (!id || !notes.has(id) || code.some(([start, end]) => at >= start && at < end) || escaped(line, at)) return whole;
      const n = order.includes(id) ? order.indexOf(id) + 1 : order.push(id);
      return `${phrase ?? ""}\\[${n}\\]`;
    });
  });
  const body = number(text);
  if (!order.length) return body;
  const list: string[] = [];
  // `order` grows while the notes are numbered, so notes inside notes join the list.
  for (let index = 0; index < order.length; index++) {
    const marker = `${index + 1}. `;
    const indent = " ".repeat(marker.length);
    number(notes.get(order[index]!)!).split("\n").forEach((line, row) => {
      list.push(row === 0 ? marker + line : line.trim() ? indent + line : "");
    });
  }
  return `${body}\n\n---\n\n${list.join("\n")}`;
}
