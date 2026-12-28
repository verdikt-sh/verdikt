import type {
  SnapshotScriptStep,
  SnapshotSkillStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import type { McpServer } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import { afterEach, describe, expect, it, vi } from "vitest";

const agents = new StepAgentDomainService();

const overrides = new ItemOverrideDomainService(
  new FlowReferenceDomainService(),
  new VariantStepDomainService(),
  agents,
);

const LINEAR: McpServer = {
  kind: "remote",
  name: "linear",
  origin: "project",
  url: "https://mcp.linear.app/mcp",
};

const SKILLS = ["implement", "terse-plan"];

const STEP_BUDGET = { minutes: 30, tokens: 400_000 };

const SAME_START = {
  keep: "artifacts" as const,
  state: [],
  budget: STEP_BUDGET,
  workspace: "shared" as const,
};

const SKILL_STEP: SnapshotSkillStep = {
  kind: "skill",
  id: "try",
  skill: "implement",
  args: null,
  transition: "goes-on",
  model: "opus",
  effort: "high",
  session: "new",
  foreach: "careful\nterse",
  variantStep: SAME_START,
  outputs: null,
  route: null,
  confirm: false,
  notify: null,
  mcp: [],
  tools: [],
  agent: null,
};

const SCRIPT_STEP: SnapshotScriptStep = {
  kind: "script",
  id: "try",
  script: {
    level: "project",
    root: "/code/platform",
    path: "scripts/try.sh",
    fingerprint: "f1",
    content: "exit 0\n",
  },
  timeoutMs: 600_000,
  transition: "goes-on",
  foreach: "careful\nterse",
  variantStep: SAME_START,
  outputs: null,
  route: null,
  secrets: [],
  confirm: false,
  notify: null,
};

const problem = (agent: string, over: Partial<SnapshotSkillStep> = {}) =>
  overrides.problemOf({
    item: { label: "deep", agent },
    step: { ...SKILL_STEP, ...over },
    skills: SKILLS,
  });

describe("ItemOverrideDomainService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the skill, model, effort and args an item object gives, and nothing from a text item or blank fields", () => {
    expect(
      overrides.overrideOf({
        label: "terse",
        skill: " terse-plan ",
        model: "haiku",
        effort: "low",
        args: "briefly",
      }),
    ).toEqual({
      agent: null,
      skill: "terse-plan",
      model: "haiku",
      effort: "low",
      args: "briefly",
      budget: null,
    });
    expect(
      overrides.overrideOf({ label: "deep", skill: "", model: 4, effort: "x" }),
    ).toEqual({
      agent: null,
      skill: null,
      model: null,
      effort: null,
      args: null,
      budget: null,
    });
    expect(overrides.overrideOf("careful")).toEqual({
      agent: null,
      skill: null,
      model: null,
      effort: null,
      args: null,
      budget: null,
    });
  });

  it("refuses an item that calls a skill the flow cannot call, or asks for an effort that does not exist", () => {
    expect(
      overrides.problemOf({
        item: { label: "deep", skill: "deploy" },
        step: SKILL_STEP,
        skills: SKILLS,
      }),
    ).toBe("The item deep calls /deploy, a skill this repo does not have.");
    expect(
      overrides.problemOf({
        item: { label: "deep", effort: "extreme" },
        step: SKILL_STEP,
        skills: SKILLS,
      }),
    ).toBe(
      "The item deep asks for the effort extreme, which is none of low, medium, high, xhigh, max, ultra, persistent.",
    );
  });

  it("takes an item with a known skill, a text item, no item, and any skill in a run launched before skills were recorded", () => {
    expect(
      overrides.problemOf({
        item: { label: "terse", skill: "terse-plan", effort: "low" },
        step: SKILL_STEP,
        skills: SKILLS,
      }),
    ).toBeNull();
    expect(
      overrides.problemOf({
        item: "careful",
        step: SKILL_STEP,
        skills: SKILLS,
      }),
    ).toBeNull();
    expect(
      overrides.problemOf({ item: null, step: SKILL_STEP, skills: SKILLS }),
    ).toBeNull();
    expect(
      overrides.problemOf({
        item: { label: "deep", skill: "deploy" },
        step: SKILL_STEP,
        skills: null,
      }),
    ).toBeNull();
  });

  it("gives a variant the budget of its item, else the budget of its step, and none to a step that plays no variants", () => {
    const step = SKILL_STEP;

    expect(overrides.budgetOf(step, "careful")).toEqual(STEP_BUDGET);
    expect(
      overrides.budgetOf(step, { label: "deep", budget: { minutes: 90 } }),
    ).toEqual({ minutes: 90, tokens: null });
    expect(
      overrides.budgetOf(step, { label: "deep", budget: { tokens: 50_000 } }),
    ).toEqual({ minutes: null, tokens: 50_000 });
    expect(
      overrides.budgetOf(
        {
          ...step,
          variantStep: {
            keep: "artifacts",
            state: [],
            budget: null,
            workspace: "shared",
          },
        },
        "careful",
      ),
    ).toBeNull();
    expect(
      overrides.budgetOf({ ...step, variantStep: null }, "careful"),
    ).toBeNull();
  });

  it("ignores the tokens of a script's budget, and gives no budget to a script whose budget only counts tokens", () => {
    const step: SnapshotStep = SCRIPT_STEP;

    expect(overrides.budgetOf(step, "careful")).toEqual({
      minutes: 30,
      tokens: null,
    });
    expect(
      overrides.budgetOf(step, { label: "deep", budget: { tokens: 50_000 } }),
    ).toBeNull();
  });

  it("refuses an item whose budget is not a whole number of minutes or tokens above 0", () => {
    expect(
      overrides.problemOf({
        item: { label: "deep", budget: { minutes: 0 } },
        step: SKILL_STEP,
        skills: SKILLS,
      }),
    ).toBe("The item deep has a wrong budget: budget: minutes: is above 0.");
    expect(
      overrides.problemOf({
        item: { label: "deep", budget: { hours: 2 } },
        step: SKILL_STEP,
        skills: SKILLS,
      }),
    ).toBe(
      "The item deep has a wrong budget: budget: holds minutes:, tokens: or both.",
    );
    expect(
      overrides.overrideOf({ label: "deep", budget: "1h" }).budget,
    ).toBeNull();
  });

  it("gives a variant the agent of its item, with that agent's default model unless the item names one", () => {
    expect(
      overrides.applied(SKILL_STEP, { label: "other", agent: "codex" }),
    ).toMatchObject({ agent: "codex", model: "default" });
    expect(
      overrides.applied(SKILL_STEP, {
        label: "other",
        agent: "codex",
        model: "gpt-6",
      }),
    ).toMatchObject({ agent: "codex", model: "gpt-6" });
    expect(
      overrides.applied(SKILL_STEP, { label: "same", agent: "claude" }),
    ).toMatchObject({ agent: "claude", model: "opus" });
    expect(overrides.applied(SKILL_STEP, "careful")).toMatchObject({
      agent: null,
      model: "opus",
    });
  });

  it("keeps the name of an agent this version does not know, never reading it as the step's", () => {
    expect(
      overrides.applied(SKILL_STEP, { label: "other", agent: "gemini" }),
    ).toMatchObject({ agent: "gemini", model: "default" });
  });

  it("counts the tokens of a variant that Codex plays, and none for Grok, by its item or by its step", () => {
    const item = { label: "other", agent: "grok" };

    expect(overrides.budgetOf(SKILL_STEP, item)).toEqual({
      minutes: 30,
      tokens: null,
    });
    expect(
      overrides.budgetOf({ ...SKILL_STEP, agent: "grok" }, "careful"),
    ).toEqual({ minutes: 30, tokens: null });
    expect(
      overrides.budgetOf({ ...SKILL_STEP, agent: "codex" }, "careful"),
    ).toEqual(STEP_BUDGET);
  });

  it("refuses an item whose agent is unknown, or is not the one of the conversation its step goes on from", () => {
    expect(problem("codex")).toBeNull();
    expect(problem("codex", { mcp: [LINEAR] })).toBeNull();
    expect(problem("codex", { agent: "codex", session: "fork" })).toBeNull();
    expect(problem("codex", { session: "fork" })).toBe(
      "The item deep runs with Codex, but its step has session: fork and goes on from a conversation of Claude.",
    );
    expect(problem("gemini")).toBe(
      "The item deep asks for the agent gemini, which is none of claude, codex, grok.",
    );
  });

  it("refuses an item whose agent cannot do what its step asks", () => {
    vi.spyOn(agents, "has").mockReturnValue(false);

    expect(problem("codex", { mcp: [LINEAR] })).toBe(
      "The item deep runs with Codex, which can't use the step's MCP servers. Agents that can: Claude, Codex and Grok.",
    );
    expect(problem("codex", { session: "fork" })).toBe(
      "The item deep runs with Codex, which can't go on from a conversation. Agents that can: Claude, Codex and Grok.",
    );
  });
});
