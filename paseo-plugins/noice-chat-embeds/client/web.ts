import { Platform } from "react-native";
import { FN_MARK_PREFIX, FN_MISSING_PREFIX, FN_PREFIX } from "../shared/footnotes";
import { MATH_CSS } from "./math";

/** The DOM this module touches; the plugin's tsconfig has no DOM lib. */
interface LinkElement {
  getAttribute(name: string): string | null;
}
interface PressTarget {
  closest?(selector: string): LinkElement | null;
}
interface StyleElement {
  textContent: string | null;
  remove(): void;
}
interface PopoverElement {
  setAttribute(name: string, value: string): void;
  showPopover?(): void;
  remove(): void;
}
/** A footnote link's place on the screen, in window pixels. */
export interface AnchorRect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
}
interface FootnoteAnchor {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  closest(selector: string): unknown;
  getBoundingClientRect(): AnchorRect;
  readonly style: { setProperty(name: string, value: string): void };
}
interface ScopeElement {
  addEventListener(type: "click" | "auxclick", listener: (event: DocumentClick) => void, capture: boolean): void;
  removeEventListener(type: "click" | "auxclick", listener: (event: DocumentClick) => void, capture: boolean): void;
}
/** A page click, as far as link clicks read it. */
export interface DocumentClick {
  readonly target: unknown;
  readonly button: number;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly defaultPrevented: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
declare const document: {
  createElement(tag: "style"): StyleElement;
  createElement(tag: "div"): PopoverElement;
  head: { appendChild(node: StyleElement): void };
  body: { appendChild(node: PopoverElement): void };
  addEventListener(type: "click", listener: (event: DocumentClick) => void, capture: boolean): void;
  removeEventListener(type: "click", listener: (event: DocumentClick) => void, capture: boolean): void;
};

/** Web: runs `listener` on every click in the page, before Paseo's own handlers. Returns the remover; a no-op off the web. */
export function onDocumentClick(listener: (event: DocumentClick) => void): () => void {
  if (Platform.OS !== "web") return () => {};
  document.addEventListener("click", listener, true);
  return () => document.removeEventListener("click", listener, true);
}

/** The href of the link a click landed in, or null. */
export function clickedHref(event: DocumentClick): string | null {
  const target = event.target as PressTarget | null; // a DOM node on web
  return target?.closest?.("a[href]")?.getAttribute("href") ?? null;
}

/** Web: whether a press landed on a link, so a link inside an agent card wins over the card. */
export function pressedLink(event: unknown): boolean {
  if (Platform.OS !== "web" || !event || typeof event !== "object" || !("target" in event)) return false;
  const target = event.target as PressTarget | null; // a DOM node on web
  return typeof target?.closest === "function" && !!target.closest("a[href]");
}

/**
 * Props for the View around an agent card's Markdown; on web they become
 * `data-message-embeds-agent-text`. The host Markdown takes no style, and it sets font size and
 * line height inline, so the card's smaller, tighter text comes from AGENT_TEXT_CSS.
 */
export const AGENT_TEXT = { dataSet: { messageEmbedsAgentText: "1" } };

// zoom keeps the reader's content size and the Markdown's own proportions (headings, code)
// while making the whole block smaller; line height and paragraph gaps then shrink a bit more.
const AGENT_TEXT_CSS = `
[data-message-embeds-agent-text] { zoom: 0.87; }
[data-message-embeds-agent-text] :is(p, li, span, a, code, strong, em, blockquote, h1, h2, h3, h4, h5, h6) { line-height: 1.32 !important; }
[data-message-embeds-agent-text] p { margin-bottom: 0.5em !important; }
`;

/** Phone apps drop SVG images from Markdown, so colour swatches are web and desktop only. */
export const SWATCHES = Platform.OS === "web";

const SWATCH_SVG_START = `<svg class="noice-swatch" xmlns="http://www.w3.org/2000/svg"`;

/**
 * An inline Markdown image showing `hex` as a rounded square. Paseo draws inline images as a
 * line-height square, vertically centred on the text's x-height; in that 14-unit box (1 unit is
 * a tenth of the font size) the square spans roughly baseline to cap height, close to the hex.
 * The grey hairline keeps `#000` visible on dark themes and `#fff` on light ones. With an empty
 * alt, a failed image leaves nothing behind; the title names the colour.
 */
export function swatch(hex: string): string {
  const svg = `${SWATCH_SVG_START} width="14" height="14" viewBox="0 0 14 14"><rect x="5.6" y="3.1" width="6.5" height="6.5" rx="1.4" fill="${hex}" stroke="#808080" stroke-opacity=".6" stroke-width=".5"/></svg>`;
  return `![](<data:image/svg+xml,${encodeURIComponent(svg)}> "${hex}")`;
}

// The browser copies an image's alt text, which Markdown fills from the title: unselectable
// swatches keep a copied `#58F287` from reading `#58F287#58F287`. Paseo sizes an image inline
// only in a paragraph; in a table cell or heading it gets the full picture style, so the
// `!important` sizing keeps every swatch one line tall there too.
const SWATCH_CSS = `
img[src^="data:image/svg+xml,${encodeURIComponent(SWATCH_SVG_START)}"] {
  user-select: none; -webkit-user-select: none;
  display: inline !important; width: auto !important; height: 1lh !important;
  margin: 0 !important; border-radius: 0 !important; vertical-align: middle !important;
}
`;

const FN_LINK = `a[href^="${FN_PREFIX}"], a[href^="${FN_MARK_PREFIX}"]`;
const FN_ANY = `${FN_LINK}, a[href^="${FN_MISSING_PREFIX}"]`;
const FN_SCOPE = "[data-noice-fn-scope]";

/**
 * Footnote links (shared/footnotes.ts) as the slip-box desk draws its phrases: the text's own colour with a dotted
 * underline, a wash on hover, the accent while its note is open, a small raised number when no phrase is left. The
 * host Markdown styles links inline, hence `!important`.
 */
const FOOTNOTE_CSS = `
${FN_LINK} {
  color: inherit !important;
  border-radius: 3px;
  text-decoration: underline dotted color-mix(in srgb, currentColor 55%, transparent) 0.1em !important;
  text-underline-offset: 0.2em;
  cursor: pointer;
  transition: background-color 110ms, text-decoration-color 110ms;
}
:is(${FN_LINK}):hover {
  background: color-mix(in srgb, currentColor 8%, transparent);
  text-decoration-color: currentColor !important;
}
a[data-noice-fn-open] {
  color: var(--noice-fn-accent, currentColor) !important;
  background: color-mix(in srgb, var(--noice-fn-accent, currentColor) 16%, transparent) !important;
  text-decoration: underline solid var(--noice-fn-accent, currentColor) 0.1em !important;
}
a[href^="${FN_MARK_PREFIX}"] {
  margin-left: 0.1em; padding: 0 0.15em; font-size: 0.75em; line-height: 0; vertical-align: super;
}
a[href^="${FN_MISSING_PREFIX}"] {
  color: inherit !important; opacity: 0.55; font-style: italic;
  text-decoration: underline dotted currentColor !important; cursor: default;
}
[data-noice-fn-guard] {
  width: 0; height: 0; margin: 0; padding: 0; border: 0; overflow: hidden; opacity: 0; pointer-events: none;
}
`;

/** Props for the View around one document's Markdown; on web they become `data-noice-fn-scope`. */
export const FOOTNOTE_SCOPE = { dataSet: { noiceFnScope: "1" } };

/** A click on a footnote link: its note's id, where the link is, and a switch for its open look. */
export interface FootnoteHit {
  id: string;
  rect: AnchorRect;
  markOpen(open: boolean): void;
}

/**
 * Web: hands a click on a footnote link under `root` (a View's element, from a callback ref) to `onTrigger` instead of
 * Paseo's link opener. Capture listeners run outermost first, so a link counts only when `root` is the nearest scope
 * around it: a nested embed's own scope takes its own notes. A link to a missing note does nothing. Returns the
 * remover; a no-op off the web.
 */
export function observeFootnoteClicks(root: unknown, accent: string, onTrigger: (hit: FootnoteHit) => void): () => void {
  const scope = root as ScopeElement | null;
  if (Platform.OS !== "web" || typeof scope?.addEventListener !== "function") return () => {};
  const anchorOf = (event: DocumentClick) => {
    const anchor = (event.target as PressTarget | null)?.closest?.(FN_ANY) as FootnoteAnchor | null | undefined;
    return anchor && anchor.closest(FN_SCOPE) === scope ? anchor : null;
  };
  const onClick = (event: DocumentClick) => {
    const anchor = anchorOf(event);
    if (!anchor) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const href = anchor.getAttribute("href") ?? "";
    if (href.startsWith(FN_MISSING_PREFIX)) return;
    let id: string;
    try {
      id = decodeURIComponent(href.slice(href.startsWith(FN_MARK_PREFIX) ? FN_MARK_PREFIX.length : FN_PREFIX.length));
    } catch {
      return;
    }
    onTrigger({
      id,
      rect: anchor.getBoundingClientRect(),
      markOpen(open) {
        if (!open) return anchor.removeAttribute("data-noice-fn-open");
        anchor.style.setProperty("--noice-fn-accent", accent);
        anchor.setAttribute("data-noice-fn-open", "");
      },
    });
  };
  // A middle click would open the link's address in a new browser tab.
  const onAuxClick = (event: DocumentClick) => {
    if (anchorOf(event)) event.preventDefault();
  };
  scope.addEventListener("click", onClick, true);
  scope.addEventListener("auxclick", onAuxClick, true);
  return () => {
    scope.removeEventListener("click", onClick, true);
    scope.removeEventListener("auxclick", onAuxClick, true);
  };
}

/** Web: whether the page has text selected, so a right click on it keeps the browser's own menu (Copy). */
export function hasTextSelection(): boolean {
  if (Platform.OS !== "web") return false;
  const page = globalThis as { getSelection?(): { toString(): string } | null };
  return !!page.getSelection?.()?.toString();
}

/**
 * Web: an empty, invisible popover shown while a footnote column is open. Paseo's shortcuts leave Escape alone while
 * any DOM popover is open (its lib/overlay-root.ts, `keyBelongsToDomPopover`); without it, the Escape that closes a
 * note would also interrupt the chat's running agent. Returns the remover; a no-op off the web.
 */
export function guardEscape(): () => void {
  if (Platform.OS !== "web") return () => {};
  const guard = document.createElement("div");
  guard.setAttribute("popover", "manual");
  guard.setAttribute("aria-hidden", "true");
  guard.setAttribute("data-noice-fn-guard", "");
  document.body.appendChild(guard);
  guard.showPopover?.();
  return () => guard.remove();
}

/** Adds the agent card text, colour swatch, formula and footnote styles to the page. Returns the remover; a no-op off the web. */
export function installStyles(): () => void {
  if (Platform.OS !== "web") return () => {};
  const style = document.createElement("style");
  style.textContent = AGENT_TEXT_CSS + SWATCH_CSS + MATH_CSS + FOOTNOTE_CSS;
  document.head.appendChild(style);
  return () => style.remove();
}
