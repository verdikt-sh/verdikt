import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { describe, expect, it } from "vitest";

const agents = new StepAgentDomainService();

describe("StepAgentDomainService", () => {
  it("reads a step that names no agent as the task's agent, Claude", () => {
    expect(agents.agentOf(null)).toBe("claude");
    expect(agents.agentOf("codex")).toBe("codex");
  });

  it("tells whether a step runs with the task's agent, one that names none included", () => {
    expect(agents.isTaskAgent(null)).toBe(true);
    expect(agents.isTaskAgent("claude")).toBe(true);
    expect(agents.isTaskAgent("codex")).toBe(false);
  });

  it("gives the agent a step runs with only when it is not the task's", () => {
    expect(agents.otherThanTask(null)).toBeNull();
    expect(agents.otherThanTask("claude")).toBeNull();
    expect(agents.otherThanTask("codex")).toBe("codex");
  });

  it("gives Claude MCP servers, resumed conversations and workflows, and Codex none of them", () => {
    expect(agents.has("claude", "mcp")).toBe(true);
    expect(agents.has("claude", "resume")).toBe(true);
    expect(agents.has("claude", "workflow")).toBe(true);
    expect(agents.has("codex", "mcp")).toBe(false);
    expect(agents.has("codex", "resume")).toBe(false);
    expect(agents.has("codex", "workflow")).toBe(false);
  });

  it("labels an agent, and names the agents that have a capability", () => {
    expect(agents.labelOf("codex")).toBe("Codex");
    expect(agents.labelsWith("mcp")).toBe("Claude");
    expect(agents.labelsWith("resume")).toBe("Claude");
  });
});
