import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { describe, expect, it } from "vitest";

const agents = new StepAgentDomainService();

describe("StepAgentDomainService", () => {
  it("reads a step kept without an agent as Claude's, the only agent there was", () => {
    expect(agents.agentOf(null)).toBe("claude");
    expect(agents.agentOf("codex")).toBe("codex");
  });

  it.each([
    { agent: "claude", model: "opus", has: true },
    { agent: "claude", model: "gpt-6-astra", has: false },
    { agent: "codex", model: "gpt-6-astra", has: true },
    { agent: "codex", model: "opus", has: false },
    { agent: "grok", model: "claude-opus-5-6", has: false },
    { agent: "grok", model: "a-model-nobody-knows", has: true },
  ])("tells whether $agent can play the model $model", (tried) => {
    expect(agents.hasModel(tried.agent, tried.model)).toBe(tried.has);
  });

  it("gives a step the model of the flow only when the agent that plays it has it", () => {
    const unnamed = { agent: null, model: null };

    expect(
      agents.modelOf(unnamed, {
        agent: "claude",
        model: "sonnet",
        flowModel: "opus",
      }),
    ).toBe("opus");
    expect(
      agents.modelOf(unnamed, {
        agent: "codex",
        model: "gpt-6-astra",
        flowModel: "opus",
      }),
    ).toBe("gpt-6-astra");
  });

  it("gives every agent MCP servers and conversations, Claude alone workflows, and Grok no tokens to count", () => {
    for (const agent of ["claude", "codex", "grok"] as const) {
      expect(agents.has(agent, "mcp")).toBe(true);
      expect(agents.has(agent, "resume")).toBe(true);
      expect(agents.has(agent, "workflow")).toBe(agent === "claude");
      expect(agents.has(agent, "usage")).toBe(agent !== "grok");
    }
  });

  it("labels an agent, and names the agents that have a capability", () => {
    expect(agents.labelOf("codex")).toBe("Codex");
    expect(agents.labelsWith("mcp")).toBe("Claude, Codex and Grok");
    expect(agents.labelsWith("workflow")).toBe("Claude");
  });
});
