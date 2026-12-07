import { STEP_DONE_INSTRUCTION } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowChoices,
  FlowDefinition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { describe, expect, it } from "vitest";

const TOOLBAR: FlowChoices = {
  model: "sonnet",
  effort: "medium",
  permissionMode: "accept-edits",
};

const SHIP: FlowDefinition = {
  description: null,
  model: "opus",
  effort: null,
  permissions: null,
  steps: [
    {
      kind: "skill",
      skill: "research",
      transition: "goes-on",
      model: "haiku",
      effort: "high",
    },
    {
      kind: "skill",
      skill: "implement",
      transition: "waits",
      model: null,
      effort: null,
    },
  ],
};

function flow(
  name: string,
  {
    definition,
    problem = null,
  }: { definition: FlowDefinition; problem?: string | null },
): Flow {
  return {
    ref: { level: "project", repoPath: "/code/platform", name },
    file: `${name}.yaml`,
    definition,
    problem:
      problem === null
        ? null
        : { reason: problem, cause: null, place: null, step: 1, files: null },
  };
}

const expansion = new FlowExpansionDomainService();

describe("FlowExpansionDomainService", () => {
  it("turns a flow token and its argument into the first step, titled by the argument", () => {
    const launch = expansion.expanded({
      prompt: "/ship add a button\nto the toolbar",
      flows: [flow("ship", { definition: SHIP })],
      choices: TOOLBAR,
    });

    expect(launch).toEqual({
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      argument: "add a button\nto the toolbar",
      title: "add a button\nto the toolbar",
      permissionMode: "accept-edits",
      flow: {
        name: "ship",
        argument: "add a button\nto the toolbar",
        steps: [
          {
            skill: "research",
            transition: "goes-on",
            model: "haiku",
            effort: "high",
          },
          {
            skill: "implement",
            transition: "waits",
            model: "opus",
            effort: "medium",
          },
        ],
      },
      first: {
        index: 0,
        prompt: "/research add a button\nto the toolbar",
        model: "haiku",
        effort: "high",
        instruction: STEP_DONE_INSTRUCTION,
      },
    });
  });

  it("titles a run with no argument by its token, and calls the skill alone", () => {
    const launch = expansion.expanded({
      prompt: "  /ship  ",
      flows: [flow("ship", { definition: SHIP })],
      choices: TOOLBAR,
    });

    expect(launch?.title).toBe("/ship");
    expect(launch?.argument).toBe("");
    expect(launch?.first.prompt).toBe("/research");
  });

  it("takes the step's settings, then the flow's, then the toolbar's", () => {
    const launch = expansion.expanded({
      prompt: "/ship",
      flows: [
        flow("ship", { definition: { ...SHIP, model: null, effort: "low" } }),
      ],
      choices: TOOLBAR,
    });

    expect(
      launch?.flow.steps.map(({ model, effort }) => [model, effort]),
    ).toEqual([
      ["haiku", "high"],
      ["sonnet", "low"],
    ]);
  });

  it("gives no instruction to a step that waits for you", () => {
    expect(
      expansion.stepStart(
        {
          name: "ship",
          argument: "x",
          steps: [
            {
              skill: "implement",
              transition: "waits",
              model: "opus",
              effort: "max",
            },
          ],
        },
        0,
      ),
    ).toEqual({
      index: 0,
      prompt: "/implement x",
      model: "opus",
      effort: "max",
      instruction: null,
    });
  });

  it("maps the flow's default permissions to the session's own mode, and keeps the others", () => {
    const own = expansion.expanded({
      prompt: "/ship",
      flows: [
        flow("ship", { definition: { ...SHIP, permissions: "default" } }),
      ],
      choices: TOOLBAR,
    });
    const auto = expansion.expanded({
      prompt: "/ship",
      flows: [flow("ship", { definition: { ...SHIP, permissions: "auto" } })],
      choices: TOOLBAR,
    });

    expect(own?.permissionMode).toBe("own");
    expect(auto?.permissionMode).toBe("auto");
  });

  it("expands nothing for a prompt that is not a known flow token", () => {
    const flows = [flow("ship", { definition: SHIP })];

    expect(
      expansion.expanded({ prompt: "/shipit now", flows, choices: TOOLBAR }),
    ).toBeNull();
    expect(
      expansion.expanded({ prompt: "ship now", flows, choices: TOOLBAR }),
    ).toBeNull();
    expect(
      expansion.expanded({ prompt: "fix /ship", flows, choices: TOOLBAR }),
    ).toBeNull();
  });

  it("expands nothing for a flow that cannot be launched", () => {
    expect(
      expansion.expanded({
        prompt: "/ship now",
        flows: [
          flow("ship", {
            definition: SHIP,
            problem:
              "Step 2 calls /implement, a skill this repo does not have.",
          }),
        ],
        choices: TOOLBAR,
      }),
    ).toBeNull();
  });
});
