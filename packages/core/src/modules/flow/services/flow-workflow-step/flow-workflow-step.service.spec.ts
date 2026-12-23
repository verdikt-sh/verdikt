import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowWorkflowStepService } from "@repo/core/modules/flow/services/flow-workflow-step/flow-workflow-step.service";
import { WorkflowRunStartedEvent } from "@repo/core/modules/session/domain/session/workflow-run-started.event";
import { SessionService } from "@repo/core/modules/session/session.service";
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
const PROJECTS = "/home/fake/.claude/projects/-code-platform";
const TRANSCRIPT = `${PROJECTS}/${CONVERSATION}.jsonl`;
const RUN = "wf_9c1d2e3f";
const DONE_REPLY = "The workflow finished.\n\n<verdikt-step-done/>";
const WORKFLOW = 'export const meta = { name: "ship-deep" };\n';
const WORKFLOW_PATH = ".verdikt/flows/ship-deep.js";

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
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { [WORKFLOW_PATH]: WORKFLOW });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: WORKFLOW_PATH,
      content: WORKFLOW,
      fingerprint: trust.fingerprintOf(WORKFLOW),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function runOf() {
    return bed.queries.execute(new GetFlowRunQuery({ sessionId: SESSION_ID }));
  }

  async function launch(prompt: string): Promise<void> {
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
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
    bed.workflowRuns.write(
      `${PROJECTS}/${CONVERSATION}/workflows/${RUN}.json`,
      JSON.stringify(body),
    );
  }

  function replied(message = DONE_REPLY): void {
    bed.receiver.deliver({
      token,
      event: "Stop",
      body: { last_assistant_message: message },
    });
  }

  it("runs a read-only copy of the frozen workflow in the step's session, told to call the Workflow tool with it and the step's args", async () => {
    const created = vi.spyOn(sessions, "create");

    await launch("/shipped add a button");

    const step = created.mock.calls[0]?.[1];
    const copy = /scriptPath "([^"]+)"/u.exec(step?.prompt ?? "")?.[1] ?? "";
    expect(bed.workflowRuns.scriptOf(copy)).toBe(WORKFLOW);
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

  it("fails the step when the reply ends with no workflow run summary at all", async () => {
    await launch("/shipped add a button");
    await workflowStarted();

    replied();

    await vi.waitFor(async () => {
      expect((await rowsOf()).map(({ status }) => status)).toEqual(["failed"]);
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
      return Promise.resolve(null);
    });
    return args;
  }

  async function earlierConversation(): Promise<string> {
    const [earlier] = await sessions.conversationsOf(TASK_ID);
    return earlier?.conversationId ?? "";
  }

  describe("a Retry or a Restart of a workflow step", () => {
    it("retries it in a new session going on with its conversation, asked to resume its workflow run from a copy placed again", async () => {
      const runId = await failed();
      keptConversation();
      const conversation = await earlierConversation();

      await bed.module.get(FlowService).rerunStep({ runId, seq: 0 });

      const rows = await rowsOf();
      expect(rows[0]).toMatchObject({
        status: "running",
        workflow_run_id: null,
      });
      expect(rows[0]?.session_id).not.toBe(SESSION_ID);
      const args = await startedAt(0);
      expect(args.slice(0, 2)).toEqual(["--resume", conversation]);
      const prompt = args.at(-1) ?? "";
      expect(prompt).toContain(`resumeFromRunId "${RUN}"`);
      const copy = /scriptPath "([^"]+)"/u.exec(prompt)?.[1] ?? "";
      expect(bed.workflowRuns.scriptOf(copy)).toBe(WORKFLOW);
    });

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
});
