// Paints choices in the Slip panel as the noice-chat-choices plugin paints them in a chat (its
// `client/web.ts`): the looks, the click, and the full answer on hover. Web and desktop only: on
// iOS and Android the panel leaves choices as Paseo's plain links.
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { type ChoiceState, choicePrompt } from "../shared/choices";

// The plugin typechecks without the DOM library; declare only what this module uses.
interface Rect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
}
interface DomElement {
  readonly nodeType: number;
  readonly parentElement: DomElement | null;
  readonly isConnected: boolean;
  readonly offsetWidth: number;
  readonly offsetHeight: number;
  readonly style: { left: string; top: string; setProperty(name: string, value: string): void };
  hidden: boolean;
  className: string;
  textContent: string | null;
  closest(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getClientRects(): ArrayLike<Rect>;
  getBoundingClientRect(): Rect;
  scrollIntoView(options: { block: "center"; behavior: "smooth" }): void;
  append(node: DomElement): void;
  remove(): void;
  addEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
}
interface DomEvent {
  readonly target: unknown;
  readonly relatedTarget?: unknown;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
declare const document: {
  readonly head: DomElement;
  readonly body: DomElement;
  createElement(tag: string): DomElement;
  addEventListener(type: string, listener: () => void, options: { capture: boolean; passive: boolean }): void;
  removeEventListener(type: string, listener: () => void, capture: boolean): void;
};
declare const window: { readonly innerWidth: number };
declare function requestAnimationFrame(callback: () => void): number;
declare function cancelAnimationFrame(handle: number): void;
declare class MutationObserver {
  constructor(callback: () => void);
  observe(target: DomElement, options: { childList: boolean; subtree: boolean }): void;
  disconnect(): void;
}

const ROOT = "data-slip-choices";
const STATE = "data-slip-choice";
const FLASH = "data-slip-choice-flash";
const LINK = 'a[href^="@"]';
const CHOICE = `[${ROOT}] ${LINK}`;
const ELEMENT_NODE = 1;
/** Hover time before the answer shows, as chat choices and Paseo's own link tooltips. */
const TOOLTIP_DELAY = 400;

// The chat choices' looks, scoped to the panel: open, picked, settled (the chat's `stale`) and
// accepted. `--slip-choice-accent` and `--slip-choice-ink` come from the panel's theme.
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
${CHOICE}:is([${STATE}="settled"], [${STATE}="accepted"]) {
  color: inherit !important;
  --slip-choice-code-bg: transparent;
}
${CHOICE}[${STATE}="settled"] { background-color: transparent; }
${CHOICE}[${STATE}="settled"]:hover { background-color: color-mix(in srgb, currentColor 13%, transparent); }
${CHOICE}[${STATE}="accepted"] {
  background-color: transparent;
  background-image: linear-gradient(color-mix(in srgb, var(--slip-choice-c) 32%, transparent), color-mix(in srgb, var(--slip-choice-c) 32%, transparent));
  background-size: 100% 100%;
  transition: none;
}
${CHOICE}[${FLASH}] { animation: slip-choice-flash 1.2s ease-out; }
@keyframes slip-choice-flash {
  0%, 50% { outline: 2px solid var(--slip-choice-c); outline-offset: 2px; }
  100% { outline: 2px solid transparent; outline-offset: 2px; }
}
.slip-choice-tip {
  position: fixed;
  z-index: 2147483000;
  max-width: min(420px, calc(100vw - 16px));
  padding: 5px 8px;
  border-radius: 6px;
  background: #18181b;
  color: #fafafa;
  font: 500 12px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  box-shadow: 0 4px 14px rgba(0, 0, 0, .28);
  pointer-events: none;
  white-space: pre-wrap;
  animation: slip-choice-tip-in .12s ease-out;
}
@keyframes slip-choice-tip-in { from { opacity: 0; transform: translateY(2px); } }
@media (prefers-reduced-motion: reduce) {
  ${CHOICE} { transition: none; }
  ${CHOICE}[${FLASH}], .slip-choice-tip { animation: none; }
}
`;

/** The style sheet and the tooltip, shared by every open Slip panel. */
let shared: { users: number; style: DomElement; tip: DomElement } | null = null;

function acquireShared(): DomElement {
  if (!shared) {
    const style = document.createElement("style");
    style.setAttribute("data-plugin", "slipbox-choices");
    style.textContent = CSS;
    document.head.append(style);
    const tip = document.createElement("div");
    tip.className = "slip-choice-tip";
    tip.setAttribute("role", "tooltip");
    tip.hidden = true;
    document.body.append(tip);
    shared = { users: 0, style, tip };
  }
  shared.users += 1;
  return shared.tip;
}

function releaseShared() {
  if (!shared || --shared.users > 0) return;
  shared.style.remove();
  shared.tip.remove();
  shared = null;
}

const linkAt = (target: unknown): DomElement | null => {
  const node = target as DomElement | null;
  const element = !node ? null : node.nodeType === ELEMENT_NODE ? node : node.parentElement;
  return element?.closest(LINK) ?? null;
};

const promptOf = (link: DomElement) => choicePrompt(link.getAttribute("href") ?? "@", link.textContent ?? "");

/** Scrolls the choice for `prompt` under `root` into view and outlines it for a moment. False when it isn't on the page. */
export function revealChoice(root: unknown, prompt: string): boolean {
  if (Platform.OS !== "web" || !root) return false;
  const link = Array.from((root as DomElement).querySelectorAll(LINK)).find((candidate) => promptOf(candidate) === prompt);
  if (!link) return false;
  link.scrollIntoView({ block: "center", behavior: "smooth" });
  link.removeAttribute(FLASH);
  requestAnimationFrame(() => link.setAttribute(FLASH, ""));
  setTimeout(() => link.removeAttribute(FLASH), 1300);
  return true;
}

/**
 * Makes the `@` links under `root` (a View's web element, from a callback ref) look like chat
 * choices in the state `stateOf(answer)` gives, shows a choice's full answer on hover, and hands a
 * click to `onToggle(answer)` instead of Paseo's link opener. Work runs on a click, a hover, when
 * `revision` changes, and when the links under `root` change (a fold or embed opening); nothing
 * runs while idle.
 */
export function useChoiceLinks(
  root: unknown,
  options: {
    stateOf(prompt: string): ChoiceState;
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

    const tip = acquireShared();
    element.setAttribute(ROOT, "");

    paint.current = () => {
      const { stateOf, accent, ink } = latest.current;
      element.style.setProperty("--slip-choice-accent", accent);
      element.style.setProperty("--slip-choice-ink", ink);
      for (const link of Array.from(element.querySelectorAll(LINK))) {
        const state = stateOf(promptOf(link));
        if (link.getAttribute(STATE) !== state) link.setAttribute(STATE, state);
      }
    };

    let tipTimer: ReturnType<typeof setTimeout> | undefined;
    let tipFor: DomElement | null = null;
    const hideTip = () => {
      clearTimeout(tipTimer);
      tipFor = null;
      if (!tip.hidden) tip.hidden = true;
    };
    /** The full answer above the link's first line, when it says more than the label. */
    const showTip = (link: DomElement) => {
      const prompt = promptOf(link);
      if (!link.isConnected || prompt === (link.textContent ?? "").trim()) return;
      tip.textContent = prompt;
      tip.hidden = false;
      const first = link.getClientRects()[0] ?? link.getBoundingClientRect();
      const x = Math.min(Math.max(first.left, 8), window.innerWidth - tip.offsetWidth - 8);
      const y = first.top - tip.offsetHeight - 6 >= 8 ? first.top - tip.offsetHeight - 6 : first.bottom + 6;
      tip.style.left = `${Math.round(x)}px`;
      tip.style.top = `${Math.round(y)}px`;
    };

    const onClick = (event: DomEvent) => {
      const link = linkAt(event.target);
      if (!link) return;
      // Paseo would open the href as a link or a file; a choice is neither.
      event.preventDefault();
      event.stopImmediatePropagation();
      hideTip();
      latest.current.onToggle(promptOf(link));
    };
    // Middle and other non-primary clicks would open the href in a new browser tab.
    const onAuxClick = (event: DomEvent) => {
      if (linkAt(event.target)) event.preventDefault();
    };
    const onOver = (event: DomEvent) => {
      const link = linkAt(event.target);
      if (link === tipFor) return;
      hideTip();
      if (!link) return;
      tipFor = link;
      tipTimer = setTimeout(() => showTip(link), TOOLTIP_DELAY);
    };
    const onOut = (event: DomEvent) => {
      if (tipFor && linkAt(event.relatedTarget) !== tipFor) hideTip();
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
    element.addEventListener("mouseover", onOver, true);
    element.addEventListener("mouseout", onOut, true);
    // The panel scrolls in an element above `root`, and a scroll event doesn't bubble.
    document.addEventListener("scroll", hideTip, { capture: true, passive: true });
    paint.current();

    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      hideTip();
      element.removeEventListener("click", onClick, true);
      element.removeEventListener("auxclick", onAuxClick, true);
      element.removeEventListener("mouseover", onOver, true);
      element.removeEventListener("mouseout", onOut, true);
      document.removeEventListener("scroll", hideTip, true);
      element.removeAttribute(ROOT);
      paint.current = () => {};
      releaseShared();
    };
  }, [root]);

  useEffect(() => {
    paint.current();
  }, [options.revision, options.accent, options.ink]);
}
