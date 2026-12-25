import { Injectable } from "@nestjs/common";
import {
  FlowService,
  type TaskRunView,
} from "@repo/core/modules/flow/flow.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskActivityDomainService } from "@repo/core/modules/task-activity/domain/services/task-activity/task-activity.domain-service";
import type {
  ActivityRun,
  TaskActivity,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";

function runOf(view: TaskRunView): ActivityRun {
  return {
    flowName: view.flowName,
    personal: view.level === "personal",
    status: view.status,
    failedStop: view.stop?.kind === "failed",
    paused: view.paused && view.stop?.kind !== "needs",
    currentSeq: view.currentSeq,
    stepIndex: view.stepIndex,
    stepCount: view.stepCount,
    steps: view.steps.map(({ seq, stepId, round }) => ({
      seq,
      stepId,
      round,
    })),
  };
}

@Injectable()
export class TaskActivityReadService {
  public constructor(
    private readonly flows: FlowService,
    private readonly sessions: SessionService,
    private readonly rule: TaskActivityDomainService,
  ) {}

  public async liveOf(
    taskIds: readonly string[],
  ): Promise<Map<string, TaskActivity>> {
    if (taskIds.length === 0) {
      return new Map();
    }
    const [runs, sessions] = await Promise.all([
      this.flows.taskRuns(taskIds),
      this.sessions.forTasks(taskIds),
    ]);
    const runsByTask = Map.groupBy(runs, ({ taskId }) => taskId);
    return new Map(
      taskIds.map((taskId) => [
        taskId,
        this.rule.of({
          runs: (runsByTask.get(taskId) ?? []).map(runOf),
          sessions: (sessions.get(taskId) ?? []).map(
            ({ status, markedUnread }) => ({ status, markedUnread }),
          ),
        }),
      ]),
    );
  }
}
