import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { GoneOn } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { WorkflowResume } from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import {
  type CanceledRun,
  FlowRunStopService,
} from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import type { StepRunInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";

export interface RestartRunInput {
  runId: string;
  index: number;
  args: string | null;
}

export interface LeaveLaneOutRequest {
  runId: string;
  seq: number;
  lane: string;
}

type Move = (run: FlowRunAggregate, at: Date) => GoneOn | null;

type Resume = (run: FlowRunAggregate) => WorkflowResume | null;

interface RunMoveInput {
  move: Move;
  resumeOf?: Resume;
}

@Injectable()
export class FlowRunControlService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly notice: FlowRunNoticeService,
    private readonly stops: FlowRunStopService,
    private readonly queue: FlowRunQueueService,
    private readonly clock: ClockService,
    private readonly workflowSteps: WorkflowStepDomainService,
  ) {}

  public skip({ runId, seq }: StepRunInput): Promise<StepTarget | null> {
    return this.moved(runId, {
      move: (run, at) => run.skip({ seq, nextSessionId: randomUUID(), at }),
    });
  }

  public restart({
    runId,
    index,
    args,
  }: RestartRunInput): Promise<StepTarget | null> {
    return this.moved(runId, {
      move: (run, at) =>
        run.restart({ index, args, nextSessionId: randomUUID(), at }),
      resumeOf: (run) => {
        const stepId = run.snapshot.steps[index]?.id ?? null;
        return stepId === null
          ? null
          : this.workflowSteps.resumeOf(run.steps, { kind: "restart", stepId });
      },
    });
  }

  public resume(runId: string): Promise<StepTarget | null> {
    return this.moved(runId, {
      move: (run, at) => run.resume({ nextSessionId: randomUUID(), at }),
    });
  }

  public pause(runId: string): Promise<boolean> {
    return this.applied(runId, (run, at) => run.pause(at));
  }

  public leaveLaneOut({
    runId,
    seq,
    lane,
  }: LeaveLaneOutRequest): Promise<boolean> {
    return this.applied(runId, (run, at) =>
      run.leaveLaneOut({ seq, lane, at }),
    );
  }

  public async replyFailed(
    sessionId: string,
    seq: number | null,
  ): Promise<boolean> {
    const found = seq === null ? null : await this.runs.bySessionId(sessionId);
    if (found === null || seq === null) {
      return false;
    }
    return this.applied(
      found.id,
      (run, at) =>
        run.runs().stepOf(sessionId)?.seq === seq &&
        run.resolveFailed({ seq, at }),
    );
  }

  public async stop(runId: string): Promise<boolean> {
    const canceled = await this.canceledIn(runId);
    if (canceled === null) {
      return false;
    }
    void this.stops.cleared(canceled);
    return true;
  }

  public async stopInQueue(run: FlowRunAggregate): Promise<void> {
    const canceled = await this.canceled(run);
    if (canceled !== null) {
      void this.stops.cleared(canceled);
    }
  }

  public stopRunsOf(taskId: string): Promise<void> {
    return this.stops.waitedByArchive(taskId, this.clearedRunsOf(taskId));
  }

  private async clearedRunsOf(taskId: string): Promise<void> {
    const unfinished = await this.runs.unfinished();
    const cleared = await Promise.allSettled(
      unfinished
        .filter((run) => run.taskId === taskId)
        .map(async ({ id }) => {
          const canceled = await this.canceledIn(id);
          if (canceled !== null) {
            await this.stops.cleared(canceled);
          }
        }),
    );
    const failed = cleared.find((one) => one.status === "rejected");
    if (failed !== undefined) {
      throw failed.reason;
    }
  }

  private canceledIn(runId: string): Promise<CanceledRun | null> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      return run === null ? null : this.canceled(run);
    });
  }

  private async canceled(run: FlowRunAggregate): Promise<CanceledRun | null> {
    const sessionIds = run.steps.flatMap((step) =>
      step.isUnfinished() && step.sessionId !== null ? [step.sessionId] : [],
    );
    if (!run.cancel(this.clock.now())) {
      return null;
    }
    await this.runs.save(run);
    this.notice.runStopped(run);
    return { run, sessionIds };
  }

  private applied(
    runId: string,
    change: (run: FlowRunAggregate, at: Date) => boolean,
  ): Promise<boolean> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null || !change(run, this.clock.now())) {
        return false;
      }
      await this.runs.save(run);
      this.notice.runChanged(run);
      return true;
    });
  }

  private moved(
    runId: string,
    { move, resumeOf = () => null }: RunMoveInput,
  ): Promise<StepTarget | null> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null) {
        return null;
      }
      const from = run.sessionFrom() ?? null;
      const asked = run.currentStep();
      const askedSeq = asked?.isIn("suspended") === true ? asked.seq : null;
      const resume = resumeOf(run);
      const at = this.clock.now();
      const gone = move(run, at);
      if (gone === null) {
        return null;
      }
      await this.runs.save(run);
      if (
        askedSeq !== null &&
        run.stepAt(askedSeq)?.isIn("suspended") !== true
      ) {
        this.notice.askClosed(run, askedSeq);
      }
      if (gone.kind === "next") {
        await this.scriptSteps.opened(run, {
          from,
          next: gone.step,
          at,
          resume,
        });
      }
      this.notice.runChanged(run);
      const current = run.currentStep();
      return current === null ? null : run.runs().targetAt(current.seq);
    });
  }
}
