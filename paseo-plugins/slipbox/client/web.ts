// The page work of the Slip panel's footnote popouts (client/footnotes.tsx): their links' looks, their clicks, and
// Escape. Web and desktop only; every export is a no-op on iOS and Android.
import { Platform } from "react-native";
import { FN_MARK_PREFIX, FN_MISSING_PREFIX, FN_PREFIX } from "../shared/footnotes";

// The plugin typechecks without the DOM library; declare only what this module uses.
interface DomNode {
  setAttribute(name: string, value: string): void;
  remove(): void;
}
interface StyleNode extends DomNode {
  textContent: string | null;
}
interface PopoverNode extends DomNode {
  showPopover?(): void;
}
/** A footnote link's place on the screen, in window pixels. */
export interface AnchorRect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
}
interface PressTarget {
  closest?(selector: string): unknown;
}
interface FootnoteAnchor {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  closest(selector: string): unknown;
  getBoundingClientRect(): AnchorRect;
  readonly style: { setProperty(name: string, value: string): void };
}
interface ScopeClick {
  readonly target: unknown;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
interface ScopeElement {
  addEventListener(type: "click" | "auxclick", listener: (event: ScopeClick) => void, capture: boolean): void;
  removeEventListener(type: "click" | "auxclick", listener: (event: ScopeClick) => void, capture: boolean): void;
}
declare const document: {
  createElement(tag: "style"): StyleNode;
  createElement(tag: "div"): PopoverNode;
  head: { append(node: DomNode): void };
  body: { append(node: DomNode): void };
};

const FN_LINK = `a[href^="${FN_PREFIX}"], a[href^="${FN_MARK_PREFIX}"]`;
const FN_ANY = `${FN_LINK}, a[href^="${FN_MISSING_PREFIX}"]`;
const FN_SCOPE = "[data-noice-fn-scope]";

/**
 * Footnote links (shared/footnotes.ts) as the slip-box desk draws its phrases: the text's own colour with a dotted
 * underline, a wash on hover, the accent while its note is open, a small raised number when no phrase is left. The
 * host Markdown styles links inline, hence `!important`. The same rules as noice-chat-embeds' footnotes.
 */
const CSS = `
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

/** Adds the footnote link styles to the page. Returns the remover; a no-op off the web. */
export function installFootnoteStyles(): () => void {
  if (Platform.OS !== "web") return () => {};
  const style = document.createElement("style");
  style.setAttribute("data-plugin", "slipbox-footnotes");
  style.textContent = CSS;
  document.head.append(style);
  return () => style.remove();
}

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
 * around it: an embedded slip's own scope takes its own notes. A link to a missing note does nothing. Returns the
 * remover; a no-op off the web.
 */
export function observeFootnoteClicks(root: unknown, accent: string, onTrigger: (hit: FootnoteHit) => void): () => void {
  const scope = root as ScopeElement | null;
  if (Platform.OS !== "web" || typeof scope?.addEventListener !== "function") return () => {};
  const anchorOf = (event: ScopeClick) => {
    const anchor = (event.target as PressTarget | null)?.closest?.(FN_ANY) as FootnoteAnchor | null | undefined;
    return anchor && anchor.closest(FN_SCOPE) === scope ? anchor : null;
  };
  const onClick = (event: ScopeClick) => {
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
  const onAuxClick = (event: ScopeClick) => {
    if (anchorOf(event)) event.preventDefault();
  };
  scope.addEventListener("click", onClick, true);
  scope.addEventListener("auxclick", onAuxClick, true);
  return () => {
    scope.removeEventListener("click", onClick, true);
    scope.removeEventListener("auxclick", onAuxClick, true);
  };
}

/**
 * Web: an empty, invisible popover shown while a footnote column is open. Paseo's shortcuts leave Escape alone while
 * any DOM popover is open (its lib/overlay-root.ts, `keyBelongsToDomPopover`); without it, the Escape that closes a
 * note would also reach Paseo's own Escape shortcuts. Returns the remover; a no-op off the web.
 */
export function guardEscape(): () => void {
  if (Platform.OS !== "web") return () => {};
  const guard = document.createElement("div");
  guard.setAttribute("popover", "manual");
  guard.setAttribute("aria-hidden", "true");
  guard.setAttribute("data-noice-fn-guard", "");
  document.body.append(guard);
  guard.showPopover?.();
  return () => guard.remove();
}
