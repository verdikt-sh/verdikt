import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { CoreLabelModule } from "@repo/core/modules/label/label.module";
import { ListTaskLabelsQuery } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query";
import { stopRunOf, storedRunOf } from "@repo/core/test-utils/flow-run-testing";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
  prepareRunAgain,
  runAgainView,
  stopThenRunAgain,
} from "@repo/core/test-utils/flow-testing";
import { labelOf } from "@repo/core/test-utils/label-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

const REPORT = `inputs:
  client: { type: text, required: true }
  note: { type: text, required: false }
labels:
  client: \${{ inputs.client }}
steps:
  - skill: collect
`;

const TIER = `inputs:
  client: { type: choice, options: [acme, orbit], required: true }
labels:
  client: \${{ inputs.client }}
steps:
  - skill: collect
`;

const VAULT = `inputs:
  client: { type: text, required: true }
  token: { type: text, required: true, secret: true }
labels:
  client: \${{ inputs.client }}
steps:
  - skill: collect
`;

const AUDIT = `inputs:
  client: { type: text, required: true }
labels:
  client: \${{ inputs.client }}
  project: audit
steps:
  - skill: collect
`;

describe("the labels of a flow that runs again in a task whose labels changed", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows({ imports: [CoreLabelModule] });
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "collect", text: "" },
      { folder: "send", text: "" },
    ]);
    putFlows("collect");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function putFlows(skill: string): void {
    bed.flowDisk.put(
      `${FLOW_BED_ROOT}/.verdikt/flows`,
      Object.entries({
        report: REPORT,
        tier: TIER,
        audit: AUDIT,
        vault: VAULT,
      }).map(([name, text]) => ({
        name,
        text: text.replace("skill: collect", `skill: ${skill}`),
      })),
    );
  }

  async function ran(
    prompt: string,
    inputs: Readonly<Record<string, string>> | null = null,
  ): Promise<void> {
    await launched(prompt, inputs);
    putFlows("send");
  }

  async function launched(
    prompt: string,
    inputs: Readonly<Record<string, string>> | null = null,
  ): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  }

  function change(set: readonly string[], remove: readonly string[] = []) {
    return bed.commands.execute(
      new SetLabelsCommand({
        taskId: TASK_ID,
        set: set.map(labelOf),
        remove,
        actor: null,
      }),
    );
  }

  async function labels(): Promise<string[]> {
    const { tasks } = await bed.queries.execute(
      new ListTaskLabelsQuery({ orgId: null }),
    );
    return (tasks.find(({ taskId }) => taskId === TASK_ID)?.labels ?? []).map(
      ({ key, value, origin }) => `${key}=${value ?? ""} ${origin}`,
    );
  }

  async function lastRunId(): Promise<string> {
    const runs = await bed.module.get(FlowService).taskRuns([TASK_ID]);
    return (
      runs.toSorted((one, other) => other.number - one.number)[0]?.runId ?? ""
    );
  }

  async function clientOfRun(): Promise<string | null> {
    const { snapshot } = await storedRunOf(bed.module, await lastRunId());
    return snapshot.inputs.find(({ name }) => name === "client")?.value ?? null;
  }

  async function stopped(): Promise<string> {
    const runId = await lastRunId();
    await stopRunOf(bed.module, runId);
    return runId;
  }

  async function viewed(): ReturnType<typeof runAgainView> {
    return runAgainView(bed, await stopped());
  }

  it.each([
    { how: "after the token", prompt: "/report acme", inputs: null },
    {
      how: "by name",
      prompt: "/report",
      inputs: { client: "acme", note: "soon" },
    },
  ])(
    "gives the input typed $how the value of the task",
    async ({ prompt, inputs }) => {
      await ran(prompt, inputs);
      await change(["client=nova"]);
      await expect(viewed()).resolves.toMatchObject({
        refused: null,
        otherLabels: [
          { key: "client", own: "acme", task: "nova", needsOwnTask: false },
        ],
        newTask: {
          prompt: "/report",
          inputs: inputs ?? { client: "acme" },
          from: "base",
          choices: { model: "opus", effort: "high" },
        },
      });

      await stopThenRunAgain(bed, TASK_ID);

      await expect(clientOfRun()).resolves.toBe("nova");
      await expect(labels()).resolves.toEqual(["client=nova hand"]);
    },
  );

  it.each([
    { does: "is the same", set: ["client=acme"], remove: [], origin: "flow" },
    { does: "is gone", set: [], remove: ["client"], origin: "flow" },
  ])(
    "asks nothing and keeps the value of the run when the label $does",
    async ({ set, remove, origin }) => {
      await ran("/report acme");
      await change(set, remove);
      await expect(viewed()).resolves.toMatchObject({ otherLabels: [] });

      await stopThenRunAgain(bed, TASK_ID);

      await expect(clientOfRun()).resolves.toBe("acme");
      await expect.poll(labels).toEqual([`client=acme ${origin}`]);
    },
  );

  it.each([
    {
      why: "the file always sets another value",
      prompt: "/audit acme",
      set: "project=mine",
      other: { key: "project", own: "audit", task: "mine", needsOwnTask: true },
      message: "/audit sets project=audit, but this task has project=mine",
    },
    {
      why: "the input cannot take the value of the task",
      prompt: "/tier acme",
      set: "client=nova",
      other: { key: "client", own: "acme", task: "nova", needsOwnTask: true },
      message: "/tier sets client=acme, but this task has client=nova",
    },
  ])("refuses to run again when $why", async ({ prompt, set, ...expected }) => {
    await ran(prompt);
    await change([set]);
    const before = await labels();
    const refusal = {
      code: "FLOW_START.NEEDS_OWN_TASK",
      message: `${expected.message}: the flow needs a task of its own`,
    };

    const view = await viewed();
    expect(view).toMatchObject({
      refused: null,
      changed: true,
      otherLabels: [expected.other],
    });
    await expect(prepareRunAgain(bed, view.runId)).rejects.toMatchObject(
      refusal,
    );
    await expect(stopThenRunAgain(bed, TASK_ID)).rejects.toMatchObject(refusal);

    await expect(labels()).resolves.toEqual(before);
  });

  it("runs again for the client of the task a flow that did not change itself", async () => {
    await launched("/report acme");
    const unchanged = await viewed();
    expect(unchanged).toMatchObject({ changed: false });

    await change(["client=nova"]);
    await expect(runAgainView(bed, unchanged.runId)).resolves.toMatchObject({
      changed: true,
      unchanged: false,
      rows: [{ stepId: "collect", kept: false, reason: "input" }],
    });

    await stopThenRunAgain(bed, TASK_ID);

    await expect(clientOfRun()).resolves.toBe("nova");
  });

  it("says a fixed label that differs, when nothing else changed", async () => {
    await launched("/audit acme");
    await change(["project=mine"]);

    await expect(viewed()).resolves.toMatchObject({
      changed: true,
      unchanged: false,
      otherLabels: [{ key: "project", needsOwnTask: true }],
    });
  });

  it("names the secret inputs a new task has to ask again, without their values", async () => {
    await launched("/vault", { client: "acme", token: "s3cret" });

    const view = await viewed();

    expect(view.newTask).toMatchObject({
      inputs: { client: "acme" },
      secrets: ["token"],
    });
    expect(JSON.stringify(view)).not.toContain("s3cret");
  });
});
