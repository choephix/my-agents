import type { PluginTheme } from "@getpaseo/plugin";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { type AnchorRect, FOOTNOTE_SCOPE, type FootnoteHit, guardEscape, observeFootnoteClicks } from "./web";

/** Column width, and the px kept between the column and the window's edges, its link, and each note. */
const WIDTH = 340;
const EDGE = 8;
const GAP = 6;
/** Room around the notes inside the scrolling column, so their shadows aren't cut off. */
const PAD = 10;

interface Pop {
  id: string;
  release(): void;
}

interface Column {
  /** The link of the first note: the column hangs under it (or over it, when it doesn't fit below). */
  rect: AnchorRect;
  pops: Pop[];
}

interface FootnoteScopeProps {
  notes: ReadonlyMap<string, string>;
  theme: PluginTheme;
  /** A note's Markdown as the document draws its own text, its footnote links included. */
  renderNote: (markdown: string) => ReactNode;
  children: ReactNode;
}

/**
 * One document's Markdown (an embed card, a nested embed, a chat reply) whose footnote links open their notes in a
 * column of popouts, as on the slip-box desk. A link in the document opens a column with its note under the link; a
 * link inside the kth note adds its note below that one (dropping any after it), closes it when it is open there
 * already, and does nothing for a note open above. Outside the column a click closes every note, Esc closes the last
 * and a note's × closes it and those under it. Web only; elsewhere, and without notes, only the children.
 */
export function FootnoteScope({ notes, theme, renderNote, children }: FootnoteScopeProps) {
  const active = Platform.OS === "web" && notes.size > 0;
  const [scope, setScope] = useState<unknown>(null);
  const [column, setColumn] = useState<Column | null>(null);
  // Changes run from event handlers; the ref is the column they see, the state what renders.
  const columnRef = useRef<Column | null>(null);
  const commit = (next: Column | null) => {
    columnRef.current = next;
    setColumn(next);
  };

  /** Keeps the first `keep` notes; with none left, the column goes. */
  const cut = useCallback((keep: number) => {
    const current = columnRef.current;
    if (!current) return;
    for (const pop of current.pops.slice(keep)) pop.release();
    commit(keep > 0 ? { ...current, pops: current.pops.slice(0, keep) } : null);
  }, []);

  /** A footnote link clicked: in the document (`level` -1) or in the `level`th note. */
  const open = (level: number, hit: FootnoteHit) => {
    if (!notes.has(hit.id)) return;
    const current = columnRef.current;
    const pop = { id: hit.id, release: () => hit.markOpen(false) };
    if (level < 0 || !current) {
      cut(0);
      hit.markOpen(true);
      commit({ rect: hit.rect, pops: [pop] });
      return;
    }
    if (current.pops[level + 1]?.id === hit.id) return cut(level + 1);
    if (current.pops.slice(0, level + 1).some((open) => open.id === hit.id)) return;
    cut(level + 1);
    hit.markOpen(true);
    commit({ ...current, pops: [...current.pops.slice(0, level + 1), pop] });
  };
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(
    () => (active ? observeFootnoteClicks(scope, theme.colors.accent, (hit) => openRef.current(-1, hit)) : undefined),
    [active, scope, theme.colors.accent],
  );
  const isOpen = column !== null;
  useEffect(() => (isOpen ? guardEscape() : undefined), [isOpen]);
  useEffect(() => () => cut(0), [cut]);

  if (!active) return <>{children}</>;
  return (
    <>
      <View ref={setScope} {...FOOTNOTE_SCOPE}>{children}</View>
      {column ? (
        <NoteColumn
          column={column}
          notes={notes}
          theme={theme}
          renderNote={renderNote}
          onCut={cut}
          onTrigger={(level, hit) => openRef.current(level, hit)}
        />
      ) : null}
    </>
  );
}

interface NoteColumnProps {
  column: Column;
  notes: ReadonlyMap<string, string>;
  theme: PluginTheme;
  renderNote: (markdown: string) => ReactNode;
  onCut(keep: number): void;
  onTrigger(level: number, hit: FootnoteHit): void;
}

/**
 * The open notes, over the page in a transparent modal whose backdrop closes them. Under the first note's link when
 * the column fits there, else over it, else as high as its height needs; taller than the window, it scrolls.
 */
function NoteColumn({ column, notes, theme, renderNote, onCut, onTrigger }: NoteColumnProps) {
  const { width, height } = useWindowDimensions();
  const [contentHeight, setContentHeight] = useState(0);
  const { rect, pops } = column;
  // The column's box includes PAD on every side; the notes inside keep EDGE and GAP.
  const columnWidth = Math.min(WIDTH, width - 2 * EDGE);
  const left = Math.min(Math.max(rect.left, EDGE), width - columnWidth - EDGE) - PAD;
  const below = height - rect.bottom - GAP - EDGE + 2 * PAD;
  const above = rect.top - GAP - EDGE + 2 * PAD;
  const place =
    contentHeight <= below
      ? { top: rect.bottom + GAP - PAD, maxHeight: below }
      : contentHeight <= above
        ? { bottom: height - rect.top + GAP - PAD, maxHeight: above }
        : { top: Math.max(EDGE - PAD, height - EDGE + PAD - contentHeight), maxHeight: height - 2 * EDGE + 2 * PAD };
  return (
    <Modal transparent visible animationType="none" onRequestClose={() => onCut(pops.length - 1)}>
      <Pressable accessibilityLabel="Close notes" style={StyleSheet.absoluteFill} onPress={() => onCut(0)} />
      <ScrollView
        style={{ position: "absolute", left, width: columnWidth + 2 * PAD, ...place }}
        contentContainerStyle={{ gap: GAP, padding: PAD }}
        onContentSizeChange={(_, next) => setContentHeight(next)}
      >
        {pops.map((pop, level) => (
          <NoteCard
            key={`${level}\n${pop.id}`}
            level={level}
            note={notes.get(pop.id) ?? ""}
            theme={theme}
            renderNote={renderNote}
            onClose={() => onCut(level)}
            onTrigger={onTrigger}
          />
        ))}
      </ScrollView>
    </Modal>
  );
}

interface NoteCardProps {
  level: number;
  note: string;
  theme: PluginTheme;
  renderNote: (markdown: string) => ReactNode;
  onClose(): void;
  onTrigger(level: number, hit: FootnoteHit): void;
}

/** One note: its text on a bare card with a quiet × in the corner; the footnote links in it open further notes. */
function NoteCard({ level, note, theme, renderNote, onClose, onTrigger }: NoteCardProps) {
  const [element, setElement] = useState<unknown>(null);
  const [hovered, setHovered] = useState(false);
  const triggerRef = useRef(onTrigger);
  triggerRef.current = onTrigger;
  useEffect(
    () => observeFootnoteClicks(element, theme.colors.accent, (hit) => triggerRef.current(level, hit)),
    [element, theme.colors.accent, level],
  );
  const { colors } = theme;
  return (
    <View
      ref={setElement}
      {...FOOTNOTE_SCOPE}
      style={{
        paddingTop: 9,
        paddingBottom: 9,
        paddingLeft: 11,
        paddingRight: 24,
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
      {renderNote(note)}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close note"
        onPress={onClose}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={{
          position: "absolute",
          top: 3,
          right: 3,
          width: 18,
          height: 18,
          borderRadius: 4,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: hovered ? colors.surface1 : "transparent",
        }}
      >
        <Text style={{ color: hovered ? colors.foreground : colors.foregroundMuted, fontSize: 13, lineHeight: 14 }}>×</Text>
      </Pressable>
    </View>
  );
}
