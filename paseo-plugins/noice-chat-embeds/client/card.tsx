import { useRpc } from "@getpaseo/plugin/client";
import type { PluginTheme, RpcOutput } from "@getpaseo/plugin";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Markdown, useToast } from "@getpaseo/plugin/client/ui";
import { createContext, createElement, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { type GestureResponderEvent, Image, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { z } from "zod";
import { formatNumberedFootnotes, markFootnoteLinks, readFootnotes } from "../shared/footnotes";
import { embedKind, isMarkdownPath, readEmbedAsset, readEmbedFile, settleMemo } from "../shared/preferences";
import { cardColors, slipColors } from "./card-colors";
import { FootnoteScope } from "./footnotes";
import { useWikiLinks } from "./markdown";
import { type MenuItem, type MenuPoint, PopMenu } from "./menu";
import { embedsAsLinks, parseMessage, type Piece, splitFolds } from "./parse";
import { checkSvg, svgDataUri, unescapeSvg } from "./svg";
import { hasTextSelection, pressedLink } from "./web";

export const embedCardSchema = z.object({
  original: z.string(),
  path: z.string(),
  lineStart: z.number().int().positive().optional(),
  lineEnd: z.number().int().positive().optional(),
  heading: z.string().min(1).optional(),
  /** Shown in the header in place of the original text. */
  alias: z.string().min(1).optional(),
  phase: z.enum(["streaming", "complete"]),
});

type CardData = z.output<typeof embedCardSchema>;

interface BodyProps {
  data: CardData;
  agentId: string;
  theme: PluginTheme;
  background: string;
  /** Expanded height: the window minus room for the chat header and composer. */
  bodyHeight: number;
  cardHovered: boolean;
  /** Keys this card's expanded/open state, which outlives remounts. */
  stateKey: string;
  /** Real paths of the Markdown files this card is nested in, outermost first. */
  stack: readonly string[];
}

const MONO = Platform.select({
  ios: "ui-monospace",
  web: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  default: "monospace",
});
const CODE_SIZE = 12;
const FOLDED_TEXT_HEIGHT = 12 * 17;
const FOLDED_IMAGE_HEIGHT = 240;
/** Embedded Markdown files nested this deep show their own embeds as links, as in omp's md-embed. */
const MAX_DEPTH = 2;

function fileHref(filePath: string, lineStart?: number, lineEnd?: number): string {
  const range = lineStart ? `#L${lineStart}${lineEnd && lineEnd !== lineStart ? `-L${lineEnd}` : ""}` : "";
  return `file://${encodeURI(filePath)}${range}`;
}

function lineLabel(start: number, end: number): string {
  return start === end ? `L${start}` : `L${start}-L${end}`;
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/*
 * Paseo's chat list unmounts rows scrolled out of view and mounts them again on the way back. A
 * card that came back shorter (loading, folded) than it left made the list's scroll position jump
 * and never settle. So answers, image sizes and open/folded state outlive the card, keyed per chat
 * and embed, and a card that mounts again has its final height in its first frame.
 */
const MAX_CACHED = 40;
const results = new Map<string, unknown>();
const imageSizes = new Map<string, { width: number; height: number } | "failed">();
const toggles = new Map<string, boolean>();

function remember<V>(map: Map<string, V>, key: string, value: V): void {
  map.delete(key);
  map.set(key, value);
  // Oldest first in insertion order; images are up to ~5 MB as data URIs.
  if (map.size > MAX_CACHED) map.delete(map.keys().next().value as string);
}

/** A boolean (expanded, open) that survives the card remounting. */
function useToggle(key: string): [boolean, () => void] {
  const [value, setValue] = useState(() => toggles.get(key) ?? false);
  const toggle = () => setValue((previous) => {
    remember(toggles, key, !previous);
    return !previous;
  });
  return [value, toggle];
}

/**
 * Bumped per real path when this client settles or reopens that file, so every card of it reads it
 * again. Listeners run only then: nothing runs while idle.
 */
const revisions = new Map<string, number>();
const revisionListeners = new Set<() => void>();

function subscribeRevisions(listener: () => void): () => void {
  revisionListeners.add(listener);
  return () => revisionListeners.delete(listener);
}

function bumpRevision(file: string): void {
  revisions.set(file, (revisions.get(file) ?? 0) + 1);
  for (const listener of revisionListeners) listener();
}

/**
 * Runs an RPC whenever `key` changes, or the file its answer names was settled or reopened here;
 * starts from the last answer for `key`, so a remount or a re-read doesn't pass through "loading".
 * `load` null means not wanted now. A thrown call reads as unreadable.
 */
function useRead<T>(load: (() => Promise<T>) | null, key: string): T | { status: "error"; message: string } | null {
  type Result = T | { status: "error"; message: string };
  const [result, setResult] = useState<Result | null>(() => (load ? (results.get(key) as Result | undefined) ?? null : null));
  const file = (result as { path?: unknown } | null)?.path;
  const revision = useSyncExternalStore(subscribeRevisions, () => (typeof file === "string" ? revisions.get(file) ?? 0 : 0));
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let live = true;
    const run = loadRef.current;
    setResult(run ? (results.get(key) as Result | undefined) ?? null : null);
    if (run) {
      run().then((next) => {
        remember(results, key, next);
        if (live) setResult(next);
      }).catch(() => {
        if (live) setResult({ status: "error", message: "File could not be read." });
      });
    }
    return () => { live = false; };
  }, [key, load === null, revision]);
  return result;
}

function Note({ theme, children }: { theme: PluginTheme; children: ReactNode }) {
  return <Text style={{ paddingHorizontal: 9, paddingBottom: 9, color: theme.colors.foregroundMuted, fontSize: 12 }}>{children}</Text>;
}

interface CardHeaderProps {
  theme: PluginTheme;
  original: string;
  href: string | null;
  /** Range or size, faint at the right; both header texts brighten while the card is hovered. */
  detail: string | null;
  cardHovered: boolean;
  action?: ReactNode;
  /** Makes the header row (except the side-open button) a click target, e.g. to open a folded settled slip. */
  onPress?: () => void;
  /** Label for screen readers when `onPress` is set. */
  pressLabel?: string;
  /** A slip's kind, as a word in capitals before the original text, in `color`. */
  kind?: { word: string; color: string };
  /** Leaves room at the right for the slip's emoji, which overhangs the card's top-right corner. */
  sticker?: boolean;
  /** Filled with what the open-on-the-side button does (web), for the card's menu. */
  openSideRef?: { current: (() => void) | null };
}

/** One row: the kind word, the original `![[…]]` text, the detail, an optional action, the open-on-the-side button. */
function CardHeader({ theme, original, href, detail, cardHovered, action, onPress, pressLabel, kind, sticker, openSideRef }: CardHeaderProps) {
  const [hovered, setHovered] = useState(false);
  // Paseo exposes no file-open API to plugins, so the button clicks a hidden Paseo Markdown file link.
  const linkHost = useRef<View>(null);
  const forwarding = useRef(false);
  const openSide = () => {
    // The hidden link sits inside the button's Pressable; its synthetic click must not re-trigger the press.
    if (Platform.OS !== "web" || forwarding.current) return;
    const host = linkHost.current as unknown as { querySelector(selector: string): { click(): void } | null } | null;
    forwarding.current = true;
    try {
      host?.querySelector("a")?.click();
    } finally {
      forwarding.current = false;
    }
  };
  if (openSideRef) openSideRef.current = href ? openSide : null;
  const faint = { color: theme.colors.foregroundMuted, fontFamily: MONO, fontSize: 9, lineHeight: 12, textAlign: "left" as const };
  const main = (
    <>
      {kind ? (
        <Text style={{ color: kind.color, fontSize: 9, lineHeight: 12, fontWeight: "700", letterSpacing: 0.8 }}>{kind.word.toUpperCase()}</Text>
      ) : null}
      <Text numberOfLines={1} style={{ ...faint, flex: 1, opacity: cardHovered ? 0.85 : 0.5 }} selectable={!onPress}>
        {original}
      </Text>
      {detail ? <Text numberOfLines={1} style={{ ...faint, opacity: cardHovered ? 0.7 : 0.3 }}>{detail}</Text> : null}
      {action}
    </>
  );
  return (
    <View style={{ paddingLeft: 9, paddingRight: sticker ? 30 : 4, paddingTop: 3, paddingBottom: onPress ? 3 : 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 20 }}>
        {onPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={pressLabel}
            onPress={onPress}
            style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 20 }}
          >
            {main}
          </Pressable>
        ) : (
          main
        )}
        {href ? (
          <Pressable
            {...({ title: "Open on the side" } as { title: string })}
            accessibilityRole="link"
            accessibilityLabel="Open on the side"
            accessibilityHint="Open the file in Paseo's file panel"
            aria-label="Open on the side"
            onHoverIn={() => setHovered(true)}
            onHoverOut={() => setHovered(false)}
            onPress={openSide}
            style={{
              width: 20,
              height: 20,
              borderRadius: 5,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: hovered ? theme.colors.surface2 : "transparent",
            }}
          >
            <View style={{ width: 20, height: 20, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: hovered ? theme.colors.foreground : theme.colors.foregroundMuted, fontFamily: MONO, fontSize: 12, lineHeight: 14 }}>↗</Text>
              <View ref={linkHost} pointerEvents={Platform.OS === "web" ? "none" : "auto"} style={{ position: "absolute", left: 0, top: 0, width: 20, height: 20, opacity: 0, overflow: "hidden" }}>
                <Markdown>{`[↗](${href})`}</Markdown>
              </View>
            </View>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** A small text toggle in the header row (Show page, Code, Settle). */
function HeaderToggle({ theme, label, onToggle }: { theme: PluginTheme; label: string; onToggle(event: GestureResponderEvent): void }) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onToggle}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={{ paddingHorizontal: 5, height: 20, borderRadius: 4, justifyContent: "center", backgroundColor: hovered ? theme.colors.surface2 : "transparent" }}
    >
      <Text style={{ color: hovered ? theme.colors.foreground : theme.colors.foregroundMuted, fontFamily: MONO, fontSize: 10, lineHeight: 12 }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Eight stepped strips of the card background: a fade that needs no gradient library. With `onPress`, tapping it expands the preview. */
function Fade({ background, onPress }: { background: string; onPress?: () => void }) {
  const strips = Array.from({ length: 8 }, (_, index) => (
    <View
      key={index}
      style={{ position: "absolute", left: 0, right: 0, bottom: index * 4, height: 5, backgroundColor: background, opacity: 1 - index / 8 }}
    />
  ));
  const style = { position: "absolute" as const, left: 0, right: 0, bottom: 0, height: 32 };
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel="Expand file preview" onPress={onPress} style={style}>
      {strips}
    </Pressable>
  ) : (
    <View pointerEvents="none" style={style}>{strips}</View>
  );
}

/** The footnotes of the embedded file around, for its runs, fold summaries and notes (web only). */
const FootnoteContext = createContext<ReadonlyMap<string, string> | null>(null);
const NO_NOTES: ReadonlyMap<string, string> = new Map();

/**
 * Markdown with its wiki links linked, box names through the slip boxes, starting with the box of `from`, and its
 * footnote references as links to the embedded file's notes.
 */
function LinkedMarkdown({ text, agentId, from }: { text: string; agentId: string; from?: string }) {
  const notes = useContext(FootnoteContext);
  const linked = useWikiLinks(text, true, agentId, from);
  const marked = useMemo(() => (notes?.size ? markFootnoteLinks(linked, notes) : linked), [linked, notes]);
  return <Markdown>{marked}</Markdown>;
}

interface FrameProps {
  data: CardData;
  agentId: string;
  theme: PluginTheme;
  bodyHeight: number;
  stack: readonly string[];
}

type MarkdownFrame = Omit<FrameProps, "data">;

/**
 * An embedded Markdown file's text: its folds (`splitFolds`) drawn as folds, the text between them
 * as runs. `foldKey` keys the folds' open state, which outlives remounts.
 */
function EmbeddedMarkdown({ text, foldKey, ...frame }: MarkdownFrame & { text: string; foldKey: string }) {
  const pieces = useMemo(() => splitFolds(text), [text]);
  return (
    <>
      {pieces.map((piece, index) => {
        // Paseo's Markdown drops a run's outer paragraph margins; folds in a row sit close, like list items.
        const previous = pieces[index - 1];
        const gap = !previous ? 0 : previous.kind === "fold" && piece.kind === "fold" ? 6 : 12;
        return (
          <View key={index} style={{ marginTop: gap }}>
            {piece.kind === "fold" ? (
              <Fold {...frame} fold={piece} foldKey={`${foldKey}\nfold\n${index}`} />
            ) : (
              <MarkdownRun {...frame} text={piece.text} />
            )}
          </View>
        );
      })}
    </>
  );
}

/**
 * A run of an embedded Markdown file's text with its own embeds as nested cards. `stack` already
 * ends with this file; MAX_DEPTH files deep, embeds become plain links instead.
 */
function MarkdownRun({ text, ...frame }: MarkdownFrame & { text: string }) {
  const deep = frame.stack.length >= MAX_DEPTH;
  const segments = useMemo(() => (deep ? null : parseMessage(text)), [text, deep]);
  const flat = useMemo(() => (deep ? embedsAsLinks(text) : ""), [text, deep]);
  const from = frame.stack.at(-1);
  if (!segments) return <LinkedMarkdown text={flat} agentId={frame.agentId} from={from} />;
  return (
    <>
      {segments.map((segment, index) =>
        segment.kind === "embed" ? (
          <EmbedFrame key={index} {...frame} data={{ ...segment.embed, phase: "complete" }} />
        ) : (
          <LinkedMarkdown key={index} agentId={frame.agentId} from={from} text={segment.kind === "markdown" ? segment.text : segment.kind === "agent" ? segment.url : segment.source} />
        ))}
    </>
  );
}

/** A fold: its summary row, and its body while open. Whether it was flipped outlives remounts (useToggle). */
function Fold({ fold, foldKey, ...frame }: MarkdownFrame & { fold: Extract<Piece, { kind: "fold" }>; foldKey: string }) {
  const [flipped, flip] = useToggle(foldKey);
  const open = fold.open !== flipped;
  const { colors } = frame.theme;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={(event) => {
          // A link in the summary takes the press, as in a browser's <summary>: it opens, the fold stays.
          // On web the link's click bubbles up to this row too.
          const target = event.nativeEvent.target as unknown as { closest?(selector: string): unknown } | null;
          if (Platform.OS === "web" && target?.closest?.("a")) return;
          flip();
        }}
        // Web draws the row as a <button>, which centres its text.
        style={{ flexDirection: "row", alignItems: "baseline", gap: 6, ...({ textAlign: "left" } as object) }}
      >
        <Text style={{ color: colors.foregroundMuted, fontFamily: MONO, fontSize: 12 }}>{open ? "▾" : "▸"}</Text>
        <View style={{ flex: 1 }}>
          <LinkedMarkdown text={fold.summary || "Details"} agentId={frame.agentId} from={frame.stack.at(-1)} />
        </View>
      </Pressable>
      {open ? (
        <View style={{ marginTop: 4, marginLeft: 4, paddingLeft: 9, borderLeftWidth: 1, borderLeftColor: colors.border }}>
          <EmbeddedMarkdown {...frame} text={fold.body} foldKey={foldKey} />
        </View>
      ) : null}
    </View>
  );
}

type TextRead = RpcOutput<typeof readEmbedFile> | { status: "error"; message: string } | null;

interface TextProps extends BodyProps {
  /** The file's answer, read by the frame. */
  result: TextRead;
  /** The slip's kind word and its colour. */
  kind?: { word: string; color: string };
  sticker: boolean;
}

function TextEmbed({ data, agentId, theme, background, bodyHeight, cardHovered, stateKey, stack, result, kind, sticker }: TextProps) {
  const [expanded, toggleExpanded] = useToggle(stateKey);
  const [settledOpen, toggleSettled] = useToggle(`${stateKey}\nsettled`);
  const ok = result?.status === "ok" ? result : null;
  const markdown = ok !== null && (isMarkdownPath(data.path) || isMarkdownPath(ok.path));
  // Footnote definitions leave the text: on web its references open them as popouts; phones number them at the end.
  const { body, notes } = useMemo(() => {
    if (!ok || !markdown || ok.skipFootnotes) return { body: ok?.text ?? "", notes: NO_NOTES };
    const read = readFootnotes(ok.text, ok.footnotes);
    return Platform.OS === "web" ? read : { body: formatNumberedFootnotes(read.body, read.notes), notes: NO_NOTES };
  }, [ok, markdown]);
  // A file inside itself, at any depth, is not drawn again.
  const loop = ok !== null && stack.includes(ok.path);
  const settled = ok?.settled === true && !loop;
  const foldedSettled = settled && !settledOpen;
  const detail = ok ? lineLabel(ok.lineStart, ok.lineEnd) : data.lineStart ? lineLabel(data.lineStart, data.lineEnd ?? data.lineStart) : null;
  // Measured, so a file that fits the folded height gets no toggle and no fade.
  const [contentHeight, setContentHeight] = useState(0);
  const foldable = ok !== null && !loop && !foldedSettled && contentHeight > FOLDED_TEXT_HEIGHT;

  // A memo (a Markdown file in a box's memos/) settles and reopens from its card: header buttons and a menu.
  const memo = ok?.memo === true && !loop;
  const web = Platform.OS === "web";
  const settle = useRpc(settleMemo);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const openSide = useRef<(() => void) | null>(null);
  const change = (mode: "settle" | "save" | "reopen") => {
    if (!ok || busy) return;
    const file = ok.path;
    setBusy(true);
    settle({ path: file, mode })
      .then((answer) => {
        if (answer.status === "error") return toast.error(answer.message);
        // A settled card that was opened by hand folds again once settled.
        if (mode !== "reopen" && settledOpen) toggleSettled();
        bumpRevision(file);
      })
      .catch(() => toast.error("The memo could not be changed."))
      .finally(() => setBusy(false));
  };
  const menuItems: MenuItem[] = [
    ...(settled
      ? [{ label: "Reopen", onSelect: () => change("reopen") }]
      : [
          { label: "Settle", onSelect: () => change("settle") },
          { label: "Save & settle", onSelect: () => change("save") },
        ]),
    ...(web ? [{ label: "Open on the side", onSelect: () => openSide.current?.() }] : []),
  ];
  // Shown while the mouse is over the card; phones have no hover, so always there.
  const showSettle = memo && (cardHovered || !web || busy || menu !== null);
  const contextMenu = memo && web
    ? {
        onContextMenu: (event: GestureResponderEvent & { nativeEvent: { clientX: number; clientY: number }; preventDefault(): void; stopPropagation(): void }) => {
          // A link or selected text keeps the browser's own menu.
          if (pressedLink(event) || hasTextSelection()) return;
          event.preventDefault();
          // The innermost memo card's menu only.
          event.stopPropagation();
          setMenu({ x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
        },
      }
    : null;

  const actions = (
    <>
      {!showSettle ? null : settled ? (
        <HeaderToggle theme={theme} label={busy ? "Reopening…" : "↺ Reopen"} onToggle={() => change("reopen")} />
      ) : (
        <>
          <HeaderToggle theme={theme} label={busy ? "Settling…" : "✓ Settle"} onToggle={() => change("settle")} />
          <HeaderToggle theme={theme} label="▾" onToggle={(event) => setMenu({ x: event.nativeEvent.pageX - 140, y: event.nativeEvent.pageY + 12 })} />
        </>
      )}
      {foldedSettled ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontFamily: MONO, fontSize: 10, lineHeight: 12, paddingHorizontal: 5, opacity: cardHovered ? 0.85 : 0.6 }}>
          ▸ settled
        </Text>
      ) : settled ? (
        <HeaderToggle theme={theme} label="▾ settled" onToggle={toggleSettled} />
      ) : null}
      {foldable ? <HeaderToggle theme={theme} label={expanded ? "▴ Less" : "▾ More"} onToggle={toggleExpanded} /> : null}
    </>
  );
  return (
    <View style={foldedSettled ? { opacity: cardHovered ? 0.92 : 0.68 } : undefined} {...(contextMenu as object)}>
      {menu ? <PopMenu at={menu} items={menuItems} theme={theme} onClose={() => setMenu(null)} /> : null}
      <CardHeader
        theme={theme}
        original={data.alias ?? data.original}
        href={ok ? fileHref(ok.path, ok.lineStart, ok.lineEnd) : null}
        detail={detail}
        cardHovered={cardHovered}
        action={actions}
        onPress={foldedSettled ? toggleSettled : undefined}
        pressLabel={foldedSettled ? "Open settled slip" : undefined}
        kind={kind}
        sticker={sticker}
        openSideRef={openSide}
      />
      {result?.status === "error" ? (
        <Note theme={theme}>{result.message}</Note>
      ) : loop ? (
        <Note theme={theme}>Already embedded above.</Note>
      ) : foldedSettled ? null : ok ? (
        // Not a Pressable: a press target around the text blocks selecting it (web and native).
        <View style={{ position: "relative" }}>
          <ScrollView
            scrollEnabled={expanded}
            onContentSizeChange={(_, height) => setContentHeight(height)}
            style={{ maxHeight: expanded ? bodyHeight : FOLDED_TEXT_HEIGHT }}
            contentContainerStyle={{ paddingHorizontal: 9, paddingBottom: 8 }}
          >
            {markdown ? (
              <FootnoteContext.Provider value={notes}>
                <FootnoteScope
                  notes={notes}
                  theme={theme}
                  renderNote={(note) => <LinkedMarkdown text={note} agentId={agentId} from={ok.path} />}
                >
                  <EmbeddedMarkdown text={body} agentId={agentId} theme={theme} bodyHeight={bodyHeight} stack={[...stack, ok.path]} foldKey={stateKey} />
                </FootnoteScope>
              </FootnoteContext.Provider>
            ) : (
              <Text selectable style={{ color: theme.colors.foreground, fontFamily: MONO, fontSize: CODE_SIZE, lineHeight: 17 }}>
                {ok.text}
              </Text>
            )}
          </ScrollView>
          {foldable && !expanded ? <Fade background={background} onPress={toggleExpanded} /> : null}
        </View>
      ) : (
        <Note theme={theme}>Loading file…</Note>
      )}
    </View>
  );
}

function ImageEmbed({ data, agentId, theme, bodyHeight, cardHovered, stateKey, stack }: BodyProps) {
  const read = useRpc(readEmbedAsset);
  const from = stack.at(-1);
  const assetKey = `asset\n${agentId}\n${from}\n${data.path}`;
  const result = useRead(() => read({ agentId, path: data.path, from }), assetKey);
  const ok = result?.status === "ok" ? result : null;
  const [natural, setNatural] = useState(() => imageSizes.get(assetKey) ?? null);
  const [expanded, toggleExpanded] = useToggle(stateKey);
  useEffect(() => {
    if (!ok) return;
    let live = true;
    Image.getSize(ok.body, (width, height) => {
      remember(imageSizes, assetKey, { width, height });
      if (live) setNatural({ width, height });
    }, () => {
      remember(imageSizes, assetKey, "failed");
      if (live) setNatural("failed");
    });
    return () => { live = false; };
  }, [ok?.body, assetKey]);

  const size = natural && natural !== "failed" ? natural : null;
  // Width from the height cap and the aspect ratio, never upscaled, never wider than the card
  // (maxWidth); no measuring, so the first frame already has the final height.
  const clipped = size ? size.height > FOLDED_IMAGE_HEIGHT : false;
  const width = size ? Math.min(size.width, ((expanded ? bodyHeight : FOLDED_IMAGE_HEIGHT) * size.width) / size.height) : 0;
  const detail = ok ? [size ? `${size.width}×${size.height}` : null, sizeLabel(ok.bytes)].filter(Boolean).join(" · ") : null;
  const svgOffWeb = Platform.OS !== "web" && /\.svg$/i.test(data.path);

  return (
    <>
      <CardHeader theme={theme} original={data.alias ?? data.original} href={ok ? fileHref(ok.path) : null} detail={detail} cardHovered={cardHovered} />
      {result?.status === "error" ? (
        <Note theme={theme}>{result.message}</Note>
      ) : natural === "failed" ? (
        <Note theme={theme}>{svgOffWeb ? "SVG previews need the desktop or web app." : "The image could not be shown."}</Note>
      ) : (
        <View style={{ paddingHorizontal: 9, paddingBottom: 9 }}>
          {ok && size ? (
            <Pressable
              disabled={!clipped}
              accessibilityRole={clipped ? "button" : "image"}
              accessibilityLabel={clipped ? (expanded ? "Shrink image" : "Enlarge image") : data.path}
              onPress={toggleExpanded}
            >
              <Image source={{ uri: ok.body }} resizeMode="contain" style={{ width, maxWidth: "100%", aspectRatio: size.width / size.height, borderRadius: 4 }} />
            </Pressable>
          ) : (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Loading image…</Text>
          )}
        </View>
      )}
    </>
  );
}

/**
 * HTML runs in an iframe sandboxed to scripts only: no same-origin, so the page cannot reach
 * Paseo, its storage or its session. It loads only while open; closing unloads it, so pages
 * with animations cost nothing while folded.
 */
function HtmlEmbed({ data, agentId, theme, bodyHeight, cardHovered, stateKey, stack }: BodyProps) {
  const read = useRpc(readEmbedAsset);
  const [open, toggleOpen] = useToggle(stateKey);
  const from = stack.at(-1);
  const result = useRead(open ? () => read({ agentId, path: data.path, from }) : null, `asset\n${agentId}\n${from}\n${data.path}`);
  const ok = result?.status === "ok" ? result : null;
  const web = Platform.OS === "web";

  return (
    <>
      <CardHeader
        theme={theme}
        original={data.alias ?? data.original}
        href={ok ? fileHref(ok.path) : null}
        detail={null}
        cardHovered={cardHovered}
        action={web ? <HeaderToggle theme={theme} label={open ? "▾ Hide page" : "▸ Show page"} onToggle={toggleOpen} /> : null}
      />
      {!web ? (
        <Note theme={theme}>HTML previews need the desktop or web app.</Note>
      ) : (
        <>
          {!open ? null : result?.status === "error" ? (
            <Note theme={theme}>{result.message}</Note>
          ) : ok ? (
            createElement("iframe", {
              srcDoc: ok.body,
              sandbox: "allow-scripts",
              referrerPolicy: "no-referrer",
              title: data.alias ?? data.original,
              // Pages that set no background get white, so default black text stays readable.
              style: { display: "block", width: "100%", height: bodyHeight, border: 0, background: "#fff" },
            })
          ) : (
            <Note theme={theme}>Loading page…</Note>
          )}
        </>
      )}
    </>
  );
}

function EmbedFrame({ data, agentId, theme, bodyHeight, stack }: FrameProps) {
  const kind = embedKind(data.path);
  // A text file is read here, not in TextEmbed: a slip's kind colours the frame, from the first frame of a remount on.
  const read = useRpc(readEmbedFile);
  // The embedding file, when nested: a box name is looked up in its box first.
  const from = stack.at(-1);
  const result = useRead(
    kind === "text" ? () => read({ agentId, path: data.path, lineStart: data.lineStart, lineEnd: data.lineEnd, heading: data.heading, from }) : null,
    `text\n${agentId}\n${from}\n${data.path}\n${data.lineStart}\n${data.lineEnd}\n${data.heading}`,
  );
  // A file inside itself shows only a note, so it wears no kind.
  const slip = result?.status === "ok" && !stack.includes(result.path) ? result : null;
  const settled = slip?.settled === true;
  // The agent card's colours (theme tokens, a little toward surface2), leaning toward the slip's kind.
  const colors = slipColors(theme, slip?.kind, settled);
  const cardStyle = useMemo(() => ({
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.background,
    overflow: "hidden" as const,
  }), [colors.border, colors.background]);
  const [cardHovered, setCardHovered] = useState(false);
  // Plugin rows carry no id here; the same embed text twice in one chat shares its open state.
  const stateKey = [agentId, ...stack, data.original].join("\n");
  const props: BodyProps = { data, agentId, theme, background: colors.background, bodyHeight, cardHovered, stateKey, stack };
  const emoji = slip?.emoji;
  return (
    // Hover brightens the header texts. Pointer events, not a Pressable: an outer Pressable never got hover on web.
    <View onPointerEnter={() => setCardHovered(true)} onPointerLeave={() => setCardHovered(false)} style={{ marginVertical: 5 }}>
      <View style={cardStyle}>
        {kind === "image" ? (
          <ImageEmbed {...props} />
        ) : kind === "html" ? (
          <HtmlEmbed {...props} />
        ) : (
          <TextEmbed {...props} result={result} kind={slip?.kind ? { word: slip.kind, color: colors.word } : undefined} sticker={!!emoji} />
        )}
      </View>
      {emoji ? (
        // Outside the card, which clips: it overhangs the top-right corner, as on the desk's embedded slips.
        <View pointerEvents="none" style={{ position: "absolute", top: -9, right: 6, opacity: settled ? 0.6 : 1 }}>
          <Text style={{ fontSize: 19, lineHeight: 22, textShadowColor: "rgba(0, 0, 0, 0.45)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }}>
            {emoji}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function EmbedCard({ item, agentId, theme, layout }: PluginTimelineItemProps<CardData>) {
  const { height: windowHeight } = useWindowDimensions();
  const bodyHeight = Math.max(FOLDED_TEXT_HEIGHT, windowHeight - (layout.compact ? 260 : 220));
  return <EmbedFrame data={item.data} agentId={agentId} theme={theme} bodyHeight={bodyHeight} stack={[]} />;
}

export const svgBlockSchema = z.object({ source: z.string() });

/** ```svg blocks that failed to load as an image; kept so a remounted card starts as code. */
const brokenSvgs = new Map<string, true>();

/**
 * A complete ```svg block drawn as a picture, with a Code toggle back to the source. Drawn as an
 * image: no scripts, no external loads. Size comes from the SVG itself, so the first frame has
 * the final height. Invalid, oversized or unloadable SVG shows the plain code block and a note.
 */
export function SvgBlockCard({ item, agentId, theme, layout }: PluginTimelineItemProps<z.output<typeof svgBlockSchema>>) {
  const { source } = item.data;
  const { height: windowHeight } = useWindowDimensions();
  const maxHeight = Math.max(FOLDED_TEXT_HEIGHT, windowHeight - (layout.compact ? 260 : 220));
  const background = cardColors(theme).background;
  const [cardHovered, setCardHovered] = useState(false);
  const [showCode, toggleCode] = useToggle(`${agentId}\nsvg\n${source}`);
  const [broken, setBroken] = useState(() => brokenSvgs.has(source));
  const svg = useMemo(() => unescapeSvg(source), [source]);
  const check = useMemo(() => checkSvg(svg), [svg]);
  const c = theme.colors;
  const uri = useMemo(() => check.status !== "ok" ? null : svgDataUri(svg, {
    foreground: c.foreground,
    muted: c.foregroundMuted,
    accent: c.accent,
    accentForeground: c.accentForeground,
    danger: c.statusDanger,
    warning: c.statusWarning,
    success: c.statusSuccess,
    border: c.border,
    background,
  }), [svg, check.status, c, background]);
  const code = `\`\`\`svg\n${source}\n\`\`\``;
  const note = check.status === "error" ? check.message : broken ? "SVG could not be drawn, shown as code." : null;

  if (check.status !== "ok" || !uri || note) {
    return (
      <View>
        <Markdown>{code}</Markdown>
        <Text style={{ color: c.foregroundMuted, fontSize: 12, marginTop: -2, marginBottom: 6 }}>{note}</Text>
      </View>
    );
  }
  // Natural size, never wider than the card (maxWidth) nor taller than the window.
  const width = Math.min(check.width, (maxHeight * check.width) / check.height);
  return (
    <View
      onPointerEnter={() => setCardHovered(true)}
      onPointerLeave={() => setCardHovered(false)}
      style={{ borderWidth: 1, borderColor: c.border, borderRadius: 8, backgroundColor: background, marginVertical: 5, overflow: "hidden" }}
    >
      <CardHeader
        theme={theme}
        original="svg"
        href={null}
        detail={showCode ? null : `${check.width}×${check.height}`}
        cardHovered={cardHovered}
        action={<HeaderToggle theme={theme} label={showCode ? "Picture" : "Code"} onToggle={toggleCode} />}
      />
      {showCode ? (
        <View style={{ paddingHorizontal: 9 }}>
          <Markdown>{code}</Markdown>
        </View>
      ) : (
        <View style={{ paddingHorizontal: 9, paddingBottom: 9 }}>
          <Image
            source={{ uri }}
            resizeMode="contain"
            accessibilityLabel="SVG picture"
            onError={() => {
              remember(brokenSvgs, source, true);
              setBroken(true);
            }}
            style={{ width, maxWidth: "100%", aspectRatio: check.width / check.height }}
          />
        </View>
      )}
    </View>
  );
}
