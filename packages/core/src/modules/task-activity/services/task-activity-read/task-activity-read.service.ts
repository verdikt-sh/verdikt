import { Injectable } from "@nestjs/common";
import {
  FlowService,
  type TaskRunView,
} from "@repo/core/modules/flow/flow.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskActivityDomainService } from "@repo/core/modules/task-activity/domain/services/task-activity/task-activity.domain-service";
import type {
  ActivityRun,
  ActivityRunState,
  TaskActivity,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";
import { ToolService } from "@repo/core/modules/tool/tool.service";

function stateOf({
  status,
  stop,
  paused,
}: Pick<TaskRunView, "status" | "stop" | "paused">): ActivityRunState {
  return {
    status,
    failedStop: stop?.kind === "failed",
    paused: paused && stop?.kind !== "needs",
  };
}

function runOf(view: TaskRunView): ActivityRun {
  return {
    ...stateOf(view),
    flowName: view.flowName,
    personal: view.level === "personal",
    currentSeq: view.currentSeq,
    stepIndex: view.stepIndex,
    stepCount: view.stepCount,
    steps: view.steps.map(({ seq, stepId, round, sub }) => ({
      seq,
      stepId,
      round,
      sub: sub === null ? null : stateOf(sub),
    })),
  };
}

@Injectable()
export class TaskActivityReadService {
  public constructor(
    private readonly flows: FlowService,
    private readonly sessions: SessionService,
    private readonly rule: TaskActivityDomainService,
    private readonly tools: ToolService,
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
    const asked = this.tools.tasksAskedByAFlow();
    const runsByTask = Map.groupBy(runs, ({ taskId }) => taskId);
    return new Map(
      taskIds.map((taskId) => [
        taskId,
        this.rule.of({
          runs: (runsByTask.get(taskId) ?? []).map(runOf),
          sessions: (sessions.get(taskId) ?? []).map(
            ({ status, markedUnread }) => ({ status, markedUnread }),
          ),
          stepAsks: asked.has(taskId),
        }),
      ]),
    );
  }
}
