import { Platform } from "react-native";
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
  head: { appendChild(node: StyleElement): void };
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

/** Adds the agent card text, colour swatch and formula styles to the page. Returns the remover; a no-op off the web. */
export function installStyles(): () => void {
  if (Platform.OS !== "web") return () => {};
  const style = document.createElement("style");
  style.textContent = AGENT_TEXT_CSS + SWATCH_CSS + MATH_CSS;
  document.head.appendChild(style);
  return () => style.remove();
}
