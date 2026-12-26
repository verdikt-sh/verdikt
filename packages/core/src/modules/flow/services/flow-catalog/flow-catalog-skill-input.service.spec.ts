import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const PERSONAL_FLOWS = `${FAKE_HOME}/.verdikt/flows`;
const PROJECT_SKILLS = `${FLOW_BED_ROOT}/.claude/skills`;

const REFERENCE = "${{ inputs.skill }}";

const PICKED_STEP = [`  - skill: ${REFERENCE}`, "    id: work"];

function flowText(input: string | null, steps: readonly string[]): string {
  return [
    "version: 2",
    ...(input === null ? [] : ["inputs:", `  ${input}`]),
    "steps:",
    ...steps,
    "",
  ].join("\n");
}

const PICK = flowText("skill: { type: skill, required: true }", PICKED_STEP);

describe("a flow whose step runs the skill picked at launch", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.skillDisk.put(PROJECT_SKILLS, [
      { folder: "review", text: "---\ndescription: Reviews.\n---\n" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function problemsOf(
    texts: Readonly<Record<string, string>>,
    folder = FLOWS,
  ): Promise<Record<string, string | null>> {
    bed.flowDisk.put(
      folder,
      Object.entries(texts).map(([name, text]) => ({ name, text })),
    );
    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());
    return Object.fromEntries(
      groups
        .flatMap(({ flows }) => flows)
        .map(({ name, problem }) => [name, problem]),
    );
  }

  it("can be launched when its input is required, or defaults to a skill the repo has", async () => {
    await expect(
      problemsOf({
        required: PICK,
        filled: flowText("skill: { type: skill, default: review }", [
          "  - skill: ${{inputs.skill}}",
          "    id: work",
        ]),
        slash: flowText(
          'skill: { type: skill, default: "/review" }',
          PICKED_STEP,
        ),
      }),
    ).resolves.toEqual({ required: null, filled: null, slash: null });
  });

  it.each([
    {
      what: "the input does not exist",
      text: flowText(null, PICKED_STEP),
      problem: `Line 3: step 1 runs ${REFERENCE}, but the flow has no input "skill".`,
    },
    {
      what: "the input is of another type",
      text: flowText("skill: { type: text, required: true }", PICKED_STEP),
      problem: `Line 5: step 1 runs ${REFERENCE}, but the input "skill" is not of type: skill.`,
    },
    {
      what: "the input may stay empty",
      text: flowText("skill: { type: skill }", PICKED_STEP),
      problem: `Line 5: step 1 runs ${REFERENCE}, but the input "skill" may stay empty: give it required: true or a default:.`,
    },
    {
      what: "the step has no id",
      text: flowText("skill: { type: skill, required: true }", [
        `  - skill: ${REFERENCE}`,
      ]),
      problem: `Line 5: step 1 runs ${REFERENCE}, a skill known only at launch: give the step an id:.`,
    },
    {
      what: "the default is a skill the repo does not have",
      text: flowText("skill: { type: skill, default: deploy }", PICKED_STEP),
      problem:
        'Line 5: step 1 runs the input "skill", whose default is /deploy, a skill this repo does not have.',
    },
    {
      what: "the skill is only partly written",
      text: flowText("skill: { type: skill, required: true }", [
        `  - skill: my-${REFERENCE}`,
        "    id: work",
      ]),
      problem: `Line 5: step 1 runs my-${REFERENCE}: a skill: is a name, or \${{ inputs.<name> }} alone.`,
    },
  ])("says so when $what", async ({ text, problem }) => {
    await expect(problemsOf({ pick: text })).resolves.toEqual({
      pick: problem,
    });
  });

  it("cannot be run by another flow", async () => {
    await expect(
      problemsOf({
        pick: PICK,
        ship: flowText(null, ["  - flow: /pick review"]),
      }),
    ).resolves.toEqual({
      pick: null,
      ship: 'Line 3: step 1 runs /pick, which asks for a skill with its input "skill"; a sub-flow cannot ask for one.',
    });
  });

  it("is judged in each repo by the default of a personal flow", async () => {
    await expect(
      problemsOf(
        {
          mine: flowText(
            "skill: { type: skill, default: review }",
            PICKED_STEP,
          ),
          lost: flowText(
            "skill: { type: skill, default: deploy }",
            PICKED_STEP,
          ),
        },
        PERSONAL_FLOWS,
      ),
    ).resolves.toEqual({
      mine: null,
      lost: 'Line 5: step 1 runs the input "skill", whose default is /deploy, a skill this repo does not have.',
    });
  });

  it("shows the step as written, with no problem of its own", async () => {
    bed.flowDisk.put(FLOWS, [{ name: "pick", text: PICK }]);

    const flow = await bed.queries.execute(
      new GetFlowQuery({
        id: `project:${FLOW_BED_ROOT}:pick`,
        from: "base",
        startRef: null,
        taskId: null,
      }),
    );

    expect(flow?.steps).toMatchObject([
      { id: "work", kind: "skill", skill: REFERENCE, problem: null },
    ]);
    expect(flow?.inputs).toMatchObject([{ name: "skill", types: ["skill"] }]);
  });
});
