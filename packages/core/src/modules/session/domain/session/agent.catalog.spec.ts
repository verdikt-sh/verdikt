import {
  AGENT_NAMES,
  AGENTS,
  isAgentName,
  TASK_AGENT,
} from "@repo/core/modules/session/domain/session/agent.catalog";
import { describe, expect, it } from "vitest";

describe("agent catalog", () => {
  it("names Claude and Codex, in that order, and labels them", () => {
    expect(AGENT_NAMES).toEqual(["claude", "codex"]);
    expect(AGENT_NAMES.map((name) => AGENTS[name].label)).toEqual([
      "Claude",
      "Codex",
    ]);
  });

  it("knows only the agents it names", () => {
    expect(isAgentName("codex")).toBe(true);
    expect(isAgentName("codx")).toBe(false);
    expect(isAgentName(null)).toBe(false);
  });

  it("runs a task with Claude", () => {
    expect(TASK_AGENT).toBe("claude");
  });

  it("gives Claude MCP servers, resumed conversations, workflows and a usage to read, and Codex none of them", () => {
    expect(AGENTS.claude.capabilities).toEqual([
      "mcp",
      "resume",
      "workflow",
      "usage",
      "hooks",
    ]);
    expect(AGENTS.codex.capabilities).toEqual([]);
  });
});
