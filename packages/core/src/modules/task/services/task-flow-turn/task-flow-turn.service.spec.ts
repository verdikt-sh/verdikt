import { ofType } from "@nestjs/cqrs";
import {
  FlowService,
  type StepTarget,
} from "@repo/core/modules/flow/flow.service";
import {
  SessionMemberTaskGoneException,
  SessionTaskArchivedException,
  SessionTaskPutDownException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskRelaunchAskedEvent } from "@repo/core/modules/task/domain/task/task-relaunch-asked.event";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import { TaskPickUpService } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

describe("TaskFlowTurnService", () => {
  let bed: FlowBed;
  let tasks: TaskService;

  beforeEach(async () => {
    bed = await bootFlows();
    tasks = bed.module.get(TaskService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: "steps:\n  - skill: research\n" },
    ]);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship the login",
      session: firstSessionOf(TASK_ID),
    });
    await bed.module.get(FlowService).stepFailed({
      runId: await runId(),
      seq: 0,
      reason: "It broke.",
      err: null,
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function runId(): Promise<string> {
    const [run] = await bed.module.get(FlowService).taskRuns([TASK_ID]);
    return run?.runId ?? "";
  }

  async function retried(): Promise<StepTarget | null> {
    const flows = bed.module.get(FlowService);
    return flows.rerunStep({ runId: await runId(), seq: 0 });
  }

  it("turns the task on before the step it retries starts", async () => {
    await tasks.turnOff(TASK_ID);
    const states: string[] = [];
    const notice = vi.spyOn(bed.events, "publish");

    const target = await retried();

    expect(target).not.toBeNull();
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    for (const [event] of notice.mock.calls) {
      states.push(event.constructor.name);
    }
    expect(states).toContain("FlowStepStartedEvent");
    expect(states.indexOf("TaskStateChangedEvent")).toBeLessThan(
      states.indexOf("FlowStepStartedEvent"),
    );
  });

  it("leaves a task that is on as it is, without starting its launch script again", async () => {
    const relaunched = vi.fn<() => void>();
    bed.events.pipe(ofType(TaskRelaunchAskedEvent)).subscribe(relaunched);

    await expect(retried()).resolves.not.toBeNull();

    expect(relaunched).not.toHaveBeenCalled();
  });

  it("says the task is archived rather than retry in it, and leaves it off", async () => {
    await tasks.archive(TASK_ID, { documents: null });

    await expect(retried()).rejects.toBeInstanceOf(
      SessionTaskArchivedException,
    );

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("off");
  });

  it("starts nothing in a task an archive took while it was turned on", async () => {
    await tasks.turnOff(TASK_ID);
    const list = bed.module.get<symbol, TaskListPort>(TASK_LIST);
    const turn = list.turn.bind(list);
    vi.spyOn(list, "turn").mockImplementationOnce(async (asked) => {
      await tasks.archive(TASK_ID, { documents: null });
      return turn(asked);
    });
    const started = vi.spyOn(bed.module.get(SessionService), "startStep");

    await expect(retried()).rejects.toBeInstanceOf(
      SessionTaskArchivedException,
    );

    expect(started).not.toHaveBeenCalled();
    const [run] = await bed.module.get(FlowService).taskRuns([TASK_ID]);
    expect(run?.status).toBe("waiting");
  });

  it.each([
    ["put-down", SessionTaskPutDownException],
    ["archived", SessionMemberTaskGoneException],
  ] as const)(
    "says why it retries nothing in a picked-up task that is locked (%s)",
    async (reason, exception) => {
      await tasks.turnOff(TASK_ID);
      vi.spyOn(bed.module.get(TaskPickUpService), "lockOf").mockResolvedValue({
        kind: "refused",
        reason,
      });

      await expect(retried()).rejects.toBeInstanceOf(exception);

      await expect(tasks.stateOf(TASK_ID)).resolves.toBe("off");
    },
  );
});
