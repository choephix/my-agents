import type { UsageAccount, UsageLimit } from "../shared/model";
import { durationOf, limitKind, runJson, shortWindow, titleCase } from "./util";

// `omp usage --json` (OMP 19.5): { reports: [{ provider, fetchedAt, limits, metadata }] }, one
// report per account. Only the fields read below are relied on; anything missing degrades to
// "unknown", never to 0%.
interface OmpLimit {
  id?: string;
  label?: string;
  scope?: { windowId?: string; tier?: string };
  window?: { id?: string; label?: string; durationMs?: number; resetsAt?: number };
  amount?: { usedFraction?: number; remainingFraction?: number };
}

interface OmpReport {
  provider?: string;
  fetchedAt?: number;
  limits?: OmpLimit[];
  metadata?: {
    accountId?: string;
    credentialId?: number | string;
    email?: string;
    subscriptionPlan?: string;
    planType?: string;
  };
}

const PROVIDERS: Record<string, { label: string; mark: string }> = {
  anthropic: { label: "Claude", mark: "claude" },
  "openai-codex": { label: "Codex", mark: "codex" },
  cursor: { label: "Cursor", mark: "cursor" },
  "xai-oauth": { label: "Grok", mark: "grok" },
  "google-ai-ultra": { label: "Google AI Ultra", mark: "google" },
};

export async function readOmp(): Promise<UsageAccount[]> {
  const out = (await runJson("omp", ["usage", "--json"], 45_000)) as { reports?: OmpReport[] };
  if (!Array.isArray(out.reports)) throw new Error("omp usage --json returned no reports");
  return out.reports.flatMap((report, index) => toAccount(report, index) ?? []);
}

function toAccount(report: OmpReport, index: number): UsageAccount | null {
  const provider = report.provider;
  if (!provider) return null;
  const meta = report.metadata ?? {};
  const known = PROVIDERS[provider];
  const plan = meta.subscriptionPlan ?? meta.planType;
  const id = meta.accountId ?? (meta.credentialId != null ? `cred-${meta.credentialId}` : `n${index}`);
  const rawLimits = report.limits ?? [];
  const windows = rawLimits.map((limit) => limit.scope?.windowId ?? limit.window?.id ?? "?");
  // Two untiered limits on one window (Cursor's two monthly pools): tell them apart by name.
  const windowCounts = new Map<string, number>();
  rawLimits.forEach((limit, i) => {
    if (!limit.scope?.tier) windowCounts.set(windows[i]!, (windowCounts.get(windows[i]!) ?? 0) + 1);
  });
  const limits = rawLimits.flatMap((limit, i): UsageLimit[] => {
    if (!limit.id) return [];
    const window = windows[i]!;
    const tier = limit.scope?.tier;
    const group = tier ? titleCase(tier) : (windowCounts.get(window) ?? 0) > 1 ? limit.label : undefined;
    return [
      {
        id: limit.id,
        label: shortWindow(window),
        name: limit.label ?? window,
        ...(group ? { group } : {}),
        kind: limitKind(window, tier ?? (limit.id.toLowerCase().includes(":fable") ? "fable" : undefined)),
        usedFraction: usedFraction(limit),
        ...(typeof limit.window?.resetsAt === "number" ? { resetsAt: limit.window.resetsAt } : {}),
        ...durationOf(window, limit.window?.durationMs),
      },
    ];
  });
  return {
    key: `omp:${provider}:${id}`,
    source: "omp",
    provider,
    providerLabel: known?.label ?? provider,
    mark: known?.mark ?? markFor(provider),
    ...(meta.email ? { email: meta.email } : {}),
    ...(plan ? { plan: titleCase(plan) } : {}),
    fetchedAt: typeof report.fetchedAt === "number" ? report.fetchedAt : Date.now(),
    stale: false,
    limits,
  };
}

function usedFraction(limit: OmpLimit): number | null {
  const used = limit.amount?.usedFraction;
  if (typeof used === "number" && Number.isFinite(used)) return Math.min(1, Math.max(0, used));
  const remaining = limit.amount?.remainingFraction;
  if (typeof remaining === "number" && Number.isFinite(remaining)) return Math.min(1, Math.max(0, 1 - remaining));
  return null;
}

function markFor(provider: string): string {
  if (provider.includes("anthropic") || provider.includes("claude")) return "claude";
  if (provider.includes("openai") || provider.includes("codex")) return "codex";
  if (provider.includes("google") || provider.includes("gemini")) return "google";
  if (provider.includes("xai") || provider.includes("grok")) return "grok";
  if (provider.includes("cursor")) return "cursor";
  return "omp";
}
