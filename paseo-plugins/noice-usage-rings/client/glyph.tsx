import type { PluginSvgIcon, PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { UsageAccount, UsageLimit } from "../shared/model";
import type { RingSettings } from "../shared/settings";
import { ringColors } from "./data";
import { limitColor } from "./ring";

/** In bars mode, the logo and the bars are this share of the ring size wide. */
const BARS_SCALE = 0.7;
const BAR_HEIGHT = 3;

interface AccountGlyphProps {
  account: UsageAccount;
  /** From `useRing`: the shown limits in ring order, and the ring or bare logo. */
  limits: readonly UsageLimit[];
  icon: PluginSvgIcon;
  settings: RingSettings;
  theme: PluginTheme;
  size: number;
}

/** An account as the settings show it: its ring, or its logo with one bar per limit below it. */
export function AccountGlyph({ account, limits, icon, settings, theme, size }: AccountGlyphProps) {
  if (settings.display === "rings") return <Icon icon={icon} size={size} color={theme.colors.foreground} />;
  const width = Math.round(size * BARS_SCALE);
  const colors = ringColors(theme);
  return (
    <View style={{ width, opacity: account.stale ? 0.45 : 1 }}>
      <Icon icon={icon} size={width} color={theme.colors.foreground} />
      <View style={{ gap: 2, marginTop: 3 }}>
        {limits.map((limit) => (
          <View
            key={limit.id}
            style={{ height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: colors.track, overflow: "hidden" }}
          >
            {limit.usedFraction ? (
              <View
                style={{
                  width: `${Math.round(limit.usedFraction * 100)}%`,
                  height: BAR_HEIGHT,
                  borderRadius: BAR_HEIGHT / 2,
                  backgroundColor: limitColor(limit, settings, colors),
                }}
              />
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}
