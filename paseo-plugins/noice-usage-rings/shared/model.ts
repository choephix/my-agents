import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const SOURCE_IDS = ["omp", "agy"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const SOURCE_LABELS: Record<SourceId, string> = {
  omp: "OMP",
  agy: "Antigravity CLI",
};

/** What a limit is, for coloring its arc: its window, or a tier that needs its own color. */
export const LIMIT_KINDS = ["5h", "7d", "fable", "mo", "1d", "other"] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];

const limitSchema = z.object({
  /** Stable within its account. */
  id: z.string(),
  /** Short window name drawn in the hover card: "5h", "7d", "mo". */
  label: z.string(),
  /** The provider's own name for the limit. */
  name: z.string(),
  /** Model family or tier the limit belongs to, when an account has several. */
  group: z.string().optional(),
  /** Optional so a snapshot cached before `kind` existed still parses; read as "other". */
  kind: z.enum(LIMIT_KINDS).optional(),
  /** 0–1, or null when the source did not report a usable number. */
  usedFraction: z.number().nullable(),
  /** Epoch ms. Absent when the source reports no reset (an untouched window). */
  resetsAt: z.number().optional(),
  /** Window length in ms, for ordering short windows first. */
  durationMs: z.number().optional(),
});

const accountSchema = z.object({
  /** `<source>:<provider>:<account id>`; settings are keyed by it. */
  key: z.string(),
  source: z.enum(SOURCE_IDS),
  provider: z.string(),
  providerLabel: z.string(),
  /** Which provider mark to draw inside the ring. */
  mark: z.string(),
  email: z.string().optional(),
  plan: z.string().optional(),
  /** When the source last read this account's usage, epoch ms. */
  fetchedAt: z.number(),
  /** True when the latest refresh failed and these numbers are from an earlier one. */
  stale: z.boolean(),
  limits: z.array(limitSchema),
});

const sourceStatusSchema = z.object({
  id: z.enum(SOURCE_IDS),
  enabled: z.boolean(),
  /** Epoch ms of the last attempt, success or not. */
  checkedAt: z.number().optional(),
  error: z.string().optional(),
});

export const snapshotSchema = z.object({
  accounts: z.array(accountSchema),
  sources: z.array(sourceStatusSchema),
});

export type UsageLimit = z.infer<typeof limitSchema>;
export type UsageAccount = z.infer<typeof accountSchema>;
export type SourceStatus = z.infer<typeof sourceStatusSchema>;
export type UsageSnapshot = z.infer<typeof snapshotSchema>;

export const snapshotRpc = defineRpc({
  name: "usage-rings.snapshot",
  /** `force` re-runs every enabled source now instead of serving the cache. */
  input: z.object({ force: z.boolean().optional() }),
  output: snapshotSchema,
});
