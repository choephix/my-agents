import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { UsageAccount, UsageLimit } from "../shared/model";
import { durationOf, limitKind, runJson, shortWindow } from "./util";

// `agy usage --json` (Antigravity CLI): command.data.groups[].buckets[] with remaining_fraction and
// an ISO reset_time, which is absent while a bucket is untouched. The output names no account, so
// the signed-in one comes from the `active` field of ~/.gemini/google_accounts.json (an email, no
// secrets; the token files next to it are never read).
interface AgyBucket {
  id?: string;
  name?: string;
  window?: string;
  remaining_fraction?: number;
  reset_time?: string;
}

interface AgyOutput {
  status?: string;
  command?: { data?: { groups?: { name?: string; buckets?: AgyBucket[] }[] } };
}

export async function readAgy(): Promise<UsageAccount[]> {
  const [out, email] = await Promise.all([
    runJson("agy", ["usage", "--json"], 30_000) as Promise<AgyOutput>,
    activeEmail(),
  ]);
  if (out.status !== "SUCCESS") throw new Error(`agy usage returned status ${out.status ?? "missing"}`);
  const groups = out.command?.data?.groups;
  if (!Array.isArray(groups)) throw new Error("agy usage --json returned no groups");
  const limits = groups.flatMap((group) =>
    (group.buckets ?? []).flatMap((bucket): UsageLimit[] => {
      if (!bucket.id) return [];
      const window = bucket.window ?? "?";
      const reset = bucket.reset_time ? Date.parse(bucket.reset_time) : NaN;
      const remaining = bucket.remaining_fraction;
      return [
        {
          id: bucket.id,
          label: shortWindow(window),
          name: bucket.name ?? window,
          // Its model groups are not tiers: they color by window.
          ...(group.name ? { group: shortGroup(group.name) } : {}),
          kind: limitKind(window),
          usedFraction:
            typeof remaining === "number" && Number.isFinite(remaining) ? Math.min(1, Math.max(0, 1 - remaining)) : null,
          ...(Number.isFinite(reset) ? { resetsAt: reset } : {}),
          ...durationOf(window),
        },
      ];
    }),
  );
  const id = email ? createHash("sha256").update(email).digest("hex").slice(0, 12) : "active";
  return [
    {
      key: `agy:antigravity:${id}`,
      source: "agy",
      provider: "antigravity",
      providerLabel: "Antigravity",
      mark: "antigravity",
      ...(email ? { email } : {}),
      fetchedAt: Date.now(),
      stale: false,
      limits,
    },
  ];
}

/** "Gemini Models" → "Gemini", "Claude and GPT models" → "Claude & GPT". */
function shortGroup(name: string): string {
  return name.replace(/\s+models?$/i, "").replace(/\s+and\s+/i, " & ");
}

async function activeEmail(): Promise<string | undefined> {
  try {
    const file = path.join(homedir(), ".gemini", "google_accounts.json");
    const parsed = JSON.parse(await readFile(file, "utf8")) as { active?: unknown };
    return typeof parsed.active === "string" && parsed.active ? parsed.active : undefined;
  } catch {
    return undefined;
  }
}
