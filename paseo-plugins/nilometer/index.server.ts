import { type FSWatcher, watch } from "node:fs";
import { dirname, join } from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { type Desk, deskRead, deskSchema, type InboxCard, inboxWrite, SCREEN_ID } from "./shared/desk";

/** Axalon Mainframe, on this machine; it owns the desk parser and Nilometer write API. */
const MAINFRAME = "http://127.0.0.1:7070";
const WATCH_DEBOUNCE_MS = 500;

const clip = (text: string, max: number): string => {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
};

/** Strips Markdown syntax and collapses whitespace for plain-text notifications. */
function plainText(markdown: string): string {
  return markdown
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, " $1 ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~/g, "$1$2$3")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s.,;:!?)])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

function bodyLead(card: InboxCard): string {
  const blocks = card.body.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  const title = plainText(card.title);
  for (const block of blocks) {
    if (/^(```|~~~|\|)/.test(block)) continue;
    const text = plainText(block);
    if (!text || text === title) continue;
    return text;
  }
  return "";
}

function cardSummary(card: InboxCard): string {
  const parts: string[] = [];
  const blocks = card.blocks ? plainText(card.blocks) : "";
  if (blocks) parts.push(`Blocks ${blocks}`);
  const lead = bodyLead(card);
  if (lead && lead !== blocks) parts.push(lead);
  if (card.asker?.name) parts.push(`Asker: ${card.asker.name}`);
  return clip(parts.join(" · "), 500) || "New blocking inbox card.";
}

async function fetchDesk(): Promise<Desk> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10_000);
  try {
    const response = await fetch(`${MAINFRAME}/desk.json`, { signal: abort.signal }).catch(() => {
      throw new Error(`Mainframe isn't answering at ${MAINFRAME}`);
    });
    if (!response.ok) throw new Error(`Mainframe answered ${response.status} for /desk.json`);
    return deskSchema.parse(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

const blockingCardsOf = (desk: Desk): InboxCard[] =>
  desk.inbox.filter((card) => !card.settled && card.priority === "blocking");

export default function contribute(server: PluginServerContext) {
  let disposed = false;
  let seeded = false;
  const seenBlocking = new Set<string>();
  let syncing = false;
  let rerun = false;
  let debounceTimer: NodeJS.Timeout | undefined;
  let watcher: FSWatcher | undefined;

  const ensureWatcher = (desk?: Desk) => {
    if (disposed || watcher) return;
    const configured = process.env.MAINFRAME_DESK_DIR?.trim();
    const openDir = configured
      ? join(configured, "inbox/open")
      : (() => {
          const file = desk?.inbox.find((card) => !card.settled && card.file)?.file;
          return file ? dirname(file) : undefined;
        })();
    if (!openDir) return;
    try {
      watcher = watch(openDir, { persistent: false }, (_event, file) => {
        if (disposed) return;
        if (file && !file.includes(".md")) return;
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          debounceTimer = undefined;
          void syncBlocking(true);
        }, WATCH_DEBOUNCE_MS);
        debounceTimer.unref();
      });
      watcher.on("error", (error) => console.error("nilometer: inbox watcher error", error));
    } catch (error) {
      console.error(`nilometer: cannot watch ${openDir}`, error);
    }
  };

  const seedFrom = (desk: Desk) => {
    for (const card of blockingCardsOf(desk)) seenBlocking.add(card.name);
    seeded = true;
    ensureWatcher(desk);
  };

  async function syncBlocking(notify: boolean): Promise<void> {
    if (disposed) return;
    if (syncing) {
      rerun = true;
      return;
    }
    syncing = true;
    try {
      const desk = await fetchDesk().catch(() => null);
      if (disposed || !desk) return;
      ensureWatcher(desk);
      const blocking = blockingCardsOf(desk);
      if (!seeded) {
        seedFrom(desk);
        return;
      }
      for (const card of blocking) {
        if (seenBlocking.has(card.name)) continue;
        seenBlocking.add(card.name);
        if (!notify || disposed) continue;
        const title = clip(card.title ? `Nilometer · ${plainText(card.title)}` : `Nilometer · ${card.name}`, 160) || "Nilometer";
        const key = `nilometer-card:${card.name}`.slice(0, 128);
        await server.notifications.send({
          title,
          body: cardSummary(card),
          key,
          open: { type: "screen", screenId: SCREEN_ID, params: { card: card.name } },
          data: { cardId: card.name },
        }).catch((error) => console.error(`nilometer: notifying for ${card.name} failed`, error));
      }
    } finally {
      syncing = false;
      if (rerun && !disposed) {
        rerun = false;
        void syncBlocking(true);
      }
    }
  }

  // Seed existing blocking cards without notifying; derive and watch inbox/open from env or /desk.json.
  ensureWatcher();
  void syncBlocking(false);

  server.handle(deskRead, async () => {
    const desk = await fetchDesk();
    if (!seeded) seedFrom(desk);
    else ensureWatcher(desk);
    return desk;
  });
  server.handle(inboxWrite, async (input) => {
    const response = await fetch(`${MAINFRAME}/api/inbox/${encodeURIComponent(input.name)}/${input.action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ outcome: input.outcome }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) return { ok: false, name: input.name, error: body.message || body.error || `Mainframe answered ${response.status}` };
    return { ok: true, name: input.name, starred: body.starred };
  });
  return () => {
    disposed = true;
    if (debounceTimer) clearTimeout(debounceTimer);
    watcher?.close();
  };
}
