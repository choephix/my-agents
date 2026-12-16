import { readFile, realpath, writeFile } from "node:fs/promises";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { settleMemo } from "../shared/preferences";
import { isBoxMemo } from "./read-file";

type Output = RpcOutput<typeof settleMemo>;
type Mode = RpcInput<typeof settleMemo>["mode"];

/** Who settled, as the memo's `settled_by:` records it (the slip-box desk writes `stefan via desk`). */
const SETTLED_BY = "stefan via paseo";

const FRONT_MATTER = /^---(\r?\n)(?:([\s\S]*?)(\r?\n))?---[ \t]*(?:\r?\n|$)/;
const FIELD = /^([A-Za-z_][A-Za-z0-9_-]*):[ \t]*(.*)$/;

function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * Sets or removes `settled`, `settled_by` and `settled_as` in a slip's front matter, keeping line endings, the other
 * fields' order, comments and the body as written. A copy of `setSlipSettled` in the `slipbox` plugin's
 * `shared/frontmatter.ts`: plugins can't import each other.
 */
export function setSettled(content: string, mode: Mode, date = localDate(), by = SETTLED_BY): string {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const added = mode === "reopen" ? [] : [`settled: ${date}`, `settled_by: ${by}`, ...(mode === "save" ? ["settled_as: saved"] : [])];
  const match = FRONT_MATTER.exec(content);
  if (!match) {
    if (mode === "reopen") return content;
    const body = content.replace(/^(?:\r?\n)+/, "");
    return ["---", ...added, "---", ""].join(eol) + (body ? eol + body : eol);
  }
  const kept = (match[2] ? match[2].split(/\r?\n/) : []).filter((line) => {
    const key = FIELD.exec(line)?.[1].toLowerCase();
    return key !== "settled" && key !== "settled_by" && key !== "settled_as";
  });
  const fields = [...kept, ...added];
  const block = fields.length ? `---${eol}${fields.join(eol)}${eol}---` : `---${eol}---`;
  const trailing = match[0].endsWith("\r\n") ? "\r\n" : match[0].endsWith("\n") ? "\n" : "";
  return block + trailing + content.slice(match[0].length);
}

/** Settles, saves and settles, or reopens a memo in a slip box's `memos/` folder; nothing else is written. */
export async function settleMemoFile({ path: requested, mode }: RpcInput<typeof settleMemo>, boxes: readonly string[]): Promise<Output> {
  let real: string;
  try {
    real = await realpath(requested);
  } catch {
    return { status: "error", message: "This memo no longer exists." };
  }
  if (!isBoxMemo(real, boxes)) return { status: "error", message: "Only memos in a slip box's memos folder can be settled here." };
  try {
    // Read and written back at once, so an edit made since the card was drawn is kept.
    const text = await readFile(real, "utf8");
    const next = setSettled(text, mode);
    if (next !== text) await writeFile(real, next);
  } catch {
    return { status: "error", message: "The memo could not be changed." };
  }
  return { status: "ok" };
}
