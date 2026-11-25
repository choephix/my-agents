import katex from "katex";
import { useLayoutEffect, type RefObject } from "react";
import { Platform } from "react-native";
import { inlineCodeSpans, markdownLinkSpans, proseLineMask } from "./parse";

// Paseo renders Markdown with math off, and its Markdown eats the backslash before punctuation
// (`\;`, `\$`, `\{`), so TeX can't be recovered from the drawn page. `markMath` therefore moves
// each formula into an inline code span, which Markdown keeps verbatim, led by an invisible
// marker; `useMath` then draws those spans as MathML once they are on the page.
const INLINE = "\u2063";
const DISPLAY = "\u2064";

/** Any character that can start a formula; a cheap pre-check before `markMath`. */
export const MATH_HINT = /\$|\\\(|\\\[/;

function codeSpan(tex: string, marker: string): string | null {
  const body = tex.trim();
  // A backtick would end the code span early.
  return body && !body.includes("`") ? `\`${marker}${body}\`` : null;
}

/** The end of the `$…$` formula opening at `open`, or -1. Pandoc's rule keeps prices (`$5 and $6`) text. */
function dollarClose(line: string, open: number): number {
  if (!line[open + 1] || /\s|\$/.test(line[open + 1])) return -1;
  for (let at = line.indexOf("$", open + 1); at > 0; at = line.indexOf("$", at + 1)) {
    if (line[at - 1] === "\\" || /\s/.test(line[at - 1])) continue;
    // Not followed by a digit (`$5-$10`) or a word (`$HOME/$PATH`).
    return /[\w$]/.test(line[at + 1] ?? "") ? -1 : at;
  }
  return -1;
}

/** One prose line with its `$…$`, `$$…$$` and `\(…\)` formulas outside code and links as marked code spans. */
function markInline(line: string): string {
  const skip = [...inlineCodeSpans(line), ...markdownLinkSpans(line)];
  const inSkip = (at: number) => skip.some(([start, end]) => at >= start && at < end);
  const crossesSkip = (from: number, to: number) => skip.some(([start]) => start > from && start < to);
  let out = "";
  let cursor = 0;
  for (let at = 0; at < line.length; at++) {
    if (inSkip(at)) continue;
    let end = -1;
    let tex = "";
    let after = 0;
    if (line.startsWith("\\(", at)) {
      end = line.indexOf("\\)", at + 2);
      tex = line.slice(at + 2, end);
      after = 2;
    } else if (line[at] === "\\") {
      at++; // an escaped character, such as `\$`
      continue;
    } else if (line.startsWith("$$", at)) {
      end = line.indexOf("$$", at + 2);
      tex = `\\displaystyle ${line.slice(at + 2, end)}`;
      after = 2;
    } else if (line[at] === "$") {
      end = dollarClose(line, at);
      tex = line.slice(at + 1, end);
      after = 1;
    } else continue;
    const span = end > at && !crossesSkip(at, end) ? codeSpan(tex, INLINE) : null;
    if (!span) {
      if (line.startsWith("$$", at)) at++;
      continue;
    }
    out += line.slice(cursor, at) + span;
    at = end + after - 1;
    cursor = end + after;
  }
  return cursor ? out + line.slice(cursor) : line;
}

const DISPLAY_OPEN = /^(\s*)(\$\$|\\\[)(.*)$/;

/**
 * Rewrites the formulas in assistant text outside fenced code and inline code as marked code
 * spans. A `$$…$$` or `\[…\]` block that starts a line and ends a later (or the same) line,
 * within one paragraph, becomes a display formula on a line of its own; `$…$`, `\(…\)` and
 * `$$…$$` inside a sentence become inline formulas.
 */
export function markMath(text: string): string {
  const lines = text.split("\n");
  const prose = proseLineMask(lines);
  const out: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!prose[index]) {
      out.push(line);
      continue;
    }
    const open = DISPLAY_OPEN.exec(line);
    if (open) {
      const close = open[2] === "$$" ? "$$" : "\\]";
      const parts = [open[3]];
      let last = index;
      // Collect lines until one ends with the closing delimiter; a blank or code line ends the search.
      while (!parts[parts.length - 1].trimEnd().endsWith(close) && last + 1 < lines.length && prose[last + 1] && lines[last + 1].trim()) {
        parts.push(lines[++last]);
      }
      const body = parts.join(" ").trimEnd();
      const tex = body.endsWith(close) ? body.slice(0, -close.length) : null;
      const span = tex !== null && !tex.includes(close) ? codeSpan(tex, DISPLAY) : null;
      if (span) {
        out.push(open[1] + span);
        index = last;
        continue;
      }
    }
    out.push(markInline(line));
  }
  return out.join("\n");
}

/** The DOM this module touches; the plugin's tsconfig has no DOM lib. */
interface CodeElement {
  readonly textContent: string | null;
  innerHTML: string;
  setAttribute(name: string, value: string): void;
}
interface RootElement {
  querySelectorAll(selector: string): ArrayLike<CodeElement>;
}
declare const MutationObserver: new (callback: () => void) => {
  observe(target: unknown, options: { childList: boolean; subtree: boolean; characterData: boolean }): void;
  disconnect(): void;
};

/** Draws every marked code span under `root` as MathML. Drawn spans lose the marker, so a second pass skips them. */
function drawMath(root: RootElement): void {
  for (const node of Array.from(root.querySelectorAll("code"))) {
    const text = node.textContent ?? "";
    const display = text.startsWith(DISPLAY);
    if (!display && !text.startsWith(INLINE)) continue;
    node.setAttribute("data-noice-math", display ? "display" : "inline");
    node.innerHTML = katex.renderToString(text.slice(1), { displayMode: display, output: "mathml", throwOnError: false });
  }
}

/** Whether `markMath` marked anything in `text`. */
export function hasMath(text: string): boolean {
  return text.includes(`\`${INLINE}`) || text.includes(`\`${DISPLAY}`);
}

/**
 * Web: draws the formulas `markMath` marked in the Markdown under `ref`. Paseo's Markdown may
 * draw after this effect (its parser loads asynchronously) and redraws a code span's text when
 * the message changes, so an observer on this one message redraws; it fires only when the
 * message's own nodes change, never while the page is idle.
 */
export function useMath(ref: RefObject<unknown>, text: string): void {
  useLayoutEffect(() => {
    const root = ref.current as RootElement | null;
    if (Platform.OS !== "web" || !root || !hasMath(text)) return;
    drawMath(root);
    const observer = new MutationObserver(() => drawMath(root));
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [ref, text]);
}

/** Styles for drawn formulas: the code span's chip goes, and a display formula takes its own centred line. */
export const MATH_CSS = `
code[data-noice-math] { background: none !important; border: 0 !important; padding: 0 !important; margin: 0 !important; color: inherit !important; font: inherit !important; white-space: normal !important; }
code[data-noice-math] math { font-family: math, "Cambria Math", "STIX Two Math", "Latin Modern Math", serif; font-size: 1.12em; }
code[data-noice-math="display"] { display: block !important; overflow-x: auto; overflow-y: hidden; padding: 0.2em 0 !important; }
`;
