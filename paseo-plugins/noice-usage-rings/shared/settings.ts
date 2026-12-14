import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { LIMIT_KINDS } from "./model";

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** Keys of `typeColors`: one per limit kind, plus the spent override's color. */
export const COLOR_KEYS = [...LIMIT_KINDS, "spent"] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

/** The "Paseo Muted" palette. */
export const DEFAULT_TYPE_COLORS: Record<ColorKey, string> = {
  "5h": "#5BC4D6",
  "7d": "#6D9CF2",
  fable: "#B98AE8",
  mo: "#63C293",
  "1d": "#D9A760",
  other: "#8C96A6",
  spent: "#7F1D1D",
};

/** A saved `#RRGGBB` override for `key`, else its default. */
export function typeColor(key: ColorKey, overrides: Readonly<Record<string, string>>): string {
  const color = overrides[key];
  return color && HEX_COLOR.test(color) ? color : DEFAULT_TYPE_COLORS[key];
}

const accountPrefs = z.object({
  /** Unset means "follow showNewAccounts". */
  hidden: z.boolean().optional(),
  /** `#RRGGBB` for the provider mark; unset draws it in the theme's text color. */
  color: z.string().optional(),
  /** Limit ids left off the ring. */
  hiddenLimits: z.array(z.string()).optional(),
});

export type AccountPrefs = z.infer<typeof accountPrefs>;

export const RING_SIZES = { small: 22, medium: 26, large: 30 } as const;
export type RingSize = keyof typeof RING_SIZES;

export const ringSettings = defineSettings({
  id: "rings",
  scope: "host",
  version: 1,
  schema: z.object({
    sources: z
      .object({ omp: z.boolean().default(true), agy: z.boolean().default(true) })
      .default({ omp: true, agy: true }),
    /** How old a source's answer may get before the daemon asks it again. */
    refreshMinutes: z.number().int().min(1).max(60).default(5),
    /** Arc color: by limit type, or by used share (green, amber from `warnAt`, red from `dangerAt`). */
    colorMode: z.enum(["type", "level"]).default("type"),
    /** In type mode, when an arc takes the spent color: at 100%, from `dangerAt`, or never. */
    spentOverride: z.enum(["full", "danger", "off"]).default("full"),
    /** `#RRGGBB` per color key, over `DEFAULT_TYPE_COLORS`. */
    typeColors: z.record(z.string(), z.string()).default({}),
    /** Used % at which an arc turns amber, then red, in level mode; `dangerAt` also serves the spent override. */
    warnAt: z.number().int().min(1).max(100).default(60),
    dangerAt: z.number().int().min(1).max(100).default(85),
    ringSize: z.enum(["small", "medium", "large"]).default("medium"),
    /** Each account as a ring around its logo, or as its logo with one bar per limit below it. */
    display: z.enum(["rings", "bars"]).default("rings"),
    /** Whether accounts the plugin has not seen before appear on their own. */
    showNewAccounts: z.boolean().default(true),
    /** Account keys in the user's order; accounts not listed follow, in source order. */
    order: z.array(z.string()).default([]),
    accounts: z.record(z.string(), accountPrefs).default({}),
  }),
});

export type RingSettings = z.infer<typeof ringSettings.schema>;
export type ColorMode = RingSettings["colorMode"];
export type Display = RingSettings["display"];
export type SpentOverride = RingSettings["spentOverride"];

export const DEFAULT_SETTINGS: RingSettings = ringSettings.schema.parse({});
