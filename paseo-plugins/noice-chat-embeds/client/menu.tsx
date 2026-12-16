import type { PluginTheme } from "@getpaseo/plugin";
import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { guardEscape } from "./web";

export interface MenuItem {
  label: string;
  onSelect(): void;
}

/** Where a menu opens, in window pixels: its top-left corner, moved in when it would leave the window. */
export interface MenuPoint {
  x: number;
  y: number;
}

const WIDTH = 168;
const ROW = 28;
const PAD = 4;
const EDGE = 8;

/** A small menu over the page in a transparent modal; a click (or right click) outside, Escape or a pick closes it. */
export function PopMenu({ at, items, theme, onClose }: { at: MenuPoint; items: readonly MenuItem[]; theme: PluginTheme; onClose(): void }) {
  const { width, height } = useWindowDimensions();
  // Paseo leaves Escape to a DOM popover while one is open, so closing the menu doesn't interrupt the chat's agent.
  useEffect(() => guardEscape(), []);
  const menuHeight = items.length * ROW + 2 * PAD;
  const left = Math.max(EDGE, Math.min(at.x, width - WIDTH - EDGE));
  const top = at.y + menuHeight + EDGE <= height ? at.y : Math.max(EDGE, at.y - menuHeight);
  const { colors } = theme;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Pressable
        accessibilityLabel="Close menu"
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        {...({ onContextMenu: (event: { preventDefault(): void }) => { event.preventDefault(); onClose(); } } as object)}
      />
      <View
        accessibilityRole="menu"
        style={{
          position: "absolute",
          left,
          top,
          width: WIDTH,
          padding: PAD,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface2,
          shadowColor: "#000",
          shadowOpacity: 0.22,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 4 },
        }}
      >
        {items.map((item) => (
          <MenuRow
            key={item.label}
            item={item}
            theme={theme}
            onPress={() => {
              onClose();
              item.onSelect();
            }}
          />
        ))}
      </View>
    </Modal>
  );
}

function MenuRow({ item, theme, onPress }: { item: MenuItem; theme: PluginTheme; onPress(): void }) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="menuitem"
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={{ height: ROW, paddingHorizontal: 8, borderRadius: 5, justifyContent: "center", backgroundColor: hovered ? theme.colors.surface1 : "transparent" }}
    >
      <Text style={{ color: theme.colors.foreground, fontSize: 13, lineHeight: 16 }}>{item.label}</Text>
    </Pressable>
  );
}
