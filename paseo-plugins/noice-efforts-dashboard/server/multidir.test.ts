import type { PaseoApi } from "@getpaseo/client";
import type { PluginHandlerContext, PluginSettings } from "@getpaseo/plugin/server";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { effortDirsOf, type folderSettings } from "../shared/settings";
import { BindingStore } from "./bindings";
import { EffortsService, transcriptOf } from "./efforts";
import { commits, effortChanges } from "./git";
import { rootNames, rootParts, rootsFor, scanRoot } from "./scan";
import { suggest, type SuggestRoot } from "./suggest";

// Synthetic fixtures: one folder (`acme`) holding both `.scratch` and `.slipbox/efforts`.

const temps: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "efforts-multidir-")));
  temps.push(dir);
  return dir;
}
afterAll(async () => {
  for (const dir of temps) await rm(dir, { recursive: true, force: true });
});

const DIRS = [".scratch", ".slipbox/efforts"];

async function effort(root: string, slug: string, map = `# ${slug}\n`): Promise<void> {
  await mkdir(path.join(root, slug), { recursive: true });
  await writeFile(path.join(root, slug, "map.md"), map);
}

/** `acme/.scratch/{alpha}` and `acme/.slipbox/efforts/{alpha,beta-launch}`. */
async function project() {
  const dir = await tempDir();
  const acme = path.join(dir, "acme");
  const scratch = path.join(acme, ".scratch");
  const slip = path.join(acme, ".slipbox", "efforts");
  await effort(scratch, "alpha");
  await effort(slip, "alpha");
  await effort(slip, "beta-launch", "# Beta launch\n\nStatus: delivery\n\n## Destination\n\nShip the beta.\n");
  return { dir, acme, scratch, slip };
}

type FolderSettings = PluginSettings<(typeof folderSettings)["schema"]>;
function settings(values: { effortDirs?: string[]; extraFolders?: string[] } = {}): FolderSettings {
  return {
    read: async () => ({
      status: "ready",
      revision: "1",
      values: { effortDirs: DIRS, extraFolders: [], excludedFolders: [], showHeaderButton: true, commitsShown: 30, ...values },
    }),
  } as unknown as FolderSettings;
}

function context(workspaces: object[], agents: object[] = []): PluginHandlerContext {
  const page = (entries: object[]) => async () => ({ entries, pageInfo: { hasMore: false, nextCursor: null } });
  return { paseo: { workspaces: { list: page(workspaces) }, agents: { list: page(agents) } } as unknown as PaseoApi };
}

function workspace(id: string, name: string, dir: string) {
  return { id, title: name, name, projectId: "prj", projectDisplayName: path.basename(dir), projectRootPath: dir, workspaceDirectory: dir, archivingAt: null, internal: false };
}

describe("effortDirsOf", () => {
  it("cleans entries, drops unsafe ones, dedupes, and falls back to .scratch", () => {
    expect(effortDirsOf([" .scratch ", "./.slipbox/efforts/", ".slipbox//efforts", ".scratch"])).toEqual([".scratch", ".slipbox/efforts"]);
    expect(effortDirsOf(["/etc", "~/notes", "../up", "a/../b", "C:\\x", "", " ", "."])).toEqual([".scratch"]);
    expect(effortDirsOf([])).toEqual([".scratch"]);
    expect(effortDirsOf(["docs\\efforts"])).toEqual(["docs/efforts"]);
  });
});

describe("effort folder paths", () => {
  it("splits a root at the longest configured effort folder", () => {
    expect(rootParts("/w/acme/.slipbox/efforts", DIRS)).toEqual({ base: "/w/acme", dir: ".slipbox/efforts", label: "acme" });
    expect(rootParts("/w/acme/.scratch", DIRS)).toEqual({ base: "/w/acme", dir: ".scratch", label: "acme" });
    // Not a configured folder: the last segment is the effort folder.
    expect(rootParts("/w/notes/efforts", DIRS)).toEqual({ base: "/w/notes", dir: "efforts", label: "notes" });
  });

  it("names a second effort folder of the same owner after its folder", () => {
    const names = rootNames(["/w/acme/.slipbox/efforts", "/w/acme/.scratch", "/w/other/.slipbox/efforts"], DIRS);
    expect(names.get("/w/acme/.scratch")).toBe("acme");
    expect(names.get("/w/acme/.slipbox/efforts")).toBe("acme · .slipbox/efforts");
    expect(names.get("/w/other/.slipbox/efforts")).toBe("other");
  });

  it("resolves Extra folders to every effort folder inside, or the folder itself", async () => {
    const { dir, scratch, slip } = await project();
    expect(await rootsFor(path.join(dir, "acme"), dir, DIRS)).toEqual([scratch, slip]);
    expect(await rootsFor("~/acme/.slipbox/efforts/", dir, DIRS)).toEqual([slip]);
    // `.slipbox/efforts` isn't configured: the folder holding it has none, but listing `efforts` itself works.
    expect(await rootsFor(path.join(dir, "acme", ".slipbox"), dir, [".scratch"])).toEqual([]);
    expect(await rootsFor(slip, dir, [".scratch"])).toEqual([slip]);
    expect(await rootsFor(path.join(dir, "missing"), dir, DIRS)).toEqual([]);
    expect(await rootsFor("relative/path", dir, DIRS)).toEqual([]);
  });
});

describe("EffortsService with several effort folders", () => {
  it("lists both folders of one workspace and suggests from the folder a chat names", async () => {
    const { dir, acme, scratch, slip } = await project();
    await mkdir(path.join(acme, ".artifacts", "beta-launch"), { recursive: true });
    await writeFile(path.join(acme, ".artifacts", "beta-launch", "shot.png"), "png");
    const chat = path.join(dir, "chat.jsonl");
    await writeFile(chat, `read ${slip}/alpha/map.md\nedit .slipbox/efforts/alpha/issues/01.md\nsee .slipbox/efforts/alpha/notes.md\nold .scratch/alpha/map.md\n`);
    const service = new EffortsService(new BindingStore(path.join(dir, "bindings.json")), settings());
    service.invalidateAgents();
    const agents = [
      { agent: { workspaceId: "wks_1", updatedAt: new Date().toISOString(), title: "Planning", cwd: acme, provider: "omp", persistence: { provider: "omp", nativeHandle: chat } } },
    ];

    const result = await service.overview({}, context([workspace("wks_1", "Unrelated", acme)], agents));
    if ("unchanged" in result) throw new Error("expected an overview");
    expect(result.roots.map(({ root, label, dir, name }) => ({ root, label, dir, name })).sort((a, b) => a.dir.localeCompare(b.dir))).toEqual([
      { root: scratch, label: "acme", dir: ".scratch", name: "acme" },
      { root: slip, label: "acme", dir: ".slipbox/efforts", name: "acme · .slipbox/efforts" },
    ]);
    const info = result.workspaces[0];
    expect(info.roots).toEqual([scratch, slip]);
    // 3 mentions of `.slipbox/efforts/alpha/` beat 1 of `.scratch/alpha/`: the same slug, the other folder.
    expect(info.suggestion).toMatchObject({ root: slip, slug: "alpha", source: "transcripts" });

    const detail = await service.detail({ root: slip, slug: "beta-launch" });
    if ("unchanged" in detail) throw new Error("expected a detail");
    expect(detail.displayPath).toBe("acme/.slipbox/efforts/beta-launch");
    expect(detail.docs.find((doc) => doc.kind === "artifacts")?.files.map((file) => file.name)).toEqual(["shot.png"]);
    expect((await service.read({ root: slip, slug: "beta-launch", rel: ".artifacts/shot.png" })).text).toBe("png");

    const found = await service.search({ query: "beta", roots: [slip] }, context([]));
    expect(found.efforts.map((summary) => summary.key)).toEqual([path.join(slip, "beta-launch")]);
  });

  it("guards roots by configured effort folders before any overview", async () => {
    const { dir, acme, slip, scratch } = await project();
    await effort(path.join(acme, "docs"), "gamma");
    const fresh = () => new EffortsService(new BindingStore(path.join(dir, "bindings.json")), settings());
    await expect(fresh().detail({ root: slip, slug: "beta-launch" })).resolves.toMatchObject({ displayPath: "acme/.slipbox/efforts/beta-launch" });
    await expect(fresh().detail({ root: path.join(acme, "docs"), slug: "gamma" })).rejects.toThrow(/Not an effort folder/);
    // Named like an effort folder but not its own real path.
    await mkdir(path.join(dir, "alias"));
    await symlink(path.join(acme, "docs"), path.join(dir, "alias", ".scratch"));
    await expect(fresh().detail({ root: path.join(dir, "alias", ".scratch"), slug: "gamma" })).rejects.toThrow(/Not an effort folder/);

    const scratchOnly = () => new EffortsService(new BindingStore(path.join(dir, "bindings.json")), settings({ effortDirs: [".scratch"] }));
    await expect(scratchOnly().detail({ root: slip, slug: "alpha" })).rejects.toThrow(/Not an effort folder/);
    await expect(scratchOnly().detail({ root: scratch, slug: "alpha" })).resolves.toBeTruthy();
    const listed = new EffortsService(new BindingStore(path.join(dir, "bindings.json")), settings({ effortDirs: [".scratch"], extraFolders: [slip] }));
    await expect(listed.detail({ root: slip, slug: "alpha" })).resolves.toBeTruthy();
  });

  it("keeps the binding shape for either folder", async () => {
    const { dir, slip } = await project();
    const store = new BindingStore(path.join(dir, "bindings.json"));
    await new EffortsService(store, settings()).bind({ workspaceId: "wks_1", target: { kind: "effort", root: slip, slug: "alpha" } });
    expect(Object.keys((await store.all()).wks_1 ?? {}).sort()).toEqual(["at", "kind", "root", "slug"]);
  });
});

describe("suggest across effort folders", () => {
  async function roots() {
    const { dir, acme, scratch, slip } = await project();
    const list: SuggestRoot[] = [
      { root: scratch, dir: ".scratch", scans: await scanRoot(scratch), shared: false },
      { root: slip, dir: ".slipbox/efforts", scans: await scanRoot(slip), shared: true },
    ];
    return { dir, acme, scratch, slip, list };
  }

  it("counts [[efforts/<slug>]] wikilinks for an efforts folder", async () => {
    const { dir, acme, slip, list } = await roots();
    const chat = path.join(dir, "wiki.jsonl");
    await writeFile(chat, "[[efforts/beta-launch/map]] and [[efforts/beta-launch]] and [[efforts/beta-launch|beta]]\n");
    const result = await suggest({ workspace: { name: "zzz", dir: acme }, roots: list, effortDirs: DIRS, transcripts: [{ title: "Memo", file: chat }] });
    expect(result).toMatchObject({ root: slip, slug: "beta-launch", source: "transcripts", reason: "why: named 3× in “Memo” chat" });
  });

  it("reads an Antigravity transcript.jsonl", async () => {
    const { dir, acme, slip, list } = await roots();
    const logs = path.join(dir, "brain", "conv-1", ".system_generated", "logs");
    await mkdir(logs, { recursive: true });
    const lines = [1, 2, 3].map((step) =>
      JSON.stringify({ step, type: "tool_call", content: `view_file ${acme}/.slipbox/efforts/beta-launch/issues/0${step}.md` }),
    );
    await writeFile(path.join(logs, "transcript.jsonl"), `${lines.join("\n")}\n`);
    const result = await suggest({
      workspace: { name: "zzz", dir: acme },
      roots: list,
      effortDirs: DIRS,
      transcripts: [{ title: null, file: path.join(logs, "transcript.jsonl") }],
    });
    expect(result).toMatchObject({ root: slip, slug: "beta-launch", source: "transcripts" });
  });

  it("follows .omp/RULES.md to the folder it names", async () => {
    const { acme, slip, list } = await roots();
    await mkdir(path.join(acme, ".omp"), { recursive: true });
    await writeFile(path.join(acme, ".omp", "RULES.md"), "Work in .slipbox/efforts/alpha/map.md\n");
    expect(await suggest({ workspace: { name: "zzz", dir: acme }, roots: list, effortDirs: DIRS, transcripts: [] })).toMatchObject({
      root: slip,
      slug: "alpha",
      source: "rules",
    });
  });

  it("matches the workspace name in any folder and falls back to newest only in unshared folders", async () => {
    const { acme, scratch, slip, list } = await roots();
    expect(await suggest({ workspace: { name: "Beta Launch", dir: acme }, roots: list, effortDirs: DIRS, transcripts: [] })).toMatchObject({
      root: slip,
      slug: "beta-launch",
      source: "name",
    });
    expect(await suggest({ workspace: { name: "zzz", dir: acme }, roots: list, effortDirs: DIRS, transcripts: [] })).toMatchObject({
      root: scratch,
      slug: "alpha",
      source: "newest",
      reason: "why: newest files in this workspace's .scratch",
    });
    const shared = list.map((root) => ({ ...root, shared: true }));
    expect(await suggest({ workspace: { name: "zzz", dir: acme }, roots: shared, effortDirs: DIRS, transcripts: [] })).toBeNull();
  });
});

describe("transcriptOf for Antigravity", () => {
  const brain = (id: string) => path.join(homedir(), ".gemini", "antigravity-cli", "brain", id, ".system_generated", "logs", "transcript.jsonl");
  const entry = (persistence: object, provider = "antigravity") =>
    ({ agent: { provider, cwd: "/w/acme", title: null, persistence } }) as unknown as Parameters<typeof transcriptOf>[0];

  it.each([
    ["persisted sessionId", { provider: "antigravity", metadata: { pluginProviderPersistence: { version: 1, data: { sessionId: "abc-1" } } } }, "abc-1"],
    ["persisted conversationId", { provider: "antigravity", metadata: { pluginProviderPersistence: { version: 1, data: { conversationId: "abc-2" } } } }, "abc-2"],
    ["plugin: sessionId", { provider: "antigravity", sessionId: 'plugin:{"version":1,"data":{"sessionId":"abc-3"}}' }, "abc-3"],
    ["plugin: conversationId", { provider: "antigravity", sessionId: 'plugin:{"version":1,"data":{"conversationId":"abc-4"}}' }, "abc-4"],
    ["plain sessionId", { sessionId: "abc-5" }, "abc-5"],
  ])("finds the brain transcript from a %s", (_, persistence, id) => {
    expect(transcriptOf(entry(persistence))).toBe(brain(id));
  });

  it.each([
    ["broken plugin JSON", { provider: "antigravity", sessionId: "plugin:{oops" }],
    ["traversal", { provider: "antigravity", metadata: { pluginProviderPersistence: { data: { sessionId: "../../etc" } } } }],
    ["dot-dot", { provider: "antigravity", sessionId: 'plugin:{"data":{"conversationId":".."}}' }],
    ["slash", { provider: "antigravity", sessionId: "a/b" }],
    ["no id", { provider: "antigravity" }],
    ["non-string id", { provider: "antigravity", metadata: { pluginProviderPersistence: { data: { sessionId: 42 } } } }],
  ])("returns null for %s", (_, persistence) => {
    expect(transcriptOf(entry(persistence))).toBeNull();
  });

  it("leaves other providers' plain session ids alone", () => {
    expect(transcriptOf(entry({ provider: "codex", sessionId: "abc" }, "codex"))).toBeNull();
  });
});

describe("git for a nested effort folder repo", () => {
  it("reads status and log from the repo holding the effort folder, not the outer one", async () => {
    const { acme, slip } = await project();
    const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...args], { stdio: "pipe" });
    const box = path.join(acme, ".slipbox");
    git(acme, "init", "-q");
    git(box, "init", "-q");
    git(box, "add", "-A");
    git(box, "commit", "-q", "-m", "box");
    await writeFile(path.join(slip, "beta-launch", "map.md"), "# Beta launch\n\nchanged\n");
    const effortDir = path.join(slip, "beta-launch");
    const changes = await effortChanges(effortDir, slip);
    expect(changes?.top).toBe(box);
    expect(changes?.changes.map((change) => [change.rel, change.kind])).toEqual([["map.md", "modified"]]);
    expect((await commits(box, effortDir)).map((commit) => commit.subject)).toEqual(["box"]);
  });
});
