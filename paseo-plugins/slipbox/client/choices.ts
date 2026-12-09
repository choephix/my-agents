// Choices in the Slip panel: links written `[label](<@answer>)`, as the noice-chat-choices plugin
// reads them in a chat. The pure rules (prompt, toggle, whole-line match) are copied from that
// plugin's `client/choices.ts`; keep them in step. Web and desktop only: on iOS and Android the
// panel leaves them as Paseo's plain links.
import { useEffect, useRef } from "react";
import { Platform } from "react-native";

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

const CHOICE_LINK_RE = /\[((?:\\.|[^\]\\\r\n])*)\]\(<(@[^>\r\n]*)>\)/g;

/** Every choice answer written in `texts`, in order, without repeats. */
export function choicePromptsIn(texts: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(CHOICE_LINK_RE)) {
      const prompt = choicePrompt(match[2] ?? "@", (match[1] ?? "").replace(/\\(.)/g, "$1"));
      if (prompt) seen.add(prompt);
    }
  }
  return [...seen];
}

// The plugin typechecks without the DOM library; declare only what this module uses.
interface DomElement {
  readonly nodeType: number;
  readonly parentElement: DomElement | null;
  readonly style: { setProperty(name: string, value: string): void };
  textContent: string | null;
  closest(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  append(node: DomElement): void;
  remove(): void;
  addEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
}
interface DomEvent {
  readonly target: unknown;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
declare const document: { readonly head: DomElement; createElement(tag: string): DomElement };
declare function requestAnimationFrame(callback: () => void): number;
declare function cancelAnimationFrame(handle: number): void;
declare class MutationObserver {
  constructor(callback: () => void);
  observe(target: DomElement, options: { childList: boolean; subtree: boolean }): void;
  disconnect(): void;
}

const ROOT = "data-slip-choices";
const STATE = "data-slip-choice";
const CHOICE = `[${ROOT}] a[href^="@"]`;
const ELEMENT_NODE = 1;

// The chat choices' open and picked looks (noice-chat-choices `client/web.ts`), scoped to the panel.
// `--slip-choice-accent` and `--slip-choice-ink` come from the panel's theme.
const CSS = `
${CHOICE} {
  --slip-choice-c: var(--slip-choice-accent, currentColor);
  font-weight: 600;
  text-decoration: none !important;
  cursor: pointer;
  border-radius: 4px;
  padding: 1px 3px;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
  background-color: color-mix(in srgb, var(--slip-choice-c) 16%, transparent);
  background-image: linear-gradient(var(--slip-choice-c), var(--slip-choice-c));
  background-repeat: no-repeat;
  background-position: left center;
  background-size: 0% 100%;
  transition: color .18s, background-color .18s, background-size .18s cubic-bezier(.4, 0, .2, 1);
}
${CHOICE}:hover { background-color: color-mix(in srgb, var(--slip-choice-c) 30%, transparent); }
${CHOICE}:focus-visible { outline: 2px solid var(--slip-choice-c); outline-offset: 1px; }
${CHOICE} code {
  color: inherit !important;
  background-color: var(--slip-choice-code-bg, color-mix(in srgb, var(--slip-choice-c) 14%, transparent)) !important;
  border: 0 !important;
  border-radius: 3px !important;
  padding: 0 3px !important;
}
${CHOICE}[${STATE}="picked"] {
  color: var(--slip-choice-ink, #fff) !important;
  background-size: 100% 100%;
  --slip-choice-code-bg: transparent;
}
${CHOICE}[${STATE}="picked"]:hover {
  background-image: linear-gradient(color-mix(in srgb, var(--slip-choice-c) 85%, var(--slip-choice-ink, #fff)), color-mix(in srgb, var(--slip-choice-c) 85%, var(--slip-choice-ink, #fff)));
}
@media (prefers-reduced-motion: reduce) { ${CHOICE} { transition: none; } }
`;

let styleUsers = 0;
let styleElement: DomElement | null = null;

const elementOf = (target: unknown): DomElement | null => {
  const node = target as DomElement | null;
  return !node ? null : node.nodeType === ELEMENT_NODE ? node : node.parentElement;
};

const promptOf = (link: DomElement) => choicePrompt(link.getAttribute("href") ?? "@", link.textContent ?? "");

/**
 * Makes the `@` links under `root` (a View's web element, from a callback ref) look like chat
 * choices, marks each one picked while `isPicked(answer)` holds, and hands a click to
 * `onToggle(answer)` instead of Paseo's link opener.
 * Work runs on a click, when `revision` changes, and when the links under `root` change (a fold
 * or embed opening); nothing runs while idle.
 */
export function useChoiceLinks(
  root: unknown,
  options: {
    isPicked(prompt: string): boolean;
    onToggle(prompt: string): void;
    revision: string;
    accent: string;
    ink: string;
  },
): void {
  const latest = useRef(options);
  latest.current = options;
  const paint = useRef<() => void>(() => {});

  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const element = root as DomElement | null;
    if (!element || typeof element.querySelectorAll !== "function") return;

    if (styleUsers++ === 0) {
      styleElement = document.createElement("style");
      styleElement.setAttribute("data-plugin", "slipbox-choices");
      styleElement.textContent = CSS;
      document.head.append(styleElement);
    }
    element.setAttribute(ROOT, "");

    paint.current = () => {
      const { isPicked, accent, ink } = latest.current;
      element.style.setProperty("--slip-choice-accent", accent);
      element.style.setProperty("--slip-choice-ink", ink);
      for (const link of Array.from(element.querySelectorAll('a[href^="@"]'))) {
        const state = isPicked(promptOf(link)) ? "picked" : "open";
        if (link.getAttribute(STATE) !== state) link.setAttribute(STATE, state);
      }
    };

    const onClick = (event: DomEvent) => {
      const link = elementOf(event.target)?.closest('a[href^="@"]');
      if (!link) return;
      // Paseo would open the href as a link or a file; a choice is neither.
      event.preventDefault();
      event.stopImmediatePropagation();
      latest.current.onToggle(promptOf(link));
    };
    // Middle and other non-primary clicks would open the href in a new browser tab.
    const onAuxClick = (event: DomEvent) => {
      if (elementOf(event.target)?.closest('a[href^="@"]')) event.preventDefault();
    };

    let frame = 0;
    const observer = new MutationObserver(() => {
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          paint.current();
        });
      }
    });
    observer.observe(element, { childList: true, subtree: true });
    element.addEventListener("click", onClick, true);
    element.addEventListener("auxclick", onAuxClick, true);
    paint.current();

    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      element.removeEventListener("click", onClick, true);
      element.removeEventListener("auxclick", onAuxClick, true);
      element.removeAttribute(ROOT);
      paint.current = () => {};
      if (--styleUsers === 0) {
        styleElement?.remove();
        styleElement = null;
      }
    };
  }, [root]);

  useEffect(() => {
    paint.current();
  }, [options.revision, options.accent, options.ink]);
}
