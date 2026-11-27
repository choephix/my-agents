import type { PaseoApi } from "@getpaseo/client";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { btwAsk, btwChats, btwDismiss, btwList, btwWatch } from "./shared/btw";
import { ompProviders } from "./shared/providers";
import { BtwOutboxWatcher, btwRoot, dismissEntry, listAllChats, listEntries, markedPids, pruneOutbox, summarizeChats } from "./server/btw-outbox";
import { btwReady, isAlive, listProcesses } from "./server/omp-processes";
import { readOmpProviders } from "./server/providers";

const PRUNE_EVERY_MS = 60 * 60_000;

export default function contribute(server: PluginServerContext) {
  const root = btwRoot();
  const outboxWatcher = new BtwOutboxWatcher(root);
  // Chats keep their workspace; only found ones are cached, so a missing agent is retried.
  const workspaceIds = new Map<string, string>();

  async function resolveWorkspace(paseo: PaseoApi, agentId: string): Promise<string | undefined> {
    const cached = workspaceIds.get(agentId);
    if (cached) return cached;
    const found = await paseo.agents.ref(agentId).refresh().catch(() => undefined);
    if (!found || found.agent.archivedAt || !found.agent.workspaceId) return undefined;
    workspaceIds.set(agentId, found.agent.workspaceId);
    return found.agent.workspaceId;
  }

  server.handle(btwWatch, (_input, { paseo, push, signal }) => {
    let chain = Promise.resolve();
    let lastSent: string | undefined;
    const send = () => {
      if (signal.aborted) return;
      chain = chain
        .then(async () => {
          if (signal.aborted) return;
          const chats = [];
          const allEntries = [];
          for (const chat of await listAllChats(root)) {
            const workspaceId = await resolveWorkspace(paseo, chat.agentId);
            if (!workspaceId) continue;
            chats.push({ agentId: chat.agentId, workspaceId, entries: chat.entries });
            allEntries.push(...chat.entries);
          }
          outboxWatcher.scheduleStaleCheck(allEntries);
          if (signal.aborted) return;
          const serialized = JSON.stringify(chats);
          if (serialized === lastSent) return;
          await push({ chats });
          lastSent = serialized;
        })
        .catch((error: unknown) => {
          if (!signal.aborted) console.error("[noice-omp-slash-aliases] /btw push failed", error);
        });
    };
    const unsubscribe = outboxWatcher.onChange(send);
    signal.addEventListener("abort", unsubscribe, { once: true });
    send();
  });

  server.handle(btwChats, async (_input, { paseo }) => {
    const chats = [];
    for (const summary of await summarizeChats(root)) {
      const workspaceId = await resolveWorkspace(paseo, summary.agentId);
      if (!workspaceId) continue;
      chats.push({ ...summary, workspaceId });
    }
    return { chats };
  });

  server.handle(btwList, async ({ agentId }) => ({ entries: await listEntries(root, agentId) }));

  server.handle(ompProviders, async () => ({ providers: await readOmpProviders() }));

  server.handle(btwAsk, async ({ agentId, question }, { paseo }) => {
    const found = await paseo.agents.ref(agentId).refresh();
    if (!found || found.agent.archivedAt) throw new Error("This chat is no longer available.");
    if (!(await readOmpProviders()).includes(found.agent.provider)) throw new Error("/btw works only in OMP chats.");
    if (!btwReady(await listProcesses(), agentId, await markedPids(root, agentId))) {
      throw new Error("This OMP agent started before /btw was installed. Reload or restart the agent, then ask again.");
    }
    // /follow-up is Paseo's out-of-band path: it never cancels a running reply.
    await paseo.agents.ref(agentId).send(`/follow-up /btw ${question}`);
    return {};
  });

  server.handle(btwDismiss, async ({ agentId, id }) => {
    await dismissEntry(root, agentId, id);
    outboxWatcher.notify();
    return {};
  });

  const prune = () =>
    void pruneOutbox(root, isAlive)
      .then(() => outboxWatcher.notify())
      .catch(error => console.error("/btw outbox prune failed", error));
  prune();
  const timer = setInterval(prune, PRUNE_EVERY_MS);
  return () => {
    clearInterval(timer);
    outboxWatcher.close();
  };
}
