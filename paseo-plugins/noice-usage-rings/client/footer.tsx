import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginPopoverProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { type ComponentType, useMemo, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { UsageAccount, UsageSnapshot } from "../shared/model";
import { RING_SIZES, type RingSettings } from "../shared/settings";
import { AccountDetails } from "./card";
import { isShown, orderedAccounts, useRefresh, useRing, useRingSettings, useSnapshot } from "./data";
import { formatPct } from "./format";
import { AccountGlyph } from "./glyph";

const GAP = 5;

// This plugin typechecks without the DOM library. Declare only what `openBuiltinUsage` uses.
declare const document: { querySelector(selector: string): { click(): void } | null } | undefined;

/**
 * Opens Paseo's own Usage window by pressing its sidebar entry: the footer icon when the built-in
 * Usage row is hidden, else that row. Plugins have no API for it, so this works on web and desktop
 * only, and only while one of those entries is on screen. Returns false when it could not.
 */
function openBuiltinUsage(): boolean {
  if (Platform.OS !== "web" || typeof document === "undefined") return false;
  const entry =
    document.querySelector('[data-testid="sidebar-usage-icon"]') ?? document.querySelector('[data-testid="sidebar-usage"]');
  entry?.click();
  return entry !== null;
}

function useShownAccounts(snapshot: UsageSnapshot | undefined, settings: RingSettings): UsageAccount[] {
  return useMemo(
    () => orderedAccounts(snapshot, settings).filter((account) => isShown(account, settings)),
    [snapshot, settings],
  );
}

interface RingProps {
  account: UsageAccount;
  settings: RingSettings;
  theme: PluginTheme;
  size: number;
  hovered: boolean;
  onHover(key: string | null): void;
  onPress(): void;
}

function Ring({ account, settings, theme, size, hovered, onHover, onPress }: RingProps) {
  const { limits, icon } = useRing(account, settings, theme);
  const label = `${account.providerLabel}${account.plan ? ` ${account.plan}` : ""}: ${limits
    .map((limit) => `${limit.group ? `${limit.group} ` : ""}${limit.label} ${formatPct(limit.usedFraction)}`)
    .join(", ")}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onHoverIn={() => onHover(account.key)}
      onHoverOut={() => onHover(null)}
      onPress={onPress}
      testID={`usage-rings-ring-${account.key}`}
    >
      <AccountGlyph
        account={account}
        limits={limits}
        icon={icon}
        settings={settings}
        theme={theme}
        size={size}
        hovered={hovered}
      />
    </Pressable>
  );
}

/** The hover card's content for one account. */
function HoverDetails({
  account,
  settings,
  theme,
  error,
}: {
  account: UsageAccount;
  settings: RingSettings;
  theme: PluginTheme;
  error: string | undefined;
}) {
  const { limits } = useRing(account, settings, theme);
  return <AccountDetails account={account} limits={limits} settings={settings} theme={theme} error={error} />;
}

/** One ring per shown account, in the sidebar footer. Hover shows details; press opens Usage. */
export function RingsFooterItem({
  theme,
  host,
  openPopover,
  Popover,
}: PluginSidebarItemProps & { Popover: ComponentType<PluginPopoverProps> }) {
  const { values: settings } = useRingSettings();
  const snapshot = useSnapshot(host.id);
  const accounts = useShownAccounts(snapshot.data, settings);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [rowWidth, setRowWidth] = useState(0);
  const size = RING_SIZES[settings.ringSize];
  const hovered = accounts.find((account) => account.key === hoveredKey);
  const onPress = () => {
    setHoveredKey(null);
    if (!openBuiltinUsage()) openPopover(Popover);
  };

  if (accounts.length === 0) {
    // Hold the row's height while the first answer loads, so the footer doesn't jump.
    return snapshot.isPending ? <View style={{ height: size + 4 }} /> : null;
  }
  return (
    <View
      onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)}
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        // Bars stacks differ in height with their limit count; top-aligned, the logos stay in line.
        alignItems: settings.display === "bars" ? "flex-start" : "center",
        gap: GAP,
        paddingHorizontal: 8,
        paddingVertical: 2,
      }}
      testID="usage-rings"
    >
      {accounts.map((account) => (
        <Ring
          key={account.key}
          account={account}
          settings={settings}
          theme={theme}
          size={size}
          hovered={account.key === hoveredKey}
          onHover={(key) => setHoveredKey((current) => (key ?? (current === account.key ? null : current)))}
          onPress={onPress}
        />
      ))}
      {hovered ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            bottom: "100%",
            left: 4,
            width: Math.min(260, Math.max(200, rowWidth - 8)),
            marginBottom: 6,
            padding: 10,
            borderRadius: 9,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface1,
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
            zIndex: 50,
          }}
          testID="usage-rings-hover"
        >
          <HoverDetails
            account={hovered}
            settings={settings}
            theme={theme}
            error={snapshot.data?.sources.find((source) => source.id === hovered.source)?.error}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Every shown account's details, stacked. Opens on press where Paseo's Usage window can't be
 * reached: on phones, and on web while no Usage entry is on screen.
 */
export function DetailsPopover({ theme, host, close, openSettings }: PluginPopoverProps & { openSettings(): void }) {
  const { values: settings } = useRingSettings();
  const snapshot = useSnapshot(host.id);
  const refresh = useRefresh(host.id);
  const accounts = useShownAccounts(snapshot.data, settings);
  const button = { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, backgroundColor: theme.colors.surface2 };
  const buttonText = { color: theme.colors.foreground, fontSize: 12 };
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 14 }}>
        {accounts.map((account) => (
          <HoverDetails
            key={account.key}
            account={account}
            settings={settings}
            theme={theme}
            error={snapshot.data?.sources.find((source) => source.id === account.source)?.error}
          />
        ))}
        {accounts.length === 0 ? (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            {snapshot.isPending ? "Loading…" : "No accounts shown. Pick some in settings."}
          </Text>
        ) : null}
      </ScrollView>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
        <Pressable accessibilityRole="button" style={button} disabled={refresh.isPending} onPress={() => refresh.mutate()}>
          <Text style={buttonText}>{refresh.isPending ? "Refreshing…" : "Refresh"}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          style={button}
          onPress={() => {
            close();
            openSettings();
          }}
        >
          <Text style={buttonText}>Settings</Text>
        </Pressable>
      </View>
    </View>
  );
}
