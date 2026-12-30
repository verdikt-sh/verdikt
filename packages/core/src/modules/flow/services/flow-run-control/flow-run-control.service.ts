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
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { FlowHeldStepViewService } from "@repo/core/modules/flow/services/flow-held-step-view/flow-held-step-view.service";
import { FlowRunInterruptionService } from "@repo/core/modules/flow/services/flow-run-interruption/flow-run-interruption.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import {
  type CodeReturn,
  FlowRunReturnService,
} from "@repo/core/modules/flow/services/flow-run-return/flow-run-return.service";
import {
  type CanceledRun,
  FlowRunStopService,
} from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import type { StepRunInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";

export interface SkipStepInput extends StepRunInput {
  to?: string | null;
}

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

interface RunMoveInput {
  move: Move;
  saved?: (run: FlowRunAggregate) => Promise<void>;
}

@Injectable()
export class FlowRunControlService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly notice: FlowRunNoticeService,
    private readonly interruptions: FlowRunInterruptionService,
    private readonly stops: FlowRunStopService,
    private readonly queue: FlowRunQueueService,
    private readonly clock: ClockService,
    private readonly workflowSteps: WorkflowStepDomainService,
    private readonly turns: FlowTaskTurnService,
    private readonly held: FlowHeldStepViewService,
    private readonly returns: FlowRunReturnService,
  ) {}

  public skip({
    runId,
    seq,
    to = null,
  }: SkipStepInput): Promise<StepTarget | null> {
    return this.moved(runId, {
      move: (run, at) => run.skip({ seq, to, nextSessionId: randomUUID(), at }),
    });
  }

  public continue({ runId, seq }: StepRunInput): Promise<StepTarget | null> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null || !(await this.held.continues(run, seq))) {
        return null;
      }
      const steps = run.continues({ seq, at: this.clock.now() }) ?? [];
      if (steps.length === 0) {
        return null;
      }
      await this.turns.turnedOnFor(run);
      await this.runs.save(run);
      this.interruptions.continued(run, seq);
      await this.scriptSteps.continued(run, steps);
      this.notice.runChanged(run);
      return run.runs().targetAt(seq);
    });
  }

  public async restart(input: RestartRunInput): Promise<StepTarget | null> {
    const run = await this.runs.getById(input.runId);
    return run === null
      ? null
      : this.queue.startsIn(run.taskId, () => this.restarted(input));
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
    return this.applied(runId, (run, at) => {
      const isLeft = run.leaveLaneOut({ seq, lane, at });
      if (isLeft) {
        this.notice.askClosed(run, seq);
      }
      return isLeft;
    });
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

  private restarted({
    runId,
    index,
    args,
  }: RestartRunInput): Promise<StepTarget | null> {
    let back: CodeReturn | null = null;
    return this.moved(runId, {
      saved: (run) => this.returns.savedInItsCode(run, back),
      move: (run, at) => {
        const stepId = run.snapshot.steps[index]?.id ?? null;
        back = this.returns.returnOf(run, stepId);
        return run.restart({
          index,
          args,
          workflowRun:
            stepId === null
              ? null
              : this.workflowSteps.resumeOf(run.steps, stepId),
          nextSessionId: randomUUID(),
          at,
        });
      },
    });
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
    const neverCreated = await this.stops.neverCreated(run.id, sessionIds);
    if (!run.cancel(this.clock.now(), neverCreated)) {
      return null;
    }
    await this.runs.save(run);
    this.notice.runStopped(run);
    return {
      run,
      sessionIds: sessionIds.filter((id) => !neverCreated.includes(id)),
    };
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
    { move, saved = (run) => this.runs.save(run) }: RunMoveInput,
  ): Promise<StepTarget | null> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null) {
        return null;
      }
      const from = run.sessionFrom() ?? null;
      const asked = run.currentStep();
      const askedSeq = asked?.isIn("suspended") === true ? asked.seq : null;
      const at = this.clock.now();
      const gone = move(run, at);
      if (gone === null) {
        return null;
      }
      await this.turns.turnedOnFor(run);
      await saved(run);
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
        });
      }
      this.notice.runChanged(run);
      const current = run.stepToOpen();
      return current === null ? null : run.runs().targetAt(current.seq);
    });
  }
}
