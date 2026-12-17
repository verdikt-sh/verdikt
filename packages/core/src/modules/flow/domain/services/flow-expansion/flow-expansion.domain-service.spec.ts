import { STEP_DONE_INSTRUCTION } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowChoices,
  FlowDefinition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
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
      id: null,
      skill: "research",
      args: null,
      transition: "goes-on",
      model: "haiku",
      effort: "high",
    },
    {
      kind: "skill",
      id: "build",
      skill: "implement",
      args: null,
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
    draft: false,
  };
}

const expansion = new FlowExpansionDomainService(new StepIdDomainService());

function promptOf(args: string | null, argument: string): string {
  return expansion.stepStart(
    {
      name: "rpi-flow",
      argument,
      steps: [
        {
          kind: "skill",
          id: "rpi",
          skill: "rpi",
          args,
          transition: "goes-on",
          model: "opus",
          effort: "medium",
        },
      ],
    },
    0,
  ).prompt;
}

describe("FlowExpansionDomainService", () => {
  it("turns a flow token and its argument into the first step, titled by the argument, each step frozen with its id", () => {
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
            kind: "skill",
            id: "research",
            skill: "research",
            args: null,
            transition: "goes-on",
            model: "haiku",
            effort: "high",
          },
          {
            kind: "skill",
            id: "build",
            skill: "implement",
            args: null,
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
              kind: "skill",
              id: "implement",
              skill: "implement",
              args: null,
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
  describe("the text a step starts with", () => {
    it("passes the flow's text to a step with no args, as before", () => {
      expect(promptOf(null, "TECH-1234 add X")).toBe("/rpi TECH-1234 add X");
      expect(promptOf(null, "")).toBe("/rpi");
    });

    it("passes a step's args alone, without the flow's text", () => {
      expect(promptOf("create-research", "TECH-1234 add X")).toBe(
        "/rpi create-research",
      );
    });

    it("puts the flow's text where $ARGUMENTS stands, every time it stands there", () => {
      expect(
        promptOf(
          "create-research-questions flow: design-discussion. $ARGUMENTS",
          "TECH-1234 add X",
        ),
      ).toBe(
        "/rpi create-research-questions flow: design-discussion. TECH-1234 add X",
      );
      expect(promptOf("$ARGUMENTS, then again: $ARGUMENTS", "add X")).toBe(
        "/rpi add X, then again: add X",
      );
    });

    it("takes the flow's text as it is, even when it holds a $ pattern", () => {
      expect(promptOf("check $ARGUMENTS", "price $& $1 $$")).toBe(
        "/rpi check price $& $1 $$",
      );
    });

    it("drops $ARGUMENTS and its extra spaces when the flow was started with no text", () => {
      expect(promptOf("create-research-questions. $ARGUMENTS", "")).toBe(
        "/rpi create-research-questions.",
      );
      expect(promptOf("before $ARGUMENTS after", "")).toBe("/rpi before after");
      expect(promptOf("$ARGUMENTS", "")).toBe("/rpi");
    });

    it("copies each step's args into the snapshot when the flow starts", () => {
      const launch = expansion.expanded({
        prompt: "/ship add a button",
        flows: [
          flow("ship", {
            definition: {
              ...SHIP,
              steps: SHIP.steps.map((step, index) =>
                step.kind === "skill" && index === 0
                  ? { ...step, args: "scope $ARGUMENTS" }
                  : step,
              ),
            },
          }),
        ],
        choices: TOOLBAR,
      });

      expect(launch?.flow.steps.map(({ args }) => args)).toEqual([
        "scope $ARGUMENTS",
        null,
      ]);
      expect(launch?.first.prompt).toBe("/research scope add a button");
      expect(launch?.first.instruction).toBe(STEP_DONE_INSTRUCTION);
    });
  });
});
