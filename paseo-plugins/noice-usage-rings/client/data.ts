import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { snapshotRpc, type UsageAccount, type UsageSnapshot } from "../shared/model";
import { DEFAULT_SETTINGS, HEX_COLOR, ringSettings, type RingSettings } from "../shared/settings";
import { markIconSvg, ringOrder, ringSvg, type RingColors } from "./ring";

/** How often a client asks the daemon; the daemon re-runs the CLIs only per `refreshMinutes`. */
const POLL_MS = 60_000;

const snapshotKey = (hostId: string) => ["noice-usage-rings", "snapshot", hostId];

export function useSnapshot(hostId: string) {
  const fetchSnapshot = useRpc(snapshotRpc);
  return useQuery({
    queryKey: snapshotKey(hostId),
    queryFn: () => fetchSnapshot({}),
    refetchInterval: POLL_MS,
    staleTime: POLL_MS / 2,
  });
}

/** Re-runs every enabled source now and puts the answer in the shared query. */
export function useRefresh(hostId: string) {
  const fetchSnapshot = useRpc(snapshotRpc);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => fetchSnapshot({ force: true }),
    onSuccess: (snapshot) => queryClient.setQueryData(snapshotKey(hostId), snapshot),
  });
}

/** Saved settings, or defaults while loading/invalid; `save` merges a patch onto the latest values. */
export function useRingSettings() {
  const state = useSettings(ringSettings);
  const values: RingSettings = state.status === "ready" ? state.values : DEFAULT_SETTINGS;
  const save = (patch: Partial<RingSettings>) =>
    state.status === "ready" ? state.save({ ...state.values, ...patch }, state.revision) : Promise.resolve(false);
  return { state, values, save, ready: state.status === "ready" };
}

/** Every account in the user's order: listed keys first, the rest in source order. */
export function orderedAccounts(snapshot: UsageSnapshot | undefined, settings: RingSettings): UsageAccount[] {
  const accounts = snapshot?.accounts ?? [];
  const rank = (key: string) => {
    const index = settings.order.indexOf(key);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return accounts
    .map((account, index) => ({ account, index }))
    .sort((a, b) => rank(a.account.key) - rank(b.account.key) || a.index - b.index)
    .map(({ account }) => account);
}

export function isShown(account: UsageAccount, settings: RingSettings): boolean {
  return !(settings.accounts[account.key]?.hidden ?? !settings.showNewAccounts);
}

export function markColor(account: UsageAccount, settings: RingSettings): string | undefined {
  const color = settings.accounts[account.key]?.color;
  return color && HEX_COLOR.test(color) ? color : undefined;
}

export function ringColors(theme: PluginTheme): RingColors {
  return {
    track: theme.colors.border,
    ok: theme.colors.statusSuccess,
    warn: theme.colors.statusWarning,
    danger: theme.colors.statusDanger,
  };
}

/**
 * The account's ring (or, in bars mode, its bare logo) as an `Icon` value, rebuilt only when
 * something it draws changes. Returns the shown limits too, in ring order, for the bars, the hover
 * card and the accessibility label.
 */
export function useRing(account: UsageAccount, settings: RingSettings, theme: PluginTheme) {
  const { display, colorMode, spentOverride, warnAt, dangerAt, typeColors } = settings;
  const { track, ok, warn, danger } = ringColors(theme);
  const hidden = settings.accounts[account.key]?.hiddenLimits;
  const color = markColor(account, settings);
  return useMemo(() => {
    const limits = ringOrder(account.limits.filter((limit) => !hidden?.includes(limit.id)));
    const svg =
      display === "bars"
        ? markIconSvg(account.mark, color)
        : ringSvg({
            limits,
            mark: account.mark,
            markColor: color,
            coloring: { colorMode, spentOverride, warnAt, dangerAt, typeColors },
            colors: { track, ok, warn, danger },
            stale: account.stale,
          });
    return { limits, icon: { svg } };
  }, [account, hidden, color, display, colorMode, spentOverride, warnAt, dangerAt, typeColors, track, ok, warn, danger]);
}
