import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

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
    /** Used % at which an arc turns amber, then red. */
    warnAt: z.number().int().min(1).max(100).default(60),
    dangerAt: z.number().int().min(1).max(100).default(85),
    ringSize: z.enum(["small", "medium", "large"]).default("medium"),
    /** Whether accounts the plugin has not seen before appear on their own. */
    showNewAccounts: z.boolean().default(true),
    /** Account keys in the user's order; accounts not listed follow, in source order. */
    order: z.array(z.string()).default([]),
    accounts: z.record(z.string(), accountPrefs).default({}),
  }),
});

export type RingSettings = z.infer<typeof ringSettings.schema>;

export const DEFAULT_SETTINGS: RingSettings = ringSettings.schema.parse({});
