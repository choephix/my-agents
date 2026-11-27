import { describe, expect, it } from "vitest";
import { openAgentInput } from "./agent-link";

describe("openAgentInput", () => {
  it("sets focusHost on cross-host links when supported", () => {
    expect(openAgentInput({ agentId: "a1", serverId: "srv_remote" }, "srv_local", true)).toEqual({
      agentId: "a1",
      serverId: "srv_remote",
      focusHost: true,
    });
  });

  it("omits focusHost on same-host links so sidebar filters stay intact", () => {
    expect(openAgentInput({ agentId: "a1", serverId: "srv_local" }, "srv_local", true)).toEqual({
      agentId: "a1",
      serverId: "srv_local",
    });
  });

  it("omits focusHost when unsupported or serverId is missing", () => {
    expect(openAgentInput({ agentId: "a1", serverId: "srv_remote" }, "srv_local", false)).toEqual({
      agentId: "a1",
      serverId: "srv_remote",
    });
    expect(openAgentInput({ agentId: "a1", serverId: "srv_remote" }, "srv_local")).toEqual({
      agentId: "a1",
      serverId: "srv_remote",
    });
    expect(openAgentInput({ agentId: "a1" }, "srv_local", true)).toEqual({
      agentId: "a1",
      serverId: undefined,
    });
  });
});
