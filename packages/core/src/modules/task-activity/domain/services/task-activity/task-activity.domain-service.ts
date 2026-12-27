import { Injectable } from "@nestjs/common";
import type {
  ActivityFlow,
  ActivityRun,
  ActivityRunState,
  ActivitySession,
  ActivitySource,
  RunStatus,
  TaskActivity,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";

const HELD_STATUSES: readonly RunStatus[] = [
  "waiting",
  "suspended",
  "interrupted",
];

function isUnread({ status, markedUnread }: ActivitySession): boolean {
  return status === "unread" || markedUnread;
}

@Injectable()
export class TaskActivityDomainService {
  public of({ runs, sessions, stepAsks }: ActivitySource): TaskActivity {
    const last = runs.at(-1) ?? null;
    return {
      flow: last === null ? null : this.flowOf(last, stepAsks),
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

  private flowOf(run: ActivityRun, stepAsks: boolean): ActivityFlow {
    const current = run.steps.find(({ seq }) => seq === run.currentSeq) ?? null;
    const { status, failedStop, paused } = this.stateOf(
      run,
      current?.sub ?? null,
    );
    const asks = stepAsks && status === "running";
    return {
      name: run.flowName,
      personal: run.personal,
      status: failedStop ? "failed" : asks ? "suspended" : status,
      step: current?.stepId ?? null,
      round: current?.round ?? 0,
      index: run.status === "success" ? run.stepCount : run.stepIndex,
      count: run.stepCount,
      paused,
    };
  }

  private stateOf(
    run: ActivityRunState,
    sub: ActivityRunState | null,
  ): ActivityRunState {
    const holds =
      sub !== null &&
      !run.failedStop &&
      run.status === "running" &&
      (sub.failedStop || sub.paused || HELD_STATUSES.includes(sub.status));
    return holds ? { ...sub, paused: sub.paused || run.paused } : run;
  }
}
