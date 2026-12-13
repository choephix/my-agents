import type { PluginTheme } from "@getpaseo/plugin";

/**
 * Paseo's Interface sizes (Settings → Appearance): `base` for titles, `small` for everything else,
 * line heights kept at 20/14 and 17/12 of the size. Apps before Paseo 0.21 send no
 * `theme.fontSize`; there the default ramp (14 and 12) applies.
 */
export function textSizes(theme: PluginTheme) {
  const base = theme.fontSize?.base ?? 14;
  const small = theme.fontSize?.sm ?? 12;
  return {
    base: { fontSize: base, lineHeight: Math.round((base * 20) / 14) },
    small: { fontSize: small, lineHeight: Math.round((small * 17) / 12) },
  };
}
