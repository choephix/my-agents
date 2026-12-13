import { injectStyle } from "./style";

/* ── Compact sidebar rows ─────────────────────────────────────────────────────────────────
   2026-10-19 — Stefan: "smaller gap between sidebar items, so I see more items and feel
   less boxed in, even if it's not the textbook design."
   Workspace rows 36 → 28px. Paseo's 2px gap between rows stays, so a hovered row never
   merges into the selected one. Font sizes, indentation, colors, icons and menus stay Paseo's own.
   min-height, not height: rows with PR/check details still grow to fit.
   Group headers (30px) and show-more / new-workspace links (24px) are left alone: Paseo 0.21
   made them that small itself, so a min-height here would only make them taller.
   Desktop layout only: below 720px (Paseo's md breakpoint) rows keep their 44px touch size. */
export const css = `
@media (min-width: 720px) {
  [data-testid^="sidebar-workspace-row-"] {
    min-height: 28px !important;
    padding-top: 4px !important;
    padding-bottom: 4px !important;
  }
}
`;

export function start(): () => void {
  return injectStyle("compact-sidebar", css);
}
