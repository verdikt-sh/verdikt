import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { CoreLabelModule } from "@repo/core/modules/label/label.module";
import { ListTaskLabelsQuery } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query";
import { storedRunOf } from "@repo/core/test-utils/flow-run-testing";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { labelOf } from "@repo/core/test-utils/label-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SECOND_SESSION_ID = "0190a3c2-7b1e-7c00-9000-0000000000b2";

const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "ask",
  fastMode: false,
} as const;

const REPORT = `inputs:
  note: { type: text, required: false }
  client: { type: text, default: house }
labels:
  client: \${{ inputs.client }}
  project: reports
  urgent:
steps:
  - skill: collect
`;

const BILL = `inputs:
  client: { type: text, required: true }
labels:
  client: \${{ inputs.client }}
steps:
  - skill: collect
`;

const TIER = `inputs:
  client: { type: choice, options: [house, nova], default: house }
labels:
  client: \${{ inputs.client }}
steps:
  - skill: collect
`;

describe("the labels of a flow launched in a task that already has some", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows({ imports: [CoreLabelModule] });
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "collect", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "report", text: REPORT },
      { name: "bill", text: BILL },
      { name: "tier", text: TIER },
    ]);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "Look at the bill",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function label(...set: string[]): Promise<unknown> {
    return bed.commands.execute(
      new SetLabelsCommand({
        taskId: TASK_ID,
        set: set.map(labelOf),
        remove: [],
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

  async function launch(
    prompt: string,
    inputs: Readonly<Record<string, string>> | null = null,
  ): Promise<string | null> {
    await addFlowSession(bed, {
      ...CHOICES,
      agent: null,
      taskId: TASK_ID,
      id: SECOND_SESSION_ID,
      prompt,
      inputs,
    });
    const [played] = await bed.module.get(FlowService).taskRuns([TASK_ID]);
    const run = await storedRunOf(bed.module, played?.runId ?? "");
    return (
      run.snapshot.inputs.find(({ name }) => name === "client")?.value ?? null
    );
  }

  it.each([
    { set: "project=audit", flow: "project=reports" },
    { set: "urgent=today", flow: "urgent" },
  ])("refuses a flow that always sets another $set", async ({ set, flow }) => {
    await label(set);

    await expect(launch("/report")).rejects.toMatchObject({
      code: "FLOW_START.NEEDS_OWN_TASK",
      message: `/report sets ${flow}, but this task has ${set}: the flow needs a task of its own`,
    });

    await expect(labels()).resolves.toEqual([`${set} hand`]);
  });

  it("keeps the value of the task for an input nobody set", async () => {
    await label("client=acme", "project=Reports", "urgent");

    await expect(launch("/report")).resolves.toBe("acme");

    await expect
      .poll(labels)
      .toEqual(["client=acme hand", "project=Reports hand", "urgent= hand"]);
  });

  it("gives a required input the value of the task", async () => {
    await label("client=acme");

    await expect(launch("/bill")).resolves.toBe("acme");
  });

  it("sets what the task lacks, from the file and the default", async () => {
    await label("project=reports");

    await expect(launch("/report")).resolves.toBe("house");

    await expect
      .poll(labels)
      .toEqual(["client=house flow", "project=reports hand", "urgent= flow"]);
  });

  it.each([
    { how: "by name", prompt: "/bill", inputs: { client: "nova" } },
    { how: "after the token", prompt: "/bill nova", inputs: null },
  ])("applies a value given $how", async ({ prompt, inputs }) => {
    await label("client=acme");

    await expect(launch(prompt, inputs)).resolves.toBe("nova");

    await expect.poll(labels).toEqual(["client=nova flow"]);
  });

  it("takes an input given blank as not set", async () => {
    await label("client=acme");

    await expect(
      launch("/report", { note: "soon", client: " " }),
    ).resolves.toBe("acme");

    await expect.poll(labels).toContain("client=acme hand");
  });

  it("keeps the label of the task when the input cannot take its value", async () => {
    await label("client=acme");

    await expect(launch("/tier")).resolves.toBe("house");

    await expect.poll(labels).toEqual(["client=acme hand"]);
  });
});
