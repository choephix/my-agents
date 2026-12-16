import type { PluginTheme } from "@getpaseo/plugin";

type Rgba = [number, number, number, number];

function parse(color: string): Rgba | null {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color.trim())?.[1];
  if (hex && (hex.length === 3 || hex.length === 4)) {
    const [r, g, b, a = "f"] = hex.split("").map(c => c + c);
    return [parseInt(r, 16), parseInt(g, 16), parseInt(b, 16), parseInt(a + a, 16) / 255];
  }
  if (hex && (hex.length === 6 || hex.length === 8)) {
    const part = (i: number) => parseInt(hex.slice(i, i + 2), 16);
    return [part(0), part(2), part(4), hex.length === 8 ? part(6) / 255 : 1];
  }
  const fn = /^rgba?\(([^)]+)\)$/i.exec(color.trim())?.[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  if (fn && fn.length >= 3 && fn.every(n => !Number.isNaN(n))) return [fn[0], fn[1], fn[2], fn[3] ?? 1];
  return null;
}

/** `amount` of the way from `from` to `to`; `from` itself when either colour isn't hex or rgb(). */
function mix(from: string, to: string, amount: number): string {
  const a = parse(from);
  const b = parse(to);
  if (!a || !b) return from;
  const [r, g, bl, al] = a.map((value, i) => value + (b[i] - value) * amount);
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(bl)}, ${al.toFixed(3)})`;
}

/**
 * Card colours from theme tokens, so light and dark themes both work. The background sits a
 * little toward `surface2`; hovering lifts the whole card: the background goes a bit further
 * toward `surface2` and the outline about halfway toward the muted text colour.
 */
export function cardColors(theme: PluginTheme) {
  const c = theme.colors;
  return {
    background: mix(c.surface1, c.surface2, 0.4),
    backgroundHover: mix(c.surface1, c.surface2, 0.85),
    border: c.border,
    borderHover: mix(c.border, c.foregroundMuted, 0.55),
  };
}

/**
 * The slip-box desk's colour per slip kind (slipbox-desk web/src/base.css, --k-*). A note has none. A Map, as the kind
 * comes from front matter, where `kind: constructor` must find nothing.
 */
const KIND_COLORS: ReadonlyMap<string, string> = new Map([
  ["ask", "#6f9fd4"],
  ["get", "#00a5e4"],
  ["promise", "#facc15"],
  ["proposal", "#3d64f5"],
  ["read", "#4a505c"],
  ["track", "#4cc38a"],
  ["capture", "#e07fb6"],
  ["manual", "#fff59d"],
  ["scrap", "#c98f5c"],
  ["map", "#4da3ff"],
  ["ticket", "#6fd43f"],
  ["research", "#d97cf2"],
]);

/**
 * An embedded file's card colours and the colour of its kind word. A slip of a coloured kind leans toward the desk's
 * colour for it: background 11%, outline 45%, the word the kind a little toward the text so it reads on dark and light
 * themes. A settled slip, a note, or a file that is no slip keeps the plain card, with a muted word.
 */
export function slipColors(theme: PluginTheme, kind: string | undefined, settled: boolean) {
  const { background, border } = cardColors(theme);
  const k = kind && !settled ? KIND_COLORS.get(kind) : undefined;
  if (!k) return { background, border, word: theme.colors.foregroundMuted };
  return { background: mix(background, k, 0.11), border: mix(border, k, 0.45), word: mix(k, theme.colors.foreground, 0.28) };
}
