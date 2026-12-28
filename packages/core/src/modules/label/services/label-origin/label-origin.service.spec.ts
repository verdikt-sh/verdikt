import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { CoreLabelModule } from "@repo/core/modules/label/label.module";
import { ListTaskLabelsQuery } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query";
import type { LabelledTaskView } from "@repo/core/modules/label/services/label-read/label-read.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  recoverRunOf,
  stopRunOf,
} from "@repo/core/test-utils/flow-run-testing";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
  stopThenRunAgain,
} from "@repo/core/test-utils/flow-testing";
import { labelOf } from "@repo/core/test-utils/label-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const SECOND_SESSION_ID = "0190a3c2-7b1e-7c00-9000-0000000000b2";

const REPORT = `inputs:
  client: { type: text, required: false }
labels:
  client: \${{ inputs.client }}
  project: reports
steps:
  - skill: collect
`;

const TRIAGE = `labels:
  client: \${{ steps.identify.outputs.client }}
  project: support
steps:
  - skill: identify
    outputs:
      client: { type: text }
      reason: { type: text }
    then: goes-on
  - skill: collect
`;

describe("the labels a flow and an agent write", () => {
  let bed: FlowBed;
  let hookToken: string;

  beforeEach(async () => {
    bed = await bootFlows({ imports: [CoreLabelModule] });
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "collect", text: "" },
      { folder: "identify", text: "" },
      { folder: "report", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "client-report", text: REPORT },
      { name: "triage", text: TRIAGE },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function task(): Promise<LabelledTaskView> {
    const { tasks } = await bed.queries.execute(
      new ListTaskLabelsQuery({ orgId: null }),
    );
    const shown = tasks.find(({ taskId }) => taskId === TASK_ID);
    if (shown === undefined) {
      throw new Error("the task is not listed");
    }
    return shown;
  }

  async function labels(): Promise<string[]> {
    return (await task()).labels.map(
      ({ key, value, origin, by }) =>
        `${key}=${value ?? ""} ${origin} ${by ?? ""}`,
    );
  }

  function change(set: readonly string[], remove: readonly string[]) {
    return bed.commands.execute(
      new SetLabelsCommand({
        taskId: TASK_ID,
        set: set.map(labelOf),
        remove,
        actor: null,
      }),
    );
  }

  async function launch(
    prompt: string,
    {
      client = null,
      given = [],
    }: { client?: string | null; given?: readonly string[] } = {},
  ): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: client === null ? null : { client },
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      labels: given.map(labelOf),
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await bed.module
      .get(SessionService)
      .start({ sessionId: SESSION_ID }, (start) => {
        hookToken = start.env.VERDIKT_HOOK_TOKEN ?? "";
        return Promise.resolve(null);
      });
  }

  async function launchAgain(
    client: string,
    id = SECOND_SESSION_ID,
  ): Promise<void> {
    await addFlowSession(bed, {
      taskId: TASK_ID,
      id,
      prompt: `/client-report ${client}`,
      agent: null,
      model: "opus",
      effort: "high",
      permissionMode: "ask",
      fastMode: false,
    });
  }

  function output(text: string) {
    return bed.receiver.deliverSessionOutput({ token: hookToken, text });
  }

  async function triaged(): Promise<void> {
    await launch("/triage");
    await output("client=nova");
    await next();
    await vi.waitFor(async () => {
      await expect(labels()).resolves.toHaveLength(2);
    });
  }

  async function runAgain(): Promise<void> {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "triage",
        text: TRIAGE.replace("- skill: collect", "- skill: report"),
      },
    ]);
    await stopThenRunAgain(bed, TASK_ID);
  }

  it("writes the text and the input of a flow on the task it starts", async () => {
    await launch("/client-report", { client: "acme" });

    await expect(labels()).resolves.toStrictEqual([
      "client=acme flow client-report",
      "project=reports flow client-report",
    ]);
  });

  it("writes no label for an input left empty", async () => {
    await launch("/client-report");

    await expect(labels()).resolves.toStrictEqual([
      "project=reports flow client-report",
    ]);
  });

  it("refuses the start when an input holds what no label takes", async () => {
    await expect(
      launch("/client-report", { client: "a".repeat(81) }),
    ).rejects.toThrow("The label client cannot take this value.");
  });

  function next(): Promise<unknown> {
    return bed.module
      .get(FlowService)
      .next({ sessionId: SESSION_ID, fromStep: 0 });
  }

  it("writes the label of a step once the step ends with it", async () => {
    await launch("/triage");
    await output("client=nova");
    await output("client=orbit");
    await expect(labels()).resolves.toStrictEqual([
      "project=support flow triage",
    ]);

    await next();

    await vi.waitFor(async () => {
      await expect(labels()).resolves.toStrictEqual([
        "client=orbit step identify",
        "project=support flow triage",
      ]);
    });
  });

  it("lets a step replace the label a person set", async () => {
    await launch("/triage");
    await change(["client=acme"], []);
    await output("client=nova");
    await next();

    await vi.waitFor(async () => {
      await expect(labels()).resolves.toContain("client=nova step identify");
    });
  });

  it.each([
    { does: "changed", set: ["client=acme"], remove: [], left: 2 },
    { does: "removed", set: [], remove: ["client"], left: 1 },
  ])(
    "leaves a label $does since the step ended, whatever the run does next",
    async ({ set, remove, left }) => {
      await triaged();
      await change(set, remove);
      const after = await labels();
      expect(after).toHaveLength(left);
      const [run] = await bed.module.get(FlowService).taskRuns([TASK_ID]);

      const runId = run?.runId ?? "";

      await output("client=nova");
      await recoverRunOf(bed.module, runId);
      await stopRunOf(bed.module, runId);

      await expect(labels()).resolves.toStrictEqual(after);
    },
  );

  it("lets a second flow replace the client of the task", async () => {
    await launch("/client-report", { client: "acme" });

    await launchAgain("nova");

    await vi.waitFor(async () => {
      expect((await labels())[0]).toBe("client=nova flow client-report");
    });
  });

  function label(text: string) {
    return bed.receiver.askLabel({ token: hookToken, text });
  }

  it("lets an agent label its task, and tells it the value it replaced", async () => {
    await launch("/triage");
    await expect(label("client=acme")).resolves.toEqual({
      passed: true,
      text: "Task labelled client=acme.",
    });
    await expect(label("client=nova")).resolves.toEqual({
      passed: true,
      text: "Task labelled client=nova. It was client=acme.",
    });
    await expect(label("client=nova")).resolves.toEqual({
      passed: true,
      text: "Task labelled client=nova.",
    });
    await expect(label("=nova")).resolves.toMatchObject({ passed: false });
    await expect(labels()).resolves.toContain("client=nova agent Claude");
  });

  it("lets a script step label its task, by the short form and by the command", async () => {
    await launch("/client-report");
    const step = { taskId: TASK_ID, runId: "run-1", seq: 0 };
    const channel = await bed.module.get(SessionService).commandChannel({
      step,
      declared: null,
      onOutput: () => undefined,
      onAnswer: null,
      onTool: null,
    });
    const token = channel.env.VERDIKT_HOOK_TOKEN ?? "";
    await expect(
      bed.receiver.askLabel({ token, text: "client=acme" }),
    ).resolves.toMatchObject({ passed: true });
    await bed.commands.execute(
      new SetLabelsCommand({
        taskId: TASK_ID,
        set: [labelOf("client=nova")],
        remove: [],
        actor: { kind: "step", ...step },
      }),
    );
    await expect(labels()).resolves.toContain("client=nova flow ");

    await change(["client=orbit"], []);
    await expect(
      bed.receiver.askLabel({ token, text: "client=acme" }),
    ).resolves.toEqual({
      passed: true,
      text: "Task labelled client=acme. It was client=orbit.",
    });
    channel.close();
  });

  it("writes the label of its flow over the one a person gave the new task", async () => {
    await launch("/client-report", { client: "nova", given: ["client=acme"] });

    await vi.waitFor(async () => {
      expect((await labels())[0]).toBe("client=nova flow client-report");
    });
  });

  it.each([
    { value: "a".repeat(81), why: "A value has 80 characters at most." },
    { value: "acme\nnova", why: "A value is one line." },
  ])(
    "tells a step why its value cannot be the label: $why",
    async ({ value, why }) => {
      await launch("/triage");

      await expect(output(`client=${value}`)).resolves.toMatchObject({
        accepted: false,
        refusal: expect.stringContaining(why) as string,
      });
      await expect(output(`reason=${value}`)).resolves.toMatchObject({
        accepted: true,
      });
    },
  );

  it("writes the labels of its file when it runs again, and nothing for the steps it keeps", async () => {
    await triaged();
    await change(["client=acme", "project=mine"], []);

    await runAgain();

    await vi.waitFor(async () => {
      await expect(labels()).resolves.toStrictEqual([
        "client=acme hand ",
        "project=support flow triage",
      ]);
    });
  });
});
