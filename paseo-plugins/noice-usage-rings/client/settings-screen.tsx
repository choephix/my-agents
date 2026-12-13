import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  Icon,
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  TextInput,
} from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { SOURCE_IDS, SOURCE_LABELS, type SourceId, type UsageAccount, type UsageSnapshot } from "../shared/model";
import type { AccountPrefs, RingSettings, RingSize } from "../shared/settings";
import { HEX_COLOR, isShown, markColor, orderedAccounts, useRefresh, useRing, useRingSettings, useSnapshot } from "./data";
import { formatPct, formatSpan } from "./format";
import { ringOrder } from "./ring";

/** Logo colors offered as swatches; any other `#RRGGBB` can be typed. */
const SWATCHES = ["#F87171", "#FB923C", "#FBBF24", "#A3E635", "#34D399", "#22D3EE", "#60A5FA", "#A78BFA", "#F472B6"];

const COMMANDS: Record<SourceId, string> = { omp: "omp usage --json", agy: "agy usage --json" };

type Save = (patch: Partial<RingSettings>) => Promise<boolean>;

export function SettingsScreen({ theme, host }: PluginSurfaceProps) {
  const { values, save, ready, state } = useRingSettings();
  const snapshot = useSnapshot(host.id);
  const refresh = useRefresh(host.id);
  const accounts = useMemo(() => orderedAccounts(snapshot.data, values), [snapshot.data, values]);
  const busy = !ready || state.saving;

  const savePrefs = (key: string, patch: Partial<AccountPrefs>) =>
    save({ accounts: { ...values.accounts, [key]: { ...values.accounts[key], ...patch } } });
  const move = (index: number, delta: number) => {
    const order = accounts.map((account) => account.key);
    const [key] = order.splice(index, 1);
    order.splice(index + delta, 0, key!);
    void save({ order });
  };

  return (
    <View style={{ gap: 24 }}>
      <SettingsSection
        title="Accounts"
        info="Each account is one ring in the sidebar footer. Hide accounts or single limits you don't watch, and give same-provider accounts different logo colors to tell them apart without hovering."
      >
        <SettingsCard>
          {accounts.map((account, index) => (
            <AccountRow
              key={account.key}
              account={account}
              settings={values}
              theme={theme}
              disabled={busy}
              first={index === 0}
              last={index === accounts.length - 1}
              onPrefs={(patch) => void savePrefs(account.key, patch)}
              onMove={(delta) => move(index, delta)}
            />
          ))}
          {accounts.length === 0 ? (
            <View style={{ padding: 14 }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
                {snapshot.isPending ? "Reading usage…" : "No accounts found. Check Sources below."}
              </Text>
            </View>
          ) : null}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Display">
        <SettingsCard>
          <SettingsSelect<RingSize>
            label="Ring size"
            value={values.ringSize}
            options={[
              { label: "Small", value: "small" },
              { label: "Medium", value: "medium" },
              { label: "Large", value: "large" },
            ]}
            disabled={busy}
            onValueChange={(ringSize) => void save({ ringSize })}
          />
          <SettingsSelect
            label="Amber from"
            hint="Used share at which an arc turns amber"
            value={String(values.warnAt)}
            options={[40, 50, 60, 70, 75, 80].map((pct) => ({ label: `${pct}%`, value: String(pct) }))}
            disabled={busy}
            onValueChange={(pct) => void save({ warnAt: Number(pct) })}
          />
          <SettingsSelect
            label="Red from"
            hint="Used share at which an arc turns red"
            value={String(values.dangerAt)}
            options={[70, 75, 80, 85, 90, 95].map((pct) => ({ label: `${pct}%`, value: String(pct) }))}
            disabled={busy}
            onValueChange={(pct) => void save({ dangerAt: Number(pct) })}
          />
          <SettingsSwitch
            label="Show new accounts"
            hint="Accounts that appear later get a ring on their own"
            value={values.showNewAccounts}
            disabled={busy}
            onValueChange={(showNewAccounts) => void save({ showNewAccounts })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Sources">
        <SettingsCard>
          {SOURCE_IDS.map((id) => (
            <SettingsSwitch
              key={id}
              label={SOURCE_LABELS[id]}
              hint={sourceHint(id, snapshot.data)}
              value={values.sources[id]}
              disabled={busy}
              onValueChange={(on) => void save({ sources: { ...values.sources, [id]: on } })}
            />
          ))}
          <SettingsSelect
            label="Ask the sources every"
            value={String(values.refreshMinutes)}
            options={[1, 2, 5, 10, 15, 30].map((minutes) => ({ label: `${minutes} min`, value: String(minutes) }))}
            disabled={busy}
            onValueChange={(minutes) => void save({ refreshMinutes: Number(minutes) })}
          />
          <SettingsAction
            label="Refresh now"
            hint={refresh.error ? String(refresh.error) : undefined}
            actionLabel={refresh.isPending ? "Refreshing…" : "Refresh"}
            disabled={refresh.isPending}
            onPress={() => refresh.mutate()}
          />
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}

function sourceHint(id: SourceId, snapshot: UsageSnapshot | undefined): string {
  const status = snapshot?.sources.find((source) => source.id === id);
  const count = snapshot?.accounts.filter((account) => account.source === id).length ?? 0;
  // The error names the command already.
  const parts = [status?.error ?? COMMANDS[id]];
  if (status?.enabled && status.checkedAt) {
    parts.push(`${count} account${count === 1 ? "" : "s"}`, `checked ${formatSpan(Date.now() - status.checkedAt)} ago`);
  }
  return parts.join(" · ");
}

interface AccountRowProps {
  account: UsageAccount;
  settings: RingSettings;
  theme: PluginTheme;
  disabled: boolean;
  first: boolean;
  last: boolean;
  onPrefs(patch: Partial<AccountPrefs>): void;
  onMove(delta: number): void;
}

function AccountRow({ account, settings, theme, disabled, first, last, onPrefs, onMove }: AccountRowProps) {
  const { icon } = useRing(account, settings, theme);
  const shown = isShown(account, settings);
  const color = markColor(account, settings);
  const hiddenLimits = settings.accounts[account.key]?.hiddenLimits ?? [];
  const muted = theme.colors.foregroundMuted;
  return (
    <View style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 10 }} testID={`usage-rings-account-${account.key}`}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ opacity: shown ? 1 : 0.4 }}>
          <Icon icon={icon} size={34} color={theme.colors.foreground} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }} numberOfLines={1}>
            {account.providerLabel}
            {account.plan ? <Text style={{ color: muted, fontWeight: "400" }}>{`  ${account.plan}`}</Text> : null}
          </Text>
          <Text style={{ color: muted, fontSize: 12 }} numberOfLines={1}>
            {account.email ?? SOURCE_LABELS[account.source]}
          </Text>
        </View>
        <IconButton name="ChevronUp" label="Move up" theme={theme} disabled={disabled || first} onPress={() => onMove(-1)} />
        <IconButton name="ChevronDown" label="Move down" theme={theme} disabled={disabled || last} onPress={() => onMove(1)} />
        <Switch
          value={shown}
          disabled={disabled}
          trackColor={{ true: theme.colors.accent, false: theme.colors.surface2 }}
          thumbColor={theme.colors.accentForeground}
          // React Native Web paints the "on" thumb from this prop, which the native types lack.
          {...({ activeThumbColor: theme.colors.accentForeground } as object)}
          onValueChange={(on) => onPrefs({ hidden: !on })}
          accessibilityLabel={`Show ${account.providerLabel} ${account.email ?? ""}`}
        />
      </View>
      {shown ? (
        <>
          <ColorPicker color={color} theme={theme} disabled={disabled} onPick={(next) => onPrefs({ color: next })} />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {ringOrder(account.limits).map((limit) => {
              const on = !hiddenLimits.includes(limit.id);
              return (
                <Pressable
                  key={limit.id}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: on, disabled }}
                  accessibilityLabel={limit.name}
                  disabled={disabled}
                  onPress={() =>
                    onPrefs({
                      hiddenLimits: on ? [...hiddenLimits, limit.id] : hiddenLimits.filter((id) => id !== limit.id),
                    })
                  }
                  style={{
                    paddingVertical: 4,
                    paddingHorizontal: 9,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: on ? theme.colors.accent : theme.colors.border,
                    backgroundColor: on ? theme.colors.surface2 : "transparent",
                  }}
                >
                  <Text style={{ color: on ? theme.colors.foreground : muted, fontSize: 12 }}>
                    {`${limit.group ? `${limit.group} ` : ""}${limit.label} · ${formatPct(limit.usedFraction)}`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

function IconButton({
  name,
  label,
  theme,
  disabled,
  onPress,
}: {
  name: string;
  label: string;
  theme: PluginTheme;
  disabled: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{ padding: 4, opacity: disabled ? 0.3 : 1 }}
    >
      <Icon name={name} size={16} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}

function ColorPicker({
  color,
  theme,
  disabled,
  onPick,
}: {
  color: string | undefined;
  theme: PluginTheme;
  disabled: boolean;
  onPick(color: string | undefined): void;
}) {
  const [draft, setDraft] = useState(color && !SWATCHES.includes(color) ? color : "");
  const swatch = (value: string | undefined, fill: string) => {
    const selected = value === color;
    return (
      <Pressable
        key={value ?? "default"}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected, disabled }}
        accessibilityLabel={value ?? "Default color"}
        disabled={disabled}
        onPress={() => onPick(value)}
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          padding: 2,
          borderWidth: 2,
          borderColor: selected ? theme.colors.foreground : "transparent",
        }}
      >
        <View style={{ flex: 1, borderRadius: 9, backgroundColor: fill }} />
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, marginRight: 4 }}>Logo</Text>
      {swatch(undefined, theme.colors.foreground)}
      {SWATCHES.map((value) => swatch(value, value))}
      <TextInput
        value={draft}
        placeholder="#RRGGBB"
        placeholderTextColor={theme.colors.foregroundMuted}
        editable={!disabled}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={7}
        onChangeText={(text) => {
          setDraft(text);
          if (HEX_COLOR.test(text)) onPick(text.toUpperCase());
        }}
        style={{
          width: 84,
          marginLeft: 4,
          paddingVertical: 3,
          paddingHorizontal: 8,
          borderRadius: 6,
          borderWidth: 1,
          borderColor: color && !SWATCHES.includes(color) ? theme.colors.foreground : theme.colors.border,
          color: theme.colors.foreground,
          fontSize: 12,
        }}
      />
    </View>
  );
}
