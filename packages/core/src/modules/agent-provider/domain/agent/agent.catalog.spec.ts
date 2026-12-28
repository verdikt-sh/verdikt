import {
  AGENT_NAMES,
  isAgentName,
  agentDescriptionOf,
} from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import { describe, expect, it } from "vitest";

describe("agent catalog", () => {
  it("names Claude, Codex and Grok, in that order, and labels them", () => {
    expect(AGENT_NAMES).toEqual(["claude", "codex", "grok"]);
    expect(
      AGENT_NAMES.map((name) => agentDescriptionOf(name)?.shortLabel),
    ).toEqual(["Claude", "Codex", "Grok"]);
  });

  it("knows only the agents it names", () => {
    expect(isAgentName("codex")).toBe(true);
    expect(isAgentName("codx")).toBe(false);
    expect(isAgentName(null)).toBe(false);
    expect(agentDescriptionOf("codx")).toBeNull();
  });

  it("gives a step of Claude MCP servers, resumed conversations, workflows and a usage to read, and one of another agent none of them", () => {
    expect(agentDescriptionOf("claude")?.step.capabilities).toEqual([
      "mcp",
      "resume",
      "workflow",
      "usage",
    ]);
    expect(agentDescriptionOf("codex")?.step.capabilities).toEqual([]);
    expect(agentDescriptionOf("grok")?.step.capabilities).toEqual([]);
  });
});
