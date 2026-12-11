import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { Markdown, StreamedText } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { z } from "zod";
import { formatNumberedFootnotes, markFootnoteLinks } from "../shared/footnotes";
import { readChatRepo, resolveVaultNames } from "../shared/preferences";
import { FootnoteScope } from "./footnotes";
import { hasMath, useMath } from "./math";
import { addColorSwatches, linkIssueRefs, linkWikiLinks, vaultWikiNames } from "./parse";
import { swatch, SWATCHES } from "./web";

export const markdownSchema = z.object({
  text: z.string(),
  phase: z.enum(["streaming", "complete"]),
  /** The reply's footnote definitions this text opens; the transformer took them out of the text. */
  footnotes: z.record(z.string(), z.string()).optional(),
});

type MarkdownData = z.output<typeof markdownSchema>;

/** One lookup per chat for the whole session: a chat's folder keeps its repository. */
const repos = new Map<string, Promise<string | null>>();

/** The last box answer per chat, embedding file and set of names, so a remounted chunk starts linked; asked again on every mount. */
const vaultAnswers = new Map<string, ReadonlyMap<string, string>>();

/**
 * `text` with its wiki links as Markdown links. While `active`, box names (`[[note]]`, `[[a/map]]`) are looked
 * up in the slip boxes: first the box of `from` (the Markdown file the text comes from), then the box of the
 * chat's folder, then every box. Until the answer comes, and for names it lacks, they link as before.
 */
export function useWikiLinks(text: string, active: boolean, agentId: string, from?: string): string {
  const resolve = useRpc(resolveVaultNames);
  const names = useMemo(() => (active ? vaultWikiNames(text).join("\n") : ""), [text, active]);
  const key = names ? `${agentId}\0${from ?? ""}\0${names}` : "";
  const [paths, setPaths] = useState(() => vaultAnswers.get(key));
  useEffect(() => {
    if (!key) return;
    let live = true;
    setPaths(vaultAnswers.get(key));
    resolve({ names: names.split("\n"), agentId, ...(from === undefined ? {} : { from }) }).then((result) => {
      const next = new Map(Object.entries(result.paths));
      vaultAnswers.delete(key);
      vaultAnswers.set(key, next);
      if (vaultAnswers.size > 40) vaultAnswers.delete(vaultAnswers.keys().next().value as string);
      if (live) setPaths(next);
    }, () => {});
    return () => { live = false; };
  }, [key, resolve]);
  return useMemo(() => linkWikiLinks(text, { vaultPaths: paths }), [text, paths]);
}

/** A note of a reply's footnote: its wiki links linked, its own footnote references as links. */
function ReplyNote({ text, notes, agentId }: { text: string; notes: ReadonlyMap<string, string>; agentId: string }) {
  const linked = useWikiLinks(text, true, agentId);
  return <Markdown>{useMemo(() => markFootnoteLinks(linked, notes), [linked, notes])}</Markdown>;
}

export function MarkdownChunk({ item, agentId, theme }: PluginTimelineItemProps<MarkdownData>) {
  const { phase, footnotes } = item.data;
  const notes = useMemo(() => new Map(Object.entries(footnotes ?? {})), [footnotes]);
  // The transformer leaves wiki links to box names to this pass, which looks them up in the slip boxes.
  const text = useWikiLinks(item.data.text, phase === "complete", agentId);
  const readRepo = useRpc(readChatRepo);
  const [repo, setRepo] = useState<string | null>(null);
  const wantsRepo = phase === "complete" && linkIssueRefs(text, () => "") !== text;
  useEffect(() => {
    if (!wantsRepo) return;
    let live = true;
    let lookup = repos.get(agentId);
    if (!lookup) {
      lookup = readRepo({ agentId }).then((result) => result.url, () => null);
      repos.set(agentId, lookup);
    }
    void lookup.then((url) => {
      if (live) setRepo(url);
    });
    return () => { live = false; };
  }, [agentId, wantsRepo, readRepo]);
  // GitHub's /issues/N redirects to /pull/N when N is a pull request.
  // Footnotes after the links (which end a phrase) and before swatches: on web as links that open popouts, on phones numbered.
  const linked = useMemo(() => {
    const issues = repo && wantsRepo ? linkIssueRefs(text, (n) => `[#${n}](${repo}/issues/${n})`) : text;
    const noted = !notes.size ? issues : Platform.OS === "web" ? markFootnoteLinks(issues, notes) : formatNumberedFootnotes(issues, notes);
    return SWATCHES ? addColorSwatches(noted, swatch) : noted;
  }, [repo, text, wantsRepo, notes]);
  const mathRef = useRef<View>(null);
  useMath(mathRef, linked);
  if (phase === "streaming") return <StreamedText text={item.data.text} phase="streaming" />;
  // The wrapper is only for messages with formulas: `useMath` finds their code spans under it.
  const body = hasMath(linked) ? <View ref={mathRef}><Markdown>{linked}</Markdown></View> : <Markdown>{linked}</Markdown>;
  return (
    <FootnoteScope notes={notes} theme={theme} renderNote={(note) => <ReplyNote text={note} notes={notes} agentId={agentId} />}>
      {body}
    </FootnoteScope>
  );
}
