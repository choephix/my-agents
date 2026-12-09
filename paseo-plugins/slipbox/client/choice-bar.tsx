import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";

/** One line of the message box (or of the panel's own picks): a pick when it is a choice's answer. */
export interface ChoiceBarRow {
  readonly text: string;
  readonly isPick: boolean;
}

export interface ChoiceBarProps {
  theme: PluginTheme;
  compact: boolean;
  /** "2 of 6 answered", or that nothing is open. */
  progress: string;
  /** Where a click lands: the owner chat's title, or why picks stay in the panel. */
  destination: string;
  /** The owner chat's agent state, when it has one worth naming. */
  agentState: { label: string; busy: boolean } | null;
  rows: readonly ChoiceBarRow[];
  /** Unanswered open questions that have a ★ choice. */
  starCount: number;
  pickCount: number;
  onUnpick(prompt: string): void;
  onJump(prompt: string): void;
  onTakeStars(): void;
  onCopy(): void;
  onGoToChat: (() => void) | null;
  send: { disabled: boolean; sending: boolean; onPress(): void } | null;
}

/** At most this tall before the rows scroll: about five rows. */
const ROWS_MAX_HEIGHT = 150;

/** The bar at the bottom of the Slip panel on a slip with choices: where picks go, the picks, and what to do with them. */
export function ChoiceBar(props: ChoiceBarProps) {
  const { theme, compact, rows } = props;
  const styles = useMemo(
    () => ({
      bar: {
        gap: 6,
        paddingHorizontal: compact ? 12 : 16,
        paddingVertical: 8,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      },
      head: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        flexWrap: "wrap" as const,
        gap: 8,
      },
      status: { flexShrink: 1, color: theme.colors.foregroundMuted, fontSize: 12 },
      progress: { color: theme.colors.foreground, fontWeight: "600" as const },
      busy: { color: theme.colors.accent, fontWeight: "600" as const },
      actions: { flexDirection: "row" as const, alignItems: "center" as const, flexWrap: "wrap" as const, gap: 6 },
      btn: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface0,
      },
      btnPrimary: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accent },
      btnDisabled: { opacity: 0.5 },
      btnText: { color: theme.colors.foreground, fontSize: 12, fontWeight: "500" as const },
      btnTextPrimary: { color: theme.colors.accentForeground, fontSize: 12, fontWeight: "600" as const },
      rows: { maxHeight: ROWS_MAX_HEIGHT },
      row: { flexDirection: "row" as const, alignItems: "flex-start" as const, gap: 6, paddingVertical: 2 },
      rowMain: { flex: 1, minWidth: 0, flexDirection: "row" as const, gap: 6, ...({ textAlign: "left" } as object) },
      marker: { color: theme.colors.accent, fontSize: 12, lineHeight: 17 },
      pickText: { flex: 1, color: theme.colors.foreground, fontSize: 12, lineHeight: 17 },
      typedText: { flex: 1, color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 17, fontStyle: "italic" as const },
      unpick: { paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4 },
    }),
    [theme, compact],
  );

  return (
    <View style={styles.bar}>
      <View style={styles.head}>
        <Text style={styles.status} numberOfLines={2}>
          <Text style={styles.progress}>{props.progress}</Text>
          {` · ${props.destination}`}
          {props.agentState ? (
            <Text style={props.agentState.busy ? styles.busy : undefined}>{` · ${props.agentState.label}`}</Text>
          ) : null}
        </Text>
        <View style={styles.actions}>
          {props.starCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Pick the recommended choice of ${props.starCount} unanswered ${props.starCount === 1 ? "question" : "questions"}`}
              onPress={props.onTakeStars}
              style={styles.btn}
            >
              <Text style={styles.btnText}>Take ★ ({props.starCount})</Text>
            </Pressable>
          ) : null}
          {props.pickCount > 0 ? (
            <Pressable accessibilityRole="button" onPress={props.onCopy} style={styles.btn}>
              <Icon name="Copy" size={13} color={theme.colors.foregroundMuted} />
              <Text style={styles.btnText}>Copy</Text>
            </Pressable>
          ) : null}
          {props.onGoToChat ? (
            <Pressable accessibilityRole="button" onPress={props.onGoToChat} style={styles.btn}>
              <Icon name="MessageSquare" size={13} color={theme.colors.foregroundMuted} />
              <Text style={styles.btnText}>Go to chat</Text>
            </Pressable>
          ) : null}
          {props.send ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send the message box to the owner chat"
              disabled={props.send.disabled}
              onPress={props.send.onPress}
              style={[styles.btn, styles.btnPrimary, props.send.disabled ? styles.btnDisabled : undefined]}
            >
              <Icon name="Send" size={13} color={theme.colors.accentForeground} />
              <Text style={styles.btnTextPrimary}>{props.send.sending ? "Sending…" : "Send"}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {rows.length > 0 ? (
        <ScrollView style={styles.rows}>
          {rows.map((row, index) =>
            row.isPick ? (
              <View key={`${index}-${row.text}`} style={styles.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Show the question of ${row.text}`}
                  onPress={() => props.onJump(row.text)}
                  style={styles.rowMain}
                >
                  <Text style={styles.marker}>›</Text>
                  <Text style={styles.pickText} numberOfLines={2}>
                    {row.text}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Unpick ${row.text}`}
                  onPress={() => props.onUnpick(row.text)}
                  style={styles.unpick}
                >
                  <Icon name="X" size={13} color={theme.colors.foregroundMuted} />
                </Pressable>
              </View>
            ) : (
              <View key={`${index}-${row.text}`} style={styles.row}>
                <Text style={styles.marker}> </Text>
                <Text style={styles.typedText} numberOfLines={2}>
                  {row.text}
                </Text>
              </View>
            ),
          )}
        </ScrollView>
      ) : null}
    </View>
  );
}
