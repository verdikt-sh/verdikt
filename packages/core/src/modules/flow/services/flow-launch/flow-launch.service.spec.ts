import { FlowLaunchService } from "@repo/core/modules/flow/services/flow-launch/flow-launch.service";
import type { ExpandInput } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import {
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FLOWS = [
  {
    name: "called",
    text: "steps:\n  - skill: review\n    then: goes-on\n",
  },
  {
    name: "ship",
    text: `steps:
  - skill: review
    then: goes-on
    model: opus
  - skill: review
    then: goes-on
    agent: claude
    model: opus
  - flow: called
`,
  },
  {
    name: "parts",
    text: `steps:
  - skill: review
    id: build
    workspace: own
    foreach: |
      one
      two
    then: goes-on
  - merge: all
`,
  },
  {
    name: "calls-a-workflow",
    text: "steps:\n  - flow: scripted\n",
  },
  {
    name: "scripted",
    text: "steps:\n  - workflow: check\n",
  },
];

describe("FlowLaunchService", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, FLOWS);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      ".verdikt/flows/check.js": "export const meta = {};\n",
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function launched(name: string, stepsAgent: string | null) {
    return bed.module.get(FlowLaunchService).expand({
      repoId: bed.repoId,
      prompt: `/${name}`,
      choices: {
        model: "gpt-5",
        effort: "low",
        permissionMode: "ask",
        fastMode: false,
      },
      stepsAgent,
      inputs: null,
      from: "base",
      startRef: null,
      taskId: null,
    } satisfies ExpandInput);
  }

  it("gives the steps' agent to the steps that name none, those of a sub-flow included, with its model in place of theirs", async () => {
    const launch = await launched("ship", "codex");

    expect(launch?.refused).toBeNull();
    expect(launch?.flow.launch?.agent).toBe("codex");
    expect(launch?.flow.steps).toMatchObject([
      { agent: "codex", model: "gpt-5", effort: "low" },
      { agent: "claude", model: "opus" },
      { flow: { steps: [{ agent: "codex", model: "gpt-5" }] } },
    ]);
  });

  it("gives it the conflicts of a merge step too", async () => {
    const launch = await launched("parts", "codex");

    expect(launch?.flow.steps[1]).toMatchObject({
      resolve: { agent: "codex", model: "gpt-5" },
    });
  });

  it.each([null, "claude"])(
    "leaves the steps as they are written with %s",
    async (agent) => {
      const launch = await launched("ship", agent);

      expect(launch?.flow.launch?.agent).toBeNull();
      expect(launch?.flow.steps[0]).toMatchObject({
        agent: null,
        model: "opus",
      });
    },
  );

  it("refuses an agent that cannot play one of the steps, and names the flow and the step", async () => {
    const launch = await launched("calls-a-workflow", "codex");

    expect(launch?.refused).toMatch(
      /^In \/scripted: Step 1 runs the workflow check/u,
    );
  });

  it("does not judge an agent this version does not know", async () => {
    const launch = await launched("calls-a-workflow", "later");

    expect(launch?.refused).toBeNull();
  });
});
