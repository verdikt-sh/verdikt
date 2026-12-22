import type {
  SnapshotScriptStep,
  SnapshotSkillStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { describe, expect, it } from "vitest";

const overrides = new ItemOverrideDomainService(
  new FlowReferenceDomainService(),
  new VariantStepDomainService(),
);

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

describe("ItemOverrideDomainService", () => {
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
      skill: "terse-plan",
      model: "haiku",
      effort: "low",
      args: "briefly",
      budget: null,
    });
    expect(
      overrides.overrideOf({ label: "deep", skill: "", model: 4, effort: "x" }),
    ).toEqual({
      skill: null,
      model: null,
      effort: null,
      args: null,
      budget: null,
    });
    expect(overrides.overrideOf("careful")).toEqual({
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
        skills: SKILLS,
      }),
    ).toBe("The item deep calls /deploy, a skill this repo does not have.");
    expect(
      overrides.problemOf({
        item: { label: "deep", effort: "extreme" },
        skills: SKILLS,
      }),
    ).toBe(
      "The item deep asks for the effort extreme, which is none of low, medium, high, xhigh, max.",
    );
  });

  it("takes an item with a known skill, a text item, no item, and any skill in a run launched before skills were recorded", () => {
    expect(
      overrides.problemOf({
        item: { label: "terse", skill: "terse-plan", effort: "low" },
        skills: SKILLS,
      }),
    ).toBeNull();
    expect(overrides.problemOf({ item: "careful", skills: SKILLS })).toBeNull();
    expect(overrides.problemOf({ item: null, skills: SKILLS })).toBeNull();
    expect(
      overrides.problemOf({
        item: { label: "deep", skill: "deploy" },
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
        skills: SKILLS,
      }),
    ).toBe("The item deep has a wrong budget: budget: minutes: is above 0.");
    expect(
      overrides.problemOf({
        item: { label: "deep", budget: { hours: 2 } },
        skills: SKILLS,
      }),
    ).toBe(
      "The item deep has a wrong budget: budget: holds minutes:, tokens: or both.",
    );
    expect(
      overrides.overrideOf({ label: "deep", budget: "1h" }).budget,
    ).toBeNull();
  });
});
