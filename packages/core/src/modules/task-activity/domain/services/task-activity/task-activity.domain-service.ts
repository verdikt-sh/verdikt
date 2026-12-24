import { Injectable } from "@nestjs/common";
import type {
  ActivityFlow,
  ActivityRun,
  ActivitySession,
  ActivitySource,
  TaskActivity,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";

function isUnread({ status, markedUnread }: ActivitySession): boolean {
  return status === "unread" || markedUnread;
}

@Injectable()
export class TaskActivityDomainService {
  public of({ runs, sessions }: ActivitySource): TaskActivity {
    const last = runs.at(-1) ?? null;
    return {
      flow: last === null ? null : this.flowOf(last),
      sessions: sessions.length,
      working: sessions.filter(({ status }) => status === "working").length,
      needsInput: sessions.filter(({ status }) => status === "needs-input")
        .length,
      failed: sessions.filter(({ status }) => status === "failed").length,
      unread: sessions.filter(isUnread).length,
    };
  }

  public shared(activity: TaskActivity): TaskActivity {
    const { flow } = activity;
    return {
      ...activity,
      flow:
        flow === null
          ? null
          : {
              ...flow,
              ...(flow.personal ? { name: null, step: null } : {}),
              paused: false,
            },
      unread: 0,
    };
  }

  private flowOf(run: ActivityRun): ActivityFlow {
    const current = run.steps.find(({ seq }) => seq === run.currentSeq) ?? null;
    return {
      name: run.flowName,
      personal: run.personal,
      status: run.failedStop ? "failed" : run.status,
      step: current?.stepId ?? null,
      round: current?.round ?? 0,
      index: run.status === "success" ? run.stepCount : run.stepIndex,
      count: run.stepCount,
      paused: run.paused,
    };
  }
}
