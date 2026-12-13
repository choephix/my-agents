import type { PluginTheme } from "@getpaseo/plugin";
import { Fragment } from "react";
import { Text, View } from "react-native";
import type { UsageAccount, UsageLimit } from "../shared/model";
import type { RingSettings } from "../shared/settings";
import { ringColors } from "./data";
import { formatPct, formatSpan } from "./format";
import { toneColor } from "./ring";

interface AccountDetailsProps {
  account: UsageAccount;
  /** The limits on the ring, in ring order. */
  limits: readonly UsageLimit[];
  settings: RingSettings;
  theme: PluginTheme;
  /** The source's last error, shown under a stale account. */
  error: string | undefined;
}

/** Provider, plan, email, one bar per limit with its reset, and how fresh the numbers are. */
export function AccountDetails({ account, limits, settings, theme, error }: AccountDetailsProps) {
  const now = Date.now();
  const colors = ringColors(theme);
  const muted = { color: theme.colors.foregroundMuted, fontSize: 11 };
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "600" }}>{account.providerLabel}</Text>
        {account.plan ? <Text style={muted}>{account.plan}</Text> : null}
      </View>
      {account.email ? (
        <Text style={muted} numberOfLines={1}>
          {account.email}
        </Text>
      ) : null}
      <View style={{ gap: 5, marginTop: 6 }}>
        {limits.map((limit, index) => (
          <Fragment key={limit.id}>
            {limit.group && limit.group !== limits[index - 1]?.group ? (
              <Text style={{ color: theme.colors.foreground, fontSize: 11, fontWeight: "600", marginTop: index ? 4 : 0 }}>
                {limit.group}
              </Text>
            ) : null}
            <View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ ...muted, width: 24, fontWeight: "600" }}>{limit.label}</Text>
                <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.track, overflow: "hidden" }}>
                  {limit.usedFraction ? (
                    <View
                      style={{
                        width: `${Math.round(limit.usedFraction * 100)}%`,
                        height: 4,
                        borderRadius: 2,
                        backgroundColor: toneColor(limit.usedFraction, settings.warnAt, settings.dangerAt, colors),
                      }}
                    />
                  ) : null}
                </View>
                <Text style={{ color: theme.colors.foreground, fontSize: 11, fontWeight: "600", width: 34, textAlign: "right" }}>
                  {formatPct(limit.usedFraction)}
                </Text>
              </View>
              <Text style={{ ...muted, fontSize: 10, marginLeft: 32 }}>
                {limit.resetsAt ? `resets in ${formatSpan(limit.resetsAt - now)}` : "not started"}
              </Text>
            </View>
          </Fragment>
        ))}
        {limits.length === 0 ? <Text style={muted}>All limits hidden in settings</Text> : null}
      </View>
      <Text style={{ ...muted, fontSize: 10, marginTop: 6 }}>
        {account.stale
          ? `stale · last read ${formatSpan(now - account.fetchedAt)} ago${error ? ` · ${error}` : ""}`
          : `updated ${formatSpan(now - account.fetchedAt)} ago`}
      </Text>
    </View>
  );
}
