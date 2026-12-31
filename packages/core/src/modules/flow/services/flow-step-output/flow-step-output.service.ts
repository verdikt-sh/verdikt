import { randomUUID } from "node:crypto";

import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { StepOutput } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
import { FlowValueRefusedException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import { SessionService } from "@repo/core/modules/session/session.service";

interface OutputKeys {
  labels: ReadonlyMap<string, string>;
  declared: readonly string[] | null;
  recorded: readonly string[];
}

export interface StepRunInput {
  runId: string;
  seq: number;
}

export interface EnterOutputInput extends StepRunInput {
  key: string;
  value: string;
}

function openedAgain(
  run: FlowRunAggregate,
  step: StepRunEntity,
): readonly StepRunEntity[] {
  const lanes = run.runningLanes();
  if (lanes.length > 0) {
    return lanes;
  }
  const opensNothing =
    step.endedAt !== null ||
    step.items !== null ||
    run.variantRequest()?.kind === "checking";
  return opensNothing ? [] : [step];
}

@Injectable()
export class FlowStepOutputService implements OnModuleInit {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly notice: FlowRunNoticeService,
    private readonly queue: FlowRunQueueService,
    private readonly clock: ClockService,
    private readonly turns: FlowTaskTurnService,
  ) {}

  public onModuleInit(): void {
    this.sessions.answerHooksWith({
      outputs: {
        keysOf: (sessionId) => this.keysOf(sessionId),
        record: (sessionId, output) => this.recorded(sessionId, output),
      },
    });
  }

  public async entered({
    runId,
    seq,
    key,
    value,
  }: EnterOutputInput): Promise<boolean> {
    const refusal = this.sessions.outputRefusal({ key, value });
    if (refusal !== null) {
      throw new FlowValueRefusedException(refusal);
    }
    return this.queue.queued(runId, () =>
      this.enteredIn(runId, { seq, key, value }),
    );
  }

  public rerun({ runId, seq }: StepRunInput): Promise<StepTarget | null> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      const from = run?.stepAt(seq)?.sessionId ?? run?.sessionFrom() ?? null;
      const earlier = new Map(
        run?.steps.map((step) => [step.seq, step.sessionId]),
      );
      const at = this.clock.now();
      const step =
        run?.rerun({
          seq,
          sessionId: this.scriptSteps.sessionFor(run, seq),
          laneSessionIds: this.scriptSteps.laneSessionsFor(run, seq),
          at,
        }) ?? null;
      if (run === null || step === null) {
        return null;
      }
      await this.turns.turnedOnFor(run);
      await this.runs.save(run);
      if (from !== null) {
        this.notice.changed(run, from);
      }
      const isStartingVariants = run.variantRequest()?.kind === "starting";
      for (const next of openedAgain(run, step)) {
        await this.scriptSteps.opened(run, { from, next, at });
        const sessionId = earlier.get(next.seq) ?? null;
        if (sessionId !== null && next.sessionId === null) {
          await this.scriptSteps.turnedOff(run, { seq: next.seq, sessionId });
        }
      }
      this.notice.runChanged(run);
      return run.runs().targetAt(isStartingVariants ? step.seq : seq);
    });
  }

  public oneMoreRound({
    runId,
    seq,
  }: StepRunInput): Promise<StepTarget | null> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      const from = run?.sessionFrom() ?? null;
      const at = this.clock.now();
      const step =
        run?.oneMoreRound({ seq, nextSessionId: randomUUID(), at }) ?? null;
      if (run === null || step === null) {
        return null;
      }
      await this.turns.turnedOnFor(run);
      await this.runs.save(run);
      await this.scriptSteps.opened(run, { from, next: step, at });
      this.notice.runChanged(run);
      return run.runs().targetAt(step.seq);
    });
  }

  private async keysOf(sessionId: string): Promise<OutputKeys | null> {
    const run = await this.runs.bySessionId(sessionId);
    const step = run?.runs().stepOf(sessionId) ?? null;
    if (run === null || step === null) {
      return null;
    }
    return {
      declared:
        run
          .path()
          .snapshotStep(step.seq)
          ?.outputs?.map(({ key }) => key) ?? null,
      recorded: Object.keys(step.outputs),
      labels: new Map(
        run.snapshot.labels.flatMap(({ key, value }) =>
          value.kind === "output" && value.step === step.stepId
            ? [[value.key, key] as const]
            : [],
        ),
      ),
    };
  }

  private async recorded(sessionId: string, output: StepOutput): Promise<void> {
    const found = await this.runs.bySessionId(sessionId);
    if (found === null) {
      return;
    }
    await this.queue.queued(found.id, async () => {
      const run = await this.runs.bySessionId(sessionId);
      const seq = run?.runs().stepOf(sessionId)?.seq ?? null;
      if (run === null || seq === null) {
        return;
      }
      if (run.heldFor(seq).includes(output.key)) {
        await this.enteredIn(run.id, { seq, ...output });
        return;
      }
      if (run.recordOutput({ seq, output, at: this.clock.now() })) {
        await this.runs.save(run);
        this.notice.changed(run, sessionId);
      }
    });
  }

  private async enteredIn(
    runId: string,
    { seq, key, value }: Omit<EnterOutputInput, "runId">,
  ): Promise<boolean> {
    const run = await this.runs.getById(runId);
    if (run === null) {
      return false;
    }
    const at = this.clock.now();
    const from = run.sessionFrom() ?? null;
    const end = run.entered({
      seq,
      output: { key, value },
      nextSessionId: randomUUID(),
      at,
    });
    if (end.kind === "ignored") {
      return false;
    }
    if (end.kind === "next") {
      await this.turns.turnedOnFor(run);
    }
    await this.runs.save(run);
    if (end.kind === "next") {
      await this.scriptSteps.opened(run, { from, next: end.step, at });
    }
    this.notice.runChanged(run);
    return true;
  }
}
