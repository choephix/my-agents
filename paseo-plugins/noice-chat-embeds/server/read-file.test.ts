import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileWindow } from "./read-file";

let root = "";
const context = () => ({
  paseo: { agents: { ref: () => ({ refresh: async () => ({ agent: { cwd: root } }) }) } },
}) as unknown as PluginHandlerContext;
const read = (file: string, range: { lineStart?: number; lineEnd?: number; heading?: string } = {}) =>
  readFileWindow({ agentId: "agent", path: path.join(root, file), ...range }, context(), []);

const MEMO = ["---", "kind: read", "---", "", "# Memo", "", "## Part", "", "A claim[^a].", "", "## Other", "", "[^a]: The note, see[^b].", "[^b]: Nested.", "[^c]: Unused."].join("\n");

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "embeds-footnotes-"));
  await mkdir(path.join(root, "captures"));
  await writeFile(path.join(root, "memo.md"), MEMO);
  await writeFile(path.join(root, "captures", "talk.md"), "Said[^a].\n\n[^a]: literal");
  await writeFile(path.join(root, "manual.md"), MEMO.replace("kind: read", "kind: manual"));
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe("readFileWindow footnotes", () => {
  it("carries the notes a heading section opens, nested ones included", async () => {
    const result = await read("memo.md", { heading: "Part" });
    expect(result).toMatchObject({ status: "ok", text: "A claim[^a].", footnotes: { a: "The note, see[^b].", b: "Nested." } });
  });

  it("carries the notes a line range opens, and none for a whole file that holds them", async () => {
    expect(await read("memo.md", { lineStart: 9, lineEnd: 9 })).toMatchObject({ footnotes: { a: "The note, see[^b].", b: "Nested." } });
    expect(await read("memo.md")).not.toHaveProperty("footnotes");
  });

  it("marks captures and manual notes to keep `[^id]` as written", async () => {
    expect(await read("captures/talk.md")).toMatchObject({ skipFootnotes: true });
    expect(await read("manual.md", { heading: "Part" })).toMatchObject({ skipFootnotes: true });
    expect(await read("manual.md", { heading: "Part" })).not.toHaveProperty("footnotes");
  });
});
