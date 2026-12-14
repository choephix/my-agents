import type { PluginSvgIcon, PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { UsageAccount, UsageLimit } from "../shared/model";
import type { RingSettings } from "../shared/settings";
import { ringColors } from "./data";
import { limitColor } from "./ring";

/** In bars mode, the bars are this share of the ring size wide, and the logo this share of the bars. */
const BARS_SCALE = 0.7;
const LOGO_SCALE = 0.85;
const BAR_HEIGHT = 3;
/** The empty part of a bar: the theme's text color at this opacity, raised while hovered. */
const TRACK_OPACITY = 0.22;
const TRACK_OPACITY_HOVERED = 0.38;
/** While hovered, the filled part takes this much of the theme's text color on top. */
const FILL_LIFT_HOVERED = 0.25;
const LAYER = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

interface AccountGlyphProps {
  account: UsageAccount;
  /** From `useRing`: the shown limits in ring order, and the ring or bare logo. */
  limits: readonly UsageLimit[];
  icon: PluginSvgIcon;
  settings: RingSettings;
  theme: PluginTheme;
  size: number;
  /** Bars mode raises the bars' colors while the pointer is on the account. */
  hovered?: boolean;
}

/** An account as the settings show it: its ring, or its logo with one bar per limit below it. */
export function AccountGlyph({ account, limits, icon, settings, theme, size, hovered = false }: AccountGlyphProps) {
  if (settings.display === "rings") return <Icon icon={icon} size={size} color={theme.colors.foreground} />;
  const width = Math.round(size * BARS_SCALE);
  const colors = ringColors(theme);
  const lift = theme.colors.foreground;
  return (
    <View style={{ width, opacity: account.stale ? 0.45 : 1 }}>
      <View style={{ alignItems: "center" }}>
        <Icon icon={icon} size={Math.round(width * LOGO_SCALE)} color={theme.colors.foreground} />
      </View>
      <View style={{ gap: 2, marginTop: 3 }}>
        {limits.map((limit) => (
          <View key={limit.id} style={{ height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, overflow: "hidden" }}>
            <View
              style={{ ...LAYER, backgroundColor: lift, opacity: hovered ? TRACK_OPACITY_HOVERED : TRACK_OPACITY }}
            />
            {limit.usedFraction ? (
              <View
                style={{
                  width: `${Math.round(limit.usedFraction * 100)}%`,
                  height: BAR_HEIGHT,
                  borderRadius: BAR_HEIGHT / 2,
                  overflow: "hidden",
                  backgroundColor: limitColor(limit, settings, colors),
                }}
              >
                {hovered ? <View style={{ ...LAYER, backgroundColor: lift, opacity: FILL_LIFT_HOVERED }} /> : null}
              </View>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}
