import type {
  DefinedRoute,
  SkillStep,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { StepChangeDomainService } from "@repo/core/modules/flow/domain/services/step-change/step-change.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { toolStep } from "@repo/core/test-utils/tool-step-testing";
import { describe, expect, it } from "vitest";

const changes = new StepChangeDomainService(new StepIdDomainService());

function skill(name: string, more: Partial<SkillStep> = {}): SkillStep {
  return {
    kind: "skill",
    id: null,
    skill: name,
    args: null,
    transition: "waits",
    model: null,
    effort: null,
    session: "new",
    foreach: null,
    keep: null,
    state: [],
    budget: null,
    workspace: "shared",
    outputs: null,
    confirm: false,
    mcp: [],
    tools: [],
    agent: null,
    notify: null,
    place: null,
    route: null,
    ...more,
  };
}

function jumpTo(id: string): DefinedRoute {
  return {
    answer: null,
    next: { kind: "jump", to: { kind: "step", id } },
    max: null,
    place: null,
  };
}

const given = (client: string) => ({
  kind: "named" as const,
  values: { client },
});

function summary(before: Step[], after: Step[]) {
  return changes
    .between({ before, after })
    .steps.map(({ id, change, linkChanged }) => ({ id, change, linkChanged }));
}

describe("StepChangeDomainService", () => {
  it("finds no change between a flow and itself, wherever its steps sit in the file", () => {
    const steps = [skill("research"), skill("implement")];
    const moved = steps.map((step) => ({
      ...step,
      place: { line: 40, column: null, excerpt: [] },
    }));

    const comparison = changes.between({ before: steps, after: moved });

    expect(comparison.steps.map(({ change }) => change)).toEqual([
      "same",
      "same",
    ]);
    expect(comparison.count).toEqual({
      added: 0,
      changed: 0,
      removed: 0,
      linksChanged: 0,
    });
  });

  it("tells an added, a changed and a removed step by their ids, removed ones where they stood", () => {
    expect(
      summary(
        [skill("research"), skill("plan"), skill("implement")],
        [
          skill("research", { args: "deeper" }),
          skill("implement"),
          skill("review"),
        ],
      ),
    ).toEqual([
      { id: "research", change: "changed", linkChanged: false },
      { id: "plan", change: "removed", linkChanged: false },
      { id: "implement", change: "same", linkChanged: false },
      { id: "review", change: "added", linkChanged: false },
    ]);
  });

  it("sees a tool step whose values or approval changed, and a skill step whose tools: did", () => {
    expect(
      summary(
        [
          toolStep("find", { given: given("Ada") }),
          toolStep("add"),
          toolStep("stats"),
          skill("review", { tools: ["clients"] }),
        ],
        [
          toolStep("find", { given: given("Bob") }),
          toolStep("add", { confirm: true }),
          toolStep("stats"),
          skill("review", { tools: ["clients", "stats"] }),
        ],
      ).map(({ id, change }) => [id, change]),
    ).toEqual([
      ["find", "changed"],
      ["add", "changed"],
      ["stats", "same"],
      ["review", "changed"],
    ]);
  });

  it("puts a removed first step before every other step", () => {
    expect(
      summary([skill("plan"), skill("implement")], [skill("implement")]),
    ).toEqual([
      { id: "plan", change: "removed", linkChanged: false },
      { id: "implement", change: "same", linkChanged: false },
    ]);
  });

  it("counts a renamed step as one removed and one added", () => {
    expect(
      summary([skill("review")], [skill("review", { id: "judge" })]),
    ).toEqual([
      { id: "review", change: "removed", linkChanged: false },
      { id: "judge", change: "added", linkChanged: false },
    ]);
  });

  it("marks the link of a step whose next: changed, apart from what the step does", () => {
    const comparison = changes.between({
      before: [skill("implement"), skill("review"), skill("ship")],
      after: [
        skill("implement", { route: jumpTo("ship") }),
        skill("review"),
        skill("ship"),
      ],
    });

    expect(comparison.steps[0]).toMatchObject({
      id: "implement",
      change: "same",
      linkChanged: true,
      next: [
        { answer: null, to: "ship", change: "added" },
        { answer: null, to: "review", change: "removed" },
      ],
    });
    expect(comparison.count).toEqual({
      added: 0,
      changed: 0,
      removed: 0,
      linksChanged: 1,
    });
  });

  it("draws the links an added step brings as added, and those of a removed step as removed", () => {
    const comparison = changes.between({
      before: [skill("plan"), skill("ship")],
      after: [skill("implement"), skill("ship")],
    });

    expect(comparison.steps.map(({ id, next }) => ({ id, next }))).toEqual([
      { id: "plan", next: [{ answer: null, to: "ship", change: "removed" }] },
      {
        id: "implement",
        next: [{ answer: null, to: "ship", change: "added" }],
      },
      { id: "ship", next: [{ answer: null, to: null, change: "same" }] },
    ]);
    expect(comparison.count).toEqual({
      added: 1,
      changed: 0,
      removed: 1,
      linksChanged: 0,
    });
  });

  it("keeps where each step stood in each file, to find its text there", () => {
    const comparison = changes.between({
      before: [skill("plan"), skill("ship")],
      after: [skill("implement"), skill("ship")],
    });

    expect(
      comparison.steps.map(({ id, before, after }) => ({ id, before, after })),
    ).toEqual([
      { id: "plan", before: 0, after: null },
      { id: "implement", before: null, after: 0 },
      { id: "ship", before: 1, after: 1 },
    ]);
  });
});
