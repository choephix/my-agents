// Choices in slips: links written `[label](<@answer>)`, as the noice-chat-choices plugin reads them
// in a chat. `choicePrompt`, `hasWholeLine` and `toggleChoiceText` are copied from that plugin's
// `client/choices.ts`; keep them in step. No DOM here: `client/choices.ts` paints the page.
import { inlineCodeSpans, updateFenceState } from "./frontmatter";

/** How a choice is drawn: picked while its answer is a line of the message box, otherwise by its question. */
export type ChoiceState = "open" | "picked" | "settled" | "accepted";

/** The answer a choice carries: its href after `@`; a bare `@` uses the label. */
export function choicePrompt(href: string, label: string): string {
  const raw = href.slice(1).trim();
  if (!raw) return label.trim();
  if (/\s/.test(raw) || !raw.includes("%")) return raw;
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw;
  }
}

export const hasWholeLine = (text: string, prompt: string) =>
  Boolean(prompt.trim()) && text.split(/\r?\n/).some((line) => line.trim() === prompt.trim());

/** Appends `prompt` as its own line, or removes that line when it is already there unedited. */
export function toggleChoiceText(text: string, prompt: string): string {
  if (!prompt.trim()) return text;
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((line) => line.trim() === prompt.trim());
  if (index !== -1) {
    lines.splice(index, 1);
    return lines.join("\n").replace(/\n+$/, "");
  }
  return text.trim() ? `${text.replace(/\s+$/, "")}\n${prompt}` : prompt;
}

export interface ChoiceQuestion {
  /** Its choices' answers, in order. */
  readonly prompts: readonly string[];
  /** The answer of its first choice whose label ends with ★. */
  readonly recommended: string | null;
  /** Under a `## Decided` heading, or followed by a line that starts with "Decided". */
  readonly settled: boolean;
}

export interface MemoChoices {
  readonly questions: readonly ChoiceQuestion[];
  /** The items of the memo's `## Answers` record (the desk writes it), whitespace collapsed. */
  readonly answers: ReadonlySet<string>;
}

const CHOICE_LINK_RE = /\[((?:\\.|[^\]\\\r\n])*)\]\(<(@[^>\r\n]*)>\)/g;
const HEADING_LINE_RE = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t#]*$/;
const DECIDED_LINE_RE = /^\s*(?:[-*+][ \t]+)?(?:\*\*|__)?Decided\b/i;
const ANSWER_ITEM_RE = /^\s*[-*+][ \t]+(.*\S)\s*$/;
const normal = (line: string) => line.replace(/\s+/g, " ").trim();

/**
 * The questions a slip asks with choices. Consecutive lines holding choices are one question, as
 * ask memos and grill rounds write them; fenced code and inline code are skipped. A question is
 * settled under a level-1 or level-2 `Decided` heading, or when the first non-blank line after its
 * choices starts with "Decided" (the `Decided: …` line agents write under an answered question).
 */
export function readChoices(markdown: string): MemoChoices {
  const questions: Array<{ prompts: string[]; recommended: string | null; settled: boolean }> = [];
  const answers = new Set<string>();
  let section: "decided" | "answers" | null = null;
  let fence: { char: string; length: number } | null = null;
  // `group`: the question whose choices were on the line before. `last`: the newest question, until
  // a line that isn't blank, a choice or its Decided line.
  let group: (typeof questions)[number] | null = null;
  let last: (typeof questions)[number] | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    const nextFence = updateFenceState(line, fence);
    if (nextFence !== fence || fence) {
      fence = nextFence;
      group = last = null;
      continue;
    }
    const heading = HEADING_LINE_RE.exec(line);
    if (heading) {
      if ((heading[1]?.length ?? 0) <= 2) {
        const title = heading[2] ?? "";
        section = /^decided\b/i.test(title) ? "decided" : /^answers\b/i.test(title) ? "answers" : null;
      }
      group = last = null;
      continue;
    }
    const code = inlineCodeSpans(line);
    const links = [...line.matchAll(CHOICE_LINK_RE)].filter(
      (match) => !code.some(([start, end]) => (match.index ?? 0) >= start && (match.index ?? 0) < end),
    );
    if (links.length) {
      if (!group) {
        group = { prompts: [], recommended: null, settled: section === "decided" };
        questions.push(group);
        last = group;
      }
      for (const match of links) {
        const label = (match[1] ?? "").replace(/\\(.)/g, "$1");
        const prompt = choicePrompt(match[2] ?? "@", label);
        if (!prompt) continue;
        if (!group.prompts.includes(prompt)) group.prompts.push(prompt);
        if (!group.recommended && label.trim().endsWith("★")) group.recommended = prompt;
      }
      continue;
    }
    group = null;
    if (!line.trim()) continue;
    if (last && DECIDED_LINE_RE.test(line)) last.settled = true;
    last = null;
    const item = section === "answers" ? ANSWER_ITEM_RE.exec(line) : null;
    if (item?.[1]) answers.add(normal(item[1]));
  }
  return { questions, answers };
}

/**
 * Each answer's state when it is not picked, across `memos` (a slip and the slips it embeds): open
 * while any of them leaves its question open; otherwise settled, or accepted when that memo's
 * `## Answers` record lists it.
 */
export function restingStates(memos: readonly MemoChoices[]): Map<string, ChoiceState> {
  const states = new Map<string, ChoiceState>();
  for (const memo of memos) {
    for (const question of memo.questions) {
      for (const prompt of question.prompts) {
        if (!question.settled) states.set(prompt, "open");
        else if (states.get(prompt) !== "open" && states.get(prompt) !== "accepted") {
          states.set(prompt, memo.answers.has(normal(prompt)) ? "accepted" : "settled");
        }
      }
    }
  }
  return states;
}
