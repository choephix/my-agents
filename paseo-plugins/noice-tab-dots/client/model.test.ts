import { describe, expect, test } from "vitest";
import { type AgentInfo, isLightText, rowDots, unreadList, unreadListKey, withWorkingSubagents } from "./model";

const tab = (id: string, extra: Partial<AgentInfo> = {}): AgentInfo => ({
  id, workspaceId: "wks_1", parentId: null, tangent: false, title: id, status: "idle", requiresAttention: false,
  attentionReason: null, pendingPermissions: 0, waitingOn: 0, at: "2026-10-20T10:00:00.000Z", ...extra,
});
const mapOf = (...agents: AgentInfo[]) => new Map(agents.map((agent) => [agent.id, agent]));

describe("unreadListKey", () => {
  // The phone skips agent updates whose key is unchanged, so an equal key must mean an equal
  // list in every mode; otherwise a visible change would be dropped.
  const before = mapOf(
    tab("read"),
    tab("unread", { requiresAttention: true, attentionReason: "finished" }),
    tab("running", { status: "running" }),
    tab("child", { parentId: "running", requiresAttention: true, attentionReason: "finished" }),
    tab("helper", { parentId: "unread" }),
  );
  const change = (id: string, extra: Partial<AgentInfo>) => new Map(before).set(id, { ...before.get(id)!, ...extra });
  const lists = (agents: Map<string, AgentInfo>) =>
    JSON.stringify((["unread", "unread-running", "all"] as const).map((show) => unreadList(agents, show)));

  test.each([
    ["a sub-agent update", change("child", { at: "2026-10-20T11:00:00.000Z", title: "new" })],
    ["a read tab's timestamp", change("read", { at: "2026-10-20T11:00:00.000Z" })],
  ])("ignores %s, and the lists agree", (_name, after) => {
    expect(unreadListKey(after)).toBe(unreadListKey(before));
    expect(lists(after)).toBe(lists(before));
  });

  test.each([
    ["a running tab's timestamp", change("running", { at: "2026-10-20T11:00:00.000Z" })],
    ["an unread tab's title", change("unread", { title: "renamed" })],
    ["a tab being read", change("unread", { requiresAttention: false, attentionReason: null })],
    ["a tab starting to run", change("read", { status: "running" })],
    ["a sub-agent of a listed tab starting to work", change("helper", { status: "running" })],
  ])("notices %s", (_name, after) => {
    expect(unreadListKey(after)).not.toBe(unreadListKey(before));
  });
});

describe("sub-agents still working", () => {
  const finished = { requiresAttention: true, attentionReason: "finished" };
  /** The tab's dot state in mode `show`; undefined when it gets no dot. */
  const stateOf = (agents: Map<string, AgentInfo>, id: string, show: "unread" | "unread-running" | "all" = "all") =>
    rowDots([agents.get(id)!], show, 8, "waiting", withWorkingSubagents(agents)).dots[0]?.state;

  test("a read tab with a running child is running", () => {
    expect(stateOf(mapOf(tab("root"), tab("kid", { parentId: "root", status: "running" })), "root")).toBe("running");
  });

  test("an unread finished tab with a running child is running, not waiting on you", () => {
    const agents = mapOf(tab("root", finished), tab("kid", { parentId: "root", status: "running" }));
    expect(stateOf(agents, "root")).toBe("running");
    expect(stateOf(agents, "root", "unread")).toBeUndefined();
    expect(unreadList(agents, "unread")).toEqual([]);
    expect(stateOf(agents, "root", "unread-running")).toBe("running");
    expect(unreadList(agents, "unread-running").map((entry) => [entry.agentId, entry.state])).toEqual([["root", "running"]]);
  });

  test("a running grandchild marks the root through an idle child", () => {
    const agents = mapOf(tab("root"), tab("kid", { parentId: "root" }), tab("grandkid", { parentId: "kid", status: "running" }));
    expect(stateOf(agents, "root")).toBe("running");
  });

  test("a finished tab still waiting on background work is running; permission still wins", () => {
    expect(stateOf(mapOf(tab("root", { ...finished, waitingOn: 2 })), "root")).toBe("running");
    expect(stateOf(mapOf(tab("root", { pendingPermissions: 1, waitingOn: 2 })), "root")).toBe("permission");
  });

  test("an initializing child counts as working", () => {
    expect(stateOf(mapOf(tab("root"), tab("kid", { parentId: "root", status: "initializing" })), "root")).toBe("running");
  });

  test("a child in another workspace marks its parent and keeps its own dot", () => {
    const agents = mapOf(tab("root"), tab("kid", { parentId: "root", workspaceId: "wks_2", status: "running" }));
    expect(stateOf(agents, "root")).toBe("running");
    expect(unreadList(agents, "unread-running").map((entry) => entry.agentId).sort()).toEqual(["kid", "root"]);
  });

  test.each([
    ["error", { status: "error", ...finished }],
    ["permission", { pendingPermissions: 1 }],
  ] as const)("a tab in %s keeps it despite a running child", (state, extra) => {
    expect(stateOf(mapOf(tab("root", extra), tab("kid", { parentId: "root", status: "running" })), "root")).toBe(state);
  });

  test("a /side tangent marks nobody above it", () => {
    const runningTangent = mapOf(tab("root", finished), tab("side", { parentId: "root", tangent: true, status: "running" }));
    expect(stateOf(runningTangent, "root")).toBe("finished");
    const belowTangent = mapOf(
      tab("root"),
      tab("side", { parentId: "root", tangent: true }),
      tab("deep", { parentId: "side", status: "running" }),
    );
    expect(stateOf(belowTangent, "root")).toBe("read");
  });

  test("a parent cycle ends", () => {
    const agents = mapOf(tab("a", { parentId: "b", status: "running" }), tab("b", { parentId: "a" }));
    expect([...withWorkingSubagents(agents)].sort()).toEqual(["a", "b"]);
  });
});

describe("isLightText", () => {
  // Plugin themes may use short hex (Paseo's own fixtures use "#fff"); the phone's running-dot
  // colour used to read "#fff" as dark text and pick the light-theme blue on dark themes.
  test.each([
    ["#fff", true],
    ["#FFFFFF", true],
    ["#f9f8fbcc", true],
    ["rgb(249, 248, 251)", true],
    ["rgba(250, 250, 250, 0.9)", true],
    ["#000", false],
    ["#1a1a1e", false],
    ["rgb(26, 26, 30)", false],
  ])("%s → %s", (color, light) => {
    expect(isLightText(color)).toBe(light);
  });
});
