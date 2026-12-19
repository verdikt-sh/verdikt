import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import { FlowRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-changed.event";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import { TaskRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/task-run-changed.event";
import { SessionService } from "@repo/core/modules/session/session.service";

export interface FlowRunChange {
  sessionId: string | null;
  stepStartWaiting: boolean;
}

export interface WatchRunsOptions {
  signal?: AbortSignal | undefined;
}

export interface StepStartedInput {
  step: number;
  at: Date;
}

@Injectable()
export class FlowRunNoticeService {
  private changes = 0;
  private readonly latest = new Map<
    string,
    { sessionId: string | null; change: number }
  >();
  private wake = Promise.withResolvers<void>();

  public constructor(
    private readonly sessions: SessionService,
    private readonly events: EventBus,
  ) {}

  public changed(sessionId: string): void {
    this.events.publish(new FlowRunChangedEvent(sessionId));
    this.noted(sessionId, sessionId);
  }

  public runChanged(run: FlowRunAggregate): void {
    this.events.publish(new TaskRunChangedEvent(run.taskId));
    const sessionIds = run.runs().sessionIds();
    for (const sessionId of sessionIds) {
      this.changed(sessionId);
    }
    if (sessionIds.length === 0) {
      this.noted(run.id, null);
    }
  }

  public stepStarted(
    run: FlowRunAggregate,
    { step, at }: StepStartedInput,
  ): void {
    this.events.publish(
      new FlowStepStartedEvent({
        runId: run.id,
        taskId: run.taskId,
        flow: run.snapshot.name,
        level: run.ref.level,
        step: run.path().placeOf(step),
        steps: run.snapshot.steps.length,
        at,
      }),
    );
    const started = run.path().snapshotStep(step);
    if (started?.kind === "script") {
      this.events.publish(
        new FlowScriptStepStartedEvent({
          runId: run.id,
          seq: step,
          round: run.path().playAt(step).round,
          taskId: run.taskId,
          flow: run.snapshot.name,
          script: started.script,
          timeoutMs: started.timeoutMs,
          argument: run.snapshot.argument,
          inputs: run.snapshot.inputs,
          declared: started.outputs?.map(({ key }) => key) ?? null,
          secrets: started.secrets,
          steps: run.runs().outputsBefore(step),
          item: run.stepAt(step)?.item?.value ?? null,
        }),
      );
    }
  }

  public async *watch({
    signal,
  }: WatchRunsOptions): AsyncGenerator<FlowRunChange> {
    const left = leftOf(signal);
    let shown = 0;
    for (;;) {
      if (signal?.aborted === true) {
        return;
      }
      const woken = this.wake.promise;
      const fresh = [...this.latest.values()]
        .filter(({ change }) => change > shown)
        .map(({ sessionId }) => sessionId);
      shown = this.changes;
      for (const sessionId of fresh) {
        yield {
          sessionId,
          stepStartWaiting:
            sessionId !== null &&
            (await this.sessions.waitsForStepStart(sessionId)),
        };
      }
      await Promise.race([woken, left]);
    }
  }

  private noted(key: string, sessionId: string | null): void {
    this.changes += 1;
    this.latest.set(key, { sessionId, change: this.changes });
    const woken = this.wake;
    this.wake = Promise.withResolvers<void>();
    woken.resolve();
  }
}
