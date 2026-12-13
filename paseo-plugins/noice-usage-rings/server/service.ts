import type { PluginSettings } from "@getpaseo/plugin/server";
import { SOURCE_IDS, type SourceId, type UsageAccount, type UsageSnapshot } from "../shared/model";
import { DEFAULT_SETTINGS, type RingSettings, type ringSettings } from "../shared/settings";
import { readAgy } from "./agy";
import { readOmp } from "./omp";

const READERS: Record<SourceId, () => Promise<UsageAccount[]>> = { omp: readOmp, agy: readAgy };

interface SourceState {
  /** Accounts from the last successful read; kept through failures, marked stale. */
  accounts: UsageAccount[];
  checkedAt?: number;
  error?: string;
  inflight?: Promise<void>;
}

/**
 * Serves one snapshot of every enabled source. A source is re-run only when its last answer is older
 * than `refreshMinutes` (or on `force`). With no answer yet, the call waits for it; with an old one,
 * the old one is returned and the refresh runs in the background, so a client never waits on agy's
 * ~2 s more than once.
 */
export class UsageService {
  private readonly states: Record<SourceId, SourceState> = { omp: { accounts: [] }, agy: { accounts: [] } };

  constructor(private readonly settings: PluginSettings<typeof ringSettings.schema>) {}

  async snapshot(force: boolean): Promise<UsageSnapshot> {
    const values = await this.readSettings();
    const ttl = values.refreshMinutes * 60_000;
    const now = Date.now();
    await Promise.all(
      SOURCE_IDS.filter((id) => values.sources[id]).map((id) => {
        const state = this.states[id];
        if (!force && state.checkedAt !== undefined && now - state.checkedAt < ttl) return undefined;
        const run = this.refresh(id);
        return force || state.checkedAt === undefined ? run : undefined;
      }),
    );
    return {
      accounts: SOURCE_IDS.filter((id) => values.sources[id]).flatMap((id) => this.states[id].accounts),
      sources: SOURCE_IDS.map((id) => {
        const { checkedAt, error } = this.states[id];
        return {
          id,
          enabled: values.sources[id],
          ...(checkedAt !== undefined ? { checkedAt } : {}),
          ...(error ? { error } : {}),
        };
      }),
    };
  }

  private refresh(id: SourceId): Promise<void> {
    const state = this.states[id];
    state.inflight ??= READERS[id]()
      .then(
        (accounts) => {
          state.accounts = accounts;
          state.error = undefined;
        },
        (error: unknown) => {
          state.error = error instanceof Error ? error.message : String(error);
          state.accounts = state.accounts.map((account) => ({ ...account, stale: true }));
        },
      )
      .finally(() => {
        state.checkedAt = Date.now();
        state.inflight = undefined;
      });
    return state.inflight;
  }

  private async readSettings(): Promise<RingSettings> {
    const current = await this.settings.read();
    return current.status === "ready" ? current.values : DEFAULT_SETTINGS;
  }
}
