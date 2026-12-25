import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowWorkflowStepService } from "@repo/core/modules/flow/services/flow-workflow-step/flow-workflow-step.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { WorkflowRunStartedEvent } from "@repo/core/modules/session/domain/session/workflow-run-started.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
  keepConversationFile,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER_CONVERSATION = "7e8f9a0b-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const PROJECTS = "/home/fake/.claude/projects/-code-platform";
const TRANSCRIPT = `${PROJECTS}/${CONVERSATION}.jsonl`;
const RUN = "wf_9c1d2e3f";
const DONE_REPLY = "The workflow finished.\n\n<verdikt-step-done/>";
const WORKFLOW = 'export const meta = { name: "ship-deep" };\n';
const WORKFLOW_PATH = ".verdikt/flows/ship-deep.js";
const SUMMARY_WAIT_MS = 10_000;
const LATE = "a workflow step waits for the summary of its workflow";

const SHIPPED = `steps:
  - workflow: ship-deep
    args: deep $ARGUMENTS
  - skill: review
    args: \${{ steps.ship-deep.outputs.result }}
`;

const CHECKED = `steps:
  - skill: implement
    then: goes-on
  - workflow: ship-deep
  - skill: review
`;

const COMPARED = `steps:
  - skill: implement
    then: goes-on
  - workflow: ship-deep
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one ships?
`;

const EACH = `steps:
  - workflow: ship-deep
    foreach: |
      careful
      terse
`;

const EACH_COMPARED = `${EACH}  - choose: \${{ steps.ship-deep.outputs }}
    id: pick
    ask: Which one ships?
`;

describe("FlowWorkflowStepService, through FlowService", () => {
  let bed: FlowBed;
  let sessions: SessionService;
  let token: string;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.shell.launchEnv = { ...bed.shell.launchEnv, HOME: "/home/fake" };
    sessions = bed.module.get(SessionService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: SHIPPED },
      { name: "checked", text: CHECKED },
      { name: "each", text: EACH },
      { name: "compared", text: COMPARED },
      { name: "each-compared", text: EACH_COMPARED },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { [WORKFLOW_PATH]: WORKFLOW });
    await approved();
  });

  async function approved(): Promise<void> {
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: WORKFLOW_PATH,
      content: WORKFLOW,
      fingerprint: trust.fingerprintOf(WORKFLOW),
    });
  }

  afterEach(async () => {
    await bed.module.close();
  });

  function runOf() {
    return bed.queries.execute(new GetFlowRunQuery({ sessionId: SESSION_ID }));
  }

  function copyOf(runId: string): string | null {
    return bed.workflowRuns.scriptOf(
      bed.workflowRuns.scriptPathOf(StepRunEntity.idOf(runId, 0)),
    );
  }

  function endsOnceReaped(): void {
    vi.spyOn(bed.module.get(ProcessService), "reapOwner").mockImplementation(
      async ({ kind, id }) => {
        if (kind === "session") {
          await sessions.ended(id, null);
        }
        return [];
      },
    );
  }

  function liveUntilReaped(sessionId: string): void {
    const live = new Set([sessionId]);
    const processes = bed.module.get(ProcessService);
    vi.spyOn(processes, "isOwnerLive").mockImplementation(
      ({ kind, id }) => kind === "session" && live.has(id),
    );
    vi.spyOn(processes, "reapOwner").mockImplementation(({ kind, id }) => {
      if (kind === "session") {
        live.delete(id);
      }
      return Promise.resolve([]);
    });
  }

  async function gone(runId: string): Promise<void> {
    await vi.waitFor(() => {
      if (copyOf(runId) !== null) throw new Error("the copy is still there");
    });
  }

  async function taskMade(prompt: string): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  }

  async function taskCreated(prompt: string): Promise<void> {
    await taskMade(prompt);
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
  }

  async function launch(prompt: string): Promise<void> {
    await taskCreated(prompt);
    await sessions.start({ sessionId: SESSION_ID }, (start) => {
      token = start.env.VERDIKT_HOOK_TOKEN ?? "";
      return Promise.resolve(null);
    });
  }

  function rowsOf() {
    return bed.module
      .get<symbol, FlowDb>(FLOW_DB)
      .selectFrom("flow_run_step")
      .select(["seq", "session_id", "status", "workflow_run_id"])
      .orderBy("seq")
      .execute();
  }

  async function workflowStarted(): Promise<void> {
    bed.receiver.deliver({
      token,
      event: "PostToolUse",
      body: {
        session_id: CONVERSATION,
        transcript_path: TRANSCRIPT,
        tool_name: "Workflow",
        tool_input: { scriptPath: "/fake/verdikt/workflows/x/workflow.js" },
        tool_response: { status: "async_launched", runId: RUN },
      },
    });
    await vi.waitFor(async () => {
      expect((await rowsOf())[0]?.workflow_run_id).toBe(RUN);
    });
  }

  function summary(body: object): void {
    writtenNow(
      `${PROJECTS}/${CONVERSATION}/workflows/${RUN}.json`,
      JSON.stringify(body),
    );
  }

  function writtenNow(path: string, text: string): void {
    bed.workflowRuns.write(path, text);
    bed.workflowRuns.touch(path, bed.clock.now());
  }

  function replied(message = DONE_REPLY): void {
    bed.receiver.deliver({
      token,
      event: "Stop",
      body: { last_assistant_message: message },
    });
  }

  async function waitsForSummary(times = 1): Promise<void> {
    await vi.waitFor(() => {
      expect(
        bed.logger.entries.filter(({ message }) => message === LATE),
      ).toHaveLength(times);
    });
  }

  function repository(): FlowRunRepositoryPort {
    return bed.module.get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
  }

  async function statuses(): Promise<string[]> {
    return (await rowsOf()).map(({ status }) => status);
  }

  it("runs a read-only copy of the frozen workflow in the step's session, told to call the Workflow tool with it and the step's args", async () => {
    const created = vi.spyOn(sessions, "create");

    await launch("/shipped add a button");

    const step = created.mock.calls[0]?.[1];
    const copy = /scriptPath "([^"]+)"/u.exec(step?.prompt ?? "")?.[1] ?? "";
    expect(bed.workflowRuns.scriptOf(copy)).toBe(WORKFLOW);
    expect(step?.title).toBe("workflow ship-deep");
    expect(step?.prompt).toContain('args "deep add a button"');
    expect(step?.prompt).toContain("<verdikt-step-done/>");
  });

  it("keeps the run a Workflow call started on its step", async () => {
    await launch("/shipped add a button");

    await workflowStarted();

    expect((await rowsOf())[0]).toMatchObject({
      session_id: SESSION_ID,
      status: "running",
      workflow_run_id: RUN,
    });
  });

  it("leaves a run stopped while its Workflow call was being kept canceled", async () => {
    await launch("/shipped add a button");
    const runId = (await runOf())?.runId ?? "";
    const control = bed.module.get(FlowRunControlService);

    const runs = bed.module.get<symbol, FlowRunRepositoryPort>(
      FLOW_RUN_REPOSITORY,
    );
    const read = runs.bySessionId.bind(runs);
    vi.spyOn(runs, "bySessionId").mockImplementationOnce(async (sessionId) => {
      const run = await read(sessionId);
      await control.stop(runId);
      return run;
    });

    await bed.module
      .get(FlowWorkflowStepService)
      .handle(new WorkflowRunStartedEvent(SESSION_ID, RUN));

    await expect(runOf()).resolves.toMatchObject({ status: "canceled" });
    expect((await rowsOf()).map(({ status }) => status)).toEqual(["canceled"]);
  });

  it("takes the workflow's result for the step's result output, and starts the step after it", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    summary({ status: "completed", result: { pages: 3 } });

    replied();

    await vi.waitFor(async () => {
      expect((await rowsOf()).map(({ status }) => status)).toEqual([
        "success",
        "running",
      ]);
    });
    await expect(runOf()).resolves.toMatchObject({
      steps: [
        { kind: "workflow", workflow: "ship-deep" },
        { kind: "skill", skill: "review" },
      ],
    });
    const review = (await runOf())?.steps[1];
    expect(review?.kind === "skill" ? review.prompt : null).toContain(
      '<output step="ship-deep" key="result">\n{"pages":3}',
    );
  });

  it("leaves the step waiting, not failed, while the workflow's summary says it still runs and the agent has not said it is over", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    summary({ status: "running" });

    replied("The workflow runs in the background.");

    await vi.waitFor(async () => {
      expect((await rowsOf()).map(({ status }) => status)).toEqual(["waiting"]);
    });
  });

  it("takes the workflow's result once the agent says it is over, after a reply that left the step waiting", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    summary({ status: "running" });
    replied("The workflow runs in the background.");
    await vi.waitFor(async () => {
      expect((await rowsOf()).map(({ status }) => status)).toEqual(["waiting"]);
    });
    summary({ status: "completed", result: "shipped" });

    replied();

    await vi.waitFor(async () => {
      expect((await rowsOf()).map(({ status }) => status)).toEqual([
        "success",
        "running",
      ]);
    });
  });

  it("leaves the step waiting, not failed, when a reply ends before the agent says the workflow is over and its summary can't be read yet", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    bed.workflowRuns.write(
      `${PROJECTS}/${CONVERSATION}/workflows/${RUN}.json`,
      "{ not json",
    );

    replied("The workflow runs in the background.");

    await vi.waitFor(() => {
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          message: "a workflow step waits for its workflow to end",
        }),
      );
    });
    expect((await rowsOf()).map(({ status }) => status)).toEqual(["waiting"]);
  });

  it("fails the step, and so the run, when the workflow ended otherwise than completed", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    summary({ status: "failed" });

    replied();

    await vi.waitFor(async () => {
      expect((await rowsOf()).map(({ status }) => status)).toEqual(["failed"]);
    });
  });

  it("fails the step, and logs why, when the reply ends but the workflow run's summary can't be read", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    bed.workflowRuns.write(
      `${PROJECTS}/${CONVERSATION}/workflows/${RUN}.json`,
      "{ not json",
    );

    replied();
    await waitsForSummary();
    bed.clock.advance(SUMMARY_WAIT_MS);

    await vi.waitFor(async () => {
      expect((await rowsOf()).map(({ status }) => status)).toEqual(["failed"]);
    });
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        message: "a workflow step failed",
        fields: expect.objectContaining({
          reason: expect.stringContaining("its summary is not JSON"),
        }),
      }),
    );
  });

  it("waits for the summary of a workflow the agent says is over, then takes its result", async () => {
    await launch("/shipped add a button");
    await workflowStarted();

    replied();
    await waitsForSummary();
    expect(await statuses()).toEqual(["running"]);
    summary({ status: "completed", result: "shipped" });
    bed.clock.advance(1000);

    await vi.waitFor(async () => {
      expect(await statuses()).toEqual(["success", "running"]);
    });
  });

  it("fails the step, saying why, when the workflow the agent says is over has no summary after the wait", async () => {
    await launch("/shipped add a button");
    await workflowStarted();

    replied();
    await waitsForSummary();
    bed.clock.advance(1000);
    await waitsForSummary(2);
    expect(await statuses()).toEqual(["running"]);
    bed.clock.advance(SUMMARY_WAIT_MS);

    await vi.waitFor(async () => {
      expect(await statuses()).toEqual(["failed"]);
    });
    const run = await repository().bySessionId(SESSION_ID);
    expect(run?.stepAt(0)?.failure).toContain("it has no summary");
  });

  it("reads the summary once more when the session ends during the wait, and takes the result", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    replied();
    await waitsForSummary();
    summary({ status: "completed", result: "shipped" });

    await sessions.ended(SESSION_ID, {
      code: 0,
      signal: null,
      error: null,
    });

    await vi.waitFor(async () => {
      expect(await statuses()).toEqual(["success", "running"]);
    });
  });

  it("fails the step with what is wrong with the summary when the session ends during the wait without one", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    replied();
    await waitsForSummary();

    await sessions.ended(SESSION_ID, {
      code: 0,
      signal: null,
      error: null,
    });

    await vi.waitFor(async () => {
      expect(await statuses()).toEqual(["failed"]);
    });
    const run = await repository().bySessionId(SESSION_ID);
    expect(run?.stepAt(0)?.failure).toContain("it has no summary");
  });

  it("leaves a run stopped while its step waited for the summary canceled", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    replied();
    await waitsForSummary();
    const runId = (await runOf())?.runId ?? "";

    await bed.module.get(FlowRunControlService).stop(runId);
    bed.clock.advance(SUMMARY_WAIT_MS);
    await bed.module.get(FlowRunQueueService).queued(runId, async () => {});

    expect(await statuses()).toEqual(["canceled"]);
  });

  it("stops waiting for the summary when the user prompts the session again", async () => {
    await launch("/shipped add a button");
    await workflowStarted();
    replied();
    await waitsForSummary();
    const runId = (await runOf())?.runId ?? "";

    await bed.module.get(FlowService).workStarted(SESSION_ID, 0);
    bed.clock.advance(SUMMARY_WAIT_MS);
    await bed.module.get(FlowRunQueueService).queued(runId, async () => {});

    expect(await statuses()).toEqual(["running"]);
  });

  it("runs, with no Retry, while a variant whose session ended as it waited is set aside, then plays the next variant", async () => {
    const flows = bed.module.get(FlowService);
    const gate = Promise.withResolvers<void>();
    const setAside = flows.variantSetAside.bind(flows);
    const asked = vi
      .spyOn(flows, "variantSetAside")
      .mockImplementation(async (input) => {
        await gate.promise;
        await setAside(input);
      });
    await taskMade("/each-compared add a button");
    const variant = await vi.waitFor(async () => {
      const sessionId = (await rowsOf())[1]?.session_id ?? "";
      expect(await sessions.titleOf(sessionId)).not.toBeNull();
      return sessionId;
    });
    await startedAt(1);
    replied("The workflow runs in the background.");
    await vi.waitFor(async () => {
      expect(await statuses()).toEqual(["waiting", "waiting"]);
    });

    await sessions.ended(variant, { code: 1, signal: null, error: null });
    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalledOnce();
    });

    const run = await repository().bySessionId(variant);
    expect(run?.status).toBe("running");
    expect(await statuses()).toEqual(["running", "failed"]);
    await expect(
      flows.rerunStep({ runId: run?.id ?? "", seq: 1 }),
    ).resolves.toBeNull();

    gate.resolve();

    await vi.waitFor(async () => {
      expect(await statuses()).toEqual(["running", "failed", "running"]);
    });
  });

  it("fails a workflow step whose workflow is no longer approved when it opens, without a session", async () => {
    await launch("/checked add a button");
    await bed.module.get(TrustService).revoke(FLOW_BED_ROOT);

    bed.receiver.deliver({
      token,
      event: "Stop",
      body: { last_assistant_message: "Done.\n\n<verdikt-step-done/>" },
    });

    await vi.waitFor(async () => {
      expect(
        (await rowsOf()).map(({ status, session_id }) => ({
          status,
          session: session_id !== null,
        })),
      ).toEqual([
        { status: "success", session: true },
        { status: "failed", session: false },
      ]);
    });
  });

  function keptConversation(): void {
    keepConversationFile(bed, { path: TRANSCRIPT, content: "{}\n" });
  }

  async function failed(): Promise<string> {
    await launch("/shipped add a button");
    await workflowStarted();
    summary({ status: "failed" });
    replied();
    await vi.waitFor(async () => {
      expect((await rowsOf()).map(({ status }) => status)).toEqual(["failed"]);
    });
    const run = await runOf();
    if (run === null) {
      throw new Error("the run is gone");
    }
    return run.runId;
  }

  async function startedAt(seq: number): Promise<string[]> {
    const sessionId = (await rowsOf()).find(
      (row) => row.seq === seq,
    )?.session_id;
    if (sessionId === null || sessionId === undefined) {
      throw new Error(`step run ${String(seq)} has no session`);
    }
    let args: string[] = [];
    await sessions.start({ sessionId }, (start) => {
      args = start.args;
      token = start.env.VERDIKT_HOOK_TOKEN ?? "";
      return Promise.resolve(null);
    });
    return args;
  }

  async function earlierConversation(): Promise<string> {
    const [earlier] = await sessions.conversationsOf(TASK_ID);
    return earlier?.conversationId ?? "";
  }

  it.each([
    {
      wait: "whose workflow still runs once its reply ended",
      written: JSON.stringify({ status: "running" }),
      said: "The workflow runs in the background.",
      status: "waiting",
      late: false,
    },
    {
      wait: "whose workflow has no summary yet",
      written: "{ not json",
      said: DONE_REPLY,
      status: "running",
      late: true,
    },
  ])(
    "interrupts the workflow variant $wait when its task turns off, ruling none out",
    async ({ written, said, status, late }) => {
      await launch("/compared add a button");
      replied();
      await vi.waitFor(async () => {
        expect((await rowsOf())[2]?.session_id).toBeTruthy();
      });
      await startedAt(2);
      bed.receiver.deliver({
        token,
        event: "PostToolUse",
        body: {
          session_id: CONVERSATION,
          transcript_path: TRANSCRIPT,
          tool_name: "Workflow",
          tool_input: { scriptPath: "/x/workflow.js" },
          tool_response: { status: "async_launched", runId: RUN },
        },
      });
      await vi.waitFor(async () => {
        expect((await rowsOf())[2]?.workflow_run_id).toBe(RUN);
      });
      writtenNow(`${PROJECTS}/${CONVERSATION}/workflows/${RUN}.json`, written);
      replied(said);
      await vi.waitFor(async () => {
        expect({
          status: (await statuses())[2],
          late: bed.logger.entries.some(({ message }) => message === LATE),
        }).toEqual({ status, late });
      });

      await bed.module.get(TaskService).turnOff(TASK_ID);
      await bed.module
        .get(FlowService)
        .sessionTurnedOff((await rowsOf())[2]?.session_id ?? "");

      expect((await statuses()).slice(2)).toEqual(["interrupted"]);
    },
  );

  describe("a Retry or a Restart of a workflow step", () => {
    it("retries it in a new session going on with its conversation, asked to resume its workflow run from a copy placed again", async () => {
      const runId = await failed();
      keptConversation();
      const conversation = await earlierConversation();

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      const rows = await rowsOf();
      expect(rows[0]).toMatchObject({
        status: "running",
        workflow_run_id: RUN,
      });
      expect(rows[0]?.session_id).not.toBe(SESSION_ID);
      const args = await startedAt(0);
      expect(args.slice(0, 2)).toEqual(["--resume", conversation]);
      const prompt = args.at(-1) ?? "";
      expect(prompt).toContain(`resumeFromRunId "${RUN}"`);
      const copy = /scriptPath "([^"]+)"/u.exec(prompt)?.[1] ?? "";
      expect(bed.workflowRuns.scriptOf(copy)).toBe(WORKFLOW);
    });

    it("does not take the end of the session before for the end of the retried step", async () => {
      const runId = await failed();
      keptConversation();
      bed.clock.advance(60_000);
      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });
      await startedAt(0);
      await workflowStarted();

      replied();
      await waitsForSummary();
      expect(await statuses()).toEqual(["running"]);
      summary({ status: "completed", result: "shipped" });
      bed.clock.advance(1000);

      await vi.waitFor(async () => {
        expect(await statuses()).toEqual(["success", "running"]);
      });
    });

    it("does not take a summary the session before wrote while it was being turned off", async () => {
      const runId = await failed();
      keptConversation();
      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });
      bed.clock.advance(500);
      summary({ status: "killed" });
      bed.clock.advance(500);
      await startedAt(0);
      await workflowStarted();

      replied();
      await waitsForSummary();

      expect(await statuses()).toEqual(["running"]);
    });

    it("never resumes a workflow run in a conversation that did not start it", async () => {
      const runId = await failed();
      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });
      await startedAt(0);
      await sessions.ended((await rowsOf())[0]?.session_id ?? "", null);
      await vi.waitFor(async () => {
        expect(await statuses()).toEqual(["failed"]);
      });

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      const args = await startedAt(0);
      expect(args[0]).toBe("--session-id");
      expect(args.at(-1)).not.toContain("resumeFromRunId");
    });

    it("still resumes the workflow run after a Retry that could not open its session", async () => {
      const runId = await failed();
      keptConversation();
      const conversation = await earlierConversation();
      const trust = bed.module.get(TrustService);
      await trust.revoke(FLOW_BED_ROOT);
      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });
      expect((await rowsOf())[0]?.session_id).toBeNull();
      await approved();

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      const args = await startedAt(0);
      expect(args.slice(0, 2)).toEqual(["--resume", conversation]);
      expect(args.at(-1)).toContain(`resumeFromRunId "${RUN}"`);
    });

    it("turns off the claude of the session before when a Retry can't open its session, so the next Retry goes on with its conversation", async () => {
      const runId = await failed();
      keptConversation();
      const conversation = await earlierConversation();
      liveUntilReaped(SESSION_ID);
      await bed.module.get(TrustService).revoke(FLOW_BED_ROOT);
      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });
      expect(sessions.isLive(SESSION_ID)).toBe(false);
      await approved();

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      expect((await startedAt(0)).slice(0, 2)).toEqual([
        "--resume",
        conversation,
      ]);
    });

    it("turns off the session whose conversation it goes on with, when the user turned that session on again", async () => {
      const runId = await failed();
      keptConversation();
      const conversation = await earlierConversation();
      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });
      await startedAt(0);
      await sessions.ended((await rowsOf())[0]?.session_id ?? "", null);
      await vi.waitFor(async () => {
        expect(await statuses()).toEqual(["failed"]);
      });
      liveUntilReaped(SESSION_ID);

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      expect((await startedAt(0)).slice(0, 2)).toEqual([
        "--resume",
        conversation,
      ]);
    });

    it.each(["ends before it starts a workflow run", "can't open"])(
      "still resumes the workflow run on a Retry and on a second Restart, when the session of a Restart %s",
      async (how) => {
        const runId = await failed();
        keptConversation();
        const conversation = await earlierConversation();
        const control = bed.module.get(FlowRunControlService);
        const opens = how !== "can't open";
        if (!opens) {
          await bed.module.get(TrustService).revoke(FLOW_BED_ROOT);
        }
        await control.restart({ runId, index: 0, args: null });
        if (opens) {
          await startedAt(1);
          await sessions.ended((await rowsOf())[1]?.session_id ?? "", null);
        }
        await vi.waitFor(async () => {
          expect(await statuses()).toEqual(["failed", "failed"]);
        });
        await approved();

        await bed.module.get(FlowService).rerunStep({ runId, seq: 1 });
        const retried = await startedAt(1);
        await sessions.ended((await rowsOf())[1]?.session_id ?? "", null);
        await vi.waitFor(async () => {
          expect(await statuses()).toEqual(["failed", "failed"]);
        });
        await control.restart({ runId, index: 0, args: null });
        const restarted = await startedAt(2);

        for (const args of [retried, restarted]) {
          expect(args.slice(0, 2)).toEqual(["--resume", conversation]);
          expect(args.at(-1)).toContain(`resumeFromRunId "${RUN}"`);
        }
      },
    );

    it("restarts it in a new round going on with the conversation of the step run that started the workflow run", async () => {
      const runId = await failed();
      keptConversation();
      const conversation = await earlierConversation();

      await bed.module
        .get(FlowRunControlService)
        .restart({ runId, index: 0, args: null });

      expect(
        (await rowsOf()).map(({ seq, status }) => ({ seq, status })),
      ).toEqual([
        { seq: 0, status: "failed" },
        { seq: 1, status: "running" },
      ]);
      const args = await startedAt(1);
      expect(args.slice(0, 2)).toEqual(["--resume", conversation]);
      expect(args.at(-1)).toContain(`resumeFromRunId "${RUN}"`);
    });

    it("retries an item of a foreach list with its own conversation and its own workflow run, not those of the item before", async () => {
      await launch("/each add a button");
      const items = [
        { seq: 1, conversation: CONVERSATION, run: "wf_careful", ends: true },
        {
          seq: 2,
          conversation: OTHER_CONVERSATION,
          run: "wf_terse",
          ends: false,
        },
      ];
      for (const { seq, conversation, run, ends } of items) {
        await vi.waitFor(async () => {
          expect((await rowsOf())[seq]?.session_id).toBeTruthy();
        });
        await startedAt(seq);
        const transcript = `${PROJECTS}/${conversation}.jsonl`;
        bed.receiver.deliver({
          token,
          event: "PostToolUse",
          body: {
            session_id: conversation,
            transcript_path: transcript,
            tool_name: "Workflow",
            tool_input: { scriptPath: "/x/workflow.js" },
            tool_response: { status: "async_launched", runId: run },
          },
        });
        await vi.waitFor(async () => {
          expect((await rowsOf())[seq]?.workflow_run_id).toBe(run);
        });
        keepConversationFile(bed, { path: transcript, content: "{}\n" });
        writtenNow(
          `${PROJECTS}/${conversation}/workflows/${run}.json`,
          JSON.stringify(
            ends
              ? { status: "completed", result: "shipped" }
              : { status: "failed" },
          ),
        );
        replied();
        await vi.waitFor(async () => {
          expect((await rowsOf())[seq]?.status).toBe(
            ends ? "success" : "failed",
          );
        });
      }
      const runId =
        (await repository().bySessionId((await rowsOf())[2]?.session_id ?? ""))
          ?.id ?? "";

      await bed.module.get(FlowService).rerunStep({ runId, seq: 2 });

      const args = await startedAt(2);
      expect(args.slice(0, 2)).toEqual(["--resume", OTHER_CONVERSATION]);
      expect(args.at(-1)).toContain('resumeFromRunId "wf_terse"');
    });

    it("still resumes the workflow run on a second Retry, when the session between ended before it started one", async () => {
      const runId = await failed();
      keptConversation();
      const conversation = await earlierConversation();
      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });
      await startedAt(0);
      await sessions.ended((await rowsOf())[0]?.session_id ?? "", null);
      await vi.waitFor(async () => {
        expect(await statuses()).toEqual(["failed"]);
      });

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      const args = await startedAt(0);
      expect(args.slice(0, 2)).toEqual(["--resume", conversation]);
      expect(args.at(-1)).toContain(`resumeFromRunId "${RUN}"`);
    });

    it("starts a fresh conversation, with no workflow run to resume, when the earlier conversation can't be put back", async () => {
      const runId = await failed();

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      const args = await startedAt(0);
      expect(args[0]).toBe("--session-id");
      expect(args).not.toContain("--resume");
      expect(args.at(-1)).not.toContain("resumeFromRunId");
      expect((await rowsOf())[0]?.status).toBe("running");
    });

    it("does not start afresh when the step's session can't open for another reason than a lost conversation", async () => {
      const runId = await failed();
      keptConversation();
      const startStep = vi
        .spyOn(sessions, "startStep")
        .mockRejectedValueOnce(
          new ArgumentInvalidException(
            "the conversation a step goes on from is not one of a session of its task",
          ),
        );

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      expect(startStep).toHaveBeenCalledTimes(1);
      expect((await rowsOf()).map(({ status }) => status)).toEqual(["failed"]);
    });

    it("fails the retried step, without a session, when its workflow is no longer approved", async () => {
      const runId = await failed();
      keptConversation();
      await bed.module.get(TrustService).revoke(FLOW_BED_ROOT);

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      await vi.waitFor(async () => {
        expect(
          (await rowsOf()).map(({ status, session_id }) => ({
            status,
            session: session_id !== null,
          })),
        ).toEqual([{ status: "failed", session: false }]);
      });
    });
  });

  describe("the copy of a workflow a session runs", () => {
    it("is not written before the session starts, so one that never starts leaves none", async () => {
      await taskCreated("/shipped add a button");
      const runId = (await runOf())?.runId ?? "";

      expect(copyOf(runId)).toBeNull();
      await sessions.start({ sessionId: SESSION_ID }, () =>
        Promise.resolve(null),
      );
      expect(copyOf(runId)).toBe(WORKFLOW);
    });

    it("goes away when the session's program could not be started", async () => {
      await taskCreated("/shipped add a button");
      const runId = (await runOf())?.runId ?? "";

      await expect(
        sessions.start({ sessionId: SESSION_ID }, () =>
          Promise.reject(new Error("no pty")),
        ),
      ).rejects.toThrow("no pty");

      await gone(runId);
    });

    it("goes away with the session that ran it, and comes back when that session opens again", async () => {
      const runId = await failed();
      keptConversation();
      expect(copyOf(runId)).toBe(WORKFLOW);

      await sessions.ended(SESSION_ID, null);
      await gone(runId);

      await sessions.turn(SESSION_ID, "on");
      await startedAt(0);
      expect(copyOf(runId)).toBe(WORKFLOW);
    });

    it("stays for the retried step when the session before ends after it", async () => {
      const runId = await failed();
      keptConversation();
      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });
      await startedAt(0);

      await sessions.ended(SESSION_ID, null);

      expect(copyOf(runId)).toBe(WORKFLOW);
    });

    it("goes away when its session is archived", async () => {
      const runId = await failed();
      endsOnceReaped();

      await sessions.archive(SESSION_ID);

      await gone(runId);
      expect(copyOf(runId)).toBeNull();
    });

    it("goes away when its task is archived", async () => {
      const runId = await failed();
      endsOnceReaped();

      await bed.module.get(TaskService).archive(TASK_ID, { documents: null });

      await gone(runId);
      expect(copyOf(runId)).toBeNull();
    });
  });
});
