import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const REASON = "The engine could not go on.";

describe("FlowStepFailureService, on a run whose step works in a session", () => {
  let bed: FlowBed;
  let runs: FlowRunRepositoryPort;
  let sessions: SessionService;
  let failures: FlowStepFailureService;

  beforeEach(async () => {
    bed = await bootFlows();
    runs = bed.module.get(FLOW_RUN_REPOSITORY);
    sessions = bed.module.get(SessionService);
    failures = bed.module.get(FlowStepFailureService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: "steps:\n  - skill: implement\n" },
    ]);
    await launch();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function launch(): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(runs.bySessionId(SESSION_ID)).resolves.not.toBeNull();
    });
  }

  async function runOf(): Promise<FlowRunAggregate> {
    const run = await runs.bySessionId(SESSION_ID);
    if (run === null) {
      throw new Error("the task has no flow run");
    }
    return run;
  }

  async function rerunFirst(
    runId: string,
    late: () => Promise<void>,
  ): Promise<void> {
    let ended = Promise.resolve();
    await bed.module.get(FlowRunQueueService).queued(runId, async () => {
      ended = late();
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
      const run = await runOf();
      run.stepFailed({ seq: 0, reason: REASON, at: new Date() });
      run.rerun({ seq: 0, sessionId: "again", at: new Date() });
      await runs.save(run);
    });
    await ended;
  }

  it("never fails the step a Retry gave a new session, when the end of the earlier one comes late", async () => {
    const { id } = await runOf();

    await rerunFirst(id, () =>
      failures.handle(new SessionEndedEvent(TASK_ID, SESSION_ID, null)),
    );

    const run = await runs.getById(id);
    expect(run?.stepAt(0)).toMatchObject({
      status: "running",
      sessionId: "again",
      failure: null,
    });
  });

  it("never fails the step a Retry gave a new session, when the engine failed on the earlier one", async () => {
    const { id } = await runOf();

    await rerunFirst(id, () =>
      failures.failedIn({
        sessionId: SESSION_ID,
        reason: REASON,
        err: new Error("late"),
      }),
    );

    const run = await runs.getById(id);
    expect(run?.stepAt(0)).toMatchObject({ status: "running", failure: null });
  });

  it("keeps the session of a failed step on, and turns it off only when the step is stopped", async () => {
    const { id } = await runOf();
    vi.spyOn(sessions, "isLive").mockReturnValue(true);
    const turned = vi
      .spyOn(sessions, "turn")
      .mockResolvedValue({ taskId: TASK_ID, gone: true });
    const failure = { runId: id, seq: 0, reason: REASON, err: null };

    await failures.failed(failure);
    expect((await runOf()).stepAt(0)).toMatchObject({
      status: "failed",
      failure: REASON,
    });
    expect(turned).not.toHaveBeenCalled();

    await failures.stopped(failure);
    expect(turned).toHaveBeenCalledWith(SESSION_ID, "off");
  });

  it("forgets why a step failed once it works again", async () => {
    const run = await runOf();
    run.stepFailed({ seq: 0, reason: REASON, at: new Date() });

    run.stepAt(0)?.becomes("running", new Date());

    expect(run.stepAt(0)?.failure).toBeNull();
  });
});
