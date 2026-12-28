import { FlowLaunchService } from "@repo/core/modules/flow/services/flow-launch/flow-launch.service";
import type { ExpandInput } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  type FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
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
    name: "names-codex",
    text: `model: opus
steps:
  - skill: review
    then: goes-on
    agent: codex
    model: gpt-5.5
  - skill: review
    then: goes-on
    agent: codex
  - skill: review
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

  it("keeps the models written for the agent that plays, and gives a merge its own", async () => {
    const ship = await launched("ship", "claude");
    const parts = await launched("parts", "claude");

    expect(ship?.flow.launch?.agent).toBe("claude");
    expect(ship?.flow.steps).toMatchObject([
      { agent: "claude", model: "opus" },
      { agent: "claude", model: "opus" },
      { flow: { steps: [{ agent: "claude", model: "default" }] } },
    ]);
    expect(parts?.flow.steps[1]).toMatchObject({
      resolve: { agent: "claude", model: "sonnet" },
    });
  });

  it("gives a step that names its agent the model written for it or that agent's own, never the one of the flow for another", async () => {
    const launch = await launched("names-codex", "claude");

    expect(launch?.flow.steps).toMatchObject([
      { agent: "codex", model: "gpt-5.5" },
      { agent: "codex", model: "default" },
      { agent: "claude", model: "opus" },
    ]);
  });

  it.each([
    { chosen: null, agent: "claude", model: "opus" },
    { chosen: "codex", agent: "codex", model: "gpt-5" },
    { chosen: "grok", agent: "claude", model: "opus" },
  ])(
    "plays the steps that name no agent with $agent when nothing names one and $chosen is the default agent",
    async ({ chosen, agent, model }) => {
      bed.module
        .get<symbol, FakeShellEnvironmentAdapter>(SHELL_ENVIRONMENT_PORT)
        .runnables.add("/fake/bin/codex");
      await bed.module
        .get(PreferenceService, { strict: false })
        .set("defaultAgent", chosen);

      const launch = await launched("ship", null);

      expect(launch?.flow.launch?.agent).toBe(agent);
      expect(launch?.flow.steps[0]).toMatchObject({ agent, model });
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
