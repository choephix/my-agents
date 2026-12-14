import type { UsageLimit } from "../shared/model";
import { type RingSettings, typeColor } from "../shared/settings";
import { MARKS, type Mark } from "./marks";

// The ring is one SVG string drawn with the SDK's `Icon` (plugins can't import react-native-svg).
// Geometry is in a 32×32 box and scales with the icon size.
const BOX = 32;
const CENTER = BOX / 2;
const STROKE = 3;
const RADIUS = CENTER - STROKE / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** Visible gap between two windows' arcs, in box units. */
const GAP = 3.2;
/** The provider mark's square, centered. */
const MARK_BOX = 14;

export interface RingColors {
  track: string;
  ok: string;
  warn: string;
  danger: string;
}

export interface RingInput {
  /** In display order (see `ringOrder`). */
  limits: readonly UsageLimit[];
  mark: string;
  /** `#RRGGBB`, or undefined to paint the mark in the icon's `currentColor`. */
  markColor: string | undefined;
  coloring: Coloring;
  colors: RingColors;
  stale: boolean;
}

export type Coloring = Pick<RingSettings, "colorMode" | "spentOverride" | "warnAt" | "dangerAt" | "typeColors">;

/** A limit's fill color, for its arc and its hover-card bar alike. */
export function limitColor(limit: UsageLimit, coloring: Coloring, colors: RingColors): string {
  const pct = (limit.usedFraction ?? 0) * 100;
  if (coloring.colorMode === "level") {
    return pct >= coloring.dangerAt ? colors.danger : pct >= coloring.warnAt ? colors.warn : colors.ok;
  }
  // "full" matches the 100% the hover card prints, so 99.6% counts as spent.
  const spent =
    coloring.spentOverride === "full" ? Math.round(pct) >= 100 : coloring.spentOverride === "danger" && pct >= coloring.dangerAt;
  return typeColor(spent ? "spent" : (limit.kind ?? "other"), coloring.typeColors);
}

/**
 * Orders an account's limits for display: the plain weekly limit (no group) first, so it always
 * takes the same side; then by group (first appearance), then shortest window first. The hover
 * card reads in this order too.
 */
export function ringOrder(limits: readonly UsageLimit[]): UsageLimit[] {
  const groups: (string | undefined)[] = [];
  for (const limit of limits) if (!groups.includes(limit.group)) groups.push(limit.group);
  const weeklyFirst = (limit: UsageLimit) => (limit.kind === "7d" && limit.group === undefined ? 0 : 1);
  return [...limits].sort(
    (a, b) =>
      weeklyFirst(a) - weeklyFirst(b) ||
      groups.indexOf(a.group) - groups.indexOf(b.group) ||
      (a.durationMs ?? Number.MAX_SAFE_INTEGER) - (b.durationMs ?? Number.MAX_SAFE_INTEGER),
  );
}

/**
 * Builds the ring. Windows split the circle into equal slices laid out clockwise from a gap at
 * 6 o'clock, so the ring is mirror-symmetric: 1 → a gauge open at the bottom, 2 → left and right
 * sides, 3 → left, top, right, 4 → four diagonals. The first half of the limits climbs the left
 * side, the second half climbs the right side (mirrored, so both sides read bottom-up in the same
 * order), and an odd one out takes the top. Each slice fills from its lower end; a slice whose ends
 * sit level (the top one, a single window) fills from its left end.
 */
export function ringSvg(input: RingInput): string {
  const { limits, colors } = input;
  const n = limits.length;
  const arcs: string[] = [];
  if (n === 0) {
    arcs.push(
      `<circle cx="${CENTER}" cy="${CENTER}" r="${RADIUS}" fill="none" stroke="${colors.track}" stroke-width="${STROKE}"/>`,
    );
  } else {
    const slot = 360 / n;
    // Round caps reach STROKE/2 past each end, so each slice gives up GAP + STROKE of its length.
    const gapDeg = ((GAP + STROKE) / CIRCUMFERENCE) * 360;
    const span = slot - gapDeg;
    const half = Math.floor(n / 2);
    for (let i = 0; i < n; i++) {
      // Slot i (clockwise from the bottom gap) shows: left side bottom-up, then the top, then the
      // right side, whose slots run top-down clockwise and so take the right-hand limits reversed.
      const limit = i >= n - half ? limits[n - half + (n - 1 - i)]! : limits[i]!;
      const start = 180 + i * slot + gapDeg / 2;
      const end = start + span;
      arcs.push(arc(start, end, colors.track));
      if (limit.usedFraction === null || limit.usedFraction <= 0) continue;
      const fill = span * Math.min(1, limit.usedFraction);
      const level = Math.abs(Math.cos(rad(start)) - Math.cos(rad(end))) < 1e-6;
      // Screen y grows with -cos, so the lower end has the smaller cos; level ends start on the left.
      const fromStart = level ? Math.sin(rad(start)) < Math.sin(rad(end)) : Math.cos(rad(start)) < Math.cos(rad(end));
      const color = limitColor(limit, input.coloring, colors);
      arcs.push(fromStart ? arc(start, start + fill, color) : arc(end - fill, end, color));
    }
  }
  const body = arcs.join("") + markSvg(MARKS[input.mark as keyof typeof MARKS] ?? MARKS.omp, input.markColor, MARK_BOX);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BOX} ${BOX}">${
    input.stale ? `<g opacity="0.45">${body}</g>` : body
  }</svg>`;
}

/** The provider mark alone, filling the icon: the logo above the bars in bars mode. */
export function markIconSvg(mark: string, markColor: string | undefined): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BOX} ${BOX}">${markSvg(
    MARKS[mark as keyof typeof MARKS] ?? MARKS.omp,
    markColor,
    BOX,
  )}</svg>`;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** A point on the ring, `deg` clockwise from 12 o'clock. */
function point(deg: number): string {
  return `${(CENTER + RADIUS * Math.sin(rad(deg))).toFixed(3)} ${(CENTER - RADIUS * Math.cos(rad(deg))).toFixed(3)}`;
}

function arc(from: number, to: number, color: string): string {
  const large = to - from > 180 ? 1 : 0;
  return `<path d="M${point(from)}A${RADIUS} ${RADIUS} 0 ${large} 1 ${point(to)}" fill="none" stroke="${color}" stroke-width="${STROKE}" stroke-linecap="round"/>`;
}

/** The mark scaled to a centered `box`-sized square. */
function markSvg(mark: Mark, color: string | undefined, box: number): string {
  const [minX = 0, minY = 0, width = 24, height = 24] = mark.viewBox.split(/\s+/).map(Number);
  const scale = box / Math.max(width, height);
  const x = CENTER - (width * scale) / 2 - minX * scale;
  const y = CENTER - (height * scale) / 2 - minY * scale;
  const paint = (text: string) => (color ? text.replaceAll("currentColor", color) : text);
  return `<g transform="translate(${x.toFixed(3)} ${y.toFixed(3)}) scale(${scale.toFixed(5)})" ${paint(mark.attrs)}>${paint(mark.body)}</g>`;
}
