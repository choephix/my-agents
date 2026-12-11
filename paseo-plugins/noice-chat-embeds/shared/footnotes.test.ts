import { describe, expect, it } from "vitest";
import { formatNumberedFootnotes, hasFootnotes, markFootnoteLinks, pickUsedFootnotes, readFootnotes } from "./footnotes";

const lines = (...parts: string[]) => parts.join("\n");
const notes = (entries: Record<string, string>) => new Map(Object.entries(entries));

describe("readFootnotes", () => {
  it("takes definitions out, with indented continuations and a lazy first paragraph", () => {
    const { body, notes: found } = readFootnotes(lines(
      "Claim one[^a] and two[^b].",
      "",
      "[^a]: First note",
      "carried on lazily.",
      "",
      "    Second paragraph.",
      "[^b]: word",
    ));
    expect(body).toBe("Claim one[^a] and two[^b].");
    expect(found.get("a")).toBe(lines("First note", "carried on lazily.", "", "Second paragraph."));
    expect(found.get("b")).toBe("word");
  });

  it("keeps definitions inside fenced code and lets the first definition of an id win", () => {
    const { body, notes: found } = readFootnotes(lines("```md", "[^x]: in code", "```", "[^y]: first", "[^y]: second", "", "after"));
    expect(found.has("x")).toBe(false);
    expect(found.get("y")).toBe("first");
    expect(body).toContain("[^x]: in code");
    expect(body).not.toContain("second");
    expect(body).toContain("after");
  });

  it("ends a definition at a block of its own", () => {
    const { body, notes: found } = readFootnotes(lines("[^a]: note", "- list item"));
    expect(found.get("a")).toBe("note");
    expect(body).toContain("- list item");
  });

  it("adds carried definitions the text doesn't define itself", () => {
    const { notes: found } = readFootnotes("[^a]: own", { a: "carried", b: "other" });
    expect(found.get("a")).toBe("own");
    expect(found.get("b")).toBe("other");
  });
});

describe("pickUsedFootnotes and hasFootnotes", () => {
  it("walks notes that open other notes, once each", () => {
    const all = notes({ a: "see[^b]", b: "back to[^a]", c: "unused" });
    expect(pickUsedFootnotes("x[^a]", all)).toEqual({ a: "see[^b]", b: "back to[^a]" });
    expect(pickUsedFootnotes("no refs", all)).toBeUndefined();
  });

  it("needs a definition line", () => {
    expect(hasFootnotes("a[^x] only")).toBe(false);
    expect(hasFootnotes("a[^x]\n\n[^x]: def")).toBe(true);
  });
});

describe("markFootnoteLinks", () => {
  const defined = notes({ a: "A", b: "B" });

  it("underlines a bare reference back to the clause start", () => {
    expect(markFootnoteLinks("First part, the claim here[^a] continues.", defined))
      .toBe("First part, [the claim here](<#noice-fn:a>) continues.");
    expect(markFootnoteLinks("- List item phrase[^a]", defined)).toBe("- [List item phrase](<#noice-fn:a>)");
    expect(markFootnoteLinks("Before — after dash[^a]", defined)).toBe("Before — [after dash](<#noice-fn:a>)");
  });

  it("pins an explicit phrase and marks a missing one", () => {
    expect(markFootnoteLinks("A long [exact bit][^a] here", defined)).toBe("A long [exact bit](<#noice-fn:a>) here");
    expect(markFootnoteLinks("[gone][^zz]", defined)).toBe("[gone](<#noice-fn-missing:zz>)");
  });

  it("stops at links and uses a raised number when no phrase is left", () => {
    expect(markFootnoteLinks("See [doc](https://x.dev)[^b]", defined)).toBe("See [doc](https://x.dev)[2](<#noice-fn-mark:b>)");
    expect(markFootnoteLinks("one[^a][^b]", defined)).toBe("[one](<#noice-fn:a>)[2](<#noice-fn-mark:b>)");
  });

  it("keeps emphasis whole", () => {
    expect(markFootnoteLinks("Text, **bold words** end[^a]", defined)).toBe("Text, [**bold words** end](<#noice-fn:a>)");
    expect(markFootnoteLinks("**Bold, inside**[^a]", defined)).toBe("**Bold, [inside](<#noice-fn:a>)**");
  });

  it("leaves code, escapes, choice targets and undefined bare references alone", () => {
    const text = lines("`code[^a]` and \\[^a] and [pick](<@x[^a] -\\> y>) and plain[^nope]", "```", "fenced[^a]", "```");
    expect(markFootnoteLinks(text, defined)).toBe(text);
  });

  it("keeps a raised number after `!` from becoming a picture", () => {
    expect(markFootnoteLinks("Wow![^a]", defined)).toBe("[Wow!](<#noice-fn:a>)");
    expect(markFootnoteLinks("*a **b!![^a]", defined)).toBe("*a **b!\\![1](<#noice-fn-mark:a>)");
  });
});

describe("formatNumberedFootnotes", () => {
  it("numbers references by first use and lists notes, nested ones included", () => {
    const all = notes({ a: "first, see [more][^b]", b: "second\n\nmore text" });
    expect(formatNumberedFootnotes("Claim[^a], again[^a].", all)).toBe(lines(
      "Claim\\[1\\], again\\[1\\].",
      "",
      "---",
      "",
      "1. first, see more\\[2\\]",
      "2. second",
      "",
      "   more text",
    ));
  });

  it("leaves text without known references as written", () => {
    expect(formatNumberedFootnotes("x[^none]", notes({ a: "A" }))).toBe("x[^none]");
  });
});
